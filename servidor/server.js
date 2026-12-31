'use strict';
// Estudo OBMEP — servidor local (sem dependências externas).
// Uso: node servidor/server.js   (o iniciar.bat faz isso e abre a janela do app)
const http = require('http');
const fs = require('fs');
const path = require('path');
const util = require('./lib/util');
const { Store } = require('./lib/store');
const { Catalogo } = require('./lib/catalogo');
const rotas = require('./lib/rotas');
const importar = require('./lib/importar');
const simulado = require('./lib/simulado');
const historico = require('./lib/historico');

const VERSAO = (() => {
  try { return fs.readFileSync(path.join(__dirname, 'versao.txt'), 'utf8').trim() || '1.0.0'; } catch (e) { return '1.0.0'; }
})();
const RAIZ = path.resolve(__dirname, '..');
const PORTAS = [4317, 4318, 4319, 4320, 4321, 4322, 4323, 4324, 4325];
// Fecha sozinho depois de 8 horas sem nenhum pedido (a janela aberta faz um "ping" por minuto).
const OCIOSO_MS = 8 * 60 * 60 * 1000;
const ARQ_PORTA = path.join(RAIZ, 'dados', '.porta');
const ARQ_LOG = path.join(RAIZ, 'dados', 'registro.log');

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json'
};

function log(msg) {
  try {
    fs.mkdirSync(path.dirname(ARQ_LOG), { recursive: true });
    if (fs.existsSync(ARQ_LOG) && fs.statSync(ARQ_LOG).size > 1024 * 1024) {
      fs.renameSync(ARQ_LOG, `${ARQ_LOG}.1`);
    }
    fs.appendFileSync(ARQ_LOG, `${new Date().toISOString()} ${msg}\n`);
  } catch (e) { /* sem log */ }
}

const store = new Store(RAIZ);
const catalogo = new Catalogo(RAIZ);
// Só para testes: ESTUDO_DIA_TESTE=AAAA-MM-DD faz o app "viver" em outro dia.
const DESLOCAMENTO_MS = process.env.ESTUDO_DIA_TESTE && util.dataValida(process.env.ESTUDO_DIA_TESTE)
  ? util.diasEntre(util.hoje(), process.env.ESTUDO_DIA_TESTE) * 86400000
  : 0;
const ctx = {
  store,
  catalogo,
  raiz: RAIZ,
  versao: VERSAO,
  hoje: () => util.hoje(new Date(Date.now() + DESLOCAMENTO_MS)),
  agora: () => Date.now() + DESLOCAMENTO_MS,
  somarDias: util.somarDias,
  diasEntre: util.diasEntre,
  rng: Math.random,
  log
};

let ultimoPedido = Date.now();

// Caixa de entrada: blocos CADERNO-IMPORT v1 salvos como .txt (ou .bloco) em dados/entrada/ são importados sozinhos
// (na abertura e a cada 30 s). O Claude usa isso para importar quando o computador está ligado ao chat.
const DIR_ENTRADA = path.join(RAIZ, 'dados', 'entrada');
function processarEntrada() {
  let arquivos = [];
  try {
    if (!fs.existsSync(DIR_ENTRADA)) return;
    arquivos = fs.readdirSync(DIR_ENTRADA).filter((n) => /\.(txt|bloco)$/i.test(n) && fs.statSync(path.join(DIR_ENTRADA, n)).isFile()).sort();
  } catch (e) { return; }
  for (const nome of arquivos) {
    const arq = path.join(DIR_ENTRADA, nome);
    let destino = 'importados';
    try {
      const r = importar.aplicar(ctx, fs.readFileSync(arq, 'utf8'));
      const msg = `Importado do chat (${nome}): ${r.importados} ${r.importados === 1 ? 'item' : 'itens'}${r.duplicados ? `, ${r.duplicados} já existiam` : ''}.`;
      store.avisos.push(msg);
      log(msg);
    } catch (e) {
      destino = 'com-erro';
      store.avisos.push(`Não consegui importar ${nome}: ${e.message} O arquivo ficou em dados/entrada/com-erro.`);
      log(`entrada ${nome} recusada: ${e.message}`);
    }
    try {
      const pasta = path.join(DIR_ENTRADA, destino);
      fs.mkdirSync(pasta, { recursive: true });
      fs.renameSync(arq, path.join(pasta, `${util.hoje()}-${Date.now()}-${nome}`));
    } catch (e) { log(`não consegui mover ${nome}: ${e.message}`); }
  }
}

function enviarJSON(res, status, obj) {
  const corpo = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(corpo);
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    let tam = 0;
    const partes = [];
    req.on('data', (c) => {
      tam += c.length;
      if (tam > 4 * 1024 * 1024) {
        reject(Object.assign(new Error('Pedido grande demais.'), { status: 413 }));
        req.destroy();
        return;
      }
      partes.push(c);
    });
    req.on('end', () => {
      const txt = Buffer.concat(partes).toString('utf8');
      if (!txt) return resolve({});
      try { resolve(JSON.parse(txt)); } catch (e) { reject(Object.assign(new Error('JSON inválido no pedido.'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

// Arquivos estáticos: web/ na raiz do site e provas/ em /provas/.
function caminhoEstatico(urlPath) {
  let rel;
  let base;
  if (urlPath === '/' || urlPath === '/index.html') {
    base = path.join(RAIZ, 'web');
    rel = 'index.html';
  } else if (urlPath.startsWith('/provas/')) {
    base = path.join(RAIZ, 'provas');
    rel = urlPath.slice('/provas/'.length);
  } else {
    base = path.join(RAIZ, 'web');
    rel = urlPath.slice(1);
  }
  let dec;
  try { dec = decodeURIComponent(rel); } catch (e) { return null; }
  const alvo = path.resolve(base, dec);
  if (alvo !== base && !alvo.startsWith(base + path.sep)) return null;
  return alvo;
}

function servirArquivo(req, res, urlPath) {
  const arq = caminhoEstatico(urlPath);
  if (!arq || !fs.existsSync(arq) || !fs.statSync(arq).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Não encontrado');
    return;
  }
  const ext = path.extname(arq).toLowerCase();
  const tipo = TIPOS[ext] || 'application/octet-stream';
  const longo = urlPath.startsWith('/provas/') || urlPath.startsWith('/vendor/') || urlPath.startsWith('/fonts/');
  const st = fs.statSync(arq);
  res.writeHead(200, {
    'Content-Type': tipo,
    'Content-Length': st.size,
    'Cache-Control': longo ? 'public, max-age=86400' : 'no-cache',
    'X-Content-Type-Options': 'nosniff'
  });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(arq).pipe(res);
}

function hostPermitido(req, porta) {
  const h = String(req.headers.host || '');
  return h === `localhost:${porta}` || h === `127.0.0.1:${porta}`;
}

async function atender(req, res, porta) {
  ultimoPedido = Date.now();
  if (!hostPermitido(req, porta)) {
    res.writeHead(403);
    res.end();
    return;
  }
  const u = new URL(req.url, `http://localhost:${porta}`);
  const caminho = u.pathname;
  try {
    store.backupDiario();
  } catch (e) {
    log(`backup falhou: ${e.message}`);
  }
  if (!caminho.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      res.end();
      return;
    }
    servirArquivo(req, res, caminho);
    return;
  }
  if (req.method === 'POST' && req.headers['x-app'] !== 'estudo') {
    enviarJSON(res, 403, { erro: 'Pedido recusado.' });
    return;
  }
  if (caminho === '/api/sair' && req.method === 'POST') {
    enviarJSON(res, 200, { ok: true });
    log('encerrado a pedido (nova versão ou fechamento)');
    setTimeout(() => {
      try { if (fs.existsSync(ARQ_PORTA) && fs.readFileSync(ARQ_PORTA, 'utf8') === String(porta)) fs.unlinkSync(ARQ_PORTA); } catch (e) { /* ignora */ }
      process.exit(0);
    }, 150);
    return;
  }
  if (caminho === '/api/exportar' && req.method === 'GET') {
    const corpo = JSON.stringify(store.exportar(), null, 2);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="estudo-obmep-${util.hoje()}.json"`,
      'Cache-Control': 'no-store'
    });
    res.end(corpo);
    return;
  }
  const rota = rotas.encontrar(req.method, caminho);
  if (!rota) {
    enviarJSON(res, 404, { erro: 'Rota desconhecida.' });
    return;
  }
  try {
    const corpo = req.method === 'POST' ? await lerCorpo(req) : {};
    const query = Object.fromEntries(u.searchParams.entries());
    const out = rota.fn(ctx, rota.params, corpo || {}, query);
    enviarJSON(res, 200, out === undefined ? { ok: true } : out);
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) log(`erro em ${req.method} ${caminho}: ${e.stack || e.message}`);
    enviarJSON(res, status, { erro: status >= 500 ? `Erro interno: ${e.message}` : e.message, codigo: e.codigo || null, detalhes: e.detalhes || null });
  }
}

function pingar(porta) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: porta, path: '/api/ping', timeout: 1500, headers: { Host: `localhost:${porta}` } }, (res) => {
      let t = '';
      res.on('data', (c) => { t += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(t).app === 'estudo-obmep'); } catch (e) { resolve(false); }
      });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

function escutar(porta) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => { atender(req, res, porta); });
    srv.once('error', () => resolve(null));
    srv.listen(porta, '127.0.0.1', () => resolve(srv));
  });
}

// Ajustes de dados da versão 1.4 (rodam uma vez; depois não fazem nada).
function migrar() {
  try {
    const lista = simulado.migrarReserva(ctx);
    if (lista) log(`reserva de simulado definida: ${lista.join(', ') || '(nenhuma prova)'}`);
  } catch (e) { log(`migração da reserva falhou: ${e.message}`); }
  try {
    const n = historico.migrarErrosImportados(ctx);
    if (n) log(`${n} erro(s) do chat agora contam como questão feita (errada)`);
  } catch (e) { log(`migração dos erros do chat falhou: ${e.message}`); }
}

async function iniciar() {
  // Já tem um servidor do app rodando? Então não abre outro.
  if (fs.existsSync(ARQ_PORTA)) {
    const p = Number(fs.readFileSync(ARQ_PORTA, 'utf8'));
    if (p && await pingar(p)) {
      console.log(`O app já está aberto em http://localhost:${p}/`);
      process.exit(0);
    }
  }
  const primeira = store.primeiraVez();
  store.carregar();
  catalogo.carregar();
  if (primeira) {
    const seed = path.join(__dirname, 'seed', 'caderno-claude-ai.txt');
    if (fs.existsSync(seed)) {
      try {
        const r = importar.aplicar(ctx, fs.readFileSync(seed, 'utf8'));
        log(`primeira execução: caderno antigo importado (${r.importados} itens)`);
      } catch (e) {
        log(`primeira execução: não consegui importar o caderno antigo: ${e.message}`);
        store.avisos.push('Não consegui trazer o caderno antigo automaticamente. Use Configurações → Importar com o arquivo servidor/seed/caderno-claude-ai.txt.');
      }
    }
  }
  try { store.backupDiario(); } catch (e) { log(`backup falhou: ${e.message}`); }
  processarEntrada();
  migrar();
  setInterval(processarEntrada, 30 * 1000).unref();
  let srv = null;
  let porta = null;
  for (const p of PORTAS) {
    srv = await escutar(p);
    if (srv) { porta = p; break; }
  }
  if (!srv) {
    console.error('Não encontrei nenhuma porta livre entre 4317 e 4325.');
    log('sem porta livre');
    process.exit(1);
  }
  fs.writeFileSync(ARQ_PORTA, String(porta));
  log(`servidor iniciado na porta ${porta} (versão ${VERSAO})`);
  console.log(`Estudo OBMEP rodando em http://localhost:${porta}/`);
  const encerrar = () => {
    try { if (fs.existsSync(ARQ_PORTA) && fs.readFileSync(ARQ_PORTA, 'utf8') === String(porta)) fs.unlinkSync(ARQ_PORTA); } catch (e) { /* ignora */ }
    log('servidor encerrado');
    process.exit(0);
  };
  setInterval(() => {
    if (Date.now() - ultimoPedido > OCIOSO_MS) encerrar();
  }, 60 * 1000).unref();
  process.on('SIGINT', encerrar);
  process.on('SIGTERM', encerrar);
}

process.on('uncaughtException', (e) => { log(`exceção: ${e.stack || e.message}`); });
process.on('unhandledRejection', (e) => { log(`promessa rejeitada: ${e && (e.stack || e.message)}`); });

if (require.main === module) iniciar();

module.exports = { ctx, atender, VERSAO };
