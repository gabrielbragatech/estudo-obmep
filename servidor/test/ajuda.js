'use strict';
// Ambiente de teste: pasta temporária com o catálogo e as provas reais, relógio controlável.
const fs = require('fs');
const os = require('os');
const path = require('path');
const util = require('../lib/util');
const { Store } = require('../lib/store');
const { Catalogo } = require('../lib/catalogo');

const APP = path.resolve(__dirname, '..', '..');

function criarAmbiente(opcoes) {
  const o = opcoes || {};
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'estudo-teste-'));
  fs.symlinkSync(path.join(APP, 'catalogo'), path.join(raiz, 'catalogo'));
  fs.symlinkSync(path.join(APP, 'provas'), path.join(raiz, 'provas'));
  const relogio = { dia: o.dia || '2026-09-30', ms: o.ms || Date.UTC(2026, 8, 30, 15, 0, 0) };
  let semente = o.semente || 42;
  const store = new Store(raiz);
  store.carregar();
  const catalogo = new Catalogo(raiz);
  catalogo.carregar();
  const ctx = {
    store,
    catalogo,
    raiz,
    versao: 'teste',
    hoje: () => relogio.dia,
    agora: () => relogio.ms,
    somarDias: util.somarDias,
    diasEntre: util.diasEntre,
    rng: () => {
      semente = (semente * 1103515245 + 12345) % 2147483648;
      return semente / 2147483648;
    },
    log: () => {}
  };
  return {
    ctx,
    raiz,
    relogio,
    avancarDias(n) {
      relogio.dia = util.somarDias(relogio.dia, n);
      relogio.ms += n * 86400000;
    },
    avancarSegundos(s) { relogio.ms += s * 1000; },
    limpar() { fs.rmSync(raiz, { recursive: true, force: true }); }
  };
}

module.exports = { criarAmbiente, APP };
