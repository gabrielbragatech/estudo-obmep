'use strict';
// Caderno: erros externos, exclusões, lacunas, favoritas e sinalizações de gabarito.
const { novoId, texto, dataValida } = require('./util');
const agenda = require('./agenda');
const treino = require('./treino');
const historico = require('./historico');

function erro400(msg) {
  const e = new Error(msg);
  e.status = 400;
  return e;
}

function listar(ctx) {
  const cat = ctx.catalogo;
  const erros = ctx.store.get('erros').map((e) => treino.registroPublico(ctx, e));
  const lacunas = ctx.store.get('lacunas').map((l) => {
    const e = l.origem ? ctx.store.get('erros').find((x) => x.id === l.origem) : null;
    return Object.assign({}, l, { origemRotulo: e ? treino.registroPublico(ctx, e).rotuloExibicao : '' });
  });
  const favoritas = ctx.store.get('favoritas').map((f) => {
    const q = cat.questao(f.questao);
    return Object.assign({}, f, { questaoRevelada: q ? cat.revelada(q) : null });
  });
  const sinalizacoes = ctx.store.get('sinalizacoes').map((s) => {
    const q = cat.questao(s.questao);
    return Object.assign({}, s, { rotulo: q ? cat.rotuloCompleto(q) : s.questao });
  });
  return { hoje: ctx.hoje(), erros, lacunas, favoritas, sinalizacoes, tiposErro: agenda.TIPOS_ERRO };
}

// Erro de uma questão fora do catálogo (feita no papel ou no chat).
function novoExterno(ctx, d) {
  const rotulo = texto(d.rotulo, 200);
  if (!rotulo) throw erro400('Diga qual é a questão (prova, ano, número).');
  const tipos = agenda.limparTipos(d.tipos);
  if (!tipos.length) throw erro400('Marque pelo menos um tipo de erro.');
  const quebrou = texto(d.quebrou, 4000);
  if (!quebrou) throw erro400('Escreva onde quebrou.');
  if (quebrou.length < 8) throw erro400('Escreva onde quebrou com pelo menos uma frase.');
  const data = d.data && dataValida(d.data) ? d.data : ctx.hoje();
  if (data > ctx.hoje()) throw erro400('A data do erro não pode ser no futuro.');
  if (data < ctx.somarDias(ctx.hoje(), -365)) throw erro400('A data do erro está mais de um ano no passado. Confira.');
  const igual = ctx.store.get('erros').find((e) => !e.questao && e.status !== 'resolvido' && String(e.rotulo || '').trim().toLowerCase() === rotulo.toLowerCase());
  if (igual) throw erro400('Já existe no caderno um registro ativo com esse mesmo nome de questão. Edite o registro existente em vez de criar outro.');
  const fam = d.familia && ctx.catalogo.familia(d.familia) ? d.familia : null;
  const assunto = d.assunto && ctx.catalogo.assunto(d.assunto) ? d.assunto : (fam ? ctx.catalogo.familia(fam).assunto : null);
  if (tipos.includes('Outro') && !texto(d.tipoOutro, 80)) throw erro400('Diga qual é o outro tipo de erro.');
  const iv = agenda.intervalos(ctx.store.get('config'));
  return ctx.store.transacao(['erros', 'lacunas', 'tentativas'], (c) => {
    const e = agenda.novoErro({
      questao: null,
      rotulo,
      link: d.link,
      assunto,
      familia: fam,
      motivo: 'erro',
      tipos,
      tipoOutro: d.tipoOutro,
      quebrou,
      reflexo: d.reflexo,
      data,
      intervalos: iv
    });
    e.externo = true;
    // Questão errada fora do app também conta como questão feita (errada) no histórico e na Evolução.
    const t = historico.tentativaDeErroImportado(e);
    t.manual = true;
    c.tentativas.push(t);
    e.tentativaImportada = t.id;
    c.erros.push(e);
    if (tipos.includes('Conceito')) c.lacunas.push(novaLacuna(ctx, texto(d.lacuna, 200) || (fam ? ctx.catalogo.familia(fam).nome : rotulo), e.id));
    return e;
  });
}

function novaLacuna(ctx, tema, origem) {
  return {
    id: novoId('l'),
    tema: tema || 'Lacuna de teoria',
    origem: origem || null,
    criada: ctx.hoje(),
    status: 'aberta',
    resumo: '',
    fechadaEm: null,
    revisar: null,
    revisoes: []
  };
}

function excluirErro(ctx, id) {
  if (!ctx.store.get('erros').some((e) => e.id === id)) throw erro400('Registro não encontrado.');
  return ctx.store.transacao(['erros', 'sessao'], (c) => {
    c.erros = c.erros.filter((e) => e.id !== id);
    if (c.sessao && !c.sessao.concluida) {
      for (const it of c.sessao.itens) {
        if (it.erro === id && it.tipo === 'revisao' && it.estado === 'novo') it.estado = 'pulado';
        if (it.erroAlvo === id && it.pendenteRegistro) it.pendenteRegistro = false;
      }
    }
    return true;
  });
}

function criarLacuna(ctx, d) {
  const tema = texto(d.tema, 200);
  if (!tema) throw erro400('Escreva o tema da lacuna.');
  return ctx.store.transacao(['lacunas'], (c) => {
    const l = novaLacuna(ctx, tema, null);
    c.lacunas.push(l);
    return l;
  });
}

function atualizarLacuna(ctx, id, d) {
  const l0 = ctx.store.get('lacunas').find((l) => l.id === id);
  if (!l0) throw erro400('Lacuna não encontrada.');
  const status = d.status !== undefined ? d.status : l0.status;
  if (!['aberta', 'estudando', 'fechada'].includes(status)) throw erro400('Status inválido.');
  const resumo = d.resumo !== undefined ? texto(d.resumo, 600) : l0.resumo;
  if (status === 'fechada' && !resumo) throw erro400('Para fechar a lacuna, escreva o resumo em até 3 linhas com as suas palavras.');
  if (resumo.split('\n').length > 3) throw erro400('O resumo tem no máximo 3 linhas.');
  return ctx.store.transacao(['lacunas'], (c) => {
    const l = c.lacunas.find((x) => x.id === id);
    if (d.tema !== undefined && texto(d.tema, 200)) l.tema = texto(d.tema, 200);
    l.resumo = resumo;
    if (status === 'fechada' && l.status !== 'fechada') {
      l.fechadaEm = ctx.hoje();
      l.revisar = ctx.somarDias(ctx.hoje(), 21);
      l.consolidada = false;
    }
    if (status !== 'fechada') {
      l.revisar = null;
      l.fechadaEm = null;
    }
    l.status = status;
    return l;
  });
}

// A lacuna fechada reaparece em 21 dias: lembrou → consolidada; esqueceu → volta para "estudando".
function relembrarLacuna(ctx, id, lembrou) {
  const l0 = ctx.store.get('lacunas').find((l) => l.id === id);
  if (!l0) throw erro400('Lacuna não encontrada.');
  return ctx.store.transacao(['lacunas'], (c) => {
    const l = c.lacunas.find((x) => x.id === id);
    l.revisoes = (l.revisoes || []).concat([{ data: ctx.hoje(), lembrou: !!lembrou }]);
    if (lembrou) {
      l.revisar = null;
      l.consolidada = true;
    } else {
      l.status = 'estudando';
      l.revisar = null;
      l.fechadaEm = null;
    }
    return l;
  });
}

function excluirLacuna(ctx, id) {
  return ctx.store.transacao(['lacunas'], (c) => {
    c.lacunas = c.lacunas.filter((l) => l.id !== id);
    return true;
  });
}

function alternarFavorita(ctx, questaoId, nota) {
  if (!ctx.catalogo.questao(questaoId)) throw erro400('Questão não encontrada.');
  return ctx.store.transacao(['favoritas'], (c) => {
    const i = c.favoritas.findIndex((f) => f.questao === questaoId);
    if (i >= 0 && nota === undefined) {
      c.favoritas.splice(i, 1);
      return { favorita: false };
    }
    if (i >= 0) {
      c.favoritas[i].nota = texto(nota, 500);
      return { favorita: true };
    }
    c.favoritas.push({ questao: questaoId, data: ctx.hoje(), nota: texto(nota, 500) });
    return { favorita: true };
  });
}

function sinalizar(ctx, questaoId, txt) {
  if (!ctx.catalogo.questao(questaoId)) throw erro400('Questão não encontrada.');
  const t = texto(txt, 1000);
  if (!t) throw erro400('Descreva o que parece errado.');
  return ctx.store.transacao(['sinalizacoes'], (c) => {
    const s = { id: novoId('g'), questao: questaoId, data: ctx.hoje(), texto: t };
    c.sinalizacoes.push(s);
    return s;
  });
}

function removerSinalizacao(ctx, id) {
  return ctx.store.transacao(['sinalizacoes'], (c) => {
    c.sinalizacoes = c.sinalizacoes.filter((s) => s.id !== id);
    return true;
  });
}

module.exports = {
  listar,
  novoExterno,
  novaLacuna,
  excluirErro,
  criarLacuna,
  atualizarLacuna,
  relembrarLacuna,
  excluirLacuna,
  alternarFavorita,
  sinalizar,
  removerSinalizacao
};
