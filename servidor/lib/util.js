'use strict';
// Utilidades gerais: datas locais, ids e leitura/gravação segura de JSON.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const pad = (n) => String(n).padStart(2, '0');

// Data local no formato AAAA-MM-DD (fuso do computador).
function hoje(d) {
  const x = d || new Date();
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

function dataValida(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [a, m, d] = s.split('-').map(Number);
  const x = new Date(a, m - 1, d, 12);
  return x.getFullYear() === a && x.getMonth() === m - 1 && x.getDate() === d;
}

function somarDias(iso, n) {
  const [a, m, d] = iso.split('-').map(Number);
  return hoje(new Date(a, m - 1, d + n, 12));
}

// Quantos dias de "de" até "ate" (ate - de).
function diasEntre(de, ate) {
  const [a1, m1, d1] = de.split('-').map(Number);
  const [a2, m2, d2] = ate.split('-').map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86400000);
}

// Dia da semana de uma data AAAA-MM-DD: 0 = domingo ... 6 = sábado.
function diaSemana(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d, 12).getDay();
}

function novoId(prefixo) {
  return `${prefixo}_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
}

function esperar(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch (e) {
    const fim = Date.now() + ms;
    while (Date.now() < fim) { /* espera ativa */ }
  }
}

// Gravação atômica: escreve num .tmp, sincroniza no disco e troca pelo arquivo final.
// Guarda a versão anterior em .bak. Tenta de novo se o Windows estiver com o arquivo preso
// (antivírus, OneDrive).
function gravarJSON(arquivo, dados) {
  const texto = JSON.stringify(dados, null, 2);
  const tmp = `${arquivo}.tmp`;
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, texto);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  if (fs.existsSync(arquivo)) {
    try { fs.copyFileSync(arquivo, `${arquivo}.bak`); } catch (e) { /* segue sem .bak */ }
  }
  let erro = null;
  for (let i = 0; i < 25; i++) {
    try {
      fs.renameSync(tmp, arquivo);
      return;
    } catch (e) {
      erro = e;
      esperar(40 * (i + 1));
    }
  }
  throw erro;
}

function lerJSONBruto(arquivo) {
  return JSON.parse(fs.readFileSync(arquivo, 'utf8').replace(/^﻿/, ''));
}

function copiar(obj) {
  return obj === undefined ? undefined : JSON.parse(JSON.stringify(obj));
}

function texto(v, max) {
  if (v === null || v === undefined) return '';
  const s = String(v).replace(/\r\n/g, '\n').trim();
  return max ? s.slice(0, max) : s;
}

module.exports = { hoje, dataValida, somarDias, diasEntre, diaSemana, novoId, gravarJSON, lerJSONBruto, copiar, texto, esperar };
