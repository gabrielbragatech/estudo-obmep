'use strict';
// Aba "Placar": o resumo do alto da tela (hoje, 7 dias e 30 dias), com acerto por área e tipos de erro.
// Só lê: usa as mesmas contas da Evolução e do placar de confiança.
const evolucao = require('./evolucao');
const placar = require('./placar');

function bloco(ctx, dias) {
  const desde = ctx.somarDias(ctx.hoje(), -(dias - 1));
  const d = evolucao.calcular(ctx, { desde });
  return {
    dias,
    desde,
    pontos: d.placar.pontos,
    maximo: d.placar.maximo,
    comPlacar: d.placar.n,
    questoes: d.total.questoes,
    certos: d.total.certos,
    porAssunto: d.porAssunto.map((a) => ({ id: a.id, nome: a.nome, curto: a.curto, n: a.n, certos: a.certos })),
    tiposErro: d.tiposErro
  };
}

function montar(ctx) {
  const h = ctx.hoje();
  const ts = ctx.store.get('tentativas').filter((t) => !t.abandonada && t.certo !== null && t.certo !== undefined);
  const s2 = ctx.store.get('segunda') || [];
  const porDia = [];
  for (let i = 13; i >= 0; i--) {
    const dia = ctx.somarDias(h, -i);
    const doDia = ts.filter((t) => t.data === dia);
    const f2 = placar.somar2f(s2.filter((r) => r && r.data === dia)); // 2ª fase (regra 21c)
    porDia.push({ data: dia, pontos: placar.somar(doDia).pontos + f2.pontos, questoes: doDia.length + f2.n });
  }
  return {
    hoje: h,
    regras: placar.PONTOS,
    blocos: [bloco(ctx, 1), bloco(ctx, 7), bloco(ctx, 30)],
    porDia,
    sequencia: evolucao.sequencia(ctx)
  };
}

module.exports = { montar };
