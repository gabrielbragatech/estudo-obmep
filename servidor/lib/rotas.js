'use strict';
// Rotas da API local (/api/...).
const { dataValida, texto } = require('./util');
const treino = require('./treino');
const simulado = require('./simulado');
const caderno = require('./caderno');
const protocolos = require('./protocolos');
const ideias = require('./ideias');
const diario = require('./diario');
const evolucao = require('./evolucao');
const importar = require('./importar');
const resumo = require('./resumo');
const hoje = require('./hoje');
const historico = require('./historico');
const revisar = require('./revisar');
const painel = require('./painel');

function inteiro(v, min, max, msg) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw erro400(msg);
  return n;
}

function erro400(msg) {
  const e = new Error(msg);
  e.status = 400;
  return e;
}

function atualizarConfig(ctx, b) {
  const cfg = ctx.store.get('config');
  return ctx.store.transacao(['config'], (d) => {
    const c = d.config;
    if (b.treino) {
      if (b.treino.tamanho !== undefined) {
        const t = Number(b.treino.tamanho);
        if (!Number.isInteger(t) || t < 2 || t > 12) throw erro400('O treino do dia deve ter de 2 a 12 questões.');
        c.treino.tamanho = t;
      }
      if (b.treino.fontes !== undefined) {
        const fs = (Array.isArray(b.treino.fontes) ? b.treino.fontes : []).filter((f) => ctx.catalogo.fonte(f));
        if (!fs.length) throw erro400('Deixe pelo menos uma fonte de questões ligada.');
        c.treino.fontes = fs;
      }
      if (b.treino.teto !== undefined) {
        c.treino.teto = b.treino.teto === null ? null : inteiro(b.treino.teto, 180, 1200, 'O teto de tempo vai de 3:00 a 20:00 por questão.');
      }
    }
    if (b.agenda) {
      const e1 = b.agenda.etapa1 !== undefined ? inteiro(b.agenda.etapa1, 2, 30, 'A 1ª revisão vai de 2 a 30 dias depois do erro.') : c.agenda.etapa1;
      const e2 = b.agenda.etapa2 !== undefined ? inteiro(b.agenda.etapa2, 3, 90, 'A 2ª revisão vai de 3 a 90 dias.') : c.agenda.etapa2;
      if (e2 <= e1) throw erro400('A 2ª revisão precisa vir depois da 1ª (intervalo maior).');
      c.agenda = { etapa1: e1, etapa2: e2 };
    }
    if (b.faixa) {
      if (b.faixa.modo !== undefined) {
        if (!['auto', 'fixa'].includes(b.faixa.modo)) throw erro400('Modo de faixa inválido.');
        c.faixa.modo = b.faixa.modo;
      }
      if (b.faixa.atual !== undefined) {
        const f = Number(b.faixa.atual);
        if (![1, 2, 3].includes(f)) throw erro400('A faixa vai de 1 a 3.');
        if (f !== c.faixa.atual) {
          c.faixa.mudancas = (c.faixa.mudancas || []).concat([{ data: ctx.hoje(), ts: ctx.agora(), de: c.faixa.atual, para: f, manual: true }]);
          c.faixa.atual = f;
        }
      }
      const sobe = b.faixa.sobe !== undefined ? inteiro(b.faixa.sobe, 55, 95, 'O limite para subir de faixa vai de 55% a 95%.') : (c.faixa.sobe || 80);
      const desce = b.faixa.desce !== undefined ? inteiro(b.faixa.desce, 30, 90, 'O limite para descer de faixa vai de 30% a 90%.') : (c.faixa.desce || 70);
      if (desce >= sobe) throw erro400('O limite para descer precisa ser menor que o limite para subir.');
      c.faixa.sobe = sobe;
      c.faixa.desce = desce;
      if (b.faixa.janela !== undefined) c.faixa.janela = inteiro(b.faixa.janela, 10, 40, 'A janela da faixa vai de 10 a 40 questões novas.');
    }
    if (b.simulado) {
      if (b.simulado.intervaloDias !== undefined) {
        const n = Number(b.simulado.intervaloDias);
        if (!Number.isInteger(n) || n < 3 || n > 60) throw erro400('O intervalo entre simulados vai de 3 a 60 dias.');
        c.simulado.intervaloDias = n;
      }
      if (b.simulado.reservadas !== undefined) {
        const n = Number(b.simulado.reservadas);
        if (!Number.isInteger(n) || n < 0 || n > 19) throw erro400('Provas reservadas: de 0 a 19.');
        c.simulado.reservadas = n;
      }
      if (b.simulado.dias !== undefined) {
        const ds = Array.isArray(b.simulado.dias) ? [...new Set(b.simulado.dias.map(Number))] : [];
        if (!ds.length) throw erro400('Escolha pelo menos um dia da semana para o simulado.');
        if (ds.some((x) => !Number.isInteger(x) || x < 0 || x > 6)) throw erro400('Dia da semana inválido.');
        c.simulado.dias = ds.sort();
      }
      if (b.simulado.provas !== undefined) {
        const ps = Array.isArray(b.simulado.provas) ? [...new Set(b.simulado.provas.map(String))] : null;
        if (!ps) throw erro400('A lista de provas reservadas é inválida.');
        const desconhecidas = ps.filter((id) => !ctx.catalogo.prova(id));
        if (desconhecidas.length) throw erro400(`Prova desconhecida: ${desconhecidas.join(', ')}.`);
        if (ps.length > 19) throw erro400('No máximo 19 provas reservadas: sempre sobra pelo menos uma para o treino.');
        c.simulado.provas = ps.sort();
        c.simulado.reservadas = ps.length;
      }
    }
    if (b.dataProva !== undefined) {
      if (!dataValida(b.dataProva)) throw erro400('Data da prova inválida.');
      if (b.dataProva <= ctx.hoje()) throw erro400('A data da prova precisa ser depois de hoje.');
      if (b.dataProva > ctx.somarDias(ctx.hoje(), 730)) throw erro400('A data da prova está longe demais (mais de 2 anos). Confira o ano.');
      c.dataProva = b.dataProva;
      c.dataProvaConfirmada = true;
    }
    if (b.tema !== undefined) {
      if (!['auto', 'claro', 'escuro'].includes(b.tema)) throw erro400('Tema inválido.');
      c.tema = b.tema;
    }
    return c;
  }) || cfg;
}

function estado(ctx) {
  const cfg = ctx.store.get('config');
  return {
    app: 'estudo-obmep',
    versao: ctx.versao,
    agora: ctx.agora(),
    hoje: ctx.hoje(),
    config: cfg,
    catalogo: ctx.catalogo.resumo(cfg),
    avisos: ctx.store.avisos.concat(ctx.catalogo.avisos),
    pasta: ctx.raiz,
    tiposErro: require('./agenda').TIPOS_ERRO
  };
}

// Tabela de rotas: [método, padrão, função(ctx, params, body, query)].
const ROTAS = [
  ['GET', '/api/ping', (ctx) => ({ ok: true, app: 'estudo-obmep', versao: ctx.versao, agora: ctx.agora() })],
  ['GET', '/api/estado', (ctx) => estado(ctx)],
  ['GET', '/api/hoje', (ctx) => hoje.montar(ctx)],
  ['GET', '/api/revisar', (ctx) => revisar.montar(ctx)],
  ['GET', '/api/painel', (ctx) => painel.montar(ctx)],
  ['GET', '/api/lateral', (ctx) => {
    const cfg = ctx.store.get('config');
    const h = ctx.hoje();
    const dias = evolucao.diasEstudados(ctx);
    const semana = [];
    for (let i = 6; i >= 0; i--) {
      const d = ctx.somarDias(h, -i);
      semana.push({ data: d, estudou: dias.has(d) });
    }
    const sit = simulado.situacao(ctx);
    return {
      contagem: { dias: cfg.dataProva ? ctx.diasEntre(h, cfg.dataProva) : null, confirmada: !!cfg.dataProvaConfirmada },
      sequencia: evolucao.sequencia(ctx),
      semana,
      vencidas: treino.revisoesVencidas(ctx).length,
      revisoesHoje: revisar.montar(ctx).doDia.length,
      analisar: ctx.store.get('erros').filter((e) => e.status === 'analisar').length,
      simuladoEmAndamento: !!sit.emAndamento,
      simuladoVencido: !!(sit.podeComecar && sit.sugestao),
      incompletos: treino.registrosPendentes(ctx).length,
      treinoFeitoHoje: treino.treinoDoDia(ctx).feito
    };
  }],

  ['GET', '/api/treino', (ctx) => ({ sessao: treino.sessaoPublica(ctx), agora: ctx.agora(), simuladoAtivo: !!simulado.ativo(ctx) })],
  ['POST', '/api/treino/criar', (ctx, p, b) => { treino.criarSessao(ctx, b || {}); return { sessao: treino.sessaoPublica(ctx), agora: ctx.agora() }; }],
  ['POST', '/api/treino/iniciar', (ctx, p, b) => { treino.iniciarItem(ctx, b.idx); return { sessao: treino.sessaoPublica(ctx), agora: ctx.agora() }; }],
  ['POST', '/api/treino/pular', (ctx, p, b) => { treino.pularItem(ctx, b.idx); return { sessao: treino.sessaoPublica(ctx), agora: ctx.agora() }; }],
  ['POST', '/api/treino/responder', (ctx, p, b) => { treino.responderItem(ctx, b.idx, b); return { sessao: treino.sessaoPublica(ctx), agora: ctx.agora() }; }],
  ['POST', '/api/treino/avancar', (ctx) => { treino.avancar(ctx); return { sessao: treino.sessaoPublica(ctx), agora: ctx.agora() }; }],
  ['POST', '/api/treino/encerrar', (ctx) => { treino.encerrar(ctx); return { sessao: treino.sessaoPublica(ctx), agora: ctx.agora() }; }],
  ['POST', '/api/treino/pausar', (ctx, p, b) => {
    const s = ctx.store.get('sessao');
    const idx = b && b.idx !== undefined ? b.idx : (s ? s.atual : 0);
    if (s && !s.concluida) treino.pausarItem(ctx, idx);
    return { sessao: treino.sessaoPublica(ctx), agora: ctx.agora() };
  }],
  ['POST', '/api/treino/retomar', (ctx, p, b) => { treino.retomarItem(ctx, b.idx); return { sessao: treino.sessaoPublica(ctx), agora: ctx.agora() }; }],
  ['POST', '/api/treino/adiar-registro', (ctx, p, b) => { treino.adiarRegistro(ctx, b.idx); return { sessao: treino.sessaoPublica(ctx), agora: ctx.agora() }; }],

  ['GET', '/api/historico', (ctx) => historico.listar(ctx)],
  ['POST', '/api/tentativas/novo', (ctx, p, b) => historico.novaFeita(ctx, b || {})],
  ['POST', '/api/tentativas/:id/corrigir', (ctx, p, b) => {
    const r = historico.corrigir(ctx, p.id, b || {});
    return Object.assign({ sessao: treino.sessaoPublica(ctx) }, r);
  }],
  ['POST', '/api/tentativas/:id/excluir', (ctx, p, b) => historico.excluir(ctx, p.id, b || {})],
  ['GET', '/api/provas', (ctx) => ({ provas: simulado.statusProvas(ctx), config: ctx.store.get('config').simulado })],

  ['GET', '/api/caderno', (ctx) => caderno.listar(ctx)],
  ['POST', '/api/erros/novo', (ctx, p, b) => treino.registroPublico(ctx, caderno.novoExterno(ctx, b || {}))],
  ['POST', '/api/erros/:id/excluir', (ctx, p) => ({ ok: caderno.excluirErro(ctx, p.id) })],
  ['POST', '/api/erros/:id', (ctx, p, b) => {
    const r = treino.registrar(ctx, p.id, b || {});
    return { registro: treino.registroPublico(ctx, r.erro), lacuna: r.lacuna, sessao: treino.sessaoPublica(ctx) };
  }],
  ['GET', '/api/protocolos', (ctx) => ({ protocolos: protocolos.listar(ctx), areas: protocolos.areas(ctx), maxPassos: protocolos.MAX_PASSOS, ideiasPorProtocolo: ideias.porProtocolo(ctx) })],
  ['GET', '/api/diario', (ctx) => diario.montar(ctx)],
  ['GET', '/api/ideias', (ctx) => ({
    ideias: ideias.listar(ctx),
    areas: protocolos.areas(ctx),
    temas: ideias.temas(ctx),
    protocolos: protocolos.listar(ctx).map((p) => ({ id: p.id, titulo: p.titulo, area: p.area, areaNome: p.areaNome, familiaNome: p.familiaNome }))
  })],
  ['POST', '/api/ideias/novo', (ctx, p, b) => ({ ideia: ideias.criar(ctx, b || {}) })],
  ['POST', '/api/ideias/:id/excluir', (ctx, p) => ({ ok: ideias.excluir(ctx, p.id) })],
  ['POST', '/api/ideias/:id/mover', (ctx, p, b) => ({ ok: ideias.mover(ctx, p.id, b && b.dir) })],
  ['POST', '/api/ideias/:id', (ctx, p, b) => ({ ideia: ideias.atualizar(ctx, p.id, b || {}) })],
  ['POST', '/api/protocolos/novo', (ctx, p, b) => ({ protocolo: protocolos.criar(ctx, b || {}) })],
  ['POST', '/api/protocolos/:id/excluir', (ctx, p) => ({ ok: protocolos.excluir(ctx, p.id) })],
  ['POST', '/api/protocolos/:id/mover', (ctx, p, b) => ({ ok: protocolos.mover(ctx, p.id, b && b.dir) })],
  ['POST', '/api/protocolos/:id', (ctx, p, b) => ({ protocolo: protocolos.atualizar(ctx, p.id, b || {}) })],
  ['POST', '/api/lacunas/novo', (ctx, p, b) => caderno.criarLacuna(ctx, b || {})],
  ['POST', '/api/lacunas/:id/relembrar', (ctx, p, b) => caderno.relembrarLacuna(ctx, p.id, !!(b && b.lembrou))],
  ['POST', '/api/lacunas/:id/excluir', (ctx, p) => ({ ok: caderno.excluirLacuna(ctx, p.id) })],
  ['POST', '/api/lacunas/:id', (ctx, p, b) => caderno.atualizarLacuna(ctx, p.id, b || {})],
  ['POST', '/api/favoritas/alternar', (ctx, p, b) => caderno.alternarFavorita(ctx, b.questao, b.nota)],
  ['POST', '/api/sinalizacoes/novo', (ctx, p, b) => caderno.sinalizar(ctx, b.questao, b.texto)],
  ['POST', '/api/sinalizacoes/:id/excluir', (ctx, p) => ({ ok: caderno.removerSinalizacao(ctx, p.id) })],
  ['GET', '/api/questao/:id', (ctx, p) => {
    const q = ctx.catalogo.questao(p.id);
    if (!q) throw erro400('Questão não encontrada.');
    return ctx.catalogo.revelada(q);
  }],

  ['GET', '/api/simulado', (ctx) => {
    simulado.verificarTempo(ctx);
    const sims = ctx.store.get('simulados');
    const at = simulado.ativo(ctx);
    return {
      agora: ctx.agora(),
      hoje: ctx.hoje(),
      situacao: simulado.situacao(ctx),
      ativo: at ? simulado.publico(ctx, at) : null,
      historico: sims.filter((s) => s.status === 'entregue').sort((a, b) => (b.fim || 0) - (a.fim || 0)).map((s) => simulado.publico(ctx, s))
    };
  }],
  ['POST', '/api/simulado/iniciar', (ctx, p, b) => ({ simulado: simulado.publico(ctx, simulado.iniciar(ctx, b.prova)), agora: ctx.agora() })],
  ['POST', '/api/simulado/marcar', (ctx, p, b) => ({ simulado: simulado.publico(ctx, simulado.marcar(ctx, b.id, b.n, b.resposta)), agora: ctx.agora() })],
  ['POST', '/api/simulado/entregar', (ctx, p, b) => ({ simulado: simulado.publico(ctx, simulado.entregar(ctx, b.id, false)), agora: ctx.agora() })],
  ['POST', '/api/simulado/descartar', (ctx, p, b) => ({ ok: simulado.descartar(ctx, b.id) })],

  ['GET', '/api/evolucao', (ctx, p, b, q) => evolucao.calcular(ctx, { periodo: q.periodo && q.periodo !== 'tudo' ? q.periodo : null })],
  ['GET', '/api/resumo', (ctx, p, b, q) => resumo.gerar(ctx, q.dias)],

  ['POST', '/api/importar/validar', (ctx, p, b) => importar.validar(ctx, b.texto)],
  ['POST', '/api/importar/confirmar', (ctx, p, b) => importar.aplicar(ctx, b.texto)],

  ['POST', '/api/config', (ctx, p, b) => ({ config: atualizarConfig(ctx, b || {}) })],

  ['GET', '/api/backups', (ctx) => ({ backups: ctx.store.listarBackups(), pasta: require('path').join(ctx.raiz, 'backups') })],
  ['POST', '/api/backups/restaurar', (ctx, p, b) => {
    const seg = ctx.store.restaurarBackup(texto(b.nome, 100));
    return { ok: true, seguranca: seg };
  }]
];

function compilar(padrao) {
  const nomes = [];
  const re = new RegExp('^' + padrao.replace(/:[a-zA-Z]+/g, (m) => { nomes.push(m.slice(1)); return '([^/]+)'; }) + '$');
  return { re, nomes };
}

const TABELA = ROTAS.map(([metodo, padrao, fn]) => Object.assign({ metodo, fn }, compilar(padrao)));

function encontrar(metodo, caminho) {
  for (const r of TABELA) {
    if (r.metodo !== metodo) continue;
    const m = r.re.exec(caminho);
    if (m) {
      const params = {};
      r.nomes.forEach((n, i) => { params[n] = decodeURIComponent(m[i + 1]); });
      return { fn: r.fn, params };
    }
  }
  return null;
}

module.exports = { encontrar, atualizarConfig, estado };
