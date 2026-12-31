'use strict';
// Placar de confiança (combinado com o Gabriel em 20/11/2026).
// Premia saber o que se sabe: a questão só vale pontos quando marcada com certeza.
//   1ª tentativa, certeza e certa ........ +5
//   1ª tentativa, certeza e errada ....... −5
//   1ª tentativa com dúvida e certa ...... +2 (a partir de 08/12/2026; antes valia 0) — a questão volta em 7 dias do mesmo jeito
//   1ª tentativa com dúvida e errada ..... 0 (dúvida nunca tira ponto)
//   1ª tentativa com chute ............... 0
//   revisão certa com certeza ............ +3  (inclui revisão antiga refeita, regra 3b de 03/12/2026: t.refeita)
//   revisão errada, com dúvida ou chute .. 0
//   com dica (pedida ou não), em qualquer caso ... 0 (e volta em 7 dias)
//   sem confiança marcada (chat antigo, simulado) ... fora do placar
// Máximo = 5 por 1ª tentativa + 3 por revisão (tudo certo e com certeza).
// 2ª fase (regra 21c, 29/12/2026, pedido dele: "uma da segunda fase feita completa vale por 6"):
//   questão nova com todos os itens certos ... +30 (6 × 5); revisão de 2ª fase com todos certos ... +18 (6 × 3)
//   parcial: 30 × certos ÷ itens (revisão 18 × ...), arredondado (meio sobe); errado/branco/dica = item não certo; nunca negativo.
//   O máximo soma 30 por nova e 18 por revisão de 2ª fase (30/12/2026: "todas as questões certinho, sem um pelinho de erro").
const PONTOS = { certezaCerta: 5, certezaErrada: -5, duvidaCerta: 2, revisaoCerta: 3 };
// Dúvida certa passou a valer +2 em 08/12/2026 (pedido dele). Antes disso, as mesmas tentativas seguem valendo 0.
const VIGENCIA_DUVIDA = '2026-12-08';
const PONTOS_2F = { nova: 30, revisao: 18 };

// Uma questão de 2ª fase (linha de dados/segunda.json): { itens, certos, revisao }.
function pontuar2f(r) {
  const itens = Number(r && r.itens);
  const certos = Number(r && r.certos);
  if (!Number.isInteger(itens) || itens < 1 || !Number.isInteger(certos) || certos < 0) return 0;
  const base = r.revisao ? PONTOS_2F.revisao : PONTOS_2F.nova;
  return Math.floor((base * Math.min(certos, itens)) / itens + 0.5);
}

function somar2f(rs) {
  let pontos = 0;
  let maximo = 0;
  let n = 0;
  let completas = 0;
  for (const r of rs || []) {
    if (!r || !Number.isInteger(Number(r.itens)) || Number(r.itens) < 1) continue;
    n++;
    pontos += pontuar2f(r);
    maximo += r.revisao ? PONTOS_2F.revisao : PONTOS_2F.nova;
    if (Number(r.certos) >= Number(r.itens)) completas++;
  }
  return { n, pontos, maximo, completas };
}

// Revisão = revisão do caderno (tipo 'revisao') ou questão antiga refeita (regra 3b, 03/12/2026).
function ehRevisao(t) {
  return t.tipo === 'revisao' || t.refeita === true;
}

function entra(t) {
  return !t.abandonada && t.certo !== null && t.certo !== undefined && !!t.confianca && t.tipo !== 'simulado' && t.modo !== 'simulado';
}

// Categoria de uma tentativa no placar (null = fora do placar).
function categoria(t) {
  if (!entra(t)) return null;
  const rev = ehRevisao(t);
  if (t.dica) return rev ? 'revisaoComDica' : 'comDica';
  if (t.confianca === 'certeza') {
    if (rev) return t.certo ? 'revisaoCerta' : 'revisaoErrada';
    return t.certo ? 'certezaCerta' : 'certezaErrada';
  }
  if (!rev && t.confianca === 'duvida' && t.certo) return 'duvidaCerta';
  return rev ? 'revisaoInsegura' : 'insegura';
}

function pontuar(t) {
  const c = categoria(t);
  if (c === 'certezaCerta') return PONTOS.certezaCerta;
  if (c === 'certezaErrada') return PONTOS.certezaErrada;
  if (c === 'duvidaCerta') return (t.data || '') >= VIGENCIA_DUVIDA ? PONTOS.duvidaCerta : 0;
  if (c === 'revisaoCerta') return PONTOS.revisaoCerta;
  return 0;
}

const CATEGORIAS = ['certezaCerta', 'certezaErrada', 'duvidaCerta', 'insegura', 'comDica', 'revisaoCerta', 'revisaoErrada', 'revisaoInsegura', 'revisaoComDica'];

function somar(ts) {
  const por = {};
  for (const c of CATEGORIAS) por[c] = { n: 0, pontos: 0 };
  let pontos = 0;
  let maximo = 0;
  for (const t of ts) {
    const c = categoria(t);
    if (!c) continue;
    const p = pontuar(t);
    por[c].n++;
    por[c].pontos += p;
    pontos += p;
    maximo += ehRevisao(t) ? PONTOS.revisaoCerta : PONTOS.certezaCerta;
  }
  const n = CATEGORIAS.reduce((a, c) => a + por[c].n, 0);
  return { pontos, maximo, n, por };
}

// ts: tentativas já filtradas pelo período. cat: catálogo (para o placar por assunto).
// s2 (opcional): linhas da 2ª fase do mesmo período (regra 21c); entram nos pontos e no máximo.
function calcular(ts, cat, s2) {
  const geral = somar(ts);
  const f2 = somar2f(s2);
  geral.pontos += f2.pontos;
  geral.maximo += f2.maximo;
  geral.n += f2.n;
  geral.segundaFase = f2;
  const porAssunto = cat ? cat.assuntos.map((a) => {
    const s = somar(ts.filter((t) => { const q = t.questao && cat.questao(t.questao); return q && q.assunto === a.id; }));
    return { id: a.id, nome: a.nome, curto: a.curto, pontos: s.pontos, maximo: s.maximo, n: s.n };
  }) : [];
  return Object.assign(geral, { regras: Object.assign({}, PONTOS, { segundaFaseNova: PONTOS_2F.nova, segundaFaseRevisao: PONTOS_2F.revisao }), porAssunto });
}

module.exports = { PONTOS, PONTOS_2F, VIGENCIA_DUVIDA, CATEGORIAS, categoria, pontuar, somar, pontuar2f, somar2f, calcular };
