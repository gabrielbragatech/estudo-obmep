'use strict';
// Caderno de erros e agenda de revisões: 7 dias → 21 dias → resolvido (intervalos editáveis em Configurações).
const { novoId, somarDias, texto } = require('./util');

// Ordem da cadeia: texto → cena (Leitura) → modelo (Modelagem) → ferramenta (Conceito) → execução (Conta, Rigor, Tempo).
const TIPOS_ERRO = ['Leitura', 'Modelagem', 'Conceito', 'Conta', 'Rigor', 'Tempo', 'Outro'];
const INTERVALO = { 1: 7, 2: 21 };
// 'rigor' (17/11/2026): certa no raciocínio, mas a escrita da justificativa ficou incompleta (2ª fase).
const MOTIVOS = ['erro', 'duvida', 'chute', 'tempo', 'rigor', 'dica', 'branco'];

// Intervalos da agenda a partir da configuração (com os padrões 7 e 21 dias).
function intervalos(cfg) {
  const a = (cfg && cfg.agenda) || {};
  const e1 = Number.isInteger(a.etapa1) && a.etapa1 >= 1 ? a.etapa1 : INTERVALO[1];
  const e2 = Number.isInteger(a.etapa2) && a.etapa2 > e1 ? a.etapa2 : Math.max(INTERVALO[2], e1 + 1);
  return { 1: e1, 2: e2 };
}

function limparTipos(tipos) {
  if (!Array.isArray(tipos)) return [];
  const s = new Set(tipos.filter((t) => TIPOS_ERRO.includes(t)));
  return TIPOS_ERRO.filter((t) => s.has(t));
}

function novoErro(o) {
  const data = o.data;
  const status = o.status || 'ativo';
  const iv = o.intervalos || INTERVALO;
  const tipos = limparTipos(o.tipos);
  return {
    id: novoId('e'),
    questao: o.questao || null,
    rotulo: o.rotulo ? texto(o.rotulo, 200) : null,
    link: o.link ? texto(o.link, 500) : '',
    assunto: o.assunto || null,
    familia: o.familia || null,
    motivo: MOTIVOS.includes(o.motivo) ? o.motivo : 'erro',
    tipos,
    tipoOutro: tipos.includes('Outro') ? texto(o.tipoOutro, 80) : '',
    quebrou: texto(o.quebrou, 4000),
    reflexo: texto(o.reflexo, 2000),
    nota: texto(o.nota, 2000),
    data,
    etapa: status === 'ativo' ? 1 : null,
    proxima: status === 'ativo' ? (o.proxima || somarDias(data, iv[1])) : null,
    status,
    incompleto: !!o.incompleto,
    historico: [],
    irmas: [],
    simulado: o.simulado || null,
    origemId: o.origemId || null,
    criado: Date.now(),
    atualizado: Date.now()
  };
}

// resultado: 'ok' (certo, com certeza e no tempo), 'duvida' (certo, mas com dúvida, chute ou fora do tempo), 'erro'.
function aplicarRevisao(e, resultado, dia, tentativaId, iv0) {
  const iv = iv0 || INTERVALO;
  const etapaAntes = e.etapa || 1;
  if (resultado === 'ok') {
    if (etapaAntes >= 2) {
      e.status = 'resolvido';
      e.resolvidoEm = dia;
      e.proxima = null;
    } else {
      e.etapa = 2;
      e.proxima = somarDias(dia, iv[2]);
    }
  } else if (resultado === 'duvida') {
    e.proxima = somarDias(dia, iv[etapaAntes] || iv[1]);
  } else {
    e.etapa = 1;
    e.proxima = somarDias(dia, iv[1]);
  }
  e.historico.push({ data: dia, resultado, etapa: etapaAntes, tentativa: tentativaId || null });
  e.ultimaRevisao = dia;
  e.atualizado = Date.now();
  return e;
}

// Desfaz a última revisão registrada (para corrigir uma marcação errada): volta etapa, status e data.
function desfazerUltimaRevisao(e, iv0) {
  const iv = iv0 || INTERVALO;
  const ult = e.historico.pop();
  if (!ult) return null;
  e.status = 'ativo';
  e.etapa = ult.etapa || 1;
  delete e.resolvidoEm;
  const ant = e.historico.length ? e.historico[e.historico.length - 1] : null;
  e.ultimaRevisao = ant ? ant.data : null;
  e.proxima = ult.data;
  if (!ant) e.proxima = e.proxima || somarDias(e.data, iv[1]);
  e.atualizado = Date.now();
  return ult;
}

// Um item "a analisar" (vindo do simulado) entra na agenda quando o registro é preenchido.
function ativarAnalise(e, dia, iv0) {
  if (e.status !== 'analisar') return;
  const iv = iv0 || INTERVALO;
  e.status = 'ativo';
  e.etapa = 1;
  e.proxima = somarDias(dia, iv[1]);
  e.analisadoEm = dia;
}

module.exports = { TIPOS_ERRO, INTERVALO, MOTIVOS, intervalos, limparTipos, novoErro, aplicarRevisao, desfazerUltimaRevisao, ativarAnalise };
