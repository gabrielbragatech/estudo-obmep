'use strict';
// Histórico: todas as questões feitas (app, chat e simulado), com correção de marcação, exclusão
// e registro manual de questão feita fora do app.
const { novoId, texto, dataValida, somarDias } = require('./util');
const agenda = require('./agenda');
const { LETRAS } = require('./catalogo');

const CONFIANCAS = ['certeza', 'duvida', 'chute'];
const NOME_MODO = { normal: 'Treino do dia', minimo: 'Dia mínimo', livre: 'Treino livre', revisoes: 'Só revisões', simulado: 'Simulado', chat: 'Chat' };

function erro400(msg, codigo) {
  const e = new Error(msg);
  e.status = 400;
  if (codigo) e.codigo = codigo;
  return e;
}

function origemDe(t) {
  if (t.tipo === 'chat' || t.modo === 'chat') return 'chat';
  if (t.tipo === 'simulado' || t.modo === 'simulado') return 'simulado';
  return 'app';
}

// O registro do Caderno ligado a uma tentativa (o erro que ela criou ou a revisão que ela fez).
function erroLigado(t, erros) {
  if (t.tipo === 'revisao' && t.erro) return erros.find((e) => e.id === t.erro) || null;
  if (t.tipo === 'simulado') return erros.find((e) => e.simulado === t.sessao && e.questao === t.questao) || null;
  return erros.find((e) => e.origemId === t.id || (e.tentativaImportada && e.tentativaImportada === t.id)) || null;
}

function naSessaoAberta(ctx, t) {
  const s = ctx.store.get('sessao');
  return !!(s && !s.concluida && s.itens.some((it) => it.tentativa === t.id));
}

// Diz se dá para corrigir a marcação desta tentativa e, se não, por quê.
function podeCorrigir(ctx, t, e) {
  if (t.abandonada) return { ok: false, msg: 'Questão abandonada (sem resposta).' };
  const o = origemDe(t);
  if (o === 'chat') return { ok: true };
  if (!t.questao || !ctx.catalogo.questao(t.questao)) return { ok: false, msg: 'Questão fora do banco.' };
  if (o === 'simulado') {
    const sim = ctx.store.get('simulados').find((s) => s.id === t.sessao);
    if (!sim || sim.status !== 'entregue') return { ok: false, msg: 'Simulado não encontrado.' };
    if (e && revisoesReais(e).length) return { ok: true, aviso: 'Esse erro já teve revisões; a correção só muda a letra se ela continuar errada.' };
    return { ok: true };
  }
  if (t.tipo === 'revisao') {
    if (!e) return { ok: false, msg: 'O registro desta revisão não existe mais no caderno.' };
    const ult = e.historico && e.historico[e.historico.length - 1];
    if (!ult || ult.tentativa !== t.id) return { ok: false, msg: 'Só dá para corrigir a revisão mais recente desta questão.' };
  }
  return { ok: true };
}

function listar(ctx) {
  const cat = ctx.catalogo;
  const erros = ctx.store.get('erros');
  const itens = ctx.store.get('tentativas').filter((t) => !t.abandonada).map((t) => {
    const q = t.questao ? cat.questao(t.questao) : null;
    const e = erroLigado(t, erros);
    const pc = podeCorrigir(ctx, t, e);
    const o = origemDe(t);
    return {
      id: t.id,
      data: t.data,
      fim: t.fim || 0,
      origem: o,
      modo: t.modo,
      tipo: t.tipo,
      modoNome: NOME_MODO[t.modo] || t.modo,
      rotulo: q ? cat.rotuloCompleto(q) : (t.rotulo || 'Questão fora do banco'),
      questao: q ? cat.revelada(q) : null,
      assunto: q ? q.assunto : null,
      faixa: q ? q.faixa : null,
      resposta: t.resposta,
      gabarito: t.gabarito,
      certo: t.certo,
      confianca: t.confianca,
      dica: !!t.dica,
      refeita: t.refeita === true,
      segundos: t.segundos,
      noTempo: t.noTempo,
      contaTempo: !!t.contaTempo,
      corrigida: t.corrigida || null,
      manual: !!t.manual,
      erro: e ? { id: e.id, status: e.status, motivo: e.motivo, incompleto: !!e.incompleto } : null,
      podeCorrigir: pc.ok,
      avisoCorrigir: pc.aviso || null,
      motivoNaoCorrige: pc.ok ? null : pc.msg,
      podeExcluir: (o === 'app' && t.tipo !== 'revisao' && !naSessaoAberta(ctx, t)) || o === 'chat'
    };
  });
  itens.sort((a, b) => b.data.localeCompare(a.data) || (b.fim || 0) - (a.fim || 0));
  return { hoje: ctx.hoje(), itens };
}

// Anotação da correção: guarda sempre a marcação ORIGINAL (a primeira), mesmo corrigindo de novo.
function registroCorrecao(t, dia, motivo, atual) {
  const antes = t.corrigida || null;
  return {
    em: dia,
    de: antes ? antes.de : atual,
    motivo: motivo || (antes ? antes.motivo : ''),
    vezes: (antes && antes.vezes ? antes.vezes : (antes ? 1 : 0)) + 1
  };
}

function removerLacunasVazias(d, erroId) {
  d.lacunas = d.lacunas.filter((l) => !(l.origem === erroId && l.status === 'aberta' && !l.resumo));
}

function br(iso) {
  const [, m, dd] = String(iso).split('-');
  return `${dd}/${m}`;
}

// Revisões de verdade (sem contar a anotação de correção).
function revisoesReais(e) {
  return (e.historico || []).filter((x) => x.resultado !== 'corrigida');
}

// A marcação virou certa: o registro sai do caderno. Se você já tinha escrito algo nele
// (onde quebrou, reflexo, nota), ele não é apagado: vai para Resolvidos com uma nota.
function aposentarErro(d, e, dia, letraAntes) {
  const temTexto = [e.quebrou, e.reflexo, e.nota].some((x) => x && String(x).trim());
  if (!temTexto) {
    d.erros = d.erros.filter((x) => x.id !== e.id);
    removerLacunasVazias(d, e.id);
    return 'excluido';
  }
  e.statusAntesCorrecao = e.status;
  e.status = 'resolvido';
  e.resolvidoEm = dia;
  e.proxima = null;
  e.incompleto = false;
  e.historico = (e.historico || []).concat([{ data: dia, resultado: 'corrigida', etapa: e.etapa || 1, tentativa: null }]);
  e.nota = [e.nota, `${br(dia)}: marcação corrigida (a letra ${letraAntes || 'marcada'} foi engano). O registro ficou guardado em Resolvidos.`].filter(Boolean).join('\n');
  e.atualizado = Date.now();
  return 'resolvido';
}

// Desfaz a aposentadoria feita por uma correção (a marcação voltou a ser errada).
function reabrirAposentado(e, dia, iv) {
  if (e.status !== 'resolvido') return false;
  const ult = (e.historico || [])[e.historico.length - 1];
  if (!ult || ult.resultado !== 'corrigida') return false;
  e.historico.pop();
  e.status = e.statusAntesCorrecao === 'analisar' ? 'analisar' : 'ativo';
  delete e.statusAntesCorrecao;
  delete e.resolvidoEm;
  e.etapa = e.status === 'ativo' ? 1 : null;
  e.proxima = e.status === 'ativo' ? somarDias(dia, iv[1]) : null;
  e.atualizado = Date.now();
  return true;
}

// b: { resposta, confianca } (app e simulado) ou { certo } (chat); motivo opcional.
function corrigir(ctx, id, b0) {
  const b = b0 || {};
  const t0 = ctx.store.get('tentativas').find((x) => x.id === id);
  if (!t0) throw erro400('Questão não encontrada no histórico.');
  const erros0 = ctx.store.get('erros');
  const pc = podeCorrigir(ctx, t0, erroLigado(t0, erros0));
  if (!pc.ok) throw erro400(pc.msg);
  const o = origemDe(t0);
  const motivoTxt = texto(b.motivo, 200);
  const dia = ctx.hoje();
  const iv = agenda.intervalos(ctx.store.get('config'));

  if (o === 'chat') {
    if (typeof b.certo !== 'boolean') throw erro400('Diga se foi acerto ou erro.');
    if (b.certo === t0.certo) throw erro400('Nada mudou.');
    return ctx.store.transacao(['tentativas'], (d) => {
      const t = d.tentativas.find((x) => x.id === id);
      t.corrigida = registroCorrecao(t, dia, motivoTxt, { certo: t.certo });
      t.certo = b.certo;
      return { tentativa: t };
    });
  }

  const q = ctx.catalogo.questao(t0.questao);
  let resposta = b.resposta === undefined ? t0.resposta : (b.resposta === null || b.resposta === '' ? null : String(b.resposta).toUpperCase());
  if (resposta !== null && !LETRAS.includes(resposta)) throw erro400('Escolha uma alternativa de A a E.');
  if (resposta === null && o !== 'simulado') throw erro400('Escolha uma alternativa de A a E.');
  const confianca = o === 'simulado' ? null : (b.confianca === undefined ? t0.confianca : b.confianca);
  if (o !== 'simulado' && !CONFIANCAS.includes(confianca)) throw erro400('Escolha a confiança: certeza, dúvida ou chute.');
  if (resposta === t0.resposta && confianca === t0.confianca) throw erro400('Nada mudou.');
  const certo = resposta === q.gabarito;

  return ctx.store.transacao(['tentativas', 'erros', 'sessao', 'simulados', 'lacunas'], (d) => {
    const t = d.tentativas.find((x) => x.id === id);
    t.corrigida = registroCorrecao(t, dia, motivoTxt, { resposta: t.resposta, confianca: t.confianca, certo: t.certo });
    t.resposta = resposta;
    t.confianca = confianca;
    t.certo = certo;
    let e = erroLigado(t, d.erros);
    let rot = null;

    if (o === 'simulado') {
      const sim = d.simulados.find((s) => s.id === t.sessao);
      if (resposta) sim.respostas[q.n] = resposta; else sim.respostas[q.n] = 'branco';
      const c = (sim.correcao || []).find((x) => x.questao === q.id);
      if (c) { c.resposta = resposta; c.certo = certo; }
      sim.acertos = (sim.correcao || []).filter((x) => x.certo).length;
      if (certo && e) {
        if (e.status !== 'resolvido') {
          if (revisoesReais(e).length) throw erro400('Esse erro do simulado já teve revisões. Para tirar do caderno, use Editar → Marcar como resolvido.');
          aposentarErro(d, e, dia, t.corrigida.de.resposta);
        }
      } else if (!certo && e) {
        reabrirAposentado(e, dia, iv);
        e.motivo = resposta ? 'erro' : 'branco';
        e.atualizado = Date.now();
      } else if (!certo) {
        e = agenda.novoErro({ questao: q.id, assunto: q.assunto, familia: q.familia, motivo: resposta ? 'erro' : 'branco', data: sim.data, status: 'analisar', incompleto: true, simulado: sim.id, intervalos: iv });
        d.erros.push(e);
      }
      return { tentativa: t };
    }

    const pleno = certo && confianca === 'certeza' && t.noTempo !== false;
    if (t.tipo === 'revisao') {
      agenda.desfazerUltimaRevisao(e, iv);
      const ult = { data: t.data };
      const resultado = pleno ? 'ok' : (certo ? 'duvida' : 'erro');
      agenda.aplicarRevisao(e, resultado, ult.data, t.id, iv);
      rot = { tipo: 'revisao', resultado, etapa: e.etapa, status: e.status, proxima: e.proxima };
    } else if (pleno) {
      if (e && e.status !== 'resolvido') {
        if (revisoesReais(e).length) throw erro400('Esse registro já teve revisões. Para tirar do caderno, use Editar → Marcar como resolvido.');
        aposentarErro(d, e, dia, t.corrigida.de.resposta);
      }
      e = null;
      rot = { tipo: 'feita' };
    } else {
      const motivo = !certo ? 'erro' : (confianca !== 'certeza' ? confianca : 'tempo');
      if (e) {
        reabrirAposentado(e, dia, iv);
        e.motivo = motivo;
        e.incompleto = !certo && !e.quebrou;
        e.atualizado = Date.now();
      } else {
        e = agenda.novoErro({
          questao: q.id, assunto: q.assunto, familia: q.familia, motivo,
          tipos: t.noTempo === false ? ['Tempo'] : [], data: t.data, incompleto: !certo, origemId: t.id, intervalos: iv
        });
        d.erros.push(e);
      }
      rot = { tipo: certo ? 'revisar' : 'registrar', motivo, proxima: e.proxima };
    }
    if (t.tipo === 'irma' && t.erro) {
      const ref = d.erros.find((x) => x.id === t.erro);
      if (ref && ref.irmas) for (const ir of ref.irmas) if (ir.tentativa === t.id) ir.certo = certo;
    }
    if (d.sessao) {
      for (const it of d.sessao.itens) {
        if (it.tentativa !== t.id) continue;
        it.roteamento = rot;
        it.erroAlvo = rot.tipo === 'feita' ? null : (e ? e.id : it.erroAlvo);
        if (it.pendenteRegistro && rot.tipo !== 'registrar') it.pendenteRegistro = false;
        // Virou erro depois de corrigir: o registro aparece para preencher, sem travar o treino.
        if (rot.tipo === 'registrar' && !it.pendenteRegistro && e && e.incompleto) it.registroAdiado = true;
      }
    }
    return { tentativa: t, roteamento: rot };
  });
}

// Tira uma questão do histórico (registrada por engano). comErro: também tira o erro que ela criou.
function excluir(ctx, id, b0) {
  const b = b0 || {};
  const t0 = ctx.store.get('tentativas').find((x) => x.id === id);
  if (!t0) throw erro400('Questão não encontrada no histórico.');
  const o = origemDe(t0);
  if (o === 'simulado') throw erro400('Questões de simulado não saem do histórico. Para corrigir uma marcação, use Corrigir.');
  if (t0.tipo === 'revisao') throw erro400('Revisões não saem do histórico. Para corrigir uma marcação, use Corrigir.');
  if (naSessaoAberta(ctx, t0)) throw erro400('Essa questão está no treino em andamento. Termine ou encerre o treino antes.');
  return ctx.store.transacao(['tentativas', 'erros', 'lacunas'], (d) => {
    d.tentativas = d.tentativas.filter((x) => x.id !== id);
    const e = erroLigado(t0, d.erros);
    if (e && b.comErro) {
      d.erros = d.erros.filter((x) => x.id !== e.id);
      removerLacunasVazias(d, e.id);
    } else if (e && e.tentativaImportada === id) {
      delete e.tentativaImportada;
    }
    return { ok: true, erroRemovido: !!(e && b.comErro) };
  });
}

// Questão feita fora do app (papel, livro, chat) registrada à mão.
function novaFeita(ctx, b0) {
  const b = b0 || {};
  let questao = null;
  if (b.catalogo) {
    if (!ctx.catalogo.questao(String(b.catalogo))) throw erro400('Essa questão não existe no banco do app.');
    questao = String(b.catalogo);
  }
  const rotulo = questao ? ctx.catalogo.rotuloCompleto(ctx.catalogo.questao(questao)) : texto(b.rotulo, 200);
  if (!rotulo) throw erro400('Diga qual é a questão (prova, ano, número).');
  if (typeof b.certo !== 'boolean') throw erro400('Diga se foi acerto ou erro.');
  const data = b.data && dataValida(b.data) ? b.data : ctx.hoje();
  if (data > ctx.hoje()) throw erro400('A data não pode ser no futuro.');
  if (data < ctx.somarDias(ctx.hoje(), -365)) throw erro400('A data está mais de um ano no passado. Confira.');
  return ctx.store.transacao(['tentativas'], (d) => {
    const t = {
      id: novoId('t'), sessao: null, modo: 'chat', tipo: 'chat', questao, rotulo, erro: null, data,
      inicio: null, fim: ctx.agora(), segundos: null, resposta: null, gabarito: null, certo: b.certo,
      confianca: null, noTempo: null, contaTempo: false, manual: true
    };
    d.tentativas.push(t);
    return { tentativa: t };
  });
}

// Migração: erros importados do chat ganham uma "tentativa" (errada) para entrar nas estatísticas.
function migrarErrosImportados(ctx) {
  const faltam = ctx.store.get('erros').filter((e) => (e.importado || e.externo) && !e.tentativaImportada);
  if (!faltam.length) return 0;
  ctx.store.transacao(['erros', 'tentativas'], (d) => {
    for (const e of d.erros) {
      if (!(e.importado || e.externo) || e.tentativaImportada) continue;
      // Já existe uma "feita" errada da mesma questão vinda do chat? Liga nela em vez de contar duas vezes.
      const jaFeita = e.questao ? d.tentativas.find((t0) => t0.tipo === 'chat' && t0.questao === e.questao && t0.certo === false && !t0.erroImportado) : null;
      if (jaFeita) {
        jaFeita.erroImportado = e.id;
        e.tentativaImportada = jaFeita.id;
        continue;
      }
      const t = tentativaDeErroImportado(e);
      d.tentativas.push(t);
      e.tentativaImportada = t.id;
    }
  });
  return faltam.length;
}

function tentativaDeErroImportado(e) {
  return {
    id: novoId('t'), sessao: null, modo: 'chat', tipo: 'chat', questao: e.questao || null, rotulo: e.rotulo || null,
    erro: null, data: e.data, inicio: null, fim: null, segundos: null, resposta: null, gabarito: null,
    certo: false, confianca: null, noTempo: null, contaTempo: false, erroImportado: e.id
  };
}

module.exports = { listar, corrigir, excluir, novaFeita, migrarErrosImportados, tentativaDeErroImportado, origemDe, erroLigado };
