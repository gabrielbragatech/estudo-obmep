'use strict';
// Aba "Revisar": o que revisar hoje, pela regra 3b (pedido do Gabriel, 03/12/2026; prioridade mudada em 19/12/2026).
// São 3 vagas de revisão por dia na 1ª fase. Candidatas:
//   - as vencidas do caderno da 1ª fase (questão do catálogo);
//   - as revisões ANTIGAS: questão do catálogo feita há 30 dias ou mais, sem revisão própria no caderno.
// Desde 19/12/2026 (pedido dele): de TODAS as candidatas, a MAIS ANTIGA primeiro, pela última vez que a
// questão foi feita, sem sorteio. Empate: caderno antes da antiga; depois ano e número.
// (Até 18/12 era o caderno primeiro e as antigas só completavam as vagas.)
// Caderno da 2ª fase e da OBM (fora do catálogo) fica fora das vagas.
// É a mesma regra de ferramentas/proxima.py (rodizio e antigas): se mudar lá, mudar aqui.
const VAGAS = 3;
const MIN_DIAS_ANTIGA = 30;
const RESERVA_PADRAO = [2005, 2007, 2012, 2017, 2018, 2022, 2023, 2024];

// Anos guardados para simulado (nunca entram como revisão antiga).
function anosReservados(cfg) {
  const provas = (cfg && cfg.simulado && Array.isArray(cfg.simulado.provas)) ? cfg.simulado.provas : [];
  const anos = new Set();
  for (const p of provas) {
    const m = /(\d{4})$/.exec(String(p));
    if (m) anos.add(Number(m[1]));
  }
  return anos.size ? anos : new Set(RESERVA_PADRAO);
}

function doCatalogo(ctx, e) {
  return !!(e.questao && ctx.catalogo.questao(e.questao));
}

function nomeAssunto(ctx, id) {
  const a = ctx.catalogo.assunto(id);
  return a ? (a.curto || a.nome) : '';
}

// Última vez que cada questão foi feita (tentativas e caderno): Map questao -> 'AAAA-MM-DD'.
function ultimasVezes(ctx) {
  const ultima = new Map();
  const marcar = (qid, data) => {
    if (!qid || !data) return;
    if (!ultima.has(qid) || data > ultima.get(qid)) ultima.set(qid, data);
  };
  for (const t of ctx.store.get('tentativas')) marcar(t.questao, t.data);
  for (const e of ctx.store.get('erros')) marcar(e.questao, e.data);
  return ultima;
}

// Revisões antigas na ordem da fila: [{ questao, ultima }].
function antigas(ctx) {
  const cat = ctx.catalogo;
  const corte = ctx.somarDias(ctx.hoje(), -MIN_DIAS_ANTIGA);
  const reserva = anosReservados(ctx.store.get('config'));
  const erros = ctx.store.get('erros');
  const comRevisaoPropria = new Set(erros.filter((e) => e.questao && e.status !== 'resolvido').map((e) => e.questao));
  const ultima = ultimasVezes(ctx);
  const out = [];
  for (const [qid, ult] of ultima) {
    const q = cat.questao(qid);
    if (!q || reserva.has(q.ano) || comRevisaoPropria.has(qid) || ult > corte) continue;
    out.push({ questao: qid, ultima: ult, ano: q.ano, n: q.n });
  }
  out.sort((a, b) => a.ultima.localeCompare(b.ultima) || a.ano - b.ano || a.n - b.n);
  return out;
}

function linhaErro(ctx, e) {
  const q = doCatalogo(ctx, e) ? ctx.catalogo.questao(e.questao) : null;
  return {
    tipo: 'caderno',
    erro: e.id,
    questao: q ? q.id : null,
    rotulo: q ? ctx.catalogo.rotuloCompleto(q) : (e.rotulo || 'Questão fora do banco'),
    assunto: nomeAssunto(ctx, e.assunto || (q && q.assunto)),
    venceu: e.proxima,
    etapa: e.etapa || 1,
    motivo: e.motivo || 'erro',
    erradaEm: e.data || null
  };
}

function linhaAntiga(ctx, a) {
  const q = ctx.catalogo.questao(a.questao);
  return {
    tipo: 'antiga',
    erro: null,
    questao: q.id,
    rotulo: ctx.catalogo.rotuloCompleto(q),
    assunto: nomeAssunto(ctx, q.assunto),
    ultima: a.ultima
  };
}

function montar(ctx) {
  const h = ctx.hoje();
  const cat = ctx.catalogo;
  const ativos = ctx.store.get('erros').filter((e) => e.status === 'ativo' && e.proxima);
  const ordem = (a, b) => a.proxima.localeCompare(b.proxima) || (a.criado || 0) - (b.criado || 0);
  const vencidas = ativos.filter((e) => e.proxima <= h).sort(ordem);
  const venc1 = vencidas.filter((e) => doCatalogo(ctx, e));
  const fora = vencidas.filter((e) => !doCatalogo(ctx, e));

  // Revisões da 1ª fase já feitas hoje (do caderno ou antiga refeita) ocupam vaga.
  const feitas = ctx.store.get('tentativas').filter((t) => !t.abandonada && t.data === h
    && (t.tipo === 'revisao' || t.refeita === true) && t.questao && cat.questao(t.questao))
    .map((t) => {
      const q = cat.questao(t.questao);
      return { questao: q.id, rotulo: cat.rotuloCompleto(q), assunto: nomeAssunto(ctx, q.assunto), certo: !!t.certo };
    });
  const feitasHoje = feitas.length;
  const vagasLivres = Math.max(0, VAGAS - feitasHoje);

  // Regra 3b desde 19/12/2026: caderno vencido e antigas numa fila só, a mais antiga (última vez feita) primeiro.
  const ult = ultimasVezes(ctx);
  const fila = antigas(ctx);
  const candidatas = venc1.map((e) => {
    const q = cat.questao(e.questao);
    return { tipo: 'caderno', e, ultima: ult.get(e.questao) || e.data || e.proxima, ano: q.ano, n: q.n };
  }).concat(fila.map((a) => ({ tipo: 'antiga', a, ultima: a.ultima, ano: a.ano, n: a.n })));
  candidatas.sort((x, y) => x.ultima.localeCompare(y.ultima)
    || (x.tipo === y.tipo ? 0 : (x.tipo === 'caderno' ? -1 : 1))
    || (x.tipo === 'caderno' ? ordem(x.e, y.e) : 0)
    || x.ano - y.ano || x.n - y.n);
  const escolhidas = candidatas.slice(0, vagasLivres);
  const errosEscolhidos = new Set(escolhidas.filter((c) => c.tipo === 'caderno').map((c) => c.e.id));

  const proximos = [];
  for (let i = 1; i <= 7; i++) {
    const d = ctx.somarDias(h, i);
    proximos.push({ data: d, n: ativos.filter((e) => e.proxima === d).length });
  }

  return {
    hoje: h,
    vagas: VAGAS,
    feitasHoje,
    feitas,
    doDia: escolhidas.map((c) => (c.tipo === 'caderno' ? linhaErro(ctx, c.e) : linhaAntiga(ctx, c.a))),
    outras: venc1.filter((e) => !errosEscolhidos.has(e.id)).map((e) => linhaErro(ctx, e)),
    fora: fora.map((e) => linhaErro(ctx, e)),
    antigasNaFila: fila.length,
    minDiasAntiga: MIN_DIAS_ANTIGA,
    proximos,
    totalNaFila: ativos.length
  };
}

module.exports = { VAGAS, MIN_DIAS_ANTIGA, antigas, ultimasVezes, montar };
