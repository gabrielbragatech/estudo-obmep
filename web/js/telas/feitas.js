// Feitas: tudo o que já foi feito (app, chat e simulado), por data, com busca. Responde "já fiz essa?".
// Só mostra: corrigir ou tirar um registro é em Mais → Caderno → Histórico.
import { api } from '../api.js';
import { estado, pref } from '../estado.js';
import { h, plural, dataCurta, dataCompleta, diaSemanaCurto, limpar } from '../ui.js';
import { ir } from '../app.js';

const FILTROS = [['todas', 'Todas'], ['certas', 'Certas'], ['erradas', 'Erradas']];
const NOME_CONF = { certeza: 'certeza', duvida: 'dúvida', chute: 'chute' };
const POR_VEZ = 120; // linhas desenhadas de cada vez

function semAcento(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function nomeAssunto(id) {
  const a = id ? estado.assuntos.get(id) : null;
  return a ? (a.curto || a.nome) : '';
}

function tipoTexto(x) {
  if (x.refeita) return 'antiga refeita';
  if (x.tipo === 'revisao') return 'revisão';
  if (x.origem === 'simulado') return 'simulado';
  if (x.origem === 'chat') return 'chat';
  return x.modoNome || 'app';
}

export async function mostrar(principal) {
  const d = await api.get('/api/historico');
  const itens = d.itens.map((x) => Object.assign({}, x, {
    areaNome: nomeAssunto(x.assunto),
    busca: semAcento(`${x.rotulo} ${nomeAssunto(x.assunto)} ${dataCompleta(x.data)} ${tipoTexto(x)} ${x.certo ? 'certa acerto' : 'errada erro'}`)
  }));
  let filtro = pref.ler('feitas.filtro', 'todas');
  if (!FILTROS.some(([id]) => id === filtro)) filtro = 'todas';
  let limite = POR_VEZ;

  const campo = h('input', { class: 'entrada', type: 'search', placeholder: 'Buscar: 2014 q10, geometria, formiguinhas…', 'aria-label': 'Buscar questão feita', autocomplete: 'off' });
  const botoes = h('div', { class: 'chips' });
  const contagem = h('span', { class: 'ajuda ft-contagem' });
  const caixa = h('div', { class: 'ft-lista' });

  const linha = (x) => h('div', { class: 'ft-linha' },
    h('div', { class: 'ft-corpo' },
      h('div', { class: 'ft-rotulo' }, x.rotulo),
      h('div', { class: 'ft-meta' }, [x.areaNome, x.faixa ? `faixa ${x.faixa}` : '', tipoTexto(x)].filter(Boolean).join(' · '))),
    h('div', { class: 'chips' },
      x.dica ? h('span', { class: 'chip chip-aviso' }, 'com dica') : null,
      x.confianca ? h('span', { class: 'chip chip-livre' }, NOME_CONF[x.confianca] || x.confianca) : null,
      h('span', { class: `chip ${x.certo ? 'chip-certo' : 'chip-erro'}` },
        x.certo ? `certa${x.resposta ? ` · ${x.resposta}` : ''}` : `errada${x.resposta ? ` · marcou ${x.resposta}` : ''}${x.gabarito ? `, era ${x.gabarito}` : ''}`)));

  const desenhar = () => {
    const termos = semAcento(campo.value).split(/\s+/).filter(Boolean);
    const vis = itens.filter((x) => (filtro === 'todas' || (filtro === 'certas') === !!x.certo)
      && termos.every((t) => x.busca.includes(t)));
    contagem.textContent = vis.length === itens.length
      ? `${plural(itens.length, 'questão feita', 'questões feitas')}`
      : `${vis.length} de ${itens.length}`;
    limpar(caixa);
    if (!vis.length) {
      caixa.append(h('p', { class: 'vazio-leve', style: { margin: 0 } },
        itens.length ? 'Nenhuma questão feita bate com a busca: essa você ainda não fez (ou está com outro nome).' : 'Nenhuma questão feita ainda.'));
      return;
    }
    let dia = null;
    for (const x of vis.slice(0, limite)) {
      if (x.data !== dia) {
        dia = x.data;
        const doDia = vis.filter((y) => y.data === dia);
        caixa.append(h('div', { class: 'ft-dia' },
          h('strong', null, `${diaSemanaCurto(dia)}, ${dataCurta(dia)}${dia.slice(0, 4) === d.hoje.slice(0, 4) ? '' : `/${dia.slice(0, 4)}`}`),
          h('span', null, ` · ${plural(doDia.length, 'questão', 'questões')}, ${doDia.filter((y) => y.certo).length} ${doDia.filter((y) => y.certo).length === 1 ? 'certa' : 'certas'}`)));
      }
      caixa.append(linha(x));
    }
    if (vis.length > limite) {
      caixa.append(h('button', { class: 'btn btn-sutil btn-pequeno ft-mais', type: 'button', onclick: () => { limite += POR_VEZ; desenhar(); } },
        `Mostrar mais (${vis.length - limite} restantes)`));
    }
  };

  const desenharBotoes = () => {
    botoes.replaceChildren(...FILTROS.map(([id, nome]) => h('button', {
      class: 'chip chip-borda', type: 'button', 'aria-pressed': String(filtro === id),
      onclick: () => { filtro = id; pref.gravar('feitas.filtro', id); limite = POR_VEZ; desenharBotoes(); desenhar(); }
    }, nome)));
  };

  campo.addEventListener('input', () => { limite = POR_VEZ; desenhar(); });
  desenharBotoes();
  desenhar();

  principal.replaceChildren(h('div', { class: 'principal-estreita ft-tela' },
    h('div', { class: 'topo' },
      h('div', null, h('h1', null, 'Feitas'), h('div', { class: 'sub' }, 'Tudo o que já fiz, da mais recente para a mais antiga.'))),
    h('div', { class: 'barra-filtros ft-barra' }, campo, botoes, contagem),
    h('section', { class: 'folha' }, h('div', { class: 'folha-corpo' }, caixa)),
    h('p', { class: 'ajuda ft-rodape' }, 'Esta tela é só para ler. Para corrigir uma marcação ou tirar um registro, use ',
      h('button', { class: 'link', type: 'button', onclick: () => ir('caderno') }, 'Mais → Caderno'), ' (aba Histórico).')));
  setTimeout(() => campo.focus(), 30);
  return null;
}
