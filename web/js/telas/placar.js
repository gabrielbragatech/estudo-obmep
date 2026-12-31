// Placar: no alto, o resumo (pontos de hoje, da semana e do mês, acerto por área e tipos de erro);
// embaixo, os gráficos detalhados da Evolução, do jeito que sempre foram.
import { api } from '../api.js';
import { h, pct, plural, dataCurta, diaSemanaCurto, botaoAjuda } from '../ui.js';
import * as evolucao from './evolucao.js';

const NOMES = { 1: 'Hoje', 7: '7 dias', 30: '30 dias' };

function comSinal(n) { return n > 0 ? `+${n}` : String(n); }

function cartao(b) {
  const vazio = !b.questoes;
  const cls = vazio ? '' : (b.pontos > 0 ? ' pl-pos' : (b.pontos < 0 ? ' pl-neg' : ''));
  return h('section', { class: 'folha pl-cartao' }, h('div', { class: 'folha-corpo' },
    h('div', { class: 'pl-periodo' }, NOMES[b.dias] || `${b.dias} dias`),
    h('div', { class: `pl-pontos${cls}` }, vazio ? '—' : comSinal(b.pontos), vazio ? null : h('small', null, ' pontos')),
    h('div', { class: 'pl-linha' }, vazio ? 'Nenhuma questão.' : `de ${b.maximo} possíveis`),
    vazio ? null : h('div', { class: 'pl-linha' }, `${plural(b.questoes, 'questão', 'questões')} · ${pct(b.certos, b.questoes)} de acerto`)));
}

function barra(nome, fracao, valor, titulo) {
  return h('div', { class: 'barra-linha' },
    h('span', { class: 'nome', title: nome }, nome),
    h('div', { class: 'barra-trilho', title: titulo || '' }, h('span', { class: 'base' }),
      fracao === null ? null : h('span', { class: 'barra', style: { width: `${Math.max(0, Math.min(1, fracao)) * 100}%` } })),
    h('span', { class: 'val' }, valor));
}

function porArea(b) {
  const linhas = b.porAssunto.map((a) => barra(a.curto || a.nome, a.n ? a.certos / a.n : null,
    a.n ? `${pct(a.certos, a.n)} · ${a.certos}/${a.n}` : '—', a.n ? `${a.certos} de ${a.n} certas` : 'nenhuma questão'));
  return h('div', { class: 'barras' }, linhas);
}

function tiposErro(b) {
  const tipos = b.tiposErro.filter((t) => t.n).sort((x, y) => y.n - x.n);
  if (!tipos.length) return h('p', { class: 'vazio-leve', style: { margin: 0 } }, 'Nenhum erro registrado no período.');
  const max = tipos[0].n;
  return h('div', { class: 'barras' }, tipos.map((t) => barra(t.tipo, t.n / max, String(t.n), plural(t.n, 'erro', 'erros'))));
}

function ultimosDias(d) {
  const max = Math.max(1, ...d.porDia.map((x) => Math.abs(x.pontos)));
  return h('div', { class: 'pl-dias' }, d.porDia.map((x) => {
    const alt = x.questoes ? Math.max(6, Math.round((Math.abs(x.pontos) / max) * 56)) : 0;
    return h('div', { class: `pl-dia${x.data === d.hoje ? ' hoje' : ''}`, title: `${dataCurta(x.data)}: ${x.questoes ? `${comSinal(x.pontos)} pontos, ${plural(x.questoes, 'questão', 'questões')}` : 'sem estudo'}` },
      h('span', { class: 'pl-dia-val' }, x.questoes ? comSinal(x.pontos) : ''),
      h('span', { class: `pl-dia-barra${x.pontos < 0 ? ' neg' : ''}${x.questoes ? '' : ' vazia'}`, style: { height: `${alt}px` } }),
      h('span', { class: 'pl-dia-nome' }, diaSemanaCurto(x.data)));
  }));
}

function folha(titulo, ...conteudo) {
  return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo' }, h('h2', { class: 'folha-titulo' }, titulo), conteudo));
}

export async function mostrar(principal) {
  const d = await api.get('/api/painel');
  const mes = d.blocos[d.blocos.length - 1];
  const r = d.regras;
  const detalhes = h('div', { class: 'pl-detalhes' });
  principal.replaceChildren(h('div', { class: 'principal-estreita pl-tela' },
    h('div', { class: 'topo' },
      h('div', null, h('h1', null, 'Placar'), h('div', { class: 'sub' }, `Como estou indo. Sequência atual: ${plural(d.sequencia, 'dia', 'dias')}.`)),
      botaoAjuda('Como ler o Placar', [
        `Certa com certeza +${r.certezaCerta}; errada com certeza ${r.certezaErrada}.`,
        `Certa com dúvida +${r.duvidaCerta} (desde 08/12/2026); errada com dúvida, chute ou dica valem 0. Nesses casos a questão volta em 7 dias.`,
        `Revisão certa com certeza vale +${r.revisaoCerta} (do caderno ou antiga refeita).`,
        '"Possíveis" é o máximo do período: 5 por questão nova e 3 por revisão, tudo certo e com certeza.',
        'Acerto por área conta só as questões do banco (OBMEP N3 1ª fase).',
        'Os gráficos detalhados, embaixo, são a tela Evolução inteira.'
      ])),
    h('div', { class: 'pl-cartoes' }, d.blocos.map(cartao)),
    folha('Pontos por dia · últimos 14 dias', ultimosDias(d)),
    h('div', { class: 'pl-dupla' },
      folha('Acerto por área · 30 dias', porArea(mes)),
      folha('Tipos de erro · 30 dias', tiposErro(mes))),
    h('h2', { class: 'evo-secao pl-secao' }, 'Gráficos detalhados'),
    detalhes));
  let limpar = null;
  try {
    limpar = await evolucao.mostrar(detalhes);
  } catch (e) {
    detalhes.replaceChildren(h('div', { class: 'faixa-aviso erro' }, `Não consegui abrir os gráficos detalhados: ${e.message}`));
  }
  return typeof limpar === 'function' ? limpar : null;
}
