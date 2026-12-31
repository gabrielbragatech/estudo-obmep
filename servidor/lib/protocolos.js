'use strict';
// Protocolos: estratégias e dicas que funcionam, organizadas do geral para o específico
// (Geral → assunto → família), cada uma com passos em ordem.
const { novoId, texto } = require('./util');

const MAX_PASSOS = 12;

function erro400(msg) {
  const e = new Error(msg);
  e.status = 400;
  return e;
}

function semAcento(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function areas(ctx) {
  return [{ id: 'geral', nome: 'Geral', curto: 'Geral' }].concat(ctx.catalogo.assuntos.map((a) => ({ id: a.id, nome: a.nome, curto: a.curto })));
}

function ordemArea(ctx, area) {
  const i = areas(ctx).findIndex((a) => a.id === area);
  return i < 0 ? 99 : i;
}

function ordemFamilia(ctx, familia) {
  if (!familia) return -1;
  const i = ctx.catalogo.familias ? Array.from(ctx.catalogo.familias.keys()).indexOf(familia) : -1;
  return i < 0 ? 999 : i;
}

// Confere e limpa os campos. "atual" é o protocolo que está sendo editado (se houver).
function normalizar(ctx, d, atual) {
  const base = atual || {};
  const area = d.area !== undefined ? String(d.area || '') : base.area;
  if (!areas(ctx).some((a) => a.id === area)) throw erro400('Escolha a área: Geral ou um dos assuntos.');
  let familia = d.familia !== undefined ? (d.familia ? String(d.familia) : null) : (base.familia || null);
  if (area === 'geral') familia = null;
  if (familia) {
    const f = ctx.catalogo.familia(familia);
    if (!f) throw erro400('Família desconhecida.');
    if (f.assunto !== area) throw erro400('Essa família não é do assunto escolhido.');
  }
  const titulo = d.titulo !== undefined ? texto(d.titulo, 120) : base.titulo;
  if (!titulo) throw erro400('Dê um título ao protocolo.');
  const quando = d.quando !== undefined ? texto(d.quando, 300) : (base.quando || '');
  if (!quando) throw erro400('Diga quando usar: a situação da questão que dispara este protocolo.');
  let passos = d.passos !== undefined ? d.passos : base.passos;
  if (!Array.isArray(passos)) throw erro400('Os passos precisam ser uma lista.');
  passos = passos.map((p) => texto(p, 400)).filter(Boolean);
  if (!passos.length) throw erro400('Escreva pelo menos um passo.');
  if (passos.length > MAX_PASSOS) throw erro400(`No máximo ${MAX_PASSOS} passos. Se precisar de mais, divida em dois protocolos.`);
  const origem = d.origem !== undefined ? texto(d.origem, 200) : (base.origem || '');
  const treino = area === 'geral' && (d.treino !== undefined ? !!d.treino : !!base.treino);
  return { area, familia, titulo, quando, passos, origem, treino };
}

// Acha um protocolo pelo id (interno ou de importação) ou pelo título (na área, se dada).
function encontrar(lista, ref, area) {
  const r = String(ref || '').trim();
  if (!r) return null;
  const porId = lista.find((p) => p.id === r || (p.origemId && p.origemId === r));
  if (porId) return porId;
  const alvo = semAcento(r);
  const cands = lista.filter((p) => semAcento(p.titulo) === alvo && (!area || p.area === area));
  return cands.length === 1 ? cands[0] : null;
}

function tituloRepetido(lista, area, titulo, ignorarId) {
  const alvo = semAcento(titulo);
  return lista.find((p) => p.id !== ignorarId && p.area === area && semAcento(p.titulo) === alvo) || null;
}

function proximaOrdem(lista, area, familia) {
  const doGrupo = lista.filter((p) => p.area === area && (p.familia || null) === (familia || null));
  return doGrupo.length ? Math.max(...doGrupo.map((p) => Number(p.ordem) || 0)) + 1 : 1;
}

function publico(ctx, p) {
  const a = areas(ctx).find((x) => x.id === p.area);
  const f = p.familia ? ctx.catalogo.familia(p.familia) : null;
  return Object.assign({}, p, { areaNome: a ? a.nome : p.area, familiaNome: f ? f.nome : '' });
}

function listar(ctx) {
  const lista = ctx.store.get('protocolos').slice();
  lista.sort((a, b) => ordemArea(ctx, a.area) - ordemArea(ctx, b.area)
    || ordemFamilia(ctx, a.familia) - ordemFamilia(ctx, b.familia)
    || (Number(a.ordem) || 0) - (Number(b.ordem) || 0)
    || String(a.criado || '').localeCompare(String(b.criado || '')));
  return lista.map((p) => publico(ctx, p));
}

function criar(ctx, d, extra) {
  const n = normalizar(ctx, d || {});
  const lista = ctx.store.get('protocolos');
  const rep = tituloRepetido(lista, n.area, n.titulo);
  if (rep) throw erro400(`Já existe o protocolo "${rep.titulo}" nessa área. Edite o que já existe em vez de criar outro.`);
  return ctx.store.transacao(['protocolos'], (dd) => {
    const p = Object.assign({ id: novoId('p') }, n, {
      ordem: proximaOrdem(dd.protocolos, n.area, n.familia),
      criado: ctx.hoje(),
      atualizado: ctx.agora(),
      origemId: (extra && extra.origemId) || null
    });
    dd.protocolos.push(p);
    return publico(ctx, p);
  });
}

function atualizar(ctx, id, d) {
  const p0 = ctx.store.get('protocolos').find((x) => x.id === id);
  if (!p0) throw erro400('Protocolo não encontrado.');
  const n = normalizar(ctx, d || {}, p0);
  const rep = tituloRepetido(ctx.store.get('protocolos'), n.area, n.titulo, id);
  if (rep) throw erro400(`Já existe o protocolo "${rep.titulo}" nessa área. Use outro título.`);
  return ctx.store.transacao(['protocolos'], (dd) => {
    const p = dd.protocolos.find((x) => x.id === id);
    const mudouGrupo = p.area !== n.area || (p.familia || null) !== (n.familia || null);
    Object.assign(p, n, { atualizado: ctx.agora() });
    if (mudouGrupo) p.ordem = proximaOrdem(dd.protocolos.filter((x) => x.id !== id), n.area, n.familia);
    return publico(ctx, p);
  });
}

function excluir(ctx, id) {
  if (!ctx.store.get('protocolos').some((x) => x.id === id)) throw erro400('Protocolo não encontrado.');
  return ctx.store.transacao(['protocolos'], (dd) => {
    dd.protocolos = dd.protocolos.filter((x) => x.id !== id);
    return true;
  });
}

// Sobe (-1) ou desce (+1) o protocolo dentro do seu grupo (mesma área e família).
function mover(ctx, id, dir) {
  const p0 = ctx.store.get('protocolos').find((x) => x.id === id);
  if (!p0) throw erro400('Protocolo não encontrado.');
  const passo = Number(dir) < 0 ? -1 : 1;
  return ctx.store.transacao(['protocolos'], (dd) => {
    const grupo = dd.protocolos
      .filter((x) => x.area === p0.area && (x.familia || null) === (p0.familia || null))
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

module.exports = { MAX_PASSOS, areas, normalizar, listar, criar, atualizar, excluir, mover, tituloRepetido, encontrar, publico, semAcento };
