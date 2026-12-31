'use strict';
// Ideias: insights e princípios (o porquê), em hierarquia Área (Geral ou assunto) → tema → ideia.
// Uma ideia pode ser ramo de outra ideia ("pai"), formando a árvore genealógica do conhecimento,
// e pode apontar para os protocolos (o como) que nascem dela.
const { novoId, texto } = require('./util');
const protocolosLib = require('./protocolos');

function erro400(msg) {
  const e = new Error(msg);
  e.status = 400;
  return e;
}

const semAcento = protocolosLib.semAcento;

function ordemArea(ctx, area) {
  const i = protocolosLib.areas(ctx).findIndex((a) => a.id === area);
  return i < 0 ? 99 : i;
}

// Mantém a grafia do tema que já existe na área (evita "Metacognição" e "metacognicao" como temas diferentes).
function temaCanonico(lista, area, tema) {
  const alvo = semAcento(tema);
  const igual = lista.find((x) => x.area === area && semAcento(x.tema) === alvo);
  return igual ? igual.tema : tema;
}

function normalizar(ctx, d, atual, lista) {
  const base = atual || {};
  const area = d.area !== undefined ? String(d.area || '') : base.area;
  if (!protocolosLib.areas(ctx).some((a) => a.id === area)) throw erro400('Escolha a área: Geral ou um dos assuntos.');
  let tema = d.tema !== undefined ? texto(d.tema, 60) : base.tema;
  if (!tema) throw erro400('Diga o tema da ideia (o grupo em que ela fica). Nada solto sem contexto.');
  tema = temaCanonico((lista || []).filter((x) => !atual || x.id !== atual.id), area, tema);
  const textoIdeia = d.texto !== undefined ? texto(d.texto, 400) : base.texto;
  if (!textoIdeia) throw erro400('Escreva a ideia.');
  const pratica = d.pratica !== undefined ? texto(d.pratica, 300) : (base.pratica || '');
  const origem = d.origem !== undefined ? texto(d.origem, 200) : (base.origem || '');
  let protocolos = d.protocolos !== undefined ? d.protocolos : (base.protocolos || []);
  if (!Array.isArray(protocolos)) throw erro400('Os protocolos ligados precisam ser uma lista.');
  const existentes = new Set(ctx.store.get('protocolos').map((p) => p.id));
  protocolos = [...new Set(protocolos.map(String))].filter((id) => existentes.has(id));
  let pai = d.pai !== undefined ? (d.pai ? String(d.pai) : null) : (base.pai || null);
  if (pai) {
    const todas = lista || ctx.store.get('ideias');
    if (!todas.some((x) => x.id === pai)) throw erro400('A ideia-pai escolhida não existe mais.');
    if (atual && (pai === atual.id || descendentes(todas, atual.id).has(pai))) throw erro400('Uma ideia não pode ser ramo dela mesma nem de um ramo seu.');
  }
  return { area, tema, texto: textoIdeia, pratica, origem, protocolos, pai };
}

// Todos os ramos (filhos, netos...) de uma ideia.
function descendentes(lista, id) {
  const out = new Set();
  const fila = [id];
  while (fila.length) {
    const atual = fila.shift();
    for (const x of lista) if (x.pai === atual && !out.has(x.id)) { out.add(x.id); fila.push(x.id); }
  }
  return out;
}

// Nome curto de uma ideia (para a linhagem): a 1ª linha, cortada na 1ª pausa forte.
function nomeCurto(t) {
  const linha = String(t || '').split('\n')[0];
  const corte = linha.search(/[:.;]\s/);
  const s = (corte > 2 ? linha.slice(0, corte) : linha).trim();
  return s.length > 70 ? `${s.slice(0, 67).trimEnd()}…` : s;
}

// Linhagem de uma ideia, da raiz até ela: [{ id, nome }, ...].
function linhagem(lista, id) {
  const porId = new Map(lista.map((x) => [x.id, x]));
  const out = [];
  const vistos = new Set();
  let x = porId.get(id);
  while (x && !vistos.has(x.id)) {
    vistos.add(x.id);
    out.unshift({ id: x.id, nome: nomeCurto(x.texto) });
    x = x.pai ? porId.get(x.pai) : null;
  }
  return out;
}

function textoRepetido(lista, area, t, ignorarId) {
  const alvo = semAcento(t);
  return lista.find((x) => x.id !== ignorarId && x.area === area && semAcento(x.texto) === alvo) || null;
}

function encontrar(lista, ref) {
  const r = String(ref || '').trim();
  if (!r) return null;
  const porId = lista.find((x) => x.id === r || (x.origemId && x.origemId === r));
  if (porId) return porId;
  const alvo = semAcento(r);
  const cands = lista.filter((x) => semAcento(x.texto) === alvo);
  return cands.length === 1 ? cands[0] : null;
}

function proximaOrdem(lista, area, tema) {
  const g = lista.filter((x) => x.area === area && semAcento(x.tema) === semAcento(tema));
  return g.length ? Math.max(...g.map((x) => Number(x.ordem) || 0)) + 1 : 1;
}

function publico(ctx, x) {
  const a = protocolosLib.areas(ctx).find((y) => y.id === x.area);
  const prots = ctx.store.get('protocolos');
  return Object.assign({}, x, {
    pai: x.pai || null,
    nome: nomeCurto(x.texto),
    areaNome: a ? a.nome : x.area,
    protocolosLigados: (x.protocolos || []).map((id) => prots.find((p) => p.id === id)).filter(Boolean).map((p) => ({ id: p.id, titulo: p.titulo, area: p.area }))
  });
}

function listar(ctx) {
  const lista = ctx.store.get('ideias').slice();
  lista.sort((a, b) => ordemArea(ctx, a.area) - ordemArea(ctx, b.area)
    || semAcento(a.tema).localeCompare(semAcento(b.tema))
    || (Number(a.ordem) || 0) - (Number(b.ordem) || 0)
    || String(a.criado || '').localeCompare(String(b.criado || '')));
  return lista.map((x) => publico(ctx, x));
}

function temas(ctx) {
  const out = {};
  for (const x of ctx.store.get('ideias')) {
    if (!out[x.area]) out[x.area] = [];
    if (!out[x.area].some((t) => semAcento(t) === semAcento(x.tema))) out[x.area].push(x.tema);
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => semAcento(a).localeCompare(semAcento(b)));
  return out;
}

// Para cada protocolo, as ideias que apontam para ele (o "porquê" por trás do "como").
function porProtocolo(ctx) {
  const out = {};
  const lista = ctx.store.get('ideias');
  for (const x of lista) {
    for (const id of x.protocolos || []) {
      if (!out[id]) out[id] = [];
      out[id].push({ id: x.id, tema: x.tema, texto: x.texto, linhagem: linhagem(lista, x.id) });
    }
  }
  return out;
}

function criar(ctx, d, extra) {
  const lista = ctx.store.get('ideias');
  const n = normalizar(ctx, d || {}, null, lista);
  const rep = textoRepetido(lista, n.area, n.texto);
  if (rep) throw erro400('Essa ideia já está guardada nessa área.');
  return ctx.store.transacao(['ideias'], (dd) => {
    const x = Object.assign({ id: novoId('i') }, n, {
      ordem: proximaOrdem(dd.ideias, n.area, n.tema),
      criado: ctx.hoje(),
      atualizado: ctx.agora(),
      origemId: (extra && extra.origemId) || null
    });
    dd.ideias.push(x);
    return publico(ctx, x);
  });
}

function atualizar(ctx, id, d) {
  const lista = ctx.store.get('ideias');
  const x0 = lista.find((x) => x.id === id);
  if (!x0) throw erro400('Ideia não encontrada.');
  const n = normalizar(ctx, d || {}, x0, lista);
  const rep = textoRepetido(lista, n.area, n.texto, id);
  if (rep) throw erro400('Essa ideia já está guardada nessa área.');
  return ctx.store.transacao(['ideias'], (dd) => {
    const x = dd.ideias.find((y) => y.id === id);
    const mudouGrupo = x.area !== n.area || semAcento(x.tema) !== semAcento(n.tema);
    Object.assign(x, n, { atualizado: ctx.agora() });
    if (mudouGrupo) x.ordem = proximaOrdem(dd.ideias.filter((y) => y.id !== id), n.area, n.tema);
    return publico(ctx, x);
  });
}

function excluir(ctx, id) {
  if (!ctx.store.get('ideias').some((x) => x.id === id)) throw erro400('Ideia não encontrada.');
  return ctx.store.transacao(['ideias'], (dd) => {
    // Os ramos da ideia apagada sobem um nível: passam a ser ramos do pai dela.
    const apagada = dd.ideias.find((x) => x.id === id);
    for (const x of dd.ideias) if (x.pai === id) x.pai = apagada.pai || null;
    dd.ideias = dd.ideias.filter((x) => x.id !== id);
    return true;
  });
}

function mover(ctx, id, dir) {
  const x0 = ctx.store.get('ideias').find((x) => x.id === id);
  if (!x0) throw erro400('Ideia não encontrada.');
  const passo = Number(dir) < 0 ? -1 : 1;
  return ctx.store.transacao(['ideias'], (dd) => {
    const grupo = dd.ideias
      .filter((x) => x.area === x0.area && semAcento(x.tema) === semAcento(x0.tema))
      .sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || String(a.criado || '').localeCompare(String(b.criado || '')));
    grupo.forEach((x, i) => { x.ordem = i + 1; });
    const i = grupo.findIndex((x) => x.id === id);
    const j = i + passo;
    if (j < 0 || j >= grupo.length) return false;
    const t = grupo[i].ordem;
    grupo[i].ordem = grupo[j].ordem;
    grupo[j].ordem = t;
    return true;
  });
}

module.exports = { normalizar, listar, temas, porProtocolo, criar, atualizar, excluir, mover, encontrar, textoRepetido, temaCanonico, proximaOrdem, descendentes, linhagem, nomeCurto };
