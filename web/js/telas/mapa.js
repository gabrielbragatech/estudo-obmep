// Mapa: só o mapa metacognitivo (o grupo "Mapa metacognitivo" das Ideias), em árvore e só para ler.
// Aqui não há botão de editar nem de excluir: mudar o mapa é em Mais → Ideias (ou pelo chat).
import { api } from '../api.js';
import { h, icone, plural } from '../ui.js';
import { ir } from '../app.js';

const TEMA = 'mapa metacognitivo';

function semAcento(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
}

function porOrdem(a, b) {
  return (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || String(a.criado || '').localeCompare(String(b.criado || ''));
}

export async function mostrar(principal) {
  const d = await api.get('/api/ideias');
  const itens = d.ideias.filter((x) => semAcento(x.tema) === TEMA);
  const ids = new Set(itens.map((x) => x.id));
  const filhosDe = new Map();
  for (const x of itens) {
    if (x.pai && ids.has(x.pai)) {
      if (!filhosDe.has(x.pai)) filhosDe.set(x.pai, []);
      filhosDe.get(x.pai).push(x);
    }
  }
  for (const lista of filhosDe.values()) lista.sort(porOrdem);
  const filhos = (x) => filhosDe.get(x.id) || [];
  const raizes = itens.filter((x) => !x.pai || !ids.has(x.pai)).sort(porOrdem);

  // Um item: o texto e, se houver, a nota "na prática".
  const item = (x, cls) => h('div', { class: cls },
    h('div', { class: 'mm-texto' }, x.texto),
    x.pratica ? h('div', { class: 'mm-pratica' }, h('strong', null, 'Na prática: '), x.pratica) : null);

  // Galhos abaixo de um item (recursivo).
  const galhos = (x) => {
    const fs = filhos(x);
    if (!fs.length) return null;
    return h('ul', { class: 'mm-galhos' }, fs.map((f) => h('li', null, item(f, 'mm-item'), galhos(f))));
  };

  // No alto: as raízes (Metametacognição e o tronco dos 7 passos), com os filhos simples logo abaixo.
  // Embaixo: cada filho que tem galhos próprios vira um ramo (um cartão).
  const cartoesRaiz = [];
  const cartoesRamo = [];
  for (const r of raizes) {
    const simples = filhos(r).filter((f) => !filhos(f).length);
    const comGalhos = filhos(r).filter((f) => filhos(f).length);
    cartoesRaiz.push(h('section', { class: 'folha mm-raiz' }, h('div', { class: 'folha-corpo' },
      item(r, 'mm-item mm-item-raiz'),
      simples.length ? h('ul', { class: 'mm-galhos' }, simples.map((f) => h('li', null, item(f, 'mm-item')))) : null)));
    for (const f of comGalhos) {
      cartoesRamo.push(h('section', { class: 'folha mm-ramo' }, h('div', { class: 'folha-corpo' },
        item(f, 'mm-item mm-item-ramo'),
        galhos(f))));
    }
  }

  const corpo = itens.length
    ? [
      h('div', { class: 'mm-raizes' }, cartoesRaiz),
      cartoesRamo.length ? h('div', { class: 'mm-ramos' }, cartoesRamo) : null
    ]
    : h('section', { class: 'folha' }, h('div', { class: 'folha-corpo vazio-leve' },
      'O mapa ainda não tem itens. Ele é o grupo "Mapa metacognitivo" da tela Ideias.',
      h('div', { style: { marginTop: '12px' } }, h('button', { class: 'btn', type: 'button', onclick: () => ir('ideias') }, icone('ideia'), 'Abrir Ideias'))));

  principal.replaceChildren(h('div', { class: 'principal-estreita' },
    h('div', { class: 'topo' },
      h('div', null, h('h1', null, 'Mapa'), h('div', { class: 'sub' }, `Meu mapa metacognitivo${itens.length ? ` · ${plural(itens.length, 'item', 'itens')}` : ''}.`))),
    corpo,
    itens.length ? h('p', { class: 'ajuda mm-rodape' }, 'Esta tela é só para ler: aqui nada é apagado nem alterado. Para mudar o mapa, use ',
      h('button', { class: 'link', type: 'button', onclick: () => ir('ideias') }, 'Mais → Ideias'), ' ou peça no chat.') : null));
  return null;
}
