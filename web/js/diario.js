// Diário: ideias e protocolos agrupados pelo dia em que nasceram (ou foram editados).
// Usado nas telas Ideias e Protocolos (botão "Por dia").
import { api } from './api.js';
import { h } from './ui.js';

const SEMANA = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function carregarDiario() {
  return api.get('/api/diario');
}

// Botões "Por assunto | Por dia" do topo das telas.
export function seletorVisao(atual, trocar) {
  return h('div', { class: 'chips visao-seletor', role: 'group', 'aria-label': 'Como mostrar' },
    h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': String(atual !== 'dia'), onclick: () => trocar('assunto') }, 'Por assunto'),
    h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': String(atual === 'dia'), onclick: () => trocar('dia') }, 'Por dia'));
}

export function desenharDiario(d) {
  if (!d || !d.dias || !d.dias.length) {
    return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo vazio-leve' }, 'Nenhuma ideia ou protocolo registrado ainda.'));
  }
  return h('div', { class: 'diario' },
    h('p', { class: 'ajuda', style: { margin: '0 0 6px' } }, 'O que você aprendeu em cada dia, do mais recente para o mais antigo. Ideias e protocolos juntos.'),
    d.dias.map(blocoDia));
}

function tituloDia(dia, semana) {
  const [a, m, d] = dia.split('-').map(Number);
  return `${SEMANA[semana]}, ${d} de ${MESES[m - 1]} de ${a}`;
}

function blocoDia(x) {
  const c = x.contagem;
  const resumo = [];
  if (c.ideiasNovas) resumo.push(`${c.ideiasNovas} ${c.ideiasNovas === 1 ? 'ideia nova' : 'ideias novas'}`);
  if (c.protocolosNovos) resumo.push(`${c.protocolosNovos} ${c.protocolosNovos === 1 ? 'protocolo novo' : 'protocolos novos'}`);
  if (c.editados) resumo.push(`${c.editados} ${c.editados === 1 ? 'editado' : 'editados'}`);
  const [, mes, dia] = x.dia.split('-');
  return h('section', { class: 'diario-dia' },
    h('div', { class: 'diario-cab' },
      h('div', { class: 'diario-num' }, `${dia}/${mes}`),
      h('div', null, h('h2', null, tituloDia(x.dia, x.semana)), h('small', null, resumo.join(' · ')))),
    x.migracao ? h('p', { class: 'ajuda', style: { margin: '0 0 10px' } }, 'Dia da migração do caderno antigo: tudo o que veio de lá ganhou esta data. A data real de cada item está em "De onde veio".') : null,
    h('div', { class: 'diario-itens' }, x.itens.map(item)));
}

function item(i) {
  const local = [i.areaNome, i.grupo].filter(Boolean).join(' · ');
  const chips = h('div', { class: 'chips' },
    h('span', { class: `chip ${i.tipo === 'ideia' ? 'chip-irma' : 'chip-certo'}` }, i.tipo === 'ideia' ? 'Ideia' : 'Protocolo'),
    h('span', { class: `chip ${i.evento === 'editado' ? 'chip-aviso' : 'chip-nova'}` }, i.evento === 'editado' ? 'editado' : 'novo'),
    local ? h('span', { class: 'chip chip-livre' }, local) : null);
  if (i.tipo === 'ideia') {
    return h('div', { class: 'diario-item ideia' }, chips,
      i.linhagem && i.linhagem.length ? h('div', { class: 'ideia-linhagem' }, h('span', null, 'Ramo de: '), i.linhagem.join(' › ')) : null,
      h('div', { class: 'ideia-texto' }, i.texto),
      i.pratica ? h('div', { class: 'prot-quando' }, h('strong', null, 'Na prática: '), i.pratica) : null,
      i.ligados.length ? h('div', { class: 'prot-origem' }, `Protocolos ligados: ${i.ligados.join(' · ')}`) : null,
      i.origem ? h('div', { class: 'prot-origem' }, `De onde veio: ${i.origem}`) : null);
  }
  return h('div', { class: 'diario-item protocolo' }, chips,
    i.linhagem && i.linhagem.length > 1 ? h('div', { class: 'ideia-linhagem' }, h('span', null, 'Na árvore: '), i.linhagem.join(' › ')) : null,
    h('div', { class: 'prot-titulo' }, i.titulo),
    i.quando ? h('div', { class: 'prot-quando' }, h('strong', null, 'Quando usar: '), i.quando) : null,
    i.passos.length ? h('details', { class: 'diario-passos' },
      h('summary', null, `${i.passos.length} ${i.passos.length === 1 ? 'passo' : 'passos'}`),
      h('ol', { class: 'prot-passos' }, i.passos.map((t) => h('li', null, h('span', null, t))))) : null,
    i.ligados.length ? h('div', { class: 'prot-porque' }, h('strong', null, 'Por quê (ideia): '), i.ligados.join(' · ')) : null,
    i.origem ? h('div', { class: 'prot-origem' }, `Nasceu em: ${i.origem}`) : null);
}
