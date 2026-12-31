'use strict';
// Registra no app uma REVISÃO de erro feita no chat, com a mesma regra do treino do app
// (agenda.aplicarRevisao + treino.js): certo + certeza + no tempo → etapa 2 (21 dias) ou resolvido;
// certo com dúvida/chute OU fora do tempo → repete a etapa; errado → volta à etapa 1.
// Só roda com o app FECHADO (dados/.porta ausente), porque grava direto em dados/ (com backup antes).
// Uso: node ferramentas/revisao.js <id-catalogo> <letra A-E> <certeza|duvida|chute> [AAAA-MM-DD] [--fora-do-tempo] [--dica]
//      node ferramentas/revisao.js <id-do-erro e_...> <certo|errado> <certeza|duvida|chute> [AAAA-MM-DD] [--fora-do-tempo] [--dica]   (questão fora do catálogo, ex.: OBM)
//      node ferramentas/revisao.js --desfazer <id-catalogo | e_...>   (desfaz a última revisão registrada por este script)
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const util = require(path.join(RAIZ, 'servidor', 'lib', 'util'));
const agenda = require(path.join(RAIZ, 'servidor', 'lib', 'agenda'));
const { Store } = require(path.join(RAIZ, 'servidor', 'lib', 'store'));
const { Catalogo } = require(path.join(RAIZ, 'servidor', 'lib', 'catalogo'));

function falhar(msg) { console.error(`ERRO: ${msg}`); process.exit(1); }
// "Hoje" no fuso do Gabriel: o shell do chat roda em UTC, e depois das 21h de Brasília o UTC já virou o dia.
function hojeSP() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()); }

const argv = process.argv.slice(2);
const FLAGS = ['--fora-do-tempo', '--desfazer', '--dica'];
const flags = new Set(argv.filter((a) => a.startsWith('--')));
const pos = argv.filter((a) => !a.startsWith('--'));
const ruins = [...flags].filter((f) => !FLAGS.includes(f));
if (ruins.length) falhar(`opção desconhecida: ${ruins.join(', ')} (use ${FLAGS.join(' ou ')})`);
if (fs.existsSync(path.join(RAIZ, 'dados', '.porta'))) falhar('o app está aberto (dados/.porta existe). Feche o app e rode de novo.');

const store = new Store(RAIZ);
const catalogo = new Catalogo(RAIZ);
store.carregar();
catalogo.carregar();
const iv = agenda.intervalos(store.get('config'));

function backup() {
  const pasta = path.join(RAIZ, 'backups', `${hojeSP()}-revisao-chat`);
  fs.mkdirSync(pasta, { recursive: true });
  for (const n of ['erros', 'tentativas']) fs.copyFileSync(store.arquivo(n), path.join(pasta, `${n}-${Date.now()}.json`));
}

// ---------- desfazer a última revisão feita pelo chat ----------
if (flags.has('--desfazer')) {
  const [qid] = pos;
  if (!qid || pos.length > 1) falhar('uso: node ferramentas/revisao.js --desfazer <id-catalogo | e_...>');
  const porErro = /^e_/.test(qid);
  const tent = store.get('tentativas');
  const candidatos = store.get('erros').filter((e) => (porErro ? e.id === qid : e.questao === qid) && (e.historico || []).length);
  // só desfaz revisão cuja tentativa foi gravada por este script (modo chat, tipo revisão)
  const doChat = candidatos.filter((e) => {
    const ult = e.historico[e.historico.length - 1];
    const t = ult && tent.find((x) => x.id === ult.tentativa);
    return t && t.modo === 'chat' && t.tipo === 'revisao';
  });
  if (!doChat.length) falhar(`não há revisão feita pelo chat para desfazer em ${qid}`);
  if (doChat.length > 1) falhar(`há ${doChat.length} erros com revisão do chat para ${qid}; resolva no app`);
  backup();
  let saida;
  store.transacao(['erros', 'tentativas'], (d) => {
    const e = d.erros.find((x) => x.id === doChat[0].id);
    const ult = agenda.desfazerUltimaRevisao(e, iv);
    const i = d.tentativas.findIndex((x) => x.id === ult.tentativa);
    if (i >= 0) d.tentativas.splice(i, 1);
    saida = { questao: qid, desfeita: { data: ult.data, resultado: ult.resultado }, etapa: e.etapa, status: e.status, proxima: e.proxima };
  });
  console.log(`OK  revisão desfeita: ${JSON.stringify(saida)}`);
  process.exit(0);
}

// ---------- registrar uma revisão ----------
const [qid, letra0, conf0, data0] = pos;
if (!qid || !letra0 || !conf0) falhar('uso: node ferramentas/revisao.js <id-catalogo> <letra> <certeza|duvida|chute> [AAAA-MM-DD] [--fora-do-tempo] [--dica]');
const foraDoTempo = flags.has('--fora-do-tempo');
const dica = flags.has('--dica');
const porErro = /^e_/.test(qid);
const letra = String(letra0).trim().toUpperCase();
if (porErro) {
  if (!['CERTO', 'ERRADO'].includes(letra)) falhar('para erro fora do catálogo, use certo ou errado no lugar da letra');
} else if (!['A', 'B', 'C', 'D', 'E'].includes(letra)) falhar('letra precisa ser A–E');
const confianca = String(conf0).trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
if (!['certeza', 'duvida', 'chute'].includes(confianca)) falhar('confiança precisa ser certeza, duvida ou chute');
const dia = data0 || hojeSP();
if (!util.dataValida(dia)) falhar('data precisa ser AAAA-MM-DD');

const q = porErro ? null : catalogo.questao(qid);
if (!porErro && !q) falhar(`questão ${qid} não existe no catálogo`);
const ativos = store.get('erros').filter((e) => (porErro ? e.id === qid : e.questao === qid) && e.status !== 'resolvido');
if (!ativos.length) falhar(`não há erro ativo no caderno para ${qid}`);
if (ativos.length > 1) falhar(`há ${ativos.length} erros ativos para ${qid}; resolva no app`);
const e0 = ativos[0];
if (e0.proxima && e0.proxima > dia) console.log(`aviso: a revisão só venceria em ${e0.proxima}; registrando antes.`);

backup();
const certo = porErro ? letra === 'CERTO' : letra === q.gabarito;
const pleno = certo && confianca === 'certeza' && !foraDoTempo && !dica;
const resultado = pleno ? 'ok' : (certo ? 'duvida' : 'erro');
let saida;
store.transacao(['erros', 'tentativas'], (d) => {
  const tent = {
    id: util.novoId('t'), sessao: null, modo: 'chat', tipo: 'revisao', questao: q ? q.id : null, rotulo: q ? undefined : e0.rotulo, erro: e0.id,
    data: dia, inicio: null, fim: null, segundos: null, resposta: q ? letra : null, gabarito: q ? q.gabarito || null : null,
    certo, confianca, noTempo: foraDoTempo ? false : null, contaTempo: false
  };
  if (dica) tent.dica = true;
  d.tentativas.push(tent);
  const e = d.erros.find((x) => x.id === e0.id);
  agenda.aplicarRevisao(e, resultado, dia, tent.id, iv);
  saida = { questao: q ? q.id : e0.rotulo, marcou: q ? letra : letra.toLowerCase(), gabarito: q ? q.gabarito : null, confianca, foraDoTempo, dica, resultado, etapa: e.etapa, status: e.status, proxima: e.proxima };
});
console.log(`OK  revisão registrada: ${JSON.stringify(saida)}`);
