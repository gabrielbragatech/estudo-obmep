'use strict';
// Treino do dia: monta a sessão (revisões → irmãs → novas), registra respostas e roteia para o caderno.
const { novoId, texto } = require('./util');
const agenda = require('./agenda');
const { LETRAS } = require('./catalogo');

const CONFIANCAS = ['certeza', 'duvida', 'chute'];
const MODOS = ['normal', 'minimo', 'livre', 'revisoes'];

function erro400(msg, codigo) {
  const e = new Error(msg);
  e.status = 400;
  if (codigo) e.codigo = codigo;
  return e;
}

// O treino do dia conta como feito quando pelo menos 2 questões do treino normal ou do dia mínimo foram respondidas hoje.
function treinoDoDia(ctx) {
  const h = ctx.hoje();
  const ts = ctx.store.get('tentativas').filter((t) => t.data === h && !t.abandonada && (t.modo === 'normal' || t.modo === 'minimo'));
  return { feito: ts.length >= 2, feitas: ts.length, certas: ts.filter((t) => t.certo).length };
}

// Erros ainda sem "onde quebrou". Não travam nada: aparecem como pendência no Hoje e no Caderno.
function registrosPendentes(ctx) {
  return ctx.store.get('erros').filter((e) => e.status === 'ativo' && e.incompleto && (e.motivo === 'erro' || e.motivo === 'branco'));
}

// Por que não dá para começar um treino agora (ou null se pode). Só o simulado em andamento trava.
function bloqueioTreino(ctx) {
  const sim = ctx.store.get('simulados').find((x) => x.status === 'andamento');
  if (sim) return { codigo: 'simulado-ativo', msg: 'Tem um simulado em andamento. Termine e entregue a prova antes de treinar.' };
  return null;
}

// Teto de tempo por questão: o de Configurações (se definido) ou o da fonte (7:30 na OBMEP).
function tetoDe(ctx, q) {
  const t = Number(ctx.store.get('config').treino.teto);
  return Number.isInteger(t) && t >= 60 ? t : ctx.catalogo.teto(q);
}

// Tempo gasto numa questão, sem contar as pausas.
function segundosGastos(it, agora) {
  if (!it.inicio) return null;
  const pausaAberta = it.pausadoEm ? agora - it.pausadoEm : 0;
  return Math.max(0, Math.round((agora - it.inicio - (it.pausaMs || 0) - pausaAberta) / 1000));
}

// Questões do catálogo que já apareceram em qualquer modo (nunca voltam como novas).
function vistas(ctx) {
  const s = new Set();
  for (const t of ctx.store.get('tentativas')) if (t.questao) s.add(t.questao);
  for (const e of ctx.store.get('erros')) if (e.questao) s.add(e.questao);
  const ses = ctx.store.get('sessao');
  if (ses && !ses.concluida) {
    for (const it of ses.itens) if (it.questao && it.estado !== 'novo' && it.estado !== 'pulado') s.add(it.questao);
  }
  for (const sim of ctx.store.get('simulados')) {
    const p = ctx.catalogo.prova(sim.prova);
    if (p) for (const q of p.questoes) s.add(q.id);
  }
  return s;
}

function fontesValidas(ctx, fontes) {
  const ids = (Array.isArray(fontes) ? fontes : []).filter((f) => ctx.catalogo.fonte(f));
  return ids.length ? ids : ctx.catalogo.fontes.map((f) => f.id);
}

function poolNovas(ctx, fontes, excluir) {
  const reservadas = ctx.catalogo.reservadas(ctx.store.get('config'));
  const vis = vistas(ctx);
  const fs = new Set(fontesValidas(ctx, fontes));
  const out = [];
  for (const q of ctx.catalogo.questoes.values()) {
    if (!fs.has(q.fonte) || reservadas.has(q.prova) || vis.has(q.id)) continue;
    if (excluir && excluir.has(q.id)) continue;
    if (!q.gabarito || !q.recorte) continue;
    const p = ctx.catalogo.prova(q.prova);
    if (!p || !p.disponivel) continue;
    out.push(q);
  }
  return out;
}

// Peso maior para os assuntos mais fracos (acerto suavizado nos últimos 60 dias), com piso para cobrir todos.
function pesosAssunto(ctx) {
  const lim = ctx.somarDias(ctx.hoje(), -60);
  const cont = {};
  for (const a of ctx.catalogo.assuntos) cont[a.id] = { n: 0, c: 0 };
  for (const t of ctx.store.get('tentativas')) {
    if (!t.questao || t.certo === null || t.certo === undefined || t.abandonada || t.data < lim) continue;
    const q = ctx.catalogo.questao(t.questao);
    if (!q || !cont[q.assunto]) continue;
    cont[q.assunto].n++;
    if (t.certo) cont[q.assunto].c++;
  }
  const w = {};
  for (const [a, v] of Object.entries(cont)) {
    const acc = (v.c + 1) / (v.n + 2);
    w[a] = 0.25 + (1 - acc);
  }
  return w;
}

function sortear(ctx, pesos) {
  const itens = Object.entries(pesos).filter(([, w]) => w > 0);
  const total = itens.reduce((s, [, w]) => s + w, 0);
  let r = ctx.rng() * total;
  for (const [k, w] of itens) {
    r -= w;
    if (r <= 0) return k;
  }
  return itens.length ? itens[itens.length - 1][0] : null;
}

function aleatorio(ctx, lista) {
  return lista[Math.floor(ctx.rng() * lista.length)];
}

function faixaAtual(cfg) {
  const f = Number(cfg.faixa && cfg.faixa.atual) || 1;
  return Math.min(3, Math.max(1, f));
}

function escolherNovas(ctx, k, opts) {
  const escolhidas = [];
  const usados = Object.assign({}, opts.assuntosUsados || {});
  const excluir = new Set(opts.excluir || []);
  const pesos = pesosAssunto(ctx);
  const pool = poolNovas(ctx, opts.fontes, excluir).filter((q) => !opts.assuntos || opts.assuntos.includes(q.assunto));
  for (let i = 0; i < k; i++) {
    const cands = pool.filter((q) => !excluir.has(q.id));
    if (!cands.length) break;
    let doFaixa = [];
    if (opts.faixas && opts.faixas.length) {
      doFaixa = cands.filter((q) => opts.faixas.includes(q.faixa));
    } else {
      const alvo = opts.faixa || 1;
      const ordem = [alvo, alvo - 1, alvo + 1, alvo - 2, alvo + 2].filter((f) => f >= 1 && f <= 3);
      for (const f of ordem) {
        doFaixa = cands.filter((q) => q.faixa === f);
        if (doFaixa.length) break;
      }
    }
    if (!doFaixa.length) break;
    const porAssunto = {};
    for (const q of doFaixa) (porAssunto[q.assunto] = porAssunto[q.assunto] || []).push(q);
    const w = {};
    for (const a of Object.keys(porAssunto)) w[a] = (pesos[a] || 0.5) * Math.pow(0.3, usados[a] || 0);
    const a = sortear(ctx, w);
    const q = aleatorio(ctx, porAssunto[a]);
    escolhidas.push(q);
    excluir.add(q.id);
    usados[a] = (usados[a] || 0) + 1;
  }
  return escolhidas;
}

function familiaDoErro(ctx, e) {
  if (e.familia) return e.familia;
  const q = e.questao ? ctx.catalogo.questao(e.questao) : null;
  return q ? q.familia : null;
}

// Irmã: questão nova da mesma família (principal ou secundária), na faixa mais próxima da original.
function escolherIrma(ctx, e, excluir, fontes) {
  const fam = familiaDoErro(ctx, e);
  if (!fam) return null;
  const orig = e.questao ? ctx.catalogo.questao(e.questao) : null;
  const faixaOrig = orig ? orig.faixa : 2;
  const cands = poolNovas(ctx, fontes, excluir).filter((q) => q.familia === fam || q.familia2 === fam);
  if (!cands.length) return null;
  const nota = (q) => (q.familia === fam ? 0 : 10) + Math.abs(q.faixa - faixaOrig) * 2 + ctx.rng();
  cands.sort((a, b) => nota(a) - nota(b));
  return cands[0];
}

function assuntoItem(ctx, it) {
  if (it.questao) {
    const q = ctx.catalogo.questao(it.questao);
    if (q) return q.assunto;
  }
  if (it.erro) {
    const e = ctx.store.get('erros').find((x) => x.id === it.erro);
    if (e) return e.assunto || familiaAssunto(ctx, familiaDoErro(ctx, e));
  }
  return null;
}

function familiaAssunto(ctx, fam) {
  const f = ctx.catalogo.familia(fam);
  return f ? f.assunto : null;
}

// Ordem intercalada: evita dois do mesmo assunto seguidos; a irmã vem depois da sua revisão.
function intercalar(ctx, revisoes, novas, irmas) {
  const pref = [];
  const n = Math.max(revisoes.length, novas.length, irmas.length);
  for (let i = 0; i < n; i++) {
    if (revisoes[i]) pref.push(revisoes[i]);
    if (novas[i]) pref.push(novas[i]);
    if (irmas[i]) pref.push(irmas[i]);
  }
  const out = [];
  const resto = pref.slice();
  const pode = (it) => it.tipo !== 'irma' || !revisoes.some((r) => r.erro === it.erro) || out.some((o) => o.tipo === 'revisao' && o.erro === it.erro);
  while (resto.length) {
    const ant = out.length ? assuntoItem(ctx, out[out.length - 1]) : null;
    let i = resto.findIndex((it) => pode(it) && (ant === null || assuntoItem(ctx, it) !== ant));
    if (i < 0) i = resto.findIndex(pode);
    if (i < 0) i = 0;
    out.push(resto.splice(i, 1)[0]);
  }
  return out;
}

function revisoesVencidas(ctx) {
  const h = ctx.hoje();
  return ctx.store.get('erros')
    .filter((e) => e.status === 'ativo' && e.proxima && e.proxima <= h)
    .sort((a, b) => a.proxima.localeCompare(b.proxima) || (a.criado || 0) - (b.criado || 0));
}

// Monta a lista de itens de uma sessão (sem gravar).
function planejar(ctx, pedido) {
  const cfg = ctx.store.get('config');
  const modo = MODOS.includes(pedido.modo) ? pedido.modo : 'normal';
  const fontes = fontesValidas(ctx, pedido.fontes || cfg.treino.fontes);
  let revs = [];
  let irmas = [];
  let novas = [];
  if (modo === 'revisoes') {
    const T = Math.max(1, Math.min(12, Number(pedido.tamanho) || cfg.treino.tamanho || 5));
    revs = revisoesVencidas(ctx).slice(0, T).map((e) => ({ tipo: 'revisao', erro: e.id, questao: e.questao || null }));
  } else if (modo === 'normal') {
    const T = Math.max(1, Math.min(20, Number(pedido.tamanho) || cfg.treino.tamanho || 5));
    const venc = revisoesVencidas(ctx);
    const maxRev = Math.floor(T / 2);
    revs = venc.slice(0, maxRev).map((e) => ({ tipo: 'revisao', erro: e.id, questao: e.questao || null }));
    const excluir = new Set();
    for (const r of revs) {
      if (revs.length + irmas.length >= T) break;
      const e = ctx.store.get('erros').find((x) => x.id === r.erro);
      const q = escolherIrma(ctx, e, excluir, fontes);
      if (q) {
        excluir.add(q.id);
        irmas.push({ tipo: 'irma', erro: e.id, questao: q.id });
      }
    }
    const usados = {};
    for (const it of revs.concat(irmas)) {
      const a = assuntoItem(ctx, it);
      if (a) usados[a] = (usados[a] || 0) + 1;
    }
    const faltam = T - revs.length - irmas.length;
    novas = escolherNovas(ctx, faltam, { faixa: faixaAtual(cfg), excluir, fontes, assuntosUsados: usados })
      .map((q) => ({ tipo: 'nova', questao: q.id }));
  } else if (modo === 'minimo') {
    novas = escolherNovas(ctx, 2, { faixa: 1, faixas: [1], fontes }).map((q) => ({ tipo: 'nova', questao: q.id }));
    if (novas.length < 2) {
      const mais = escolherNovas(ctx, 2 - novas.length, { faixa: 1, fontes, excluir: new Set(novas.map((x) => x.questao)) });
      novas = novas.concat(mais.map((q) => ({ tipo: 'nova', questao: q.id })));
    }
  } else {
    const f = pedido.filtros || {};
    const qtd = Math.max(1, Math.min(20, Number(f.quantidade) || 3));
    const assuntos = Array.isArray(f.assuntos) && f.assuntos.length ? f.assuntos : null;
    const faixas = Array.isArray(f.faixas) && f.faixas.length ? f.faixas.map(Number).filter((x) => x >= 1 && x <= 3) : null;
    novas = escolherNovas(ctx, qtd, { faixa: faixaAtual(cfg), faixas: faixas || [1, 2, 3], fontes, assuntos })
      .map((q) => ({ tipo: 'livre', questao: q.id }));
  }
  const itens = modo === 'normal' || modo === 'revisoes' ? intercalar(ctx, revs, novas, irmas) : intercalar(ctx, [], novas, []);
  return { modo, fontes, itens };
}

function previa(ctx, pedido) {
  const p = planejar(ctx, Object.assign({ modo: 'normal' }, pedido || {}));
  const c = { revisao: 0, irma: 0, nova: 0, livre: 0 };
  for (const it of p.itens) c[it.tipo]++;
  const vencidas = revisoesVencidas(ctx).length;
  return { total: p.itens.length, revisoes: c.revisao, irmas: c.irma, novas: c.nova + c.livre, vencidas, atrasadas: Math.max(0, vencidas - c.revisao) };
}

function tentativaAbandonada(ctx, sessao, it) {
  return {
    id: novoId('t'),
    sessao: sessao.id,
    modo: sessao.modo,
    tipo: it.tipo,
    questao: it.questao || null,
    erro: it.erro || null,
    data: ctx.hoje(),
    inicio: it.inicio || null,
    fim: ctx.agora(),
    segundos: segundosGastos(it, ctx.agora()),
    resposta: null,
    gabarito: null,
    certo: null,
    confianca: null,
    noTempo: null,
    contaTempo: false,
    abandonada: true
  };
}

function criarSessao(ctx, pedido) {
  const bloq = bloqueioTreino(ctx);
  if (bloq) throw erro400(bloq.msg, bloq.codigo);
  const plano = planejar(ctx, pedido || {});
  if (!plano.itens.length) {
    if (plano.modo === 'revisoes') throw erro400('Nenhuma revisão na fila agora.', 'sem-revisoes');
    throw erro400(plano.modo === 'livre'
      ? 'Não há questões novas com esses filtros. Tente outros assuntos, faixas ou fontes.'
      : 'Não há questões disponíveis agora. Veja as fontes selecionadas em Configurações.', 'sem-questoes');
  }
  return ctx.store.transacao(['sessao', 'tentativas'], (d) => {
    const velha = d.sessao;
    if (velha && !velha.concluida) {
      for (const it of velha.itens) if (it.estado === 'andamento') d.tentativas.push(tentativaAbandonada(ctx, velha, it));
    }
    d.sessao = {
      id: novoId('s'),
      modo: plano.modo,
      fontes: plano.fontes,
      data: ctx.hoje(),
      criada: ctx.agora(),
      atual: 0,
      concluida: false,
      itens: plano.itens.map((it, idx) => Object.assign({ idx, estado: 'novo' }, it))
    };
    return d.sessao;
  });
}

function sessaoAtiva(ctx) {
  const s = ctx.store.get('sessao');
  if (!s) throw erro400('Nenhum treino em andamento.');
  return s;
}

function pegarItem(s, idx) {
  const it = s.itens[Number(idx)];
  if (!it) throw erro400('Item de treino inexistente.');
  return it;
}

function iniciarItem(ctx, idx) {
  const s = sessaoAtiva(ctx);
  pegarItem(s, idx);
  if (ctx.store.get('simulados').some((x) => x.status === 'andamento')) {
    throw erro400('Tem um simulado em andamento. Termine e entregue a prova antes de continuar o treino.', 'simulado-ativo');
  }
  return ctx.store.transacao(['sessao'], (d) => {
    const it = d.sessao.itens[Number(idx)];
    if (it.estado === 'novo') {
      it.estado = 'andamento';
      it.inicio = ctx.agora();
      it.pausaMs = 0;
    }
    d.sessao.atual = it.idx;
    return it;
  });
}

// Pausa de verdade: o cronômetro congela e a questão fica escondida até retomar.
function pausarItem(ctx, idx) {
  const s = sessaoAtiva(ctx);
  const it0 = pegarItem(s, idx);
  if (it0.estado !== 'andamento' || it0.pausadoEm) return it0;
  return ctx.store.transacao(['sessao'], (d) => {
    const it = d.sessao.itens[Number(idx)];
    it.pausadoEm = ctx.agora();
    it.pausas = (it.pausas || 0) + 1;
    return it;
  });
}

function retomarItem(ctx, idx) {
  const s = sessaoAtiva(ctx);
  const it0 = pegarItem(s, idx);
  if (it0.estado !== 'andamento' || !it0.pausadoEm) return it0;
  if (ctx.store.get('simulados').some((x) => x.status === 'andamento')) {
    throw erro400('Tem um simulado em andamento. Termine e entregue a prova antes de continuar o treino.', 'simulado-ativo');
  }
  return ctx.store.transacao(['sessao'], (d) => {
    const it = d.sessao.itens[Number(idx)];
    it.pausaMs = (it.pausaMs || 0) + Math.max(0, ctx.agora() - it.pausadoEm);
    delete it.pausadoEm;
    d.sessao.atual = it.idx;
    return it;
  });
}

// "Registrar depois": o erro fica no Caderno sem "onde quebrou" e o treino segue.
function adiarRegistro(ctx, idx) {
  const s = sessaoAtiva(ctx);
  const it0 = pegarItem(s, idx);
  if (!it0.pendenteRegistro) return s;
  return ctx.store.transacao(['sessao'], (d) => {
    const it = d.sessao.itens[Number(idx)];
    it.pendenteRegistro = false;
    it.registroAdiado = true;
    avancarInterno(d.sessao);
    return d.sessao;
  });
}

function pularItem(ctx, idx) {
  const s = sessaoAtiva(ctx);
  const it0 = pegarItem(s, idx);
  if (it0.estado !== 'novo') throw erro400('Só dá para pular antes de começar a questão.');
  return ctx.store.transacao(['sessao'], (d) => {
    const it = d.sessao.itens[Number(idx)];
    it.estado = 'pulado';
    avancarInterno(d.sessao);
    return it;
  });
}

function avancarInterno(s) {
  const prox = s.itens.find((x) => x.estado === 'novo' || x.estado === 'andamento' || (x.estado === 'respondido' && x.pendenteRegistro));
  if (prox) s.atual = prox.idx;
  else {
    s.concluida = true;
    s.concluidaEm = Date.now();
  }
}

// Regras da faixa automática (editáveis): janela de questões novas, limite para subir e para descer.
function regrasFaixa(cfg) {
  const f = cfg.faixa || {};
  const janela = Number.isInteger(f.janela) && f.janela >= 5 ? f.janela : 20;
  const sobe = Number.isFinite(f.sobe) ? f.sobe : 80;
  const desce = Number.isFinite(f.desce) && f.desce < sobe ? f.desce : Math.min(70, sobe - 5);
  return { janela, sobe, desce };
}

function atualizarFaixa(ctx, d) {
  const cfg = d.config;
  if (!cfg.faixa || cfg.faixa.modo !== 'auto') return null;
  const atual = faixaAtual(cfg);
  const regra = regrasFaixa(cfg);
  const mud = cfg.faixa.mudancas || [];
  const desde = mud.length ? mud[mud.length - 1].ts || 0 : 0;
  const ts = d.tentativas.filter((t) => {
    if (t.tipo !== 'nova' || t.modo === 'livre' || t.abandonada || t.certo === null || t.certo === undefined) return false;
    if ((t.fim || 0) <= desde) return false;
    const q = ctx.catalogo.questao(t.questao);
    return q && q.faixa === atual;
  });
  if (ts.length < regra.janela) return null;
  const ult = ts.slice(-regra.janela);
  const acc = ult.filter((t) => t.certo).length / ult.length;
  let para = atual;
  if (acc * 100 > regra.sobe && atual < 3) para = atual + 1;
  else if (acc * 100 < regra.desce && atual > 1) para = atual - 1;
  if (para === atual) return null;
  cfg.faixa.atual = para;
  cfg.faixa.mudancas = mud.concat([{ data: ctx.hoje(), ts: ctx.agora(), de: atual, para, acerto: Math.round(acc * 100) }]);
  return { de: atual, para, acerto: Math.round(acc * 100) };
}

// pedido: { resposta: 'A'..'E', confianca } para questões do catálogo;
// { autoavaliacao: 'ok' | 'duvida' | 'erro' } para revisões de questões externas (resolvidas no papel).
function responderItem(ctx, idx, pedido) {
  const s = sessaoAtiva(ctx);
  const it0 = pegarItem(s, idx);
  if (it0.estado !== 'andamento') throw erro400(it0.estado === 'respondido' ? 'Essa questão já foi respondida.' : 'Clique em Começar antes de responder.');
  const q = it0.questao ? ctx.catalogo.questao(it0.questao) : null;
  let resposta = null;
  let confianca = pedido.confianca;
  let auto = null;
  if (q) {
    resposta = String(pedido.resposta || '').toUpperCase();
    if (!LETRAS.includes(resposta)) throw erro400('Escolha uma alternativa de A a E.');
    if (!CONFIANCAS.includes(confianca)) throw erro400('Escolha a confiança: certeza, dúvida ou chute.');
  } else {
    auto = pedido.autoavaliacao;
    if (!['ok', 'duvida', 'erro'].includes(auto)) throw erro400('Diga como foi: acertei com certeza, acertei com dúvida ou errei.');
    confianca = auto === 'duvida' ? 'duvida' : 'certeza';
  }
  const nomes = ['sessao', 'tentativas', 'erros', 'config', 'lacunas'];
  const teto = q ? tetoDe(ctx, q) : null;
  return ctx.store.transacao(nomes, (d) => {
    const it = d.sessao.itens[Number(idx)];
    const agora = ctx.agora();
    const dia = ctx.hoje();
    const livre = d.sessao.modo === 'livre';
    const iv = agenda.intervalos(d.config);
    if (it.pausadoEm) {
      it.pausaMs = (it.pausaMs || 0) + Math.max(0, agora - it.pausadoEm);
      delete it.pausadoEm;
    }
    const seg = it.inicio ? segundosGastos(it, agora) : 0;
    let certo;
    let noTempo;
    if (q) {
      certo = resposta === q.gabarito;
      noTempo = livre ? true : seg <= teto;
    } else {
      certo = auto !== 'erro';
      noTempo = true;
    }
    const pleno = certo && confianca === 'certeza' && noTempo;
    const tent = {
      id: novoId('t'),
      sessao: d.sessao.id,
      modo: d.sessao.modo,
      tipo: it.tipo,
      questao: q ? q.id : null,
      erro: it.erro || null,
      data: dia,
      inicio: it.inicio,
      fim: agora,
      segundos: seg,
      resposta,
      gabarito: q ? q.gabarito : null,
      certo,
      confianca,
      noTempo,
      contaTempo: !livre && !!q
    };
    d.tentativas.push(tent);
    let rot;
    let alvo = null;
    const erroRef = it.erro ? d.erros.find((x) => x.id === it.erro) : null;
    if (it.tipo === 'revisao') {
      if (!erroRef) throw erro400('O erro desta revisão não existe mais no caderno.');
      const resultado = pleno ? 'ok' : (certo ? 'duvida' : 'erro');
      agenda.aplicarRevisao(erroRef, resultado, dia, tent.id, iv);
      rot = { tipo: 'revisao', resultado, etapa: erroRef.etapa, status: erroRef.status, proxima: erroRef.proxima };
      alvo = erroRef.id;
    } else if (pleno) {
      rot = { tipo: 'feita' };
    } else {
      const motivo = !certo ? 'erro' : (confianca !== 'certeza' ? confianca : 'tempo');
      const tipos = noTempo ? [] : ['Tempo'];
      const e = agenda.novoErro({
        questao: q.id,
        assunto: q.assunto,
        familia: q.familia,
        motivo,
        tipos,
        data: dia,
        incompleto: !certo,
        origemId: tent.id,
        intervalos: iv
      });
      d.erros.push(e);
      alvo = e.id;
      rot = { tipo: certo ? 'revisar' : 'registrar', motivo, proxima: e.proxima };
    }
    if (it.tipo === 'irma' && erroRef) {
      erroRef.irmas = erroRef.irmas || [];
      erroRef.irmas.push({ questao: q.id, data: dia, certo, tentativa: tent.id });
    }
    it.estado = 'respondido';
    it.fim = agora;
    it.tentativa = tent.id;
    it.roteamento = rot;
    it.erroAlvo = alvo;
    it.pendenteRegistro = rot.tipo === 'registrar';
    let faixa = null;
    if (it.tipo === 'nova' && !livre) faixa = atualizarFaixa(ctx, d);
    if (faixa) it.mudancaFaixa = faixa;
    if (!it.pendenteRegistro) avancarInterno(d.sessao);
    return it;
  });
}

// Preenche ou corrige um registro do caderno (tipo, onde quebrou, reflexo...).
// dados: tipos, tipoOutro, quebrou, reflexo, nota, rotulo, link, proxima, motivo, familia, assunto, etapa,
// acao ('resolver' tira da agenda; 'reabrir' devolve à agenda na etapa 1).
function registrar(ctx, erroId, dados, opts) {
  const e0 = ctx.store.get('erros').find((x) => x.id === erroId);
  if (!e0) throw erro400('Registro não encontrado no caderno.');
  const { dataValida } = require('./util');
  const iv = agenda.intervalos(ctx.store.get('config'));
  const motivo = dados.motivo !== undefined ? String(dados.motivo) : e0.motivo;
  if (!agenda.MOTIVOS.includes(motivo)) throw erro400('Motivo inválido.');
  const ehErro = motivo === 'erro' || motivo === 'branco';
  const exigir = (opts && opts.exigir) || e0.incompleto || e0.status === 'analisar';
  const tipos = dados.tipos !== undefined ? agenda.limparTipos(dados.tipos) : (e0.tipos || []);
  const quebrou = dados.quebrou !== undefined ? texto(dados.quebrou, 4000) : e0.quebrou;
  if (exigir && ehErro && (dados.quebrou !== undefined || dados.tipos !== undefined)) {
    if (!tipos.length) throw erro400('Marque pelo menos um tipo de erro.');
    if (!quebrou) throw erro400('Escreva onde quebrou — é o campo mais importante do registro.');
    if (quebrou.length < 8) throw erro400('Escreva onde quebrou com pelo menos uma frase: o passo exato em que o raciocínio saiu do trilho.');
  }
  if (!exigir && ehErro && e0.quebrou && dados.quebrou !== undefined && !quebrou) {
    throw erro400('"Onde quebrou" não pode ficar vazio num erro registrado.');
  }
  if (dados.proxima !== undefined && e0.status === 'ativo' && !dados.acao) {
    if (!dataValida(dados.proxima)) throw erro400('Data de revisão inválida.');
    if (dados.proxima < ctx.hoje()) throw erro400('A próxima revisão não pode ficar no passado.');
    if (dados.proxima > ctx.somarDias(ctx.hoje(), 120)) throw erro400('A próxima revisão pode ser marcada para no máximo 120 dias à frente.');
  }
  let familia;
  if (dados.familia !== undefined) {
    familia = dados.familia ? String(dados.familia) : null;
    if (familia && !ctx.catalogo.familia(familia)) throw erro400('Família desconhecida.');
  }
  if (dados.assunto !== undefined && dados.assunto && !ctx.catalogo.assunto(String(dados.assunto))) throw erro400('Assunto desconhecido.');
  if (dados.etapa !== undefined && ![1, 2].includes(Number(dados.etapa))) throw erro400('A etapa da revisão é 1 ou 2.');
  if (dados.acao !== undefined && !['resolver', 'reabrir'].includes(dados.acao)) throw erro400('Ação inválida.');
  if (dados.acao === 'resolver' && e0.status === 'resolvido') throw erro400('Este registro já está resolvido.');
  if (dados.acao === 'reabrir' && e0.status !== 'resolvido') throw erro400('Só dá para reabrir um registro resolvido.');
  return ctx.store.transacao(['erros', 'lacunas', 'sessao'], (d) => {
    const e = d.erros.find((x) => x.id === erroId);
    const dia = ctx.hoje();
    e.motivo = motivo;
    e.tipos = tipos;
    e.tipoOutro = tipos.includes('Outro') ? texto(dados.tipoOutro !== undefined ? dados.tipoOutro : e.tipoOutro, 80) : '';
    e.quebrou = quebrou;
    if (dados.reflexo !== undefined) e.reflexo = texto(dados.reflexo, 2000);
    if (dados.nota !== undefined) e.nota = texto(dados.nota, 2000);
    if (dados.rotulo !== undefined && !e.questao) e.rotulo = texto(dados.rotulo, 200) || e.rotulo;
    if (dados.link !== undefined && !e.questao) e.link = texto(dados.link, 500);
    if (familia !== undefined) {
      e.familia = familia;
      if (familia) e.assunto = ctx.catalogo.familia(familia).assunto;
    }
    if (dados.assunto !== undefined && !familia) e.assunto = dados.assunto ? String(dados.assunto) : e.assunto;
    if (dados.etapa !== undefined && e.status === 'ativo') e.etapa = Number(dados.etapa);
    if (dados.proxima !== undefined && e.status === 'ativo' && !dados.acao) e.proxima = dados.proxima;
    if (dados.acao === 'resolver') {
      e.historico = (e.historico || []).concat([{ data: dia, resultado: 'manual', etapa: e.etapa || 1, tentativa: null }]);
      e.status = 'resolvido';
      e.resolvidoEm = dia;
      e.proxima = null;
      e.incompleto = false;
    } else if (dados.acao === 'reabrir') {
      e.status = 'ativo';
      e.etapa = 1;
      e.proxima = ctx.somarDias(dia, iv[1]);
      delete e.resolvidoEm;
      e.reaberto = dia;
    }
    const exigiuAntes = e.incompleto || e.status === 'analisar';
    if (e.quebrou || !ehErro) e.incompleto = false;
    else if (e.status === 'ativo' && dados.motivo !== undefined && dados.motivo !== e0.motivo) e.incompleto = true;
    if (e.status === 'analisar' && exigiuAntes && (e.quebrou || !ehErro)) agenda.ativarAnalise(e, dia, iv);
    e.atualizado = Date.now();
    let lacuna = null;
    if (e.tipos.includes('Conceito') && !d.lacunas.some((l) => l.origem === e.id)) {
      const fam = ctx.catalogo.familia(e.familia);
      lacuna = {
        id: novoId('l'),
        tema: texto(dados.lacuna, 200) || (fam ? fam.nome : (e.rotulo || 'Lacuna de teoria')),
        origem: e.id,
        criada: ctx.hoje(),
        status: 'aberta',
        resumo: '',
        fechadaEm: null,
        revisar: null,
        revisoes: []
      };
      d.lacunas.push(lacuna);
    }
    if (d.sessao && !d.sessao.concluida) {
      for (const it of d.sessao.itens) {
        if (it.erroAlvo === e.id && it.pendenteRegistro && !e.incompleto) {
          it.pendenteRegistro = false;
          avancarInterno(d.sessao);
        }
      }
    }
    return { erro: e, lacuna };
  });
}

function avancar(ctx) {
  const s = sessaoAtiva(ctx);
  if (s.concluida) return s;
  return ctx.store.transacao(['sessao'], (d) => {
    avancarInterno(d.sessao);
    return d.sessao;
  });
}

function encerrar(ctx) {
  const s = ctx.store.get('sessao');
  if (!s) return null;
  return ctx.store.transacao(['sessao', 'tentativas'], (d) => {
    for (const it of d.sessao.itens) {
      if (it.estado === 'andamento') {
        d.tentativas.push(tentativaAbandonada(ctx, d.sessao, it));
        it.estado = 'abandonado';
      }
      // Erro sem registro não segura o encerramento: fica pendente no Caderno.
      if (it.pendenteRegistro) {
        it.pendenteRegistro = false;
        it.registroAdiado = true;
      }
    }
    d.sessao.concluida = true;
    d.sessao.concluidaEm = ctx.agora();
    d.sessao.encerradaAntes = d.sessao.itens.some((it) => it.estado === 'novo');
    return d.sessao;
  });
}

// Visão do item para a tela (sem gabarito antes da resposta).
function itemPublico(ctx, s, it) {
  const q = it.questao ? ctx.catalogo.questao(it.questao) : null;
  const erros = ctx.store.get('erros');
  const eRef = it.erro ? erros.find((x) => x.id === it.erro) : null;
  const respondido = it.estado === 'respondido';
  const out = {
    idx: it.idx,
    tipo: it.tipo,
    estado: it.estado,
    inicio: it.inicio || null,
    fim: it.fim || null,
    pausadoEm: it.pausadoEm || null,
    pausaMs: it.pausaMs || 0,
    questao: q ? (respondido ? ctx.catalogo.revelada(q) : ctx.catalogo.publica(q)) : null,
    externa: !q && eRef ? { rotulo: eRef.rotulo, link: eRef.link || '' } : null,
    semTempo: s.modo === 'livre' || !q,
    pendenteRegistro: !!it.pendenteRegistro,
    registroAdiado: !!it.registroAdiado
  };
  if (out.questao) out.questao.teto = tetoDe(ctx, q);
  if (it.tipo === 'revisao' && eRef) {
    out.revisao = { etapa: respondido ? (eRef.historico.length ? eRef.historico[eRef.historico.length - 1].etapa : eRef.etapa) : eRef.etapa, desde: eRef.data };
  }
  if (respondido) {
    const t = ctx.store.get('tentativas').find((x) => x.id === it.tentativa);
    out.resultado = t ? { tentativa: t.id, resposta: t.resposta, gabarito: t.gabarito, certo: t.certo, segundos: t.segundos, noTempo: t.noTempo, confianca: t.confianca, corrigida: t.corrigida || null } : null;
    out.roteamento = it.roteamento || null;
    out.mudancaFaixa = it.mudancaFaixa || null;
    const alvo = it.erroAlvo ? erros.find((x) => x.id === it.erroAlvo) : null;
    out.registro = alvo ? registroPublico(ctx, alvo) : null;
    if (eRef && it.tipo === 'revisao') out.registroAnterior = registroPublico(ctx, eRef);
    if (eRef && it.tipo === 'irma') out.irmaDe = eRef.questao ? ctx.catalogo.rotuloCompleto(ctx.catalogo.questao(eRef.questao)) : eRef.rotulo;
    out.favorita = q ? ctx.store.get('favoritas').some((f) => f.questao === q.id) : false;
  }
  return out;
}

function registroPublico(ctx, e) {
  const q = e.questao ? ctx.catalogo.questao(e.questao) : null;
  const fam = ctx.catalogo.familia(e.familia || (q && q.familia));
  const assuntoId = e.assunto || (q && q.assunto) || (fam && fam.assunto) || null;
  const ass = ctx.catalogo.assunto(assuntoId);
  // A marcação que originou o registro (para "marquei a letra errada").
  const ts = ctx.store.get('tentativas');
  let t = e.origemId ? ts.find((x) => x.id === e.origemId) : null;
  if (!t && e.simulado && e.questao) t = ts.find((x) => x.tipo === 'simulado' && x.sessao === e.simulado && x.questao === e.questao) || null;
  return Object.assign({}, e, {
    marcacao: t && t.resposta ? { tentativa: t.id, resposta: t.resposta, gabarito: t.gabarito, data: t.data, corrigida: t.corrigida || null } : null,
    rotuloExibicao: q ? ctx.catalogo.rotuloCompleto(q) : (e.rotulo || 'Questão externa'),
    assuntoId,
    assuntoNome: ass ? ass.nome : (e.assunto || ''),
    familiaId: fam ? fam.id : null,
    familiaNome: fam ? fam.nome : '',
    familiaDica: fam ? fam.dica : '',
    externa: !q,
    questaoPublica: q ? ctx.catalogo.revelada(q) : null
  });
}

function sessaoPublica(ctx) {
  const s = ctx.store.get('sessao');
  if (!s) return null;
  return {
    id: s.id,
    modo: s.modo,
    data: s.data,
    atual: s.atual,
    concluida: !!s.concluida,
    encerradaAntes: !!s.encerradaAntes,
    itens: s.itens.map((it) => itemPublico(ctx, s, it))
  };
}

module.exports = {
  CONFIANCAS,
  bloqueioTreino,
  registrosPendentes,
  tetoDe,
  segundosGastos,
  regrasFaixa,
  pausarItem,
  retomarItem,
  adiarRegistro,
  avancarInterno,
  treinoDoDia,
  vistas,
  poolNovas,
  pesosAssunto,
  escolherNovas,
  escolherIrma,
  intercalar,
  revisoesVencidas,
  planejar,
  previa,
  criarSessao,
  iniciarItem,
  pularItem,
  responderItem,
  registrar,
  avancar,
  encerrar,
  itemPublico,
  registroPublico,
  sessaoPublica,
  faixaAtual
};
