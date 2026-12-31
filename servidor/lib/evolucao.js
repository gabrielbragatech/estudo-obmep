'use strict';
// Estatísticas para a tela Evolução, a tela Hoje e o resumo da semana.
const agenda = require('./agenda');
const placar = require('./placar');
const { diaSemana } = require('./util');

const PERIODOS = { 7: 7, 30: 30, 90: 90 };

// Origem da questão: app (treino), chat (feita com o Claude ou registrada à mão) ou simulado.
function origem(t) {
  if (t.tipo === 'chat' || t.modo === 'chat') return 'chat';
  if (t.tipo === 'simulado' || t.modo === 'simulado') return 'simulado';
  return 'app';
}

// "Limpa": certa, com certeza e no tempo (só existe para questões do app com confiança marcada).
function limpa(t) { return !!(t.certo && t.confianca === 'certeza' && t.noTempo !== false); }

function valida(t) {
  return !t.abandonada && t.certo !== null && t.certo !== undefined;
}

function diasEstudados(ctx) {
  const s = new Set();
  for (const t of ctx.store.get('tentativas')) if (!t.abandonada && t.data) s.add(t.data);
  for (const sim of ctx.store.get('simulados')) if (sim.status === 'entregue' && sim.data) s.add(sim.data);
  return s;
}

function sequencia(ctx) {
  const dias = diasEstudados(ctx);
  let d = ctx.hoje();
  if (!dias.has(d)) d = ctx.somarDias(d, -1);
  let n = 0;
  while (dias.has(d)) {
    n++;
    d = ctx.somarDias(d, -1);
  }
  return n;
}

function media(v) {
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

function agrupar(ts, chave) {
  const m = new Map();
  for (const t of ts) {
    const k = chave(t);
    if (!k) continue;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(t);
  }
  return m;
}

function estat(ts) {
  const tempo = ts.filter((t) => t.contaTempo && typeof t.segundos === 'number');
  return {
    n: ts.length,
    certos: ts.filter((t) => t.certo).length,
    tempoMedio: tempo.length ? Math.round(media(tempo.map((t) => t.segundos))) : null,
    nTempo: tempo.length,
    foraDoTempo: tempo.filter((t) => !t.noTempo).length
  };
}

// Semana começando na segunda-feira que contém a data.
function inicioSemana(ctx, iso) {
  const d = diaSemana(iso);
  return ctx.somarDias(iso, -((d + 6) % 7));
}

// Últimas 12 semanas: questões, acerto, acerto limpo (questões do app) e tempo médio.
function semanas(ctx, todas) {
  const h = ctx.hoje();
  const atual = inicioSemana(ctx, h);
  const out = [];
  for (let i = 11; i >= 0; i--) {
    const ini = ctx.somarDias(atual, -7 * i);
    const fim = ctx.somarDias(ini, 6);
    const ts = todas.filter((t) => t.data >= ini && t.data <= fim);
    const comConf = ts.filter((t) => t.confianca && origem(t) === 'app');
    const tempo = ts.filter((t) => t.contaTempo && typeof t.segundos === 'number');
    out.push({
      inicio: ini,
      fim,
      n: ts.length,
      certos: ts.filter((t) => t.certo).length,
      nConf: comConf.length,
      limpas: comConf.filter(limpa).length,
      tempoMedio: tempo.length ? Math.round(media(tempo.map((t) => t.segundos))) : null,
      app: ts.filter((t) => origem(t) === 'app').length,
      chat: ts.filter((t) => origem(t) === 'chat').length,
      simulado: ts.filter((t) => origem(t) === 'simulado').length
    });
  }
  return out;
}

// Período da tela Evolução: 7, 30 ou 90 dias, ou tudo.
function desdeDoPeriodo(ctx, periodo) {
  const n = PERIODOS[String(periodo)];
  return n ? ctx.somarDias(ctx.hoje(), -(n - 1)) : null;
}

function calcular(ctx, opcoes) {
  const o = opcoes || {};
  const cat = ctx.catalogo;
  const h = ctx.hoje();
  const desde = o.desde || (o.periodo ? desdeDoPeriodo(ctx, o.periodo) : null);
  const todasSempre = ctx.store.get('tentativas').filter(valida);
  const todas = todasSempre.filter((t) => !desde || t.data >= desde);
  const comQ = todas.filter((t) => t.questao && cat.questao(t.questao));
  const qDe = (t) => cat.questao(t.questao);

  const porAssuntoMap = agrupar(comQ, (t) => qDe(t).assunto);
  const porAssunto = cat.assuntos.map((a) => Object.assign({ id: a.id, nome: a.nome, curto: a.curto }, estat(porAssuntoMap.get(a.id) || [])));

  const porFamiliaMap = agrupar(comQ, (t) => qDe(t).familia);
  const porFamilia = Array.from(cat.familias.values()).map((f) => Object.assign({ id: f.id, nome: f.nome, assunto: f.assunto }, estat(porFamiliaMap.get(f.id) || [])));

  const porFaixaMap = agrupar(comQ.filter((t) => t.tipo !== 'simulado'), (t) => String(qDe(t).faixa));
  const porFaixa = [1, 2, 3].map((f) => Object.assign({ faixa: f }, estat(porFaixaMap.get(String(f)) || [])));

  const revs = todas.filter((t) => t.tipo === 'revisao');
  const plena = (t) => t.certo && t.confianca === 'certeza' && t.noTempo !== false;
  const retencao = {
    n: revs.length,
    ok: revs.filter(plena).length,
    duvida: revs.filter((t) => t.certo && !plena(t)).length,
    erro: revs.filter((t) => !t.certo).length
  };

  const comConf = todas.filter((t) => t.confianca && t.tipo !== 'simulado' && t.tipo !== 'chat');
  const calibracao = ['certeza', 'duvida', 'chute'].map((c) => {
    const ts = comConf.filter((t) => t.confianca === c);
    return { confianca: c, n: ts.length, certos: ts.filter((t) => t.certo).length };
  });
  const errosComCerteza = comConf.filter((t) => t.confianca === 'certeza' && !t.certo).length;
  const acertosNoChute = comConf.filter((t) => t.confianca === 'chute' && t.certo).length;

  const erros = ctx.store.get('erros').filter((e) => !desde || e.data >= desde);
  const tiposErro = agenda.TIPOS_ERRO.map((tp) => ({ tipo: tp, n: erros.filter((e) => (e.tipos || []).includes(tp)).length }));

  const cronometradas = todas.filter((t) => t.contaTempo && typeof t.segundos === 'number');
  const tetoCfg = Number(ctx.store.get('config').treino.teto);
  const tempo = {
    n: cronometradas.length,
    medio: cronometradas.length ? Math.round(media(cronometradas.map((t) => t.segundos))) : null,
    foraDoTempo: cronometradas.filter((t) => !t.noTempo).length,
    teto: Number.isInteger(tetoCfg) && tetoCfg >= 60 ? tetoCfg : 450
  };

  // 2ª fase no placar (regra 21c, 29/12/2026): linhas de dados/segunda.json do mesmo período.
  const s2 = (ctx.store.get('segunda') || []).filter((r) => r && r.data && (!desde || r.data >= desde));
  const placarConf = placar.calcular(todas, cat, s2);

  const porOrigem = ['app', 'chat', 'simulado'].map((k) => Object.assign({ origem: k }, estat(todas.filter((t) => origem(t) === k))));
  const appConf = todas.filter((t) => origem(t) === 'app' && t.confianca);
  const limpo = { n: appConf.length, limpas: appConf.filter(limpa).length };
  const porFaixaTempo = [1, 2, 3].map((f) => {
    const ts = cronometradas.filter((t) => { const q = cat.questao(t.questao); return q && q.faixa === f; });
    return { faixa: f, n: ts.length, medio: ts.length ? Math.round(media(ts.map((t) => t.segundos))) : null };
  });

  // Calendário: últimas 26 semanas (dia → questões feitas).
  const cal = {};
  const inicioCal = ctx.somarDias(h, -7 * 26);
  for (const t of ctx.store.get('tentativas')) {
    if (t.abandonada || !t.data || t.data < inicioCal) continue;
    cal[t.data] = (cal[t.data] || 0) + 1;
  }

  const simulados = ctx.store.get('simulados')
    .filter((s) => s.status === 'entregue')
    .sort((a, b) => (a.fim || 0) - (b.fim || 0))
    .map((s) => {
      const p = cat.prova(s.prova);
      return { id: s.id, data: s.data, prova: s.prova, ano: p ? p.ano : null, acertos: s.acertos, total: s.total, segundos: s.segundos };
    });

  const cfg = ctx.store.get('config');
  const dias = diasEstudados(ctx);
  const diasNoPeriodo = desde ? [...dias].filter((d) => d >= desde).length : dias.size;
  return {
    hoje: h,
    periodo: o.periodo ? String(o.periodo) : (desde ? 'desde' : 'tudo'),
    desde,
    total: { questoes: todas.length, certos: todas.filter((t) => t.certo).length, diasEstudados: diasNoPeriodo, sequencia: sequencia(ctx) },
    limpo,
    placar: placarConf,
    porOrigem,
    semanas: semanas(ctx, todasSempre),
    porFaixaTempo,
    porAssunto,
    porFamilia,
    porFaixa,
    retencao,
    calibracao,
    errosComCerteza,
    acertosNoChute,
    tiposErro,
    tempo,
    calendario: { inicio: inicioCal, dias: cal },
    simulados,
    faixa: { atual: cfg.faixa.atual, modo: cfg.faixa.modo, mudancas: cfg.faixa.mudancas || [] },
    contagem: { data: cfg.dataProva, confirmada: !!cfg.dataProvaConfirmada, dias: cfg.dataProva ? ctx.diasEntre(h, cfg.dataProva) : null },
    caderno: {
      ativos: ctx.store.get('erros').filter((e) => e.status === 'ativo').length,
      analisar: ctx.store.get('erros').filter((e) => e.status === 'analisar').length,
      resolvidos: ctx.store.get('erros').filter((e) => e.status === 'resolvido').length
    }
  };
}

module.exports = { calcular, sequencia, diasEstudados, semanas, inicioSemana, desdeDoPeriodo, origem, limpa };
