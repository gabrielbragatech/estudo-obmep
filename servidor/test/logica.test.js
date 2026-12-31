'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { criarAmbiente, APP } = require('./ajuda');
const treino = require('../lib/treino');
const simulado = require('../lib/simulado');
const importar = require('../lib/importar');
const agenda = require('../lib/agenda');
const evolucao = require('../lib/evolucao');
const resumo = require('../lib/resumo');
const caderno = require('../lib/caderno');
const protocolos = require('../lib/protocolos');
const ideias = require('../lib/ideias');
const historico = require('../lib/historico');
const rotas = require('../lib/rotas');

// Simulado só no fim de semana: os testes de simulado começam num sábado.
const SABADO = { dia: '2026-10-03', ms: Date.UTC(2026, 9, 3, 15, 0, 0) };

const SEED = fs.readFileSync(path.join(APP, 'servidor', 'seed', 'caderno-claude-ai.txt'), 'utf8');

function responder(amb, idx, certo, conf, segundos) {
  const { ctx } = amb;
  treino.iniciarItem(ctx, idx);
  amb.avancarSegundos(segundos || 120);
  const it = ctx.store.get('sessao').itens[idx];
  const q = it.questao ? ctx.catalogo.questao(it.questao) : null;
  if (!q) return treino.responderItem(ctx, idx, { autoavaliacao: certo ? (conf === 'duvida' ? 'duvida' : 'ok') : 'erro' });
  const errada = ['A', 'B', 'C', 'D', 'E'].find((l) => l !== q.gabarito);
  return treino.responderItem(ctx, idx, { resposta: certo ? q.gabarito : errada, confianca: conf || 'certeza' });
}

test('catálogo: 19 provas, 380 questões, gabaritos e recortes completos', () => {
  const amb = criarAmbiente();
  const { catalogo } = amb.ctx;
  assert.strictEqual(catalogo.provas.size, 19);
  assert.strictEqual(catalogo.questoes.size, 380);
  for (const q of catalogo.questoes.values()) {
    assert.ok(['A', 'B', 'C', 'D', 'E'].includes(q.gabarito), q.id);
    assert.ok(Array.isArray(q.recorte) && q.recorte.length >= 1, q.id);
    assert.ok(Array.isArray(q.solucaoRecorte) && q.solucaoRecorte.length >= 1, q.id);
    assert.ok(catalogo.familia(q.familia), `${q.id} família`);
    assert.strictEqual(catalogo.familia(q.familia).assunto, q.assunto, `${q.id} assunto`);
    for (const [p, x0, y0, x1, y1] of q.recorte) {
      assert.ok(p >= 1 && x0 < x1 && y0 < y1 && x0 >= 0 && x1 <= 1 && y0 >= 0 && y1 <= 1, `${q.id} recorte`);
    }
  }
  const g2011 = catalogo.provas.get('obmep-n3-f1-2011').questoes.map((q) => q.gabarito).join('');
  assert.strictEqual(g2011, 'BBDDECEEAADCEADDCEBD');
  const res = catalogo.reservadas(amb.ctx.store.get('config'));
  assert.deepStrictEqual(Array.from(res).map((id) => catalogo.prova(id).ano).sort(), [2014, 2015, 2016, 2017, 2018, 2019, 2022, 2023, 2024, 2025]);
  amb.limpar();
});

test('importação do caderno antigo: 5 erros, 4 feitas, 1 lacuna; repetir não duplica', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  const v = importar.validar(ctx, SEED);
  assert.ok(v.ok, JSON.stringify(v.problemas));
  assert.deepStrictEqual(v.contagem, { erros: 5, feitas: 4, lacunas: 0, protocolos: 0, ideias: 0, segunda: 0, duplicados: 0 }); // segunda: regra 21c (29/12/2026)
  const r = importar.aplicar(ctx, SEED);
  assert.strictEqual(r.importados, 9);
  const erros = ctx.store.get('erros');
  assert.strictEqual(erros.length, 5);
  const q11 = erros.find((e) => e.origemId === 'obmep2011-1f-n3-q11');
  assert.strictEqual(q11.questao, 'obmep-n3-f1-2011-q11');
  assert.strictEqual(q11.proxima, '2026-10-05');
  assert.strictEqual(q11.etapa, 1);
  const ext = erros.find((e) => e.origemId === 'obm2011-2f-n3-pb3');
  assert.strictEqual(ext.questao, null);
  assert.strictEqual(ext.familia, 'al-2grau-polinomios');
  assert.strictEqual(ctx.store.get('lacunas').length, 1);
  assert.strictEqual(ctx.store.get('lacunas')[0].tema, 'Teorema do fator: raízes de P(x) − k');
  const t19 = ctx.store.get('tentativas').find((t) => t.origemId === 'obmep2011-1f-n3-q19');
  assert.strictEqual(t19.questao, 'obmep-n3-f1-2011-q19');
  assert.ok(treino.vistas(ctx).has('obmep-n3-f1-2011-q19'));
  const v2 = importar.validar(ctx, SEED);
  assert.ok(v2.ok);
  assert.strictEqual(v2.contagem.duplicados, 9);
  const r2 = importar.aplicar(ctx, SEED);
  assert.strictEqual(r2.importados, 0);
  assert.strictEqual(ctx.store.get('erros').length, 5);
  amb.limpar();
});

test('importação inválida não grava nada', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  const ruim = 'CADERNO-IMPORT v1\n{"erros":[{"id":"x1","questao":"OBMEP 2009 Q3","tipos":["Conta"],"quebrou":"a","data":"2026-09-30"},{"id":"x2","questao":"Y","tipos":["Nada"],"quebrou":"","data":"30/09/2026"}]}';
  const v = importar.validar(ctx, ruim);
  assert.strictEqual(v.ok, false);
  assert.ok(v.problemas.length >= 3);
  assert.throws(() => importar.aplicar(ctx, ruim));
  assert.strictEqual(ctx.store.get('erros').length, 0);
  assert.strictEqual(importar.validar(ctx, 'bom dia').ok, false);
  assert.strictEqual(importar.validar(ctx, 'CADERNO-IMPORT v1\n{"erros": [ }').ok, false);
  const cercado = '```\nCADERNO-IMPORT v1\n{"feitas":[{"id":"f1","questao":"OBMEP 2008 · 1ª fase N3 · Q4","data":"2026-09-30","resultado":"acerto"}]}\n```';
  const v3 = importar.validar(ctx, cercado);
  assert.ok(v3.ok, JSON.stringify(v3));
  assert.strictEqual(v3.itens[0].catalogo, 'obmep-n3-f1-2008-q04');
  amb.limpar();
});

test('sessão normal: revisões vencidas (até metade) + irmãs da mesma família + novas; nada reservado nem repetido', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  importar.aplicar(ctx, SEED);
  amb.avancarDias(6); // 2026-10-06: vencem as 5
  const s = treino.criarSessao(ctx, { modo: 'normal' });
  const tipos = s.itens.map((i) => i.tipo);
  assert.strictEqual(s.itens.length, 5);
  assert.strictEqual(tipos.filter((t) => t === 'revisao').length, 2);
  assert.strictEqual(tipos.filter((t) => t === 'irma').length, 2);
  assert.strictEqual(tipos.filter((t) => t === 'nova').length, 1);
  const res = ctx.catalogo.reservadas(ctx.store.get('config'));
  for (const it of s.itens) {
    if (it.tipo === 'revisao') continue;
    const q = ctx.catalogo.questao(it.questao);
    assert.ok(!res.has(q.prova), 'não usa prova reservada');
    assert.ok(!['obmep-n3-f1-2011-q06', 'obmep-n3-f1-2011-q11', 'obmep-n3-f1-2011-q17', 'obmep-n3-f1-2011-q19'].includes(q.id));
    if (it.tipo === 'irma') {
      const e = ctx.store.get('erros').find((x) => x.id === it.erro);
      const fam = e.familia || ctx.catalogo.questao(e.questao).familia;
      assert.ok(q.familia === fam || q.familia2 === fam, 'irmã da mesma família');
      const posRev = s.itens.findIndex((x) => x.tipo === 'revisao' && x.erro === it.erro);
      assert.ok(posRev >= 0 && posRev < it.idx, 'irmã depois da revisão');
    }
  }
  amb.limpar();
});

test('roteamento: certa com certeza some; dúvida vai para revisão; erro exige registro e cria lacuna em Conceito', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  treino.criarSessao(ctx, { modo: 'normal', tamanho: 3 });
  let s = ctx.store.get('sessao');
  assert.strictEqual(s.itens.length, 3);
  responder(amb, 0, true, 'certeza', 200);
  assert.strictEqual(ctx.store.get('sessao').itens[0].roteamento.tipo, 'feita');
  assert.strictEqual(ctx.store.get('erros').length, 0);
  responder(amb, 1, true, 'duvida', 200);
  const it1 = ctx.store.get('sessao').itens[1];
  assert.strictEqual(it1.roteamento.tipo, 'revisar');
  assert.strictEqual(ctx.store.get('erros')[0].motivo, 'duvida');
  assert.strictEqual(ctx.store.get('erros')[0].proxima, '2026-10-07');
  responder(amb, 2, false, 'certeza', 500);
  const it2 = ctx.store.get('sessao').itens[2];
  assert.strictEqual(it2.roteamento.tipo, 'registrar');
  assert.ok(it2.pendenteRegistro);
  assert.strictEqual(ctx.store.get('sessao').concluida, false);
  const e = ctx.store.get('erros').find((x) => x.id === it2.erroAlvo);
  assert.deepStrictEqual(e.tipos, ['Tempo']);
  assert.throws(() => treino.registrar(ctx, e.id, { tipos: ['Conceito'], quebrou: '' }), /onde quebrou/);
  treino.registrar(ctx, e.id, { tipos: ['Conceito', 'Tempo'], quebrou: 'Não sabia a fórmula', reflexo: 'x → y' });
  assert.strictEqual(ctx.store.get('sessao').concluida, true);
  assert.strictEqual(ctx.store.get('lacunas').length, 1);
  assert.strictEqual(ctx.store.get('erros').find((x) => x.id === e.id).incompleto, false);
  amb.limpar();
});

test('revisão: 7 → 21 → resolvido; dúvida repete a etapa; erro volta à etapa 1', () => {
  const e = agenda.novoErro({ questao: 'x', data: '2026-09-30' });
  assert.strictEqual(e.proxima, '2026-10-07');
  agenda.aplicarRevisao(e, 'duvida', '2026-10-07');
  assert.strictEqual(e.etapa, 1);
  assert.strictEqual(e.proxima, '2026-10-14');
  agenda.aplicarRevisao(e, 'ok', '2026-10-14');
  assert.strictEqual(e.etapa, 2);
  assert.strictEqual(e.proxima, '2026-11-04');
  agenda.aplicarRevisao(e, 'duvida', '2026-11-04');
  assert.strictEqual(e.proxima, '2026-11-25');
  agenda.aplicarRevisao(e, 'erro', '2026-11-25');
  assert.strictEqual(e.etapa, 1);
  assert.strictEqual(e.proxima, '2026-12-02');
  agenda.aplicarRevisao(e, 'ok', '2026-12-02');
  agenda.aplicarRevisao(e, 'ok', '2026-12-23');
  assert.strictEqual(e.status, 'resolvido');
  assert.strictEqual(e.proxima, null);
  assert.strictEqual(e.historico.length, 6);
});

test('revisão pelo app: fora do tempo conta como dúvida; externa usa autoavaliação', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  importar.aplicar(ctx, SEED);
  amb.avancarDias(6);
  const s = treino.criarSessao(ctx, { modo: 'normal', tamanho: 10 });
  const revs = s.itens.filter((i) => i.tipo === 'revisao');
  assert.strictEqual(revs.length, 5);
  const cat = revs.find((i) => i.questao);
  const ext = revs.find((i) => !i.questao);
  responder(amb, cat.idx, true, 'certeza', 600);
  const eCat = ctx.store.get('erros').find((x) => x.id === cat.erro);
  assert.strictEqual(eCat.historico[0].resultado, 'duvida');
  assert.strictEqual(eCat.etapa, 1);
  responder(amb, ext.idx, true, 'certeza', 60);
  const eExt = ctx.store.get('erros').find((x) => x.id === ext.erro);
  assert.strictEqual(eExt.etapa, 2);
  assert.strictEqual(eExt.proxima, '2026-10-27');
  amb.limpar();
});

test('dia mínimo: 2 questões da faixa 1; treino livre respeita filtros e não entra no tempo', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  const s = treino.criarSessao(ctx, { modo: 'minimo' });
  assert.strictEqual(s.itens.length, 2);
  for (const it of s.itens) assert.strictEqual(ctx.catalogo.questao(it.questao).faixa, 1);
  const l = treino.criarSessao(ctx, { modo: 'livre', filtros: { assuntos: ['geometria'], faixas: [3], quantidade: 4 } });
  assert.strictEqual(l.itens.length, 4);
  for (const it of l.itens) {
    const q = ctx.catalogo.questao(it.questao);
    assert.strictEqual(q.assunto, 'geometria');
    assert.strictEqual(q.faixa, 3);
  }
  responder(amb, 0, true, 'certeza', 3000);
  const t = ctx.store.get('tentativas').slice(-1)[0];
  assert.strictEqual(t.contaTempo, false);
  assert.strictEqual(ctx.store.get('sessao').itens[0].roteamento.tipo, 'feita');
  amb.limpar();
});

test('sessão trocada no meio: questão começada conta como vista (abandonada)', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  const s = treino.criarSessao(ctx, { modo: 'normal', tamanho: 3 });
  treino.iniciarItem(ctx, 0);
  const qid = s.itens[0].questao;
  treino.criarSessao(ctx, { modo: 'normal', tamanho: 3 });
  const ab = ctx.store.get('tentativas').find((t) => t.abandonada);
  assert.strictEqual(ab.questao, qid);
  assert.ok(treino.vistas(ctx).has(qid));
  assert.ok(!ctx.store.get('sessao').itens.some((i) => i.questao === qid));
  amb.limpar();
});

test('faixa sobe com mais de 80% nas últimas 20 e desce com menos de 70%', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  let certas = 0;
  for (let k = 0; k < 4; k++) {
    treino.criarSessao(ctx, { modo: 'normal', tamanho: 5 });
    for (let i = 0; i < 5; i++) {
      responder(amb, i, true, 'certeza', 100);
      certas++;
    }
  }
  assert.strictEqual(certas, 20);
  assert.strictEqual(ctx.store.get('config').faixa.atual, 2);
  for (let k = 0; k < 4; k++) {
    treino.criarSessao(ctx, { modo: 'normal', tamanho: 5 });
    for (let i = 0; i < 5; i++) {
      const it = ctx.store.get('sessao').itens[i];
      assert.strictEqual(ctx.catalogo.questao(it.questao).faixa, 2);
      responder(amb, i, i === 0, 'certeza', 100);
      const cur = ctx.store.get('sessao').itens[i];
      if (cur.pendenteRegistro) treino.registrar(ctx, cur.erroAlvo, { tipos: ['Conta'], quebrou: 'errei a conta final' });
    }
  }
  assert.strictEqual(ctx.store.get('config').faixa.atual, 1);
  amb.limpar();
});

test('simulado: entrega corrige, cria itens a analisar e marca as questões como vistas', () => {
  const amb = criarAmbiente(SABADO);
  const { ctx } = amb;
  const sit = simulado.situacao(ctx);
  assert.strictEqual(sit.vencido, true);
  assert.strictEqual(ctx.catalogo.prova(sit.sugestao).ano, 2014);
  const sim = simulado.iniciar(ctx, sit.sugestao);
  const p = ctx.catalogo.prova(sim.prova);
  for (const q of p.questoes.slice(0, 10)) simulado.marcar(ctx, sim.id, q.n, q.gabarito);
  simulado.marcar(ctx, sim.id, 11, 'branco');
  const q12 = p.questoes[11];
  simulado.marcar(ctx, sim.id, 12, ['A', 'B', 'C', 'D', 'E'].find((l) => l !== q12.gabarito));
  amb.avancarSegundos(3600);
  const fim = simulado.entregar(ctx, sim.id);
  assert.strictEqual(fim.acertos, 10);
  assert.strictEqual(fim.segundos, 3600);
  const analisar = ctx.store.get('erros').filter((e) => e.status === 'analisar');
  assert.strictEqual(analisar.length, 10);
  assert.ok(treino.vistas(ctx).has(q12.id));
  treino.registrar(ctx, analisar[0].id, { tipos: ['Conta'], quebrou: 'errei a conta' });
  const e0 = ctx.store.get('erros').find((e) => e.id === analisar[0].id);
  assert.strictEqual(e0.status, 'ativo');
  assert.strictEqual(e0.proxima, '2026-10-10');
  assert.throws(() => simulado.iniciar(ctx, sim.prova), /não está disponível/);
  const s2 = simulado.situacao(ctx);
  assert.strictEqual(s2.vencido, false);
  assert.strictEqual(s2.proximo, '2026-10-18');
  amb.limpar();
});

test('simulado esquecido aberto é entregue sozinho quando o tempo acaba', () => {
  const amb = criarAmbiente(SABADO);
  const { ctx } = amb;
  const sim = simulado.iniciar(ctx, simulado.situacao(ctx).sugestao);
  simulado.marcar(ctx, sim.id, 1, 'A');
  amb.avancarSegundos(151 * 60 + 100);
  const r = simulado.verificarTempo(ctx);
  assert.ok(r && r.status === 'entregue' && r.automatico);
  assert.strictEqual(r.segundos, 150 * 60);
  amb.limpar();
});

test('evolução, resumo da semana e lacunas', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  importar.aplicar(ctx, SEED);
  treino.criarSessao(ctx, { modo: 'normal', tamanho: 4 });
  responder(amb, 0, true, 'certeza', 100);
  responder(amb, 1, false, 'chute', 100);
  const it = ctx.store.get('sessao').itens[1];
  treino.registrar(ctx, it.erroAlvo, { tipos: ['Leitura'], quebrou: 'li errado', reflexo: 'Ler duas vezes → sublinhar a pergunta' });
  const ev = evolucao.calcular(ctx);
  // 4 feitas + 5 erros do chat (erro do chat também é questão feita) + 2 do treino
  assert.strictEqual(ev.total.questoes, 11);
  assert.ok(ev.porAssunto.some((a) => a.n > 0));
  const txt = resumo.gerar(ctx, 7).texto;
  assert.ok(txt.includes('RESUMO DO ESTUDO'));
  assert.ok(txt.includes('li errado'));
  assert.ok(txt.includes('Teorema do fator'));
  const lac = ctx.store.get('lacunas')[0];
  assert.throws(() => caderno.atualizarLacuna(ctx, lac.id, { status: 'fechada', resumo: '' }), /resumo/);
  assert.throws(() => caderno.atualizarLacuna(ctx, lac.id, { status: 'fechada', resumo: '1\n2\n3\n4' }), /3 linhas/);
  const l2 = caderno.atualizarLacuna(ctx, lac.id, { status: 'fechada', resumo: 'P(r)=k ⇒ (x−r) divide P(x)−k.' });
  assert.strictEqual(l2.revisar, '2026-10-21');
  const l3 = caderno.relembrarLacuna(ctx, lac.id, false);
  assert.strictEqual(l3.status, 'estudando');
  amb.limpar();
});

test('gravação: arquivo danificado é recuperado do .bak', () => {
  const amb = criarAmbiente();
  const { ctx, raiz } = amb;
  importar.aplicar(ctx, SEED);
  ctx.store.salvar('erros');
  const arq = path.join(raiz, 'dados', 'erros.json');
  fs.writeFileSync(arq, '{ quebrado');
  const { Store } = require('../lib/store');
  const s2 = new Store(raiz);
  s2.carregar();
  assert.strictEqual(s2.get('erros').length, 5);
  assert.ok(s2.avisos.some((a) => a.includes('danificado')));
  amb.limpar();
});

test('simulado: de 15 em 15 dias, só nos dias permitidos (sábado e domingo), prova à escolha e sem questão do treino aberta', () => {
  const amb = criarAmbiente(SABADO);
  const { ctx } = amb;
  const s1 = simulado.iniciar(ctx, simulado.situacao(ctx).sugestao);
  amb.avancarSegundos(600);
  simulado.entregar(ctx, s1.id);
  let sit = simulado.situacao(ctx);
  assert.strictEqual(sit.vencido, false);
  assert.strictEqual(sit.proximo, '2026-10-18');
  assert.throws(() => simulado.iniciar(ctx, sit.sugestao), /liberado em 18\/10/);
  amb.avancarDias(16); // 2026-10-19, segunda
  sit = simulado.situacao(ctx);
  assert.strictEqual(sit.vencido, true);
  assert.strictEqual(sit.hojePermitido, false);
  assert.strictEqual(sit.podeComecar, false);
  assert.strictEqual(sit.proximoDiaProva, '2026-10-24');
  assert.throws(() => simulado.iniciar(ctx, sit.sugestao), /sábado e domingo/);
  amb.avancarDias(5); // 2026-10-24, sábado
  sit = simulado.situacao(ctx);
  assert.strictEqual(sit.podeComecar, true);
  assert.strictEqual(sit.atrasado, 6);
  assert.throws(() => simulado.iniciar(ctx, s1.prova), /não está disponível/);
  const outra = sit.fila[1];
  treino.criarSessao(ctx, { modo: 'normal', tamanho: 2 });
  treino.iniciarItem(ctx, 0);
  assert.throws(() => simulado.iniciar(ctx, outra), /cronômetro ligado/);
  treino.encerrar(ctx);
  const s2 = simulado.iniciar(ctx, outra);
  assert.strictEqual(s2.foraDaOrdem, true);
  amb.limpar();
});

test('trava: descartar simulado só nos primeiros 15 minutos; treino bloqueado durante o simulado', () => {
  const amb = criarAmbiente(SABADO);
  const { ctx } = amb;
  const s = simulado.iniciar(ctx, simulado.situacao(ctx).sugestao);
  assert.throws(() => treino.criarSessao(ctx, { modo: 'normal' }), /simulado em andamento/);
  amb.avancarSegundos(16 * 60);
  assert.throws(() => simulado.descartar(ctx, s.id), /primeiros 15/);
  simulado.entregar(ctx, s.id);
  const s2ok = treino.criarSessao(ctx, { modo: 'normal', tamanho: 2 });
  assert.ok(s2ok.itens.length);
  amb.limpar();
});

test('registro do erro não trava: "registrar depois" segue o treino e deixa pendência; registro curto ou data passada recusados', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  treino.criarSessao(ctx, { modo: 'normal', tamanho: 3 });
  responder(amb, 0, false, 'certeza', 100);
  const alvo = ctx.store.get('sessao').itens[0].erroAlvo;
  assert.strictEqual(treino.bloqueioTreino(ctx), null);
  treino.adiarRegistro(ctx, 0);
  const s = ctx.store.get('sessao');
  assert.strictEqual(s.itens[0].pendenteRegistro, false);
  assert.strictEqual(s.itens[0].registroAdiado, true);
  assert.strictEqual(s.atual, 1);
  assert.deepStrictEqual(treino.registrosPendentes(ctx).map((e) => e.id), [alvo]);
  // encerrar com erro sem registro também não trava
  responder(amb, 1, false, 'certeza', 100);
  treino.encerrar(ctx);
  assert.strictEqual(ctx.store.get('sessao').itens[1].pendenteRegistro, false);
  assert.strictEqual(treino.registrosPendentes(ctx).length, 2);
  assert.ok(treino.criarSessao(ctx, { modo: 'minimo' }).itens.length);
  // completar o registro depois, pelo Caderno
  assert.throws(() => treino.registrar(ctx, alvo, { tipos: ['Conta'], quebrou: 'sei la' }), /pelo menos uma frase/);
  treino.registrar(ctx, alvo, { tipos: ['Outro'], tipoOutro: 'marquei sem ler a alternativa', quebrou: 'Somei 7 + 8 = 16 no último passo.' });
  const e = ctx.store.get('erros').find((x) => x.id === alvo);
  assert.strictEqual(e.incompleto, false);
  assert.strictEqual(e.tipoOutro, 'marquei sem ler a alternativa');
  assert.strictEqual(treino.registrosPendentes(ctx).length, 1);
  assert.throws(() => treino.registrar(ctx, alvo, { proxima: '2026-09-01' }), /passado/);
  assert.throws(() => treino.registrar(ctx, alvo, { quebrou: '' }), /não pode ficar vazio/);
  // editar só a família de um erro pendente não exige o "onde quebrou"
  const pend = treino.registrosPendentes(ctx)[0];
  const fam = ctx.catalogo.familias.values().next().value;
  treino.registrar(ctx, pend.id, { familia: fam.id });
  const ep = ctx.store.get('erros').find((x) => x.id === pend.id);
  assert.strictEqual(ep.familia, fam.id);
  assert.strictEqual(ep.incompleto, true);
  // marcar como resolvido e reabrir
  treino.registrar(ctx, alvo, { acao: 'resolver' });
  assert.strictEqual(ctx.store.get('erros').find((x) => x.id === alvo).status, 'resolvido');
  assert.throws(() => treino.registrar(ctx, alvo, { acao: 'resolver' }), /já está resolvido/);
  treino.registrar(ctx, alvo, { acao: 'reabrir' });
  const e3 = ctx.store.get('erros').find((x) => x.id === alvo);
  assert.strictEqual(e3.status, 'ativo');
  assert.strictEqual(e3.proxima, '2026-10-07');
  amb.limpar();
});

test('modo revisões atrasadas: só revisões vencidas, até o tamanho do bloco', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  importar.aplicar(ctx, SEED);
  assert.throws(() => treino.criarSessao(ctx, { modo: 'revisoes' }), /Nenhuma revisão/);
  amb.avancarDias(6);
  const p = treino.previa(ctx, {});
  assert.strictEqual(p.atrasadas, 3);
  const s = treino.criarSessao(ctx, { modo: 'revisoes', tamanho: 5 });
  assert.strictEqual(s.itens.length, 5);
  assert.ok(s.itens.every((i) => i.tipo === 'revisao'));
  amb.limpar();
});

test('prova reservada com questão já vista sai da fila do simulado; importação com data futura é recusada', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  const t = ctx.store.get('tentativas');
  t.push({ id: 't_x', tipo: 'livre', modo: 'livre', questao: 'obmep-n3-f1-2013-q05', data: '2026-09-30', certo: true });
  ctx.store.salvar('tentativas');
  ctx.store.transacao(['config'], (d) => { d.config.simulado.reservadas = 11; });
  const sit = simulado.situacao(ctx);
  assert.ok(sit.queimadas.includes('obmep-n3-f1-2013'));
  assert.strictEqual(ctx.catalogo.prova(sit.sugestao).ano, 2014);
  const futuro = 'CADERNO-IMPORT v1\n{"erros":[{"id":"f","questao":"X","tipos":["Conta"],"quebrou":"errei a conta","data":"2026-12-01"}]}';
  const v = importar.validar(ctx, futuro);
  assert.strictEqual(v.ok, false);
  assert.ok(v.problemas.join(' ').includes('futuro'));
  amb.limpar();
});

test('treino do dia: conta com 2 respondidas (normal ou mínimo); revisões e livre não contam; treino travado durante o simulado', () => {
  const amb = criarAmbiente(SABADO);
  const { ctx } = amb;
  assert.strictEqual(treino.treinoDoDia(ctx).feito, false);
  treino.criarSessao(ctx, { modo: 'livre', filtros: { quantidade: 2 } });
  responder(amb, 0, true, 'certeza', 100);
  responder(amb, 1, true, 'certeza', 100);
  assert.strictEqual(treino.treinoDoDia(ctx).feito, false);
  treino.criarSessao(ctx, { modo: 'normal', tamanho: 3 });
  responder(amb, 0, true, 'certeza', 100);
  assert.strictEqual(treino.treinoDoDia(ctx).feito, false);
  responder(amb, 1, true, 'certeza', 100);
  const td = treino.treinoDoDia(ctx);
  assert.deepStrictEqual([td.feito, td.feitas, td.certas], [true, 2, 2]);
  const sim = simulado.iniciar(ctx, simulado.situacao(ctx).sugestao);
  assert.throws(() => treino.iniciarItem(ctx, 2), /simulado em andamento/);
  simulado.entregar(ctx, sim.id);
  treino.iniciarItem(ctx, 2);
  amb.avancarDias(1);
  assert.strictEqual(treino.treinoDoDia(ctx).feito, false);
  amb.limpar();
});

test('protocolos: validação, hierarquia (geral → assunto → família), ordem e importação sem duplicar', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  assert.throws(() => protocolos.criar(ctx, { quando: 'sempre que X', area: 'geral', titulo: '', passos: ['a'] }), /título/);
  assert.throws(() => protocolos.criar(ctx, { quando: 'sempre que X', area: 'geral', titulo: 'X', passos: ['  '] }), /pelo menos um passo/);
  assert.throws(() => protocolos.criar(ctx, { quando: 'sempre que X', area: 'quimica', titulo: 'X', passos: ['a'] }), /área/);
  assert.throws(() => protocolos.criar(ctx, { quando: 'sempre que X', area: 'algebra', familia: 'ge-circunferencia', titulo: 'X', passos: ['a'] }), /não é do assunto/);
  const a = protocolos.criar(ctx, { quando: 'sempre que X', area: 'algebra', familia: 'al-equacoes-1grau', titulo: 'Sistema do texto', passos: ['um', 'dois'] });
  const g1 = protocolos.criar(ctx, { quando: 'sempre que X', area: 'geral', titulo: 'Leitura', passos: ['nomear', 'listar'], treino: true });
  const g2 = protocolos.criar(ctx, { quando: 'sempre que X', area: 'geral', titulo: 'Conferir no fim', passos: ['conferir'] });
  const alg = protocolos.criar(ctx, { quando: 'sempre que X', area: 'algebra', titulo: 'Geral de álgebra', passos: ['x'], treino: true });
  assert.strictEqual(alg.treino, false, 'só protocolos gerais aparecem no treino');
  assert.throws(() => protocolos.criar(ctx, { quando: 'sempre que X', area: 'geral', titulo: 'leitura', passos: ['a'] }), /Já existe/);
  let l = protocolos.listar(ctx).map((p) => p.titulo);
  assert.deepStrictEqual(l, ['Leitura', 'Conferir no fim', 'Geral de álgebra', 'Sistema do texto']);
  protocolos.mover(ctx, g2.id, -1);
  l = protocolos.listar(ctx).map((p) => p.titulo);
  assert.deepStrictEqual(l.slice(0, 2), ['Conferir no fim', 'Leitura']);
  assert.strictEqual(protocolos.mover(ctx, g2.id, -1), false);
  protocolos.atualizar(ctx, a.id, { passos: ['um', 'dois', 'três'] });
  assert.strictEqual(protocolos.listar(ctx).find((p) => p.id === a.id).passos.length, 3);
  protocolos.excluir(ctx, g1.id);
  const bloco = `CADERNO-IMPORT v1
{"protocolos":[
 {"id":"prot-leitura","titulo":"Leitura de problemas de texto","area":"geral","quando":"texto longo","passos":["nomear","listar"],"treino":true},
 {"id":"prot-alg","titulo":"Conferir no fim","area":"geral","quando":"q","passos":["repetido pelo título"]},
 {"id":"prot-fam","titulo":"Cercar com desigualdades","area":"Álgebra","familia":"al-desigualdades-extremos","quando":"q","passos":["a","b"]}
]}`;
  const v = importar.validar(ctx, bloco);
  assert.ok(v.ok, JSON.stringify(v.problemas));
  assert.deepStrictEqual([v.contagem.protocolos, v.contagem.duplicados], [2, 1]);
  const r = importar.aplicar(ctx, bloco);
  assert.strictEqual(r.importados, 2);
  assert.strictEqual(importar.aplicar(ctx, bloco).importados, 0);
  const lista = protocolos.listar(ctx);
  assert.ok(lista.find((p) => p.titulo === 'Leitura de problemas de texto').treino);
  assert.strictEqual(lista.find((p) => p.titulo === 'Cercar com desigualdades').familiaNome.length > 0, true);
  assert.ok(!importar.validar(ctx, 'CADERNO-IMPORT v1 {"protocolos":[{"id":"z","titulo":"a","area":"marte","quando":"q","passos":["x"]}]}').ok);
  assert.throws(() => protocolos.criar(ctx, { area: 'geral', titulo: 'Sem gatilho', passos: ['a'] }), /quando usar/i);
  assert.ok(!importar.validar(ctx, 'CADERNO-IMPORT v1 {"protocolos":[{"id":"sem-quando","titulo":"b","passos":["x"]}]}').ok);
  const upd = `CADERNO-IMPORT v1
{"protocolos":[
 {"id":"prot-leitura","acao":"atualizar","titulo":"Ler enunciado de texto","passos":["um","dois","três"]},
 {"id":"x-remove","acao":"remover","alvo":"Conferir no fim"}
]}`;
  const vu = importar.validar(ctx, upd);
  assert.ok(vu.ok, JSON.stringify(vu.problemas));
  importar.aplicar(ctx, upd);
  const depois = protocolos.listar(ctx);
  assert.ok(depois.find((p) => p.titulo === 'Ler enunciado de texto' && p.passos.length === 3 && p.treino && p.quando === 'texto longo'));
  assert.ok(!depois.find((p) => p.titulo === 'Conferir no fim'));
  assert.ok(!importar.validar(ctx, 'CADERNO-IMPORT v1 {"protocolos":[{"id":"nao-existe","acao":"atualizar","passos":["x"]}]}').ok);
  amb.limpar();
});

test('ideias: tema obrigatório, tema sem duplicar grafia, ligação com protocolos (inclusive do mesmo bloco) e edição pelo chat', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  assert.throws(() => ideias.criar(ctx, { area: 'geral', texto: 'x' }), /tema/);
  assert.throws(() => ideias.criar(ctx, { area: 'geral', tema: 'T' }), /Escreva a ideia/);
  const a = ideias.criar(ctx, { area: 'geral', tema: 'Metacognição', texto: 'Observar a própria mente.' });
  const b = ideias.criar(ctx, { area: 'geral', tema: 'metacognicao', texto: 'Outra ideia.' });
  assert.strictEqual(b.tema, 'Metacognição', 'reaproveita a grafia do tema existente');
  assert.throws(() => ideias.criar(ctx, { area: 'geral', tema: 'X', texto: 'observar a propria mente.' }), /já está guardada/);
  ideias.mover(ctx, b.id, -1);
  assert.deepStrictEqual(ideias.listar(ctx).map((x) => x.texto), ['Outra ideia.', 'Observar a própria mente.']);
  const bloco = `CADERNO-IMPORT v1
{"protocolos":[{"id":"prot-travou","titulo":"Travou? Troque a perspectiva","area":"geral","quando":"q","passos":["p1"]}],
 "ideias":[
  {"id":"ideia-perspectiva","area":"geral","tema":"Metacognição","texto":"Travou? Cheque a perspectiva.","protocolos":["prot-travou","não existe"]},
  {"id":"ideia-comb","area":"combinatoria","tema":"Meu sistema de contagem","texto":"Lógica proposicional destravou a combinatória."}
 ]}`;
  const v = importar.validar(ctx, bloco);
  assert.ok(v.ok, JSON.stringify(v.problemas));
  assert.strictEqual(v.contagem.ideias, 2);
  assert.ok(v.avisos.some((x) => /não existe/.test(x)));
  importar.aplicar(ctx, bloco);
  const prot = protocolos.listar(ctx).find((p) => p.titulo === 'Travou? Troque a perspectiva');
  const ideia = ideias.listar(ctx).find((x) => x.texto === 'Travou? Cheque a perspectiva.');
  assert.deepStrictEqual(ideia.protocolos, [prot.id]);
  assert.strictEqual(ideia.protocolosLigados[0].titulo, 'Travou? Troque a perspectiva');
  assert.ok(ideias.porProtocolo(ctx)[prot.id].length === 1);
  assert.strictEqual(importar.aplicar(ctx, bloco).importados, 0, 'não duplica');
  const upd = 'CADERNO-IMPORT v1 {"ideias":[{"id":"ideia-comb","acao":"atualizar","pratica":"Usar em toda contagem."},{"id":"z","acao":"remover","alvo":"' + a.id + '"}]}';
  const vu = importar.validar(ctx, upd);
  assert.ok(vu.ok, JSON.stringify(vu.problemas));
  importar.aplicar(ctx, upd);
  const l = ideias.listar(ctx);
  assert.strictEqual(l.find((x) => x.origemId === 'ideia-comb').pratica, 'Usar em toda contagem.');
  assert.ok(!l.find((x) => x.id === a.id));
  assert.ok(!importar.validar(ctx, 'CADERNO-IMPORT v1 {"ideias":[{"id":"q","texto":"sem tema"}]}').ok);
  amb.limpar();
});

test('pausa: o cronômetro para e a questão fica guardada; o tempo parado não conta', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  treino.criarSessao(ctx, { modo: 'normal', tamanho: 2 });
  treino.pausarItem(ctx, 1); // questão ainda não começada: nada muda
  assert.strictEqual(ctx.store.get('sessao').itens[1].pausadoEm, undefined);
  treino.iniciarItem(ctx, 0);
  amb.avancarSegundos(100);
  treino.pausarItem(ctx, 0);
  treino.pausarItem(ctx, 0); // pausar de novo não muda nada
  assert.ok(treino.sessaoPublica(ctx).itens[0].pausadoEm);
  amb.avancarSegundos(3600);
  treino.retomarItem(ctx, 0);
  amb.avancarSegundos(50);
  treino.pausarItem(ctx, 0);
  amb.avancarSegundos(500);
  const it = ctx.store.get('sessao').itens[0];
  const q = ctx.catalogo.questao(it.questao);
  treino.responderItem(ctx, 0, { resposta: q.gabarito, confianca: 'certeza' });
  const t = ctx.store.get('tentativas').slice(-1)[0];
  assert.strictEqual(t.segundos, 150);
  assert.strictEqual(t.noTempo, true);
  const it2 = ctx.store.get('sessao').itens[0];
  assert.strictEqual(it2.pausadoEm, undefined);
  assert.strictEqual(it2.pausas, 2);
  amb.limpar();
});

test('configurações: teto de tempo, intervalos da agenda e limites da faixa', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  assert.throws(() => rotas.atualizarConfig(ctx, { treino: { teto: 100 } }), /3:00 a 20:00/);
  assert.throws(() => rotas.atualizarConfig(ctx, { agenda: { etapa1: 10, etapa2: 9 } }), /depois da 1ª/);
  assert.throws(() => rotas.atualizarConfig(ctx, { faixa: { sobe: 60, desce: 65 } }), /menor que o limite para subir/);
  rotas.atualizarConfig(ctx, { treino: { teto: 180 }, agenda: { etapa1: 5, etapa2: 12 }, faixa: { sobe: 60, desce: 40, janela: 10 } });
  // teto 3:00: certa com certeza em 3:20 vira "fora do tempo"
  treino.criarSessao(ctx, { modo: 'normal', tamanho: 5 });
  assert.strictEqual(treino.sessaoPublica(ctx).itens[0].questao.teto, 180);
  responder(amb, 0, true, 'certeza', 200);
  const it0 = ctx.store.get('sessao').itens[0];
  assert.deepStrictEqual([it0.roteamento.tipo, it0.roteamento.motivo], ['revisar', 'tempo']);
  const e = ctx.store.get('erros').find((x) => x.id === it0.erroAlvo);
  assert.deepStrictEqual(e.tipos, ['Tempo']);
  assert.strictEqual(e.proxima, '2026-10-05');
  // faixa: 10 novas com 7 certas (70% > 60%) sobem para a faixa 2
  for (let i = 1; i < 5; i++) responder(amb, i, i !== 4, 'certeza', 100);
  treino.criarSessao(ctx, { modo: 'normal', tamanho: 5 });
  for (let i = 0; i < 5; i++) responder(amb, i, i < 3, 'certeza', 100);
  const cfg = ctx.store.get('config');
  assert.strictEqual(cfg.faixa.atual, 2);
  assert.strictEqual(cfg.faixa.mudancas.slice(-1)[0].acerto, 70);
  // agenda: revisão certa vai para a 2ª etapa com o intervalo novo
  amb.avancarDias(5);
  treino.criarSessao(ctx, { modo: 'revisoes', tamanho: 12 });
  const ses = ctx.store.get('sessao');
  const idx = ses.itens.findIndex((x) => x.erro === e.id);
  responder(amb, idx, true, 'certeza', 100);
  const e2 = ctx.store.get('erros').find((x) => x.id === e.id);
  assert.strictEqual(e2.etapa, 2);
  assert.strictEqual(e2.proxima, '2026-10-17');
  amb.limpar();
});

test('histórico: corrigir marcação no treino tira o erro do caderno; certa → errada cria o registro', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  treino.criarSessao(ctx, { modo: 'normal', tamanho: 3 });
  responder(amb, 0, false, 'certeza', 100);
  const it0 = ctx.store.get('sessao').itens[0];
  const q0 = ctx.catalogo.questao(it0.questao);
  assert.ok(it0.pendenteRegistro);
  const pub = treino.sessaoPublica(ctx).itens[0];
  assert.strictEqual(pub.registro.marcacao.resposta, pub.resultado.resposta);
  assert.throws(() => historico.corrigir(ctx, it0.tentativa, { resposta: pub.resultado.resposta, confianca: 'certeza' }), /Nada mudou/);
  const r = historico.corrigir(ctx, it0.tentativa, { resposta: q0.gabarito, confianca: 'certeza', motivo: 'cliquei na letra errada' });
  assert.strictEqual(r.roteamento.tipo, 'feita');
  assert.strictEqual(ctx.store.get('erros').length, 0);
  const t0 = ctx.store.get('tentativas').find((t) => t.id === it0.tentativa);
  assert.strictEqual(t0.certo, true);
  assert.strictEqual(t0.corrigida.de.certo, false);
  assert.strictEqual(t0.corrigida.motivo, 'cliquei na letra errada');
  assert.strictEqual(ctx.store.get('sessao').itens[0].pendenteRegistro, false);
  responder(amb, 1, true, 'certeza', 100);
  const it1 = ctx.store.get('sessao').itens[1];
  const q1 = ctx.catalogo.questao(it1.questao);
  const errada = ['A', 'B', 'C', 'D', 'E'].find((l) => l !== q1.gabarito);
  const r2 = historico.corrigir(ctx, it1.tentativa, { resposta: errada, confianca: 'certeza' });
  assert.strictEqual(r2.roteamento.tipo, 'registrar');
  const e1 = ctx.store.get('erros').find((e) => e.origemId === it1.tentativa);
  assert.ok(e1 && e1.incompleto && e1.motivo === 'erro');
  const h = historico.listar(ctx);
  assert.strictEqual(h.itens.length, 2);
  assert.ok(h.itens.every((x) => x.corrigida && x.origem === 'app'));
  amb.limpar();
});

test('histórico: corrigir a revisão mais recente refaz a agenda', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  importar.aplicar(ctx, SEED);
  amb.avancarDias(6);
  const s = treino.criarSessao(ctx, { modo: 'revisoes', tamanho: 5 });
  const rev = s.itens.find((i) => i.questao);
  responder(amb, rev.idx, false, 'certeza', 100);
  const e = ctx.store.get('erros').find((x) => x.id === rev.erro);
  assert.strictEqual(e.historico.slice(-1)[0].resultado, 'erro');
  const tId = ctx.store.get('sessao').itens[rev.idx].tentativa;
  historico.corrigir(ctx, tId, { resposta: ctx.catalogo.questao(rev.questao).gabarito, confianca: 'certeza' });
  const e2 = ctx.store.get('erros').find((x) => x.id === rev.erro);
  assert.strictEqual(e2.historico.length, 1);
  assert.strictEqual(e2.historico[0].resultado, 'ok');
  assert.strictEqual(e2.etapa, 2);
  assert.strictEqual(e2.proxima, ctx.somarDias(ctx.hoje(), 21));
  amb.limpar();
});

test('histórico: corrigir marcação no simulado recalcula acertos e itens a analisar', () => {
  const amb = criarAmbiente(SABADO);
  const { ctx } = amb;
  const sim = simulado.iniciar(ctx, simulado.situacao(ctx).sugestao);
  const p = ctx.catalogo.prova(sim.prova);
  const q1 = p.questoes[0];
  simulado.marcar(ctx, sim.id, q1.n, ['A', 'B', 'C', 'D', 'E'].find((l) => l !== q1.gabarito));
  amb.avancarSegundos(600);
  assert.strictEqual(simulado.entregar(ctx, sim.id).acertos, 0);
  assert.strictEqual(ctx.store.get('erros').filter((e) => e.status === 'analisar').length, 20);
  const e1 = ctx.store.get('erros').find((e) => e.questao === q1.id);
  assert.ok(treino.registroPublico(ctx, e1).marcacao);
  const t = ctx.store.get('tentativas').find((x) => x.tipo === 'simulado' && x.questao === q1.id);
  historico.corrigir(ctx, t.id, { resposta: q1.gabarito });
  assert.strictEqual(ctx.store.get('simulados').find((x) => x.id === sim.id).acertos, 1);
  assert.strictEqual(ctx.store.get('erros').filter((e) => e.status === 'analisar').length, 19);
  assert.throws(() => historico.excluir(ctx, t.id), /simulado/);
  amb.limpar();
});

test('histórico: questão do chat (corrigir, excluir, registrar à mão); erro do chat conta como questão feita, sem duplicar', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  importar.aplicar(ctx, SEED);
  const erradasChat = () => ctx.store.get('tentativas').filter((t) => t.tipo === 'chat' && t.certo === false).length;
  assert.strictEqual(erradasChat(), 6); // 5 erros + a 2011 Q19 (feita errada)
  assert.strictEqual(historico.migrarErrosImportados(ctx), 0);
  // erro importado na versão 1.3 (sem tentativa) ganha uma na migração
  ctx.store.transacao(['erros', 'tentativas'], (d) => {
    const e = d.erros[0];
    d.tentativas = d.tentativas.filter((t) => t.id !== e.tentativaImportada);
    delete e.tentativaImportada;
  });
  assert.strictEqual(erradasChat(), 5);
  assert.strictEqual(historico.migrarErrosImportados(ctx), 1);
  assert.strictEqual(erradasChat(), 6);
  // erro + "feita errada" da mesma questão no mesmo bloco contam uma vez só
  const bloco = 'CADERNO-IMPORT v1\n{"erros":[{"id":"z1","questao":"OBMEP 2010 · 1ª fase N3 · Q8","tipos":["Conta"],"quebrou":"errei a conta final","data":"2026-09-30"}],"feitas":[{"id":"z2","questao":"OBMEP 2010 · 1ª fase N3 · Q8","data":"2026-09-30","resultado":"erro"}]}';
  importar.aplicar(ctx, bloco);
  assert.strictEqual(ctx.store.get('tentativas').filter((t) => t.questao === 'obmep-n3-f1-2010-q08').length, 1);
  // registrada à mão
  const nf = historico.novaFeita(ctx, { catalogo: 'obmep-n3-f1-2009-q04', certo: true });
  assert.ok(treino.vistas(ctx).has('obmep-n3-f1-2009-q04'));
  assert.throws(() => historico.novaFeita(ctx, { rotulo: 'OBM 2010 P1', certo: true, data: '2026-12-01' }), /futuro/);
  assert.throws(() => historico.novaFeita(ctx, { certo: true }), /qual é a questão/);
  historico.corrigir(ctx, nf.tentativa.id, { certo: false });
  assert.strictEqual(ctx.store.get('tentativas').find((t) => t.id === nf.tentativa.id).certo, false);
  historico.excluir(ctx, nf.tentativa.id);
  assert.ok(!ctx.store.get('tentativas').some((t) => t.id === nf.tentativa.id));
  // excluir a questão de um erro do chat junto com o erro
  const e0 = ctx.store.get('erros')[1];
  historico.excluir(ctx, e0.tentativaImportada, { comErro: true });
  assert.ok(!ctx.store.get('erros').some((e) => e.id === e0.id));
  amb.limpar();
});

test('reserva de simulado: migração tira provas queimadas e repõe com inéditas; lista e dias editáveis', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  const vistos = [2006, 2008, 2009, 2010, 2011, 2013, 2014, 2015, 2016, 2019, 2025];
  ctx.store.transacao(['tentativas'], (d) => {
    for (const ano of vistos) d.tentativas.push({ id: `t_${ano}`, tipo: 'chat', modo: 'chat', questao: `obmep-n3-f1-${ano}-q01`, data: '2026-09-30', certo: true });
  });
  const lista = simulado.migrarReserva(ctx);
  assert.deepStrictEqual(lista.map((id) => ctx.catalogo.prova(id).ano), [2005, 2007, 2012, 2017, 2018, 2022, 2023, 2024]);
  assert.strictEqual(simulado.migrarReserva(ctx), null);
  assert.strictEqual(ctx.catalogo.prova(simulado.situacao(ctx).sugestao).ano, 2005);
  assert.ok(treino.poolNovas(ctx, ['obmep-n3-f1']).every((q) => !lista.includes(q.prova)));
  assert.throws(() => rotas.atualizarConfig(ctx, { simulado: { provas: ['obmep-n3-f1-1999'] } }), /desconhecida/);
  rotas.atualizarConfig(ctx, { simulado: { provas: ['obmep-n3-f1-2024', 'obmep-n3-f1-2023'] } });
  assert.strictEqual(ctx.catalogo.prova(simulado.situacao(ctx).sugestao).ano, 2023);
  const st = simulado.statusProvas(ctx);
  assert.strictEqual(st.filter((p) => p.reservada).length, 2);
  assert.strictEqual(st.find((p) => p.ano === 2014).vistas, 1);
  assert.throws(() => rotas.atualizarConfig(ctx, { simulado: { dias: [] } }), /pelo menos um dia/);
  rotas.atualizarConfig(ctx, { simulado: { dias: [3] } }); // quarta-feira
  const sit = simulado.situacao(ctx);
  assert.deepStrictEqual([sit.hojePermitido, sit.podeComecar, sit.diasNomes], [true, true, 'quarta']);
  amb.limpar();
});

test('evolução: período, semana a semana, por origem e acerto limpo; resumo mostra o tipo "Outro"', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  importar.aplicar(ctx, SEED);
  ctx.store.transacao(['tentativas'], (d) => {
    d.tentativas.push({ id: 't_velha', tipo: 'chat', modo: 'chat', questao: null, rotulo: 'OBM 2015 P2', data: '2026-08-01', certo: true });
  });
  treino.criarSessao(ctx, { modo: 'normal', tamanho: 3 });
  responder(amb, 0, true, 'certeza', 100);
  responder(amb, 1, true, 'duvida', 100);
  responder(amb, 2, false, 'certeza', 100);
  const alvo = ctx.store.get('sessao').itens[2].erroAlvo;
  treino.registrar(ctx, alvo, { tipos: ['Outro'], tipoOutro: 'pulei uma linha', quebrou: 'Copiei o enunciado errado na folha.' });
  const ev7 = evolucao.calcular(ctx, { periodo: '7' });
  const evTudo = evolucao.calcular(ctx, {});
  assert.strictEqual(evTudo.total.questoes, ev7.total.questoes + 1);
  const app = ev7.porOrigem.find((o) => o.origem === 'app');
  assert.deepStrictEqual([app.n, app.certos], [3, 2]);
  assert.strictEqual(ev7.porOrigem.find((o) => o.origem === 'chat').n, 9);
  assert.deepStrictEqual([ev7.limpo.n, ev7.limpo.limpas], [3, 1]);
  assert.strictEqual(ev7.semanas.length, 12);
  assert.strictEqual(ev7.semanas[11].inicio, '2026-09-28');
  assert.strictEqual(ev7.semanas[11].app, 3);
  const txt = resumo.gerar(ctx, 7).texto;
  assert.ok(txt.includes('Outro: pulei uma linha'));
  assert.ok(txt.includes('Acerto limpo'));
  assert.ok(txt.includes('Por origem'));
  amb.limpar();
});

test('histórico: corrigir não apaga o que você escreveu; o registro vai para Resolvidos e volta se a correção for desfeita', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  treino.criarSessao(ctx, { modo: 'normal', tamanho: 2 });
  responder(amb, 0, false, 'certeza', 100);
  const it = ctx.store.get('sessao').itens[0];
  treino.registrar(ctx, it.erroAlvo, { tipos: ['Leitura'], quebrou: 'Supus que o mais velho era o outro irmão.', reflexo: 'Idades → tabela antes de concluir' });
  const q = ctx.catalogo.questao(it.questao);
  const letraErrada = ctx.store.get('tentativas').find((t) => t.id === it.tentativa).resposta;
  historico.corrigir(ctx, it.tentativa, { resposta: q.gabarito, confianca: 'certeza' });
  const e = ctx.store.get('erros').find((x) => x.id === it.erroAlvo || x.origemId === it.tentativa);
  assert.ok(e, 'registro com texto não some');
  assert.strictEqual(e.status, 'resolvido');
  assert.ok(e.nota.includes(`letra ${letraErrada}`));
  assert.strictEqual(e.quebrou, 'Supus que o mais velho era o outro irmão.');
  // desfaz: volta a ser errada → o registro reabre na agenda
  historico.corrigir(ctx, it.tentativa, { resposta: letraErrada, confianca: 'certeza' });
  const e2 = ctx.store.get('erros').find((x) => x.id === e.id);
  assert.strictEqual(e2.status, 'ativo');
  assert.strictEqual(e2.proxima, '2026-10-07');
  assert.strictEqual(e2.incompleto, false);
  const t = ctx.store.get('tentativas').find((x) => x.id === it.tentativa);
  assert.strictEqual(t.corrigida.de.resposta, letraErrada);
  assert.strictEqual(t.corrigida.vezes, 2);
  amb.limpar();
});

test('diário: ideias e protocolos por dia; "data" no bloco põe o item no dia certo; edição aparece no dia da edição', () => {
  const amb = criarAmbiente({ dia: '2026-10-08' });
  const { ctx } = amb;
  const diario = require('../lib/diario');
  const bloco = 'CADERNO-IMPORT v1\n' + JSON.stringify({
    protocolos: [{ id: 'prot-x', titulo: 'Protocolo X', area: 'geral', quando: 'Sempre que travar.', passos: ['Faça A com 2 + 2 = 4.'], origem: 'chat', data: '2026-10-06' }],
    ideias: [
      { id: 'ideia-x', area: 'geral', tema: 'Tema', texto: 'Ideia X', pratica: 'Na prova Y', protocolos: ['prot-x'], origem: 'chat', data: '2026-10-06' },
      { id: 'ideia-hoje', area: 'geral', tema: 'Tema', texto: 'Ideia de hoje' }
    ]
  });
  assert.ok(importar.validar(ctx, bloco).ok);
  importar.aplicar(ctx, bloco);
  let d = diario.montar(ctx);
  assert.deepStrictEqual(d.dias.map((x) => x.dia), ['2026-10-08', '2026-10-06']);
  const seis = d.dias.find((x) => x.dia === '2026-10-06');
  assert.deepStrictEqual(seis.contagem, { ideiasNovas: 1, protocolosNovos: 1, editados: 0 });
  assert.strictEqual(seis.itens[0].tipo, 'ideia');
  assert.deepStrictEqual(seis.itens[1].ligados, ['Ideia X']);
  // Futuro é recusado.
  const futuro = 'CADERNO-IMPORT v1\n' + JSON.stringify({ ideias: [{ id: 'f', area: 'geral', tema: 'T', texto: 'Futuro', data: '2026-10-09' }] });
  assert.strictEqual(importar.validar(ctx, futuro).ok, false);
  // Edição pelo bloco com data: aparece como "editado" naquele dia.
  const edit = 'CADERNO-IMPORT v1\n' + JSON.stringify({ protocolos: [{ id: 'prot-x', acao: 'atualizar', quando: 'Novo quando.', data: '2026-10-07' }] });
  importar.aplicar(ctx, edit);
  d = diario.montar(ctx);
  const sete = d.dias.find((x) => x.dia === '2026-10-07');
  assert.ok(sete && sete.itens.some((i) => i.tipo === 'protocolo' && i.evento === 'editado'));
  assert.ok(rotas);
});

test('árvore de ideias: ramo de outra ideia, sem ciclo; bloco liga pai do próprio bloco ou já gravado; excluir sobe os ramos', () => {
  const amb = criarAmbiente({ dia: '2026-10-06' });
  const { ctx } = amb;
  const raiz = ideias.criar(ctx, { area: 'geral', tema: 'T', texto: 'Raiz: a ideia-mãe.' });
  const bloco = 'CADERNO-IMPORT v1\n' + JSON.stringify({
    protocolos: [{ id: 'prot-folha', titulo: 'Folha', area: 'geral', quando: 'Teste.', passos: ['Passo 1.'] }],
    ideias: [
      { id: 'neta', area: 'geral', tema: 'T', texto: 'Neta: nasce da filha.', pai: 'filha', protocolos: ['prot-folha'] },
      { id: 'filha', area: 'geral', tema: 'T', texto: 'Filha: nasce da raiz.', pai: raiz.id }
    ]
  });
  const v = importar.validar(ctx, bloco);
  assert.ok(v.ok, JSON.stringify(v.problemas));
  importar.aplicar(ctx, bloco);
  const lista = ctx.store.get('ideias');
  const filha = lista.find((x) => x.origemId === 'filha');
  const neta = lista.find((x) => x.origemId === 'neta');
  assert.strictEqual(filha.pai, raiz.id);
  assert.strictEqual(neta.pai, filha.id);
  assert.deepStrictEqual(ideias.linhagem(lista, neta.id).map((l) => l.nome), ['Raiz', 'Filha', 'Neta']);
  const pq = ideias.porProtocolo(ctx);
  const prot = ctx.store.get('protocolos').find((p) => p.origemId === 'prot-folha');
  assert.deepStrictEqual(pq[prot.id][0].linhagem.map((l) => l.nome), ['Raiz', 'Filha', 'Neta']);
  // Ciclo: a raiz não pode virar ramo da neta.
  assert.throws(() => ideias.atualizar(ctx, raiz.id, { pai: neta.id }), /ramo dela mesma/);
  // Ciclo dentro do bloco.
  const ciclo = 'CADERNO-IMPORT v1\n' + JSON.stringify({ ideias: [
    { id: 'a', area: 'geral', tema: 'T', texto: 'A: um.', pai: 'b' },
    { id: 'b', area: 'geral', tema: 'T', texto: 'B: dois.', pai: 'a' }] });
  assert.strictEqual(importar.validar(ctx, ciclo).ok, false);
  // Pai inexistente e texto longo demais são recusados.
  assert.strictEqual(importar.validar(ctx, 'CADERNO-IMPORT v1\n' + JSON.stringify({ ideias: [{ id: 'x', area: 'geral', tema: 'T', texto: 'X.', pai: 'nao-existe' }] })).ok, false);
  assert.strictEqual(importar.validar(ctx, 'CADERNO-IMPORT v1\n' + JSON.stringify({ ideias: [{ id: 'y', area: 'geral', tema: 'T', texto: 'y'.repeat(401) }] })).ok, false);
  // Excluir a filha: a neta sobe e vira ramo da raiz.
  ideias.excluir(ctx, filha.id);
  assert.strictEqual(ctx.store.get('ideias').find((x) => x.id === neta.id).pai, raiz.id);
  // Ideias antigas, sem pai, continuam iguais (pai ausente = raiz).
  assert.strictEqual(ideias.listar(ctx).find((x) => x.id === raiz.id).pai, null);
});

test('tipo de erro Modelagem: aceito na importação, na ordem da cadeia e contado na evolução', () => {
  const { ctx } = criarAmbiente({ dia: '2026-10-08' });
  const agenda = require('../lib/agenda');
  assert.deepStrictEqual(agenda.TIPOS_ERRO, ['Leitura', 'Modelagem', 'Conceito', 'Conta', 'Rigor', 'Tempo', 'Outro']);
  assert.deepStrictEqual(agenda.limparTipos(['Conta', 'Modelagem', 'Leitura']), ['Leitura', 'Modelagem', 'Conta']);
  const bloco = 'CADERNO-IMPORT v1\n' + JSON.stringify({ erros: [{ id: 'm1', questao: 'OBMEP 2011 · 1ª fase N3 · Q14', catalogo: 'obmep-n3-f1-2011-q14', tipos: ['Modelagem'], quebrou: 'Pus a posição final no lugar do s0.', data: '2026-10-08' }] });
  const v = importar.validar(ctx, bloco);
  assert.ok(v.ok, JSON.stringify(v.problemas));
  importar.aplicar(ctx, bloco);
  const e = ctx.store.get('erros').find((x) => (x.tipos || []).includes('Modelagem'));
  assert.ok(e);
  assert.deepStrictEqual(e.tipos, ['Modelagem']);
});

test('motivo rigor (2ª fase): entra no caderno como certa sem rigor, conta como acerto e fica fora dos erros novos', () => {
  const { ctx } = criarAmbiente({ dia: '2026-11-17' });
  assert.ok(agenda.MOTIVOS.includes('rigor'));
  const bloco = 'CADERNO-IMPORT v1\n' + JSON.stringify({ erros: [
    { id: 'r1', questao: 'OBMEP 2016 · 2ª fase N3 · Q5 item b (teste)', tipos: ['Rigor'], motivo: 'rigor', quebrou: 'Escrevi só que compartilham um lado.', data: '2026-11-17' },
    { id: 'r2', questao: 'OBMEP 2016 · 2ª fase N3 · Q6 item a (teste)', tipos: ['Conta'], quebrou: 'Errei a conta.', data: '2026-11-17' }
  ] });
  const v = importar.validar(ctx, bloco);
  assert.ok(v.ok, JSON.stringify(v.problemas));
  importar.aplicar(ctx, bloco);
  const er = ctx.store.get('erros');
  const r = er.find((x) => x.origemId === 'r1');
  const e = er.find((x) => x.origemId === 'r2');
  assert.strictEqual(r.motivo, 'rigor');
  assert.strictEqual(e.motivo, 'erro');
  const tr = ctx.store.get('tentativas').find((t) => t.erroImportado === r.id);
  const te = ctx.store.get('tentativas').find((t) => t.erroImportado === e.id);
  assert.strictEqual(tr.certo, true);
  assert.strictEqual(te.certo, false);
  const ruim = 'CADERNO-IMPORT v1\n' + JSON.stringify({ erros: [{ id: 'r3', questao: 'X', tipos: ['Rigor'], motivo: 'quase', quebrou: 'abc abc abc', data: '2026-11-17' }] });
  assert.strictEqual(importar.validar(ctx, ruim).ok, false);
});

test('placar de confiança: só pontua com certeza; dúvida e chute valem 0; revisão certa com certeza vale 3; máximo é 5 por nova e 3 por revisão', () => {
  const placar = require('../lib/placar');
  const nova = (certo, confianca) => ({ tipo: 'nova', certo, confianca, data: '2026-11-20' });
  const rev = (certo, confianca) => ({ tipo: 'revisao', certo, confianca, data: '2026-11-20' });
  assert.strictEqual(placar.pontuar(nova(true, 'certeza')), 5);
  assert.strictEqual(placar.pontuar(nova(false, 'certeza')), -5);
  assert.strictEqual(placar.pontuar(nova(true, 'duvida')), 0);
  assert.strictEqual(placar.pontuar(nova(false, 'chute')), 0);
  assert.strictEqual(placar.pontuar(rev(true, 'certeza')), 3);
  assert.strictEqual(placar.pontuar(rev(false, 'certeza')), 0);
  assert.strictEqual(placar.pontuar(rev(true, 'duvida')), 0);
  assert.strictEqual(placar.categoria({ tipo: 'chat', certo: true, confianca: null }), null, 'sem confiança fica fora');
  assert.strictEqual(placar.categoria({ tipo: 'simulado', certo: true, confianca: 'certeza' }), null, 'simulado fica fora');
  const s = placar.somar([nova(true, 'certeza'), nova(false, 'certeza'), nova(true, 'duvida'), rev(true, 'certeza'), { tipo: 'chat', certo: true, confianca: null }]);
  assert.strictEqual(s.pontos, 3);
  assert.strictEqual(s.maximo, 18);
  assert.strictEqual(s.n, 4);
  assert.strictEqual(s.por.duvidaCerta.n, 1, 'dúvida e certa tem categoria própria');
  assert.strictEqual(s.por.insegura.n, 0);
});

test('placar (08/12/2026): dúvida e certa vale +2 a partir de 08/12; antes vale 0; dúvida errada, chute e revisão seguem como antes', () => {
  const placar = require('../lib/placar');
  const nova = (certo, confianca, data) => ({ tipo: 'nova', certo, confianca, data });
  assert.strictEqual(placar.pontuar(nova(true, 'duvida', '2026-12-08')), 2);
  assert.strictEqual(placar.pontuar(nova(true, 'duvida', '2026-12-07')), 0, 'antes da vigência continua 0');
  assert.strictEqual(placar.pontuar(nova(false, 'duvida', '2026-12-08')), 0, 'dúvida errada não tira ponto');
  assert.strictEqual(placar.pontuar(nova(true, 'chute', '2026-12-08')), 0, 'chute continua 0');
  assert.strictEqual(placar.pontuar({ tipo: 'nova', certo: true, confianca: 'duvida', dica: true, data: '2026-12-08' }), 0, 'dica continua 0');
  assert.strictEqual(placar.pontuar({ tipo: 'revisao', certo: true, confianca: 'duvida', data: '2026-12-08' }), 0, 'revisão com dúvida continua 0');
  assert.strictEqual(placar.categoria(nova(true, 'duvida', '2026-12-08')), 'duvidaCerta');
  const s = placar.somar([nova(true, 'duvida', '2026-12-08'), nova(false, 'duvida', '2026-12-08'), nova(true, 'certeza', '2026-12-08')]);
  assert.strictEqual(s.pontos, 7);
  assert.strictEqual(s.maximo, 15, 'o máximo não muda: 5 por nova');
  assert.strictEqual(placar.PONTOS.duvidaCerta, 2);
});

test('placar de confiança entra na evolução e no resumo', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  const est = evolucao.calcular(ctx, {});
  assert.ok(est.placar && typeof est.placar.pontos === 'number' && Array.isArray(est.placar.porAssunto));
  assert.strictEqual(est.placar.regras.certezaCerta, 5);
  assert.doesNotThrow(() => resumo.gerar(ctx, 7));
});

test('dica: tentativa com dica não pontua no placar (nova ou revisão)', () => {
  const placar = require('../lib/placar');
  assert.strictEqual(placar.pontuar({ tipo: 'chat', certo: true, confianca: 'certeza', dica: true }), 0);
  assert.strictEqual(placar.pontuar({ tipo: 'chat', certo: false, confianca: 'certeza', dica: true }), 0);
  assert.strictEqual(placar.pontuar({ tipo: 'revisao', certo: true, confianca: 'certeza', dica: true }), 0);
  assert.strictEqual(placar.categoria({ tipo: 'chat', certo: true, confianca: 'certeza', dica: true }), 'comDica');
  assert.strictEqual(placar.somar([{ tipo: 'chat', certo: true, confianca: 'certeza', dica: true }]).maximo, 5);
});

test('importação: acerto com dica, dúvida ou chute vira revisão em 7 dias; acerto com certeza não', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  const ids = Array.from(ctx.catalogo.questoes.values()).filter((q) => q.gabarito).slice(0, 4).map((q) => q.id);
  assert.ok(ids.length === 4, 'precisa de 4 questões no catálogo');
  const hoje = ctx.hoje();
  const feita = (id, extra) => Object.assign({ id: `t-${id}`, questao: 'Q', catalogo: id, data: hoje, resultado: 'acerto' }, extra);
  const txt = 'CADERNO-IMPORT v1\n' + JSON.stringify({ feitas: [
    feita(ids[0], { confianca: 'certeza', dica: true }),
    feita(ids[1], { confianca: 'duvida' }),
    feita(ids[2], { confianca: 'chute' }),
    feita(ids[3], { confianca: 'certeza' })
  ] });
  importar.aplicar(ctx, txt);
  const erros = ctx.store.get('erros');
  const motivoDe = (id) => (erros.find((e) => e.questao === id && e.status === 'ativo') || {}).motivo;
  assert.strictEqual(motivoDe(ids[0]), 'dica');
  assert.strictEqual(motivoDe(ids[1]), 'duvida');
  assert.strictEqual(motivoDe(ids[2]), 'chute');
  assert.strictEqual(motivoDe(ids[3]), undefined);
  const t0 = ctx.store.get('tentativas').find((t) => t.questao === ids[0]);
  assert.strictEqual(t0.dica, true);
  const e0 = erros.find((e) => e.questao === ids[0]);
  assert.strictEqual(e0.proxima, ctx.somarDias(hoje, 7));
});

test('motivo branco (pulada no chat): entra no caderno para revisão em 7 dias e não vira tentativa', () => {
  const amb = criarAmbiente();
  const { ctx } = amb;
  const hoje = ctx.hoje();
  const antes = ctx.store.get('tentativas').length;
  importar.aplicar(ctx, 'CADERNO-IMPORT v1\n' + JSON.stringify({ erros: [{ id: 'pulada-1', questao: 'OBMEP 2019 · 2ª fase N3 · Q1 b) e c)', data: hoje, tipos: ['Outro'], tipoOutro: 'pulada', quebrou: 'pulada', motivo: 'branco' }] }));
  const e = ctx.store.get('erros').find((x) => x.rotulo && x.rotulo.includes('2019 · 2ª fase N3 · Q1'));
  assert.ok(e);
  assert.strictEqual(e.motivo, 'branco');
  assert.strictEqual(e.proxima, ctx.somarDias(hoje, 7));
  assert.strictEqual(ctx.store.get('tentativas').length, antes);
});

test('regra 3b (03/12/2026): revisão antiga refeita pontua como revisão e a importação guarda a marca', () => {
  const placar = require('../lib/placar');
  const ref = (certo, confianca) => ({ tipo: 'chat', refeita: true, certo, confianca, data: '2026-12-04' });
  assert.strictEqual(placar.pontuar(ref(true, 'certeza')), 3);
  assert.strictEqual(placar.pontuar(ref(false, 'certeza')), 0);
  assert.strictEqual(placar.categoria(ref(true, 'duvida')), 'revisaoInsegura');
  assert.strictEqual(placar.somar([ref(true, 'certeza')]).maximo, 3);
  const { ctx } = criarAmbiente({ dia: '2026-12-04' });
  const bloco = 'CADERNO-IMPORT v1\n' + JSON.stringify({ feitas: [
    { id: 'obmep2010-1f-n3-q19-refeita-2026-12-04', questao: 'OBMEP 2010 · 1ª fase N3 · Q19', catalogo: 'obmep-n3-f1-2010-q19', data: '2026-12-04', resultado: 'acerto', confianca: 'certeza', refeita: true },
    { id: 'obmep2010-1f-n3-q18-refeita-2026-12-04', questao: 'OBMEP 2010 · 1ª fase N3 · Q18', catalogo: 'obmep-n3-f1-2010-q18', data: '2026-12-04', resultado: 'acerto', confianca: 'duvida', refeita: true }
  ] });
  const v = importar.validar(ctx, bloco);
  assert.ok(v.ok, JSON.stringify(v.problemas));
  importar.aplicar(ctx, bloco);
  const ts = ctx.store.get('tentativas').filter((t) => t.refeita === true);
  assert.strictEqual(ts.length, 2);
  assert.strictEqual(placar.pontuar(ts.find((t) => t.questao === 'obmep-n3-f1-2010-q19')), 3);
  const e = ctx.store.get('erros').find((x) => x.questao === 'obmep-n3-f1-2010-q18');
  assert.ok(e && e.motivo === 'duvida', 'antiga com dúvida volta para o caderno em 7 dias');
});

test('abas Revisar e Placar (1.8.0): 3 vagas da regra 3b, caderno da 1ª fase primeiro, depois antigas; 2ª fase/OBM fora; feita hoje ocupa vaga', () => {
  const revisar = require('../lib/revisar');
  const painel = require('../lib/painel');
  const amb = criarAmbiente({ dia: '2026-10-01' });
  const { ctx } = amb;
  // 01/10: 2 erros do catálogo e 1 de fora (vencem em 08/10) e 4 acertos com certeza (viram antigas em 31/10).
  importar.aplicar(ctx, 'CADERNO-IMPORT v1\n' + JSON.stringify({
    erros: [
      { id: 'rv-e1', questao: 'OBMEP 2010 · 1ª fase N3 · Q1', catalogo: 'obmep-n3-f1-2010-q01', data: '2026-10-01', tipos: ['Conta'], quebrou: 'errei a conta no fim' },
      { id: 'rv-e2', questao: 'OBMEP 2010 · 1ª fase N3 · Q2', catalogo: 'obmep-n3-f1-2010-q02', data: '2026-10-01', tipos: ['Conta'], quebrou: 'errei a conta no fim' },
      { id: 'rv-e3', questao: 'OBM 2012 · 3ª fase N2 · P5', data: '2026-10-01', tipos: ['Conceito'], quebrou: 'faltou a ferramenta certa' }
    ],
    feitas: [3, 4, 5, 6].map((n) => ({ id: `rv-f${n}`, questao: `OBMEP 2010 · 1ª fase N3 · Q${n}`, catalogo: `obmep-n3-f1-2010-q0${n}`, data: '2026-10-01', resultado: 'acerto', confianca: 'certeza' }))
  }));
  let r = revisar.montar(ctx);
  assert.strictEqual(r.doDia.length, 0, 'no dia do erro nada venceu e nada tem 30 dias');
  assert.strictEqual(r.proximos[6].data, '2026-10-08');
  assert.strictEqual(r.proximos[6].n, 3);

  amb.avancarDias(7); // 08/10: os dois do catálogo vencem; o de fora fica fora das vagas
  r = revisar.montar(ctx);
  assert.deepStrictEqual(r.doDia.map((x) => x.questao), ['obmep-n3-f1-2010-q01', 'obmep-n3-f1-2010-q02']);
  assert.ok(r.doDia.every((x) => x.tipo === 'caderno'));
  assert.strictEqual(r.fora.length, 1);
  assert.strictEqual(r.fora[0].questao, null);
  assert.strictEqual(r.outras.length, 0);
  assert.strictEqual(r.antigasNaFila, 0);

  amb.avancarDias(23); // 31/10: os acertos de 01/10 fazem 30 dias e viram antigas; a mais antiga completa a 3ª vaga
  r = revisar.montar(ctx);
  assert.strictEqual(r.antigasNaFila, 4);
  assert.deepStrictEqual(r.doDia.map((x) => [x.tipo, x.questao]), [['caderno', 'obmep-n3-f1-2010-q01'], ['caderno', 'obmep-n3-f1-2010-q02'], ['antiga', 'obmep-n3-f1-2010-q03']]);
  assert.ok(!revisar.antigas(ctx).some((a) => a.questao === 'obmep-n3-f1-2010-q01'), 'questão com revisão própria no caderno não é antiga');

  // A antiga é refeita hoje (certa, com certeza): ocupa uma vaga, sai da fila das antigas e vale +3.
  importar.aplicar(ctx, 'CADERNO-IMPORT v1\n' + JSON.stringify({ feitas: [
    { id: 'rv-f3-refeita', questao: 'OBMEP 2010 · 1ª fase N3 · Q3', catalogo: 'obmep-n3-f1-2010-q03', data: '2026-10-31', resultado: 'acerto', confianca: 'certeza', refeita: true }
  ] }));
  r = revisar.montar(ctx);
  assert.strictEqual(r.feitasHoje, 1);
  assert.strictEqual(r.antigasNaFila, 3);
  assert.deepStrictEqual(r.doDia.map((x) => x.questao), ['obmep-n3-f1-2010-q01', 'obmep-n3-f1-2010-q02']);
  assert.strictEqual(rotas.encontrar('GET', '/api/revisar').fn(ctx).doDia.length, 2);

  const p = rotas.encontrar('GET', '/api/painel').fn(ctx);
  assert.deepStrictEqual(p.blocos.map((b) => b.dias), [1, 7, 30]);
  assert.strictEqual(p.blocos[0].pontos, 3);
  assert.strictEqual(p.blocos[0].maximo, 3);
  assert.strictEqual(p.blocos[0].questoes, 1);
  assert.strictEqual(p.porDia.length, 14);
  assert.deepStrictEqual(p.porDia[13], { data: '2026-10-31', pontos: 3, questoes: 1 });
  assert.strictEqual(painel.montar(ctx).hoje, '2026-10-31');
  assert.strictEqual(rotas.encontrar('GET', '/api/lateral').fn(ctx).revisoesHoje, 2);
  const feita = rotas.encontrar('GET', '/api/historico').fn(ctx).itens.find((x) => x.refeita);
  assert.ok(feita && feita.dica === false);
  amb.limpar();
});

test('regra 3b (19/12/2026): caderno vencido e antigas numa fila só, a mais antiga primeiro (empate: caderno antes)', () => {
  const revisar = require('../lib/revisar');
  const amb = criarAmbiente({ dia: '2026-10-01' });
  const { ctx } = amb;
  // 01/10: 4 acertos com certeza (viram antigas em 31/10) e 1 erro (vence em 08/10).
  importar.aplicar(ctx, 'CADERNO-IMPORT v1\n' + JSON.stringify({
    erros: [{ id: 'ma-e2', questao: 'OBMEP 2010 · 1ª fase N3 · Q2', catalogo: 'obmep-n3-f1-2010-q02', data: '2026-10-01', tipos: ['Conta'], quebrou: 'errei a conta no fim' }],
    feitas: [3, 4, 5, 6].map((n) => ({ id: `ma-f${n}`, questao: `OBMEP 2010 · 1ª fase N3 · Q${n}`, catalogo: `obmep-n3-f1-2010-q0${n}`, data: '2026-10-01', resultado: 'acerto', confianca: 'certeza' }))
  }));
  amb.avancarDias(19); // 20/10: erro novo na Q1 (vence em 27/10)
  importar.aplicar(ctx, 'CADERNO-IMPORT v1\n' + JSON.stringify({
    erros: [{ id: 'ma-e1', questao: 'OBMEP 2010 · 1ª fase N3 · Q1', catalogo: 'obmep-n3-f1-2010-q01', data: '2026-10-20', tipos: ['Conta'], quebrou: 'errei a conta no fim' }]
  }));
  amb.avancarDias(11); // 31/10: Q1 (caderno, última vez 20/10), Q2 (caderno, 01/10) e Q3–Q6 (antigas, 01/10)
  const r = revisar.montar(ctx);
  assert.strictEqual(r.antigasNaFila, 4);
  // Q2 empata com as antigas em 01/10 e vai antes (caderno); a Q1, mais recente, fica para depois das antigas.
  assert.deepStrictEqual(r.doDia.map((x) => [x.tipo, x.questao]), [['caderno', 'obmep-n3-f1-2010-q02'], ['antiga', 'obmep-n3-f1-2010-q03'], ['antiga', 'obmep-n3-f1-2010-q04']]);
  assert.deepStrictEqual(r.outras.map((x) => x.questao), ['obmep-n3-f1-2010-q01']);
  amb.limpar();
});

test('regra 21c (29/12/2026): 2ª fase no placar — nova +30, revisão +18, proporcional aos itens certos; entra nos pontos e no máximo', () => {
  const placar = require('../lib/placar');
  assert.strictEqual(placar.pontuar2f({ itens: 3, certos: 3 }), 30);
  assert.strictEqual(placar.pontuar2f({ itens: 3, certos: 2 }), 20);
  assert.strictEqual(placar.pontuar2f({ itens: 3, certos: 0 }), 0);
  assert.strictEqual(placar.pontuar2f({ itens: 4, certos: 3 }), 23, '22,5 arredonda para cima');
  assert.strictEqual(placar.pontuar2f({ itens: 2, certos: 1 }), 15);
  assert.strictEqual(placar.pontuar2f({ itens: 3, certos: 3, revisao: true }), 18);
  assert.strictEqual(placar.pontuar2f({ itens: 3, certos: 1, revisao: true }), 6);
  const s = placar.somar2f([{ itens: 3, certos: 3 }, { itens: 3, certos: 1, revisao: true }]);
  assert.deepStrictEqual(s, { n: 2, pontos: 36, maximo: 48, completas: 1 });

  const amb = criarAmbiente();
  const { ctx } = amb;
  const hoje = ctx.hoje();
  const bloco = (extra) => 'CADERNO-IMPORT v1\n' + JSON.stringify({ segunda: [Object.assign({ id: '2f-teste', questao: 'OBMEP 2013 · 2ª fase N3 · Q2', data: hoje, itens: 3, certos: 2 }, extra)] });
  // certos maior que itens: recusa e não grava nada
  assert.throws(() => importar.aplicar(ctx, bloco({ id: '2f-ruim', certos: 4 })));
  assert.strictEqual(ctx.store.get('segunda').length, 0);
  const r = importar.aplicar(ctx, bloco());
  assert.strictEqual(r.importados, 1);
  assert.strictEqual(ctx.store.get('segunda').length, 1);
  assert.strictEqual(ctx.store.get('tentativas').length, 0, '2ª fase não vira tentativa da 1ª fase');
  // mesma linha de novo: duplicada, ignorada
  assert.strictEqual(importar.aplicar(ctx, bloco()).importados, 0);
  const ev = evolucao.calcular(ctx, { desde: hoje });
  assert.strictEqual(ev.placar.pontos, 20);
  assert.strictEqual(ev.placar.maximo, 30);
  assert.strictEqual(ev.placar.segundaFase.n, 1);
  const painel = require('../lib/painel').montar(ctx);
  assert.strictEqual(painel.blocos[0].pontos, 20);
  assert.strictEqual(painel.blocos[0].maximo, 30);
  assert.strictEqual(painel.porDia[painel.porDia.length - 1].pontos, 20);
  assert.ok(resumo.gerar(ctx, 7).texto.includes('2ª fase no placar'));
});
