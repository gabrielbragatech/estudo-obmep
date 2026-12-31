'use strict';
// Valida um arquivo CADERNO-IMPORT v1 com o validador do próprio app, sem gravar nada.
// Uso: node ferramentas/validar.js dados/entrada/chat-2026-10-13-obmep2010-q19.txt
// Saída: JSON { ok, problemas, avisos, contagem } (ok=false → o app recusaria o arquivo inteiro).
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const util = require(path.join(RAIZ, 'servidor', 'lib', 'util'));
const { Store } = require(path.join(RAIZ, 'servidor', 'lib', 'store'));
const { Catalogo } = require(path.join(RAIZ, 'servidor', 'lib', 'catalogo'));
const importar = require(path.join(RAIZ, 'servidor', 'lib', 'importar'));

const arquivo = process.argv[2];
if (!arquivo) {
  console.error('Uso: node ferramentas/validar.js <arquivo CADERNO-IMPORT>');
  process.exit(2);
}

const store = new Store(RAIZ);
const catalogo = new Catalogo(RAIZ);
store.carregar();
catalogo.carregar();
const ctx = {
  store, catalogo, raiz: RAIZ, versao: 'validar',
  hoje: () => util.hoje(), agora: () => Date.now(),
  somarDias: util.somarDias, diasEntre: util.diasEntre, rng: Math.random, log: () => {}
};

const v = importar.validar(ctx, fs.readFileSync(arquivo, 'utf8'));
const saida = { ok: !!v.ok, problemas: v.problemas || [], avisos: v.avisos || [], contagem: v.contagem || null };
if (v.ok && v.itens) saida.duplicados = v.itens.filter((x) => x.duplicado).map((x) => x.id || x.alvoId || x.rotulo);
console.log(JSON.stringify(saida, null, 1));
process.exit(v.ok ? 0 : 1);
