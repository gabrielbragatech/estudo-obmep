// Evolução: acerto, tempo, calibração, retenção, tipos de erro, origem, semana a semana, calendário, simulados e mapa de domínio.
import { api } from '../api.js';
import { estado, pref } from '../estado.js';
import { h, mmss, pct, plural, dataCurta, paraData, diasEntre, botaoAjuda } from '../ui.js';

const PERIODOS = [['7', '7 dias'], ['30', '30 dias'], ['90', '90 dias'], ['tudo', 'Tudo']];
const ORIGENS = [
  { id: 'app', nome: 'App', cor: 'var(--serie-1)' },
  { id: 'chat', nome: 'Chat', cor: 'var(--serie-2)' },
  { id: 'simulado', nome: 'Simulado', cor: 'var(--serie-3)' }
];
const SVG = 'http://www.w3.org/2000/svg';

let E = null;

export async function mostrar(principal) {
  let periodo = pref.ler('evolucao.periodo', 'tudo');
  if (!PERIODOS.some(([id]) => id === periodo)) periodo = 'tudo';
  const d = await api.get(url(periodo));
  E = { principal, periodo, d };
  desenhar();
  return () => { E = null; };
}

function url(periodo) {
  return `/api/evolucao?periodo=${encodeURIComponent(periodo)}`;
}

async function mudarPeriodo(p) {
  if (!E || p === E.periodo) return;
  E.periodo = p;
  pref.gravar('evolucao.periodo', p);
  // Enquanto recarrega, os gráficos ficam como estão (mais apagados): sem pulo de layout.
  const grade = E.principal.querySelector('.evo-escopo');
  if (grade) grade.classList.add('recarregando');
  for (const b of E.principal.querySelectorAll('.filtro-periodo button')) b.setAttribute('aria-pressed', String(b.dataset.p === p));
  try {
    const d = await api.get(url(p));
    if (!E || E.periodo !== p) return;
    E.d = d;
    desenhar();
  } catch (e) {
    if (grade) grade.classList.remove('recarregando');
  }
}

function teto() { return (E.d.tempo && E.d.tempo.teto) || 450; }

function desenhar() {
  const d = E.d;
  const cf = (estado.config && estado.config.faixa) || {};
  const filtro = h('div', { class: 'filtro-periodo' },
    h('span', { class: 'rotulo-campo', style: { margin: 0 } }, 'Período'),
    h('div', { class: 'segmentos' }, PERIODOS.map(([id, nome]) => h('button', {
      type: 'button', 'data-p': id, 'aria-pressed': String(E.periodo === id), onclick: () => mudarPeriodo(id)
    }, nome))),
    h('span', { class: 'ajuda' }, E.periodo === 'tudo' ? 'Desde o começo.' : `Desde ${dataCurta(d.desde)}.`));
  E.principal.replaceChildren(h('div', { class: 'principal-estreita' },
    h('div', { class: 'topo' }, h('div', null, h('h1', null, 'Evolução'), h('div', { class: 'sub' }, 'Como está indo, por assunto, por origem e semana a semana.')),
      botaoAjuda('Como ler a Evolução', [
        'Esta tela só mostra números: nada aqui muda o seu treino.',
        'O Período (7, 30, 90 dias ou tudo) vale para os quadros de cima. A Linha do tempo, embaixo, mostra sempre as últimas semanas.',
        'Origem: App = treino no app; Chat = questões feitas no chat ou registradas à mão (contam acerto, mas não têm tempo nem confiança); Simulado = provas inteiras.',
        'Acerto limpo: certa, com certeza e no tempo. É o número que mais se parece com a prova: acertar sem hesitar e no ritmo.',
        'Acerto por assunto: a faixa verde (70% a 80%) é onde o treino rende mais. Assuntos com menos acerto recebem mais questões novas, sozinhos.',
        `Tempo: o teto é ${mmss(teto())} por questão (muda em Configurações). Acima disso conta como fora do tempo.`,
        'Placar de confiança: certa com certeza +5; errada com certeza −5; certa com dúvida +2 (desde 08/12/2026); errada com dúvida, chute ou dica 0 (volta em 7 dias); revisão certa com certeza +3. O máximo é 5 por questão nova e 3 por revisão.',
        'Calibração: compara a confiança que você marcou com o acerto de verdade. "Certeza" deveria acertar quase sempre.',
        'Retenção: nas revisões, limpa = certa, com certeza e no tempo.'
      ])),
    filtro,
    h('div', { class: 'evo-grade evo-escopo' },
      folha('largo', null, resumo(d)),
      folha('', 'Placar de confiança', placar(d)),
      folha('', 'Por origem', porOrigem(d)),
      folha('', 'Acerto por assunto', acertoPorAssunto(d)),
      folha('', 'Tempo médio por questão', tempoPorAssunto(d)),
      folha('', 'Calibração da confiança', calibracao(d)),
      folha('', 'Retenção nas revisões', retencao(d)),
      folha('', 'Tipos de erro', tiposErro(d)),
      folha('', 'Faixa das questões novas', faixa(d, cf)),
      folha('largo', 'Mapa de domínio por família', mapa(d))),
    h('h2', { class: 'evo-secao' }, 'Linha do tempo', h('small', null, 'não depende do período')),
    h('div', { class: 'evo-grade' },
      folha('largo', 'Semana a semana · últimas 12 semanas', semanaASemana(d)),
      folha('largo', 'Dias estudados', calendario(d)),
      d.simulados.length ? folha('largo', 'Simulados', simulados(d)) : null)));
}

function folha(cls, titulo, ...conteudo) {
  return h('section', { class: `folha ${cls}` }, h('div', { class: 'folha-corpo' }, titulo ? h('h3', { class: 'folha-titulo' }, titulo) : null, conteudo));
}

function resumo(d) {
  const t = d.total;
  const c = d.contagem;
  const partes = [];
  if (!t.questoes) {
    partes.push(E.periodo === 'tudo' ? 'Ainda não há questões respondidas. Os gráficos aparecem conforme você treina.' : 'Nenhuma questão neste período.');
  } else {
    partes.push(h('span', null, E.periodo === 'tudo' ? 'Em ' : 'No período: ', h('strong', null, plural(t.diasEstudados, 'dia', 'dias')), ' de estudo, ', h('strong', null, plural(t.questoes, 'questão', 'questões')), ' com ', h('strong', null, pct(t.certos, t.questoes)), ' de acerto. '));
    if (d.limpo.n) partes.push(h('span', null, 'Acerto limpo no app: ', h('strong', null, pct(d.limpo.limpas, d.limpo.n)), ` (${d.limpo.limpas} de ${d.limpo.n}). `));
    if (d.tempo.n) partes.push(h('span', null, 'Tempo médio ', h('strong', null, mmss(d.tempo.medio)), ` (teto ${mmss(d.tempo.teto)}); ${plural(d.tempo.foraDoTempo, 'passou', 'passaram')} do teto. `));
  }
  partes.push(h('span', null, 'Sequência atual: ', h('strong', null, plural(t.sequencia, 'dia', 'dias')), '. '));
  if (c.dias !== null) partes.push(h('span', null, 'Faltam ', h('strong', null, plural(c.dias, 'dia', 'dias')), ` para a 1ª fase (${dataCurta(c.data)}${c.confirmada ? '' : ', data estimada'}).`));
  const cad = d.caderno;
  return h('div', null,
    h('p', { class: 'resumo-frase', style: { margin: 0 } }, partes),
    h('p', { class: 'ajuda', style: { margin: '10px 0 0' } }, `Caderno (agora): ${cad.ativos} na agenda · ${cad.analisar} a analisar · ${cad.resolvidos} resolvidos.`));
}

function barraLinha(nome, fracao, valor, titulo, extras) {
  const trilho = h('div', { class: 'barra-trilho', title: titulo || '' }, h('span', { class: 'base' }));
  if (extras) for (const x of extras) trilho.append(x);
  if (fracao !== null) trilho.append(h('span', { class: 'barra', style: { width: `${Math.max(0, Math.min(1, fracao)) * 100}%` } }));
  return h('div', { class: 'barra-linha' }, h('span', { class: 'nome', title: nome }, nome), trilho, h('span', { class: 'val' }, valor));
}

function placar(d) {
  const p = d.placar;
  if (!p || !p.n) return h('p', { class: 'vazio-leve', style: { margin: 0 } }, 'O placar aparece quando houver questões com confiança marcada.');
  const r = p.regras;
  const fr = p.maximo ? Math.max(0, p.pontos) / p.maximo : 0;
  const linha = (nome, c, pts) => {
    const x = Array.isArray(c) ? c.reduce((a, k) => ({ n: a.n + p.por[k].n, pontos: a.pontos + p.por[k].pontos }), { n: 0, pontos: 0 }) : p.por[c];
    return barraLinha(nome, p.n ? x.n / p.n : null, x.n ? `${x.n} · ${x.pontos > 0 ? '+' : ''}${x.pontos}` : '—', `${nome}: ${x.n} ${x.n === 1 ? 'questão' : 'questões'}, ${pts} cada`);
  };
  const assuntos = p.porAssunto.filter((a) => a.n);
  return h('div', null,
    h('p', { style: { margin: '0 0 8px', fontSize: '1.6em', fontWeight: 700 } }, `${p.pontos}`, h('span', { style: { fontSize: '0.5em', fontWeight: 400 } }, ` de ${p.maximo} (${Math.round(fr * 100)}%)`)),
    h('div', { class: 'barra-trilho', title: `${p.pontos} de ${p.maximo}` }, h('span', { class: 'base' }), h('span', { class: 'barra', style: { width: `${fr * 100}%` } })),
    h('div', { class: 'barras', style: { marginTop: '10px' } },
      linha('Certeza e certa', 'certezaCerta', `+${r.certezaCerta}`),
      linha('Certeza e errada', 'certezaErrada', `${r.certezaErrada}`),
      linha('Dúvida e certa', 'duvidaCerta', `+${r.duvidaCerta} (desde 08/12)`),
      linha('Dúvida errada ou chute', 'insegura', '0'),
      linha('Com dica', ['comDica', 'revisaoComDica'], '0'),
      linha('Revisão certa c/ certeza', 'revisaoCerta', `+${r.revisaoCerta}`),
      linha('Revisão errada ou insegura', ['revisaoErrada', 'revisaoInsegura'], '0')),
    assuntos.length ? h('p', { class: 'ajuda', style: { margin: '10px 0 0' } }, 'Por assunto: ', assuntos.map((a) => `${a.curto || a.nome} ${a.pontos}/${a.maximo}`).join(' · ')) : null,
    h('p', { class: 'ajuda', style: { margin: '6px 0 0' } }, 'Dúvida nunca tira ponto: certa vale +2 (desde 08/12/2026), errada vale 0, e nos dois casos a questão volta em 7 dias. O máximo é tudo certo e com certeza: 5 por nova, 3 por revisão.'));
}

function porOrigem(d) {
  const nomes = { app: 'App (treino)', chat: 'Chat / à mão', simulado: 'Simulado' };
  const linhas = d.porOrigem.map((o) => barraLinha(nomes[o.origem], o.n ? o.certos / o.n : null, o.n ? `${pct(o.certos, o.n)} · ${o.n}` : '—',
    o.n ? `${nomes[o.origem]}: ${o.certos} de ${o.n} certas` : `${nomes[o.origem]}: nenhuma no período`));
  const l = d.limpo;
  return h('div', null,
    h('div', { class: 'barras' }, linhas),
    h('p', { style: { margin: '12px 0 0' } }, 'Acerto limpo no app: ',
      h('strong', null, l.n ? `${pct(l.limpas, l.n)}` : '—'),
      l.n ? ` (${l.limpas} de ${l.n} certas, com certeza e no tempo)` : ''),
    h('p', { class: 'ajuda', style: { margin: '6px 0 0' } }, 'A distância entre o acerto e o acerto limpo mostra quanto do acerto ainda vem com dúvida, chute ou fora do tempo.'));
}

function acertoPorAssunto(d) {
  const linhas = d.porAssunto.map((a) => barraLinha(a.curto, a.n ? a.certos / a.n : null, a.n ? `${pct(a.certos, a.n)} · ${a.n}` : '—',
    a.n ? `${a.nome}: ${a.certos} de ${a.n} certas` : `${a.nome}: sem questões ainda`,
    [h('span', { class: 'meta', style: { left: '70%', width: '10%' } })]));
  return h('div', null,
    h('div', { class: 'barras' }, linhas),
    h('div', { class: 'legenda' }, h('span', null, h('i', { style: { background: 'var(--certo-fundo)' } }), 'faixa-alvo de 70% a 80% (onde o treino rende mais)')),
    tabela(['Assunto', 'Certas', 'Total', '%'], d.porAssunto.map((a) => [a.nome, a.certos, a.n, a.n ? pct(a.certos, a.n) : '—'])));
}

function tempoPorAssunto(d) {
  const tt = teto();
  const max = Math.max(600, Math.ceil((tt * 4) / 3 / 60) * 60);
  const linha = (nome, medio, titulo) => {
    const extras = [h('span', { class: 'marca-teto', style: { left: `${(tt / max) * 100}%` }, title: `teto ${mmss(tt)}` })];
    if (medio !== null) extras.push(h('span', { class: 'ponto', style: { left: `${(Math.min(medio, max) / max) * 100}%` } }));
    return barraLinha(nome, null, medio !== null ? mmss(medio) : '—', titulo, extras);
  };
  const porAssunto = d.porAssunto.map((a) => linha(a.curto, a.tempoMedio,
    a.tempoMedio !== null ? `${a.nome}: média ${mmss(a.tempoMedio)} em ${a.nTempo} questões cronometradas; ${a.foraDoTempo} fora do tempo` : `${a.nome}: sem questões cronometradas`));
  const nomesFaixa = { 1: 'Faixa 1', 2: 'Faixa 2', 3: 'Faixa 3' };
  const porFaixa = d.porFaixaTempo.map((f) => linha(nomesFaixa[f.faixa], f.medio, f.n ? `${nomesFaixa[f.faixa]}: média ${mmss(f.medio)} em ${f.n} questões` : `${nomesFaixa[f.faixa]}: sem questões cronometradas`));
  return h('div', null,
    h('div', { class: 'barras' }, porAssunto),
    h('div', { class: 'rotulo-campo', style: { margin: '14px 0 6px' } }, 'Por faixa'),
    h('div', { class: 'barras' }, porFaixa),
    h('div', { class: 'legenda' },
      h('span', null, h('i', { style: { background: 'var(--tinta-grafico)', borderRadius: '50%' } }), 'tempo médio'),
      h('span', null, h('i', { style: { background: 'var(--caneta)', width: '3px' } }), `teto de ${mmss(tt)} (escala até ${mmss(max)})`)));
}

function calibracao(d) {
  const nomes = { certeza: 'Com certeza', duvida: 'Com dúvida', chute: 'No chute' };
  const linhas = d.calibracao.map((c) => barraLinha(nomes[c.confianca], c.n ? c.certos / c.n : null, c.n ? `${pct(c.certos, c.n)} · ${c.n}` : '—', `${nomes[c.confianca]}: ${c.certos} de ${c.n} certas`));
  return h('div', null,
    h('div', { class: 'barras' }, linhas),
    h('p', { class: 'ajuda', style: { margin: '12px 0 0' } },
      `Bem calibrado: "com certeza" perto de 100% e "no chute" perto de 20%. Erros com certeza: ${d.errosComCerteza} · acertos no chute: ${d.acertosNoChute}.`));
}

function retencao(d) {
  const r = d.retencao;
  if (!r.n) return h('p', { class: 'vazio-leve', style: { margin: 0 } }, 'As revisões aparecem aqui depois do primeiro dia de revisão.');
  const seg = (n, cor, nome) => (n ? h('span', { style: { width: `${(n / r.n) * 100}%`, background: cor }, title: `${nome}: ${n}` }) : null);
  return h('div', null,
    h('div', { class: 'pilha', role: 'img', 'aria-label': `${r.ok} limpas, ${r.duvida} com dúvida, ${r.erro} erradas` },
      seg(r.ok, 'var(--certo)', 'limpas'), seg(r.duvida, 'var(--aviso)', 'com dúvida ou fora do tempo'), seg(r.erro, 'var(--caneta)', 'erradas')),
    h('div', { class: 'legenda' },
      h('span', null, h('i', { style: { background: 'var(--certo)' } }), `limpas ${r.ok}`),
      h('span', null, h('i', { style: { background: 'var(--aviso)' } }), `com dúvida ou fora do tempo ${r.duvida}`),
      h('span', null, h('i', { style: { background: 'var(--caneta)' } }), `erradas ${r.erro}`)),
    h('p', { class: 'ajuda', style: { margin: '10px 0 0' } }, `${pct(r.ok, r.n)} das ${r.n} revisões saíram limpas.`));
}

function tiposErro(d) {
  const max = Math.max(1, ...d.tiposErro.map((t) => t.n));
  const total = d.tiposErro.reduce((s, t) => s + t.n, 0);
  if (!total) return h('p', { class: 'vazio-leve', style: { margin: 0 } }, 'Nenhum erro registrado no período.');
  return h('div', { class: 'barras' }, d.tiposErro.map((t) => barraLinha(t.tipo, t.n / max, String(t.n), `${t.tipo}: ${t.n}`)));
}

function faixa(d, cf) {
  const nomes = { 1: 'fácil (1–7)', 2: 'média (8–14)', 3: 'difícil (15–20)' };
  const f = d.faixa;
  const porFaixa = d.porFaixa.map((x) => barraLinha(`Faixa ${x.faixa}`, x.n ? x.certos / x.n : null, x.n ? `${pct(x.certos, x.n)} · ${x.n}` : '—', `faixa ${x.faixa}: ${x.certos} de ${x.n}`));
  return h('div', null,
    h('p', { style: { margin: '0 0 12px' } }, 'Novas saem agora da ', h('strong', null, `faixa ${f.atual}, ${nomes[f.atual]}`),
      f.modo === 'auto' ? `. Sobe com mais de ${cf.sobe || 80}% nas últimas ${cf.janela || 20}; desce com menos de ${cf.desce || 70}%.` : ' (fixa em Configurações).'),
    h('div', { class: 'barras' }, porFaixa),
    f.mudancas.length ? h('p', { class: 'ajuda', style: { margin: '10px 0 0' } }, `Mudanças: ${f.mudancas.map((m) => `${dataCurta(m.data)} ${m.de}→${m.para}${m.manual ? ' (manual)' : ''}`).join(' · ')}`) : null);
}

// ---------- semana a semana: dois gráficos no mesmo eixo de semanas (sem eixo duplo) ----------
function svg(tag, attrs, ...filhos) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  for (const f of filhos) if (f) el.append(f);
  return el;
}

function texto(x, y, conteudo, attrs) {
  const t = svg('text', Object.assign({ x, y }, attrs || {}));
  t.textContent = conteudo;
  return t;
}

// Coluna com o topo arredondado (4px) e a base reta.
function colunaArredondada(x, y, w, hgt, cor) {
  const r = Math.min(4, w / 2, hgt);
  const d = `M${x},${y + hgt} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + hgt} Z`;
  return svg('path', { d, fill: cor });
}

function tetoLimpo(v) {
  if (v <= 5) return 5;
  if (v <= 10) return 10;
  if (v <= 20) return Math.ceil(v / 5) * 5;
  return Math.ceil(v / 10) * 10;
}

function semanaASemana(d) {
  const semanas = d.semanas;
  const total = semanas.reduce((s, x) => s + x.n, 0);
  if (!total) return h('p', { class: 'vazio-leve', style: { margin: 0 } }, 'Nenhuma questão nas últimas 12 semanas.');
  // Largura próxima da largura real do quadro (texto do gráfico fica perto de 12px).
  const W = 1000;
  const ml = 40;
  const mr = 52;
  const banda = (W - ml - mr) / semanas.length;
  const cx = (i) => ml + banda * i + banda / 2;
  const caixa = h('div', { class: 'evo-semanas' });
  const dica = h('div', { class: 'evo-dica', role: 'status', hidden: true });
  const destaques = [];

  // Gráfico 1: questões por semana, empilhadas por origem.
  const H1 = 220; const mt1 = 16; const mb1 = 28;
  const maxN = tetoLimpo(Math.max(...semanas.map((x) => x.n)));
  const y1 = (v) => mt1 + (1 - v / maxN) * (H1 - mt1 - mb1);
  const g1 = svg('svg', { viewBox: `0 0 ${W} ${H1}`, class: 'grafico-svg', role: 'img', 'aria-label': `Questões por semana nas últimas 12 semanas: ${semanas.map((s) => `${dataCurta(s.inicio)} ${s.n}`).join(', ')}` });
  for (const v of [0, maxN / 2, maxN]) {
    g1.append(svg('line', { x1: ml, x2: W - mr, y1: y1(v), y2: y1(v), stroke: 'var(--grade)', 'stroke-width': 1 }));
    g1.append(texto(ml - 8, y1(v) + 4, String(v), { 'text-anchor': 'end', class: 'eixo' }));
  }
  const larg = Math.min(24, banda * 0.55);
  semanas.forEach((s, i) => {
    const fundo = svg('rect', { x: ml + banda * i + 1, y: mt1 - 6, width: banda - 2, height: H1 - mt1 - mb1 + 6, rx: 4, class: 'destaque-semana' });
    g1.append(fundo);
    destaques.push([fundo]);
    let base = 0;
    const partes = ORIGENS.map((o) => ({ o, v: s[o.id] })).filter((p) => p.v > 0);
    partes.forEach((p, k) => {
      const topo = base + p.v;
      const yTop = y1(topo);
      const yBase = y1(base);
      const gap = k > 0 ? 2 : 0; // 2px de espaço entre segmentos empilhados
      const hgt = Math.max(0, yBase - yTop - gap);
      if (k === partes.length - 1) g1.append(colunaArredondada(cx(i) - larg / 2, yTop, larg, hgt, p.o.cor));
      else g1.append(svg('rect', { x: cx(i) - larg / 2, y: yTop, width: larg, height: hgt, fill: p.o.cor }));
      base = topo;
    });
    g1.append(texto(cx(i), H1 - 8, dataCurta(s.inicio), { 'text-anchor': 'middle', class: 'eixo' }));
  });
  const ult = semanas[semanas.length - 1];
  if (ult.n) g1.append(texto(cx(semanas.length - 1), y1(ult.n) - 7, String(ult.n), { 'text-anchor': 'middle', class: 'rotulo-valor' }));

  // Gráfico 2: acerto por semana (todas as origens) e acerto limpo (só app), no mesmo eixo de 0 a 100%.
  const H2 = 190; const mt2 = 14; const mb2 = 28;
  const y2 = (v) => mt2 + (1 - v) * (H2 - mt2 - mb2);
  const g2 = svg('svg', { viewBox: `0 0 ${W} ${H2}`, class: 'grafico-svg', role: 'img', 'aria-label': `Acerto por semana: ${semanas.map((s) => `${dataCurta(s.inicio)} ${s.n ? pct(s.certos, s.n) : 'sem questões'}`).join(', ')}` });
  for (const v of [0, 0.5, 1]) {
    g2.append(svg('line', { x1: ml, x2: W - mr, y1: y2(v), y2: y2(v), stroke: 'var(--grade)', 'stroke-width': 1 }));
    g2.append(texto(ml - 8, y2(v) + 4, `${Math.round(v * 100)}%`, { 'text-anchor': 'end', class: 'eixo' }));
  }
  const fundos2 = semanas.map((s, i) => {
    const r = svg('rect', { x: ml + banda * i + 1, y: mt2 - 4, width: banda - 2, height: H2 - mt2 - mb2 + 4, rx: 4, class: 'destaque-semana' });
    g2.append(r);
    destaques[i].push(r);
    return r;
  });
  void fundos2;
  const series = [
    { nome: 'Acerto (todas)', cor: 'var(--serie-neutra)', valor: (s) => (s.n ? s.certos / s.n : null) },
    { nome: 'Acerto limpo (app)', cor: 'var(--serie-1)', valor: (s) => (s.nConf ? s.limpas / s.nConf : null) }
  ];
  const rotulos = [];
  for (const se of series) {
    // Linha quebra nas semanas sem dados (sem inventar ponto).
    let trecho = [];
    const fechar = () => {
      if (trecho.length > 1) g2.append(svg('polyline', { points: trecho.join(' '), fill: 'none', stroke: se.cor, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      trecho = [];
    };
    semanas.forEach((s, i) => {
      const v = se.valor(s);
      if (v === null) { fechar(); return; }
      trecho.push(`${cx(i)},${y2(v)}`);
    });
    fechar();
    semanas.forEach((s, i) => {
      const v = se.valor(s);
      if (v !== null) g2.append(svg('circle', { cx: cx(i), cy: y2(v), r: 4, fill: se.cor, stroke: 'var(--papel)', 'stroke-width': 2 }));
    });
    // Rótulo só no último ponto com dado; se encostar no rótulo da outra linha, fica só a legenda e a dica.
    for (let i = semanas.length - 1; i >= 0; i--) {
      const v = se.valor(semanas[i]);
      if (v !== null) {
        const x = cx(i) + 10;
        const y = y2(v) + 4;
        if (!rotulos.some((r) => Math.abs(r.x - x) < 40 && Math.abs(r.y - y) < 15)) {
          rotulos.push({ x, y });
          g2.append(texto(x, y, `${Math.round(v * 100)}%`, { class: 'rotulo-valor' }));
        }
        break;
      }
    }
  }
  semanas.forEach((s, i) => g2.append(texto(cx(i), H2 - 8, dataCurta(s.inicio), { 'text-anchor': 'middle', class: 'eixo' })));

  // Camada de leitura: cada semana é um alvo grande (passar o mouse ou focar com Tab mostra os números da semana).
  const textoSemana = (s) => {
    const partes = [`Semana de ${dataCurta(s.inicio)} a ${dataCurta(s.fim)}`];
    if (!s.n) return [partes[0], 'Nenhuma questão.'];
    partes.push(`${plural(s.n, 'questão', 'questões')}: app ${s.app} · chat ${s.chat} · simulado ${s.simulado}`);
    partes.push(`Acerto ${pct(s.certos, s.n)} (${s.certos} de ${s.n})`);
    partes.push(s.nConf ? `Acerto limpo no app ${pct(s.limpas, s.nConf)} (${s.limpas} de ${s.nConf})` : 'Acerto limpo: sem questões do app');
    if (s.tempoMedio !== null) partes.push(`Tempo médio ${mmss(s.tempoMedio)}`);
    return partes;
  };
  const mostrarDica = (i, ev) => {
    destaques.forEach((rs, k) => rs.forEach((r) => r.classList.toggle('ativo', k === i)));
    const linhas = textoSemana(semanas[i]);
    dica.replaceChildren(...linhas.map((l, k) => h(k === 0 ? 'strong' : 'div', null, l)));
    dica.hidden = false;
    const cr = caixa.getBoundingClientRect();
    let x;
    if (ev && ev.clientX) x = ev.clientX - cr.left;
    else x = (cx(i) / W) * cr.width;
    const larguraDica = 250;
    // A dica fica do lado oposto ao da semana, para não cobrir a coluna.
    const esquerda = x + 16 + larguraDica > cr.width ? x - 16 - larguraDica : x + 16;
    dica.style.left = `${Math.max(0, Math.min(cr.width - larguraDica, esquerda))}px`;
    dica.style.top = '34px';
  };
  const esconder = () => {
    dica.hidden = true;
    destaques.forEach((rs) => rs.forEach((r) => r.classList.remove('ativo')));
  };
  for (const g of [g1, g2]) {
    const Hg = g === g1 ? H1 : H2;
    semanas.forEach((s, i) => {
      const alvo = svg('rect', { x: ml + banda * i, y: 0, width: banda, height: Hg, fill: 'transparent', tabindex: 0, class: 'alvo-semana', 'aria-label': textoSemana(s).join('. ') });
      alvo.addEventListener('pointermove', (ev) => mostrarDica(i, ev));
      alvo.addEventListener('pointerleave', esconder);
      alvo.addEventListener('focus', () => mostrarDica(i, null));
      alvo.addEventListener('blur', esconder);
      g.append(alvo);
    });
  }

  const legenda1 = h('div', { class: 'legenda' }, ORIGENS.map((o) => h('span', null, h('i', { style: { background: o.cor } }), o.nome)));
  const legenda2 = h('div', { class: 'legenda' }, series.map((se) => h('span', null, h('i', { class: 'chave-linha', style: { background: se.cor } }), se.nome)));
  caixa.append(
    h('div', { class: 'rotulo-campo', style: { margin: '0 0 4px' } }, 'Questões por semana'), legenda1, g1,
    h('div', { class: 'rotulo-campo', style: { margin: '16px 0 4px' } }, 'Acerto por semana'), legenda2, g2,
    dica);
  const tab = tabela(['Semana', 'Questões', 'App', 'Chat', 'Simulado', 'Acerto', 'Limpo (app)', 'Tempo médio'],
    semanas.slice().reverse().map((s) => [`${dataCurta(s.inicio)}–${dataCurta(s.fim)}`, s.n, s.app, s.chat, s.simulado,
      s.n ? pct(s.certos, s.n) : '—', s.nConf ? `${pct(s.limpas, s.nConf)} (${s.limpas}/${s.nConf})` : '—', s.tempoMedio !== null ? mmss(s.tempoMedio) : '—']));
  return h('div', null, caixa,
    h('p', { class: 'ajuda', style: { margin: '10px 0 0' } }, 'Semanas de segunda a domingo. Passe o mouse (ou use Tab) sobre uma semana para ver os números. Acerto limpo só existe para questões do app (as do chat não têm tempo nem confiança).'),
    tab);
}

function calendario(d) {
  const hoje = d.hoje;
  const inicio = d.calendario.inicio;
  const x0 = paraData(inicio);
  const recuo = x0.getDay();
  const celulas = [];
  for (let i = 0; i < recuo; i++) celulas.push(h('i', { class: 'futuro' }));
  const total = diasEntre(inicio, hoje);
  let dias = 0;
  for (let i = 0; i <= total; i++) {
    const dt = new Date(x0.getFullYear(), x0.getMonth(), x0.getDate() + i, 12);
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const n = d.calendario.dias[iso] || 0;
    if (n) dias++;
    const nivel = n === 0 ? '' : n <= 2 ? 'n1' : n <= 5 ? 'n2' : n <= 9 ? 'n3' : 'n4';
    celulas.push(h('i', { class: `${nivel}${iso === hoje ? ' hoje' : ''}`, title: `${dataCurta(iso)}: ${plural(n, 'questão', 'questões')}` }));
  }
  return h('div', null,
    h('div', { class: 'calendario', role: 'img', 'aria-label': `${dias} dias estudados nas últimas 26 semanas` }, celulas),
    h('div', { class: 'legenda' },
      h('span', null, 'menos'),
      ['var(--escala-0)', 'var(--escala-1)', 'var(--escala-2)', 'var(--escala-3)', 'var(--escala-4)'].map((c) => h('i', { style: { background: c } })),
      h('span', null, 'mais (0, 1–2, 3–5, 6–9, 10+ questões no dia)')),
    h('p', { class: 'ajuda', style: { margin: '8px 0 0' } }, `${plural(dias, 'dia estudado', 'dias estudados')} nas últimas 26 semanas. Cada coluna é uma semana (domingo em cima).`));
}

function simulados(d) {
  return tabela(['Data', 'Prova', 'Acertos', 'Tempo'], d.simulados.map((s) => [dataCurta(s.data), `OBMEP ${s.ano}`, `${s.acertos}/${s.total}`, mmss(s.segundos)]), true);
}

function mapa(d) {
  const blocos = estado.catalogo.assuntos.map((a) => {
    const fams = d.porFamilia.filter((f) => f.assunto === a.id);
    return h('div', { class: 'mapa-assunto' },
      h('h4', null, a.nome),
      h('div', { class: 'mapa-celulas' }, fams.map((f) => {
        let s = '';
        if (f.n) {
          const p = f.certos / f.n;
          s = p < 0.5 ? 's1' : p < 0.7 ? 's2' : p < 0.85 ? 's3' : 's4';
        }
        return h('div', { class: `mapa-celula ${s}`, title: f.n ? `${f.nome}: ${f.certos} de ${f.n} certas` : `${f.nome}: ainda sem questões` },
          h('span', { class: 'fam' }, f.nome),
          h('span', { class: 'v' }, f.n ? `${pct(f.certos, f.n)} · ${f.n}` : 'sem dados'));
      })));
  });
  return h('div', null,
    h('div', { class: 'legenda', style: { marginTop: 0, marginBottom: '12px' } },
      h('span', null, h('i', { style: { background: 'var(--papel)', border: '1px solid var(--traco)' } }), 'sem dados'),
      h('span', null, h('i', { style: { background: 'var(--escala-1)' } }), 'abaixo de 50%'),
      h('span', null, h('i', { style: { background: 'var(--escala-2)' } }), '50–69%'),
      h('span', null, h('i', { style: { background: 'var(--escala-3)' } }), '70–84%'),
      h('span', null, h('i', { style: { background: 'var(--escala-4)' } }), '85% ou mais')),
    h('div', { class: 'mapa' }, blocos));
}

function tabela(cab, linhas, aberta) {
  const t = h('table', { class: 'tabela' },
    h('thead', null, h('tr', null, cab.map((c, i) => h('th', { style: i > 0 && !aberta ? { textAlign: 'right' } : null }, c)))),
    h('tbody', null, linhas.map((l) => h('tr', null, l.map((v, i) => h('td', { class: i > 0 && !aberta ? 'num' : null }, String(v)))))));
  if (aberta) return t;
  return h('details', { class: 'ver-tabela' }, h('summary', null, 'ver como tabela'), t);
}
