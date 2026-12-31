'use strict';
// Simulado: prova inteira, cronômetro corrido, cartão-resposta e correção no fim.
// Regra: liberado a cada N dias (padrão 15) e só nos dias da semana permitidos (padrão sábado e domingo).
const { novoId, diaSemana } = require('./util');
const agenda = require('./agenda');
const { LETRAS } = require('./catalogo');

const TOLERANCIA_MS = 90 * 1000;
const JANELA_ANTECIPACAO_DIAS = 0; // não há mais antecipação: a regra é o dia da semana
const DESCARTE_MAX_MIN = 15; // descartar só nos primeiros 15 minutos (começou sem querer)
const NOMES_DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

// Dias da semana permitidos (0 = domingo ... 6 = sábado). Lista vazia ou inválida = sábado e domingo.
function diasPermitidos(cfg) {
  const d = cfg && cfg.simulado && Array.isArray(cfg.simulado.dias) ? cfg.simulado.dias.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6) : [];
  return d.length ? [...new Set(d)].sort() : [0, 6];
}

function nomesDias(dias) {
  const ordem = [1, 2, 3, 4, 5, 6, 0].filter((x) => dias.includes(x));
  return ordem.map((x) => NOMES_DIAS[x]).join(', ').replace(/, ([^,]*)$/, ' e $1');
}

// Primeiro dia permitido a partir de "desde" (inclusive).
function primeiroDiaPermitido(ctx, desde, dias) {
  for (let i = 0; i < 7; i++) {
    const d = ctx.somarDias(desde, i);
    if (dias.includes(diaSemana(d))) return d;
  }
  return desde;
}

function erro400(msg, codigo) {
  const e = new Error(msg);
  e.status = 400;
  if (codigo) e.codigo = codigo;
  return e;
}

function duracaoMs(sim) { return sim.duracaoMin * 60 * 1000; }

function ativo(ctx) {
  return ctx.store.get('simulados').find((s) => s.status === 'andamento') || null;
}

function feitos(ctx) {
  return ctx.store.get('simulados').filter((s) => s.status === 'entregue');
}

function br(iso) {
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

// Questões já vistas fora de simulado (treino, revisões, chat). Uma prova reservada com questão vista não serve mais para simulado.
function vistasForaDoSimulado(ctx) {
  const s = new Set();
  for (const t of ctx.store.get('tentativas')) if (t.questao && t.tipo !== 'simulado') s.add(t.questao);
  for (const e of ctx.store.get('erros')) if (e.questao && !e.simulado) s.add(e.questao);
  const ses = ctx.store.get('sessao');
  if (ses && !ses.concluida) for (const it of ses.itens) if (it.questao && it.estado !== 'novo' && it.estado !== 'pulado') s.add(it.questao);
  return s;
}

function questaoDoTreinoAberta(ctx) {
  const ses = ctx.store.get('sessao');
  return !!(ses && !ses.concluida && ses.itens.some((it) => it.estado === 'andamento'));
}

// Situação para a tela Hoje e para a tela Simulado.
function situacao(ctx) {
  const cfg = ctx.store.get('config');
  const intervalo = Number(cfg.simulado.intervaloDias) || 15;
  const dias = diasPermitidos(cfg);
  const lista = feitos(ctx).slice().sort((a, b) => (a.fim || 0) - (b.fim || 0));
  const ultimo = lista.length ? lista[lista.length - 1] : null;
  const h = ctx.hoje();
  // Liberado a partir do primeiro dia permitido depois do intervalo.
  const proximo = primeiroDiaPermitido(ctx, ultimo ? ctx.somarDias(ultimo.data, intervalo) : h, dias);
  const reservadas = ctx.catalogo.reservadas(cfg);
  const usados = new Set(ctx.store.get('simulados').map((s) => s.prova));
  const vistas = vistasForaDoSimulado(ctx);
  const disponiveis = [];
  const queimadas = [];
  for (const id of reservadas) {
    const p = ctx.catalogo.prova(id);
    if (!p || !p.disponivel || usados.has(id)) continue;
    if (p.questoes.some((q) => vistas.has(q.id))) queimadas.push(p.id);
    else disponiveis.push(p);
  }
  // Ordem sugerida: da mais antiga para a mais recente (as mais recentes ficam para perto da prova).
  disponiveis.sort((a, b) => a.ano - b.ano);
  const vencido = proximo <= h;
  const hojePermitido = dias.includes(diaSemana(h));
  const podeComecar = vencido && hojePermitido;
  // Próximo dia em que dá para fazer a prova: hoje, se puder; senão o próximo dia permitido.
  const proximoDiaProva = vencido ? primeiroDiaPermitido(ctx, h, dias) : proximo;
  const at = ativo(ctx);
  return {
    intervalo,
    dias,
    diasNomes: nomesDias(dias),
    hojePermitido,
    podeComecar,
    ultimo: ultimo ? { id: ultimo.id, data: ultimo.data, prova: ultimo.prova, acertos: ultimo.acertos, total: ultimo.total } : null,
    proximo,
    liberadoEm: proximo,
    proximoDiaProva,
    vencido,
    atrasado: vencido && !!ultimo ? ctx.diasEntre(proximo, h) : 0,
    diasParaProximo: ctx.diasEntre(h, proximoDiaProva),
    podeAntecipar: false,
    janelaAntecipacao: JANELA_ANTECIPACAO_DIAS,
    primeiro: !ultimo,
    sugestao: disponiveis.length ? disponiveis[0].id : null,
    fila: disponiveis.map((p) => p.id),
    disponiveis: disponiveis.map((p) => p.id),
    queimadas,
    questaoDoTreinoAberta: questaoDoTreinoAberta(ctx),
    emAndamento: at ? at.id : null,
    emAndamentoFim: at ? at.inicio + duracaoMs(at) : null,
    descarteAteMin: DESCARTE_MAX_MIN
  };
}

// Situação de cada prova do catálogo para editar a reserva: reservada, usada em simulado e quantas questões já vistas.
function statusProvas(ctx) {
  const cfg = ctx.store.get('config');
  const reservadas = ctx.catalogo.reservadas(cfg);
  const vistas = vistasForaDoSimulado(ctx);
  const usados = new Map(ctx.store.get('simulados').map((s) => [s.prova, s]));
  const out = [];
  for (const f of ctx.catalogo.fontes) {
    if (!f.simulado) continue;
    for (const p of f.provas) {
      const sim = usados.get(p.id);
      out.push({
        id: p.id,
        ano: p.ano,
        fonte: f.id,
        rotulo: p.rotulo || `${f.banca} ${p.ano}`,
        curto: `${f.banca || ''} ${p.ano}`.trim(),
        reservada: reservadas.has(p.id),
        vistas: p.questoes.filter((q) => vistas.has(q.id)).length,
        total: p.questoes.length,
        usada: sim ? { data: sim.data, status: sim.status, acertos: sim.acertos, total: sim.total } : null,
        disponivel: p.disponivel
      });
    }
  }
  return out.sort((a, b) => b.ano - a.ano);
}

// Migração (uma vez): troca a regra "as N mais recentes" por uma lista explícita, tirando as provas
// que já tiveram questão vista e completando com provas inéditas (das mais recentes para as mais antigas).
function migrarReserva(ctx) {
  const cfg = ctx.store.get('config');
  if (Array.isArray(cfg.simulado.provas)) return null;
  const k = Math.max(0, Math.min(30, Number(cfg.simulado.reservadas) || 0));
  const legado = ctx.catalogo.reservadas(cfg);
  const vistas = vistasForaDoSimulado(ctx);
  const usadas = new Set(ctx.store.get('simulados').map((s) => s.prova));
  const inedita = (p) => !p.questoes.some((q) => vistas.has(q.id));
  const lista = [];
  for (const id of legado) {
    const p = ctx.catalogo.prova(id);
    if (p && (usadas.has(id) || inedita(p))) lista.push(id);
  }
  const candidatas = [];
  for (const f of ctx.catalogo.fontes) {
    if (!f.simulado) continue;
    for (const p of f.provas) if (!lista.includes(p.id) && !usadas.has(p.id) && inedita(p) && p.disponivel) candidatas.push(p);
  }
  candidatas.sort((a, b) => b.ano - a.ano);
  for (const p of candidatas) {
    if (lista.length >= k) break;
    lista.push(p.id);
  }
  lista.sort();
  ctx.store.transacao(['config'], (d) => { d.config.simulado.provas = lista; });
  return lista;
}

function iniciar(ctx, provaId) {
  if (ativo(ctx)) throw erro400('Já existe um simulado em andamento. Volte para a prova pela tela Simulado.', 'simulado-ativo');
  const sit = situacao(ctx);
  if (!sit.sugestao) throw erro400('Não há prova reservada disponível para simulado. Em Configurações você pode reservar mais provas.', 'sem-prova');
  const p = ctx.catalogo.prova(provaId);
  if (!p) throw erro400('Prova não encontrada no catálogo.');
  if (!sit.disponiveis.includes(provaId)) {
    throw erro400('Essa prova não está disponível para simulado (não está reservada, já foi usada ou teve questão vista).', 'prova-indisponivel');
  }
  if (!p.disponivel) throw erro400('O PDF desta prova não está na pasta provas/.');
  if (!sit.vencido) {
    throw erro400(`O próximo simulado fica liberado em ${br(sit.proximo)} (faltam ${sit.diasParaProximo} dias).`, 'fora-do-dia');
  }
  if (!sit.hojePermitido) {
    throw erro400(`Simulado só em: ${sit.diasNomes}. O próximo dia de prova é ${br(sit.proximoDiaProva)}.`, 'fora-do-dia');
  }
  if (sit.questaoDoTreinoAberta) {
    throw erro400('Há uma questão do treino com o cronômetro ligado. Responda ou encerre o treino antes de começar o simulado.', 'treino-aberto');
  }
  const f = ctx.catalogo.fonte(p.fonte);
  return ctx.store.transacao(['simulados'], (d) => {
    const sim = {
      id: novoId('sim'),
      prova: p.id,
      data: ctx.hoje(),
      inicio: ctx.agora(),
      duracaoMin: (f && f.duracaoMin) || 150,
      respostas: {},
      status: 'andamento',
      foraDaOrdem: provaId !== sit.sugestao
    };
    d.simulados.push(sim);
    return sim;
  });
}

function marcar(ctx, id, n, resposta) {
  const sim = ctx.store.get('simulados').find((s) => s.id === id);
  if (!sim || sim.status !== 'andamento') throw erro400('Este simulado não está em andamento.');
  if (ctx.agora() > sim.inicio + duracaoMs(sim) + TOLERANCIA_MS) throw erro400('O tempo acabou.');
  const p = ctx.catalogo.prova(sim.prova);
  const num = Number(n);
  if (!p || !p.questoes.some((q) => q.n === num)) throw erro400('Questão inválida.');
  const r = resposta === null || resposta === '' ? null : String(resposta).toUpperCase();
  if (r !== null && r !== 'BRANCO' && !LETRAS.includes(r)) throw erro400('Resposta inválida.');
  return ctx.store.transacao(['simulados'], (d) => {
    const s = d.simulados.find((x) => x.id === id);
    if (r === null) delete s.respostas[num];
    else s.respostas[num] = r === 'BRANCO' ? 'branco' : r;
    return s;
  });
}

function entregar(ctx, id, automatico) {
  const sim0 = ctx.store.get('simulados').find((s) => s.id === id);
  if (!sim0 || sim0.status !== 'andamento') throw erro400('Este simulado não está em andamento.');
  const p = ctx.catalogo.prova(sim0.prova);
  return ctx.store.transacao(['simulados', 'tentativas', 'erros'], (d) => {
    const s = d.simulados.find((x) => x.id === id);
    const agora = ctx.agora();
    const fim = Math.min(agora, s.inicio + duracaoMs(s));
    const dia = ctx.hoje();
    let acertos = 0;
    const correcao = [];
    for (const q of p.questoes) {
      const r = s.respostas[q.n] || null;
      const marcada = r && r !== 'branco' ? r : null;
      const certo = !!marcada && marcada === q.gabarito;
      if (certo) acertos++;
      correcao.push({ n: q.n, questao: q.id, resposta: marcada, gabarito: q.gabarito, certo });
      d.tentativas.push({
        id: novoId('t'),
        sessao: s.id,
        modo: 'simulado',
        tipo: 'simulado',
        questao: q.id,
        erro: null,
        data: dia,
        inicio: s.inicio,
        fim,
        segundos: null,
        resposta: marcada,
        gabarito: q.gabarito,
        certo,
        confianca: null,
        noTempo: null,
        contaTempo: false
      });
      if (!certo) {
        const e = agenda.novoErro({
          questao: q.id,
          assunto: q.assunto,
          familia: q.familia,
          motivo: marcada ? 'erro' : 'branco',
          data: dia,
          status: 'analisar',
          incompleto: true,
          simulado: s.id
        });
        d.erros.push(e);
      }
    }
    s.status = 'entregue';
    s.fim = fim;
    s.entregueEm = agora;
    s.automatico = !!automatico;
    s.segundos = Math.round((fim - s.inicio) / 1000);
    s.acertos = acertos;
    s.total = p.questoes.length;
    s.correcao = correcao;
    return s;
  });
}

// Entrega sozinho se o tempo acabou com o app fechado.
function verificarTempo(ctx) {
  const s = ativo(ctx);
  if (s && ctx.agora() > s.inicio + duracaoMs(s) + TOLERANCIA_MS) return entregar(ctx, s.id, true);
  return null;
}

// Descartar só serve para "comecei sem querer": vale nos primeiros minutos.
function descartar(ctx, id) {
  const s = ctx.store.get('simulados').find((x) => x.id === id);
  if (!s) throw erro400('Simulado não encontrado.');
  if (s.status !== 'andamento') throw erro400('Só dá para descartar um simulado em andamento.');
  const minutos = (ctx.agora() - s.inicio) / 60000;
  if (minutos > DESCARTE_MAX_MIN) {
    throw erro400(`Já passaram ${Math.floor(minutos)} minutos de prova; descartar só vale nos primeiros ${DESCARTE_MAX_MIN}. Termine e entregue a prova.`, 'descarte-tarde');
  }
  return ctx.store.transacao(['simulados'], (d) => {
    d.simulados = d.simulados.filter((x) => x.id !== id);
    return true;
  });
}

function publico(ctx, s) {
  const p = ctx.catalogo.prova(s.prova);
  const f = p ? ctx.catalogo.fonte(p.fonte) : null;
  const out = Object.assign({}, s, {
    rotulo: p ? (p.rotulo || `${f ? f.banca : ''} ${p.ano}`) : s.prova,
    ano: p ? p.ano : null,
    arquivo: p ? p.arquivo : null,
    solucao: p && p.solucaoDisponivel ? p.solucao : null,
    numeros: p ? p.questoes.map((q) => q.n) : [],
    fimPrevisto: s.inicio + duracaoMs(s),
    descarteAte: s.inicio + DESCARTE_MAX_MIN * 60000
  });
  if (s.status === 'entregue' && p) {
    out.correcao = (s.correcao || []).map((c) => {
      const q = ctx.catalogo.questao(c.questao);
      return Object.assign({}, c, { questaoRevelada: q ? ctx.catalogo.revelada(q) : null });
    });
  } else {
    delete out.correcao;
  }
  return out;
}

module.exports = {
  situacao, iniciar, marcar, entregar, verificarTempo, descartar, publico, ativo, statusProvas, migrarReserva,
  diasPermitidos, nomesDias, primeiroDiaPermitido, vistasForaDoSimulado, JANELA_ANTECIPACAO_DIAS, DESCARTE_MAX_MIN
};
