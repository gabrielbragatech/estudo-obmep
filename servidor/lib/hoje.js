'use strict';
// Dados da tela Hoje.
const treino = require('./treino');
const simulado = require('./simulado');
const evolucao = require('./evolucao');

function resumoSessao(ctx) {
  const s = ctx.store.get('sessao');
  if (!s) return null;
  const respondidas = s.itens.filter((it) => it.estado === 'respondido').length;
  const validas = s.itens.filter((it) => it.estado !== 'pulado').length;
  const tentativas = ctx.store.get('tentativas');
  const certas = s.itens.filter((it) => {
    if (it.estado !== 'respondido') return false;
    const t = tentativas.find((x) => x.id === it.tentativa);
    return t && t.certo;
  }).length;
  const c = { revisao: 0, irma: 0, nova: 0, livre: 0 };
  for (const it of s.itens) if (it.estado !== 'pulado') c[it.tipo]++;
  return {
    id: s.id,
    modo: s.modo,
    data: s.data,
    total: validas,
    respondidas,
    certas,
    concluida: !!s.concluida,
    composicao: c,
    pendenteRegistro: s.itens.some((it) => it.pendenteRegistro),
    abertaAgora: s.itens.some((it) => it.estado === 'andamento'),
    pausada: s.itens.some((it) => it.estado === 'andamento' && it.pausadoEm)
  };
}

function montar(ctx) {
  simulado.verificarTempo(ctx);
  const h = ctx.hoje();
  const cfg = ctx.store.get('config');
  const erros = ctx.store.get('erros');
  const lacunas = ctx.store.get('lacunas');
  const proximos = [];
  for (let i = 1; i <= 7; i++) {
    const d = ctx.somarDias(h, i);
    const n = erros.filter((e) => e.status === 'ativo' && e.proxima === d).length;
    proximos.push({ data: d, n });
  }
  const pool = treino.poolNovas(ctx, cfg.treino.fontes);
  const porFaixa = { 1: 0, 2: 0, 3: 0 };
  const porAssunto = {};
  for (const q of pool) {
    porFaixa[q.faixa] = (porFaixa[q.faixa] || 0) + 1;
    porAssunto[q.assunto] = (porAssunto[q.assunto] || 0) + 1;
  }
  let previa = null;
  try { previa = treino.previa(ctx, {}); } catch (e) { previa = null; }
  const tentHoje = ctx.store.get('tentativas').filter((t) => t.data === h && !t.abandonada);
  return {
    data: h,
    agora: ctx.agora(),
    contagem: { data: cfg.dataProva, confirmada: !!cfg.dataProvaConfirmada, dias: cfg.dataProva ? ctx.diasEntre(h, cfg.dataProva) : null },
    sequencia: evolucao.sequencia(ctx),
    estudouHoje: tentHoje.length > 0,
    feitasHoje: tentHoje.length,
    certasHoje: tentHoje.filter((t) => t.certo).length,
    sessao: resumoSessao(ctx),
    previa,
    tamanho: cfg.treino.tamanho,
    fontes: cfg.treino.fontes,
    faixa: { atual: cfg.faixa.atual, modo: cfg.faixa.modo },
    revisoesVencidas: treino.revisoesVencidas(ctx).length,
    proximos,
    lacunasRelembrar: lacunas.filter((l) => l.status === 'fechada' && l.revisar && l.revisar <= h),
    lacunasAbertas: lacunas.filter((l) => l.status !== 'fechada').length,
    aAnalisar: erros.filter((e) => e.status === 'analisar').length,
    incompletos: erros.filter((e) => e.incompleto && e.status === 'ativo').length,
    simulado: simulado.situacao(ctx),
    bloqueio: treino.bloqueioTreino(ctx),
    treinoDoDia: treino.treinoDoDia(ctx),
    registrosPendentes: treino.registrosPendentes(ctx).map((e) => ({ id: e.id, rotulo: treino.registroPublico(ctx, e).rotuloExibicao })),
    banco: { novas: pool.length, porFaixa, porAssunto }
  };
}

module.exports = { montar, resumoSessao };
