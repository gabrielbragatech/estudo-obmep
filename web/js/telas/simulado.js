// Simulado: prova inteira em modo prova (tela cheia, cartão-resposta, relógio corrido).
// Travas: a cada N dias e só nos dias da semana escolhidos (padrão: sábado e domingo), só prova reservada e inédita,
// checklist antes de começar, descarte só nos primeiros 15 minutos e aviso ao entregar cedo.
import { api } from '../api.js';
import { estado, agora } from '../estado.js';
import { h, icone, dataCurta, mmss, toast, erroToast, modal, confirmar, confirmarDigitando, plural, botaoAjuda, bloqueio, somarDias, diaSemanaCurto } from '../ui.js';
import { desenharPaginas } from '../pdf.js';
import { ir, definirGuarda } from '../app.js';

const LETRAS = ['A', 'B', 'C', 'D', 'E'];
let M = null;

export async function mostrar(principal, params) {
  const d = await api.get('/api/simulado');
  M = { principal, d, relogio: null, params: params || {} };
  if (d.ativo) abrirModoProva(d.ativo);
  else desenharInicio();
  return () => {
    if (M && M.relogio) clearInterval(M.relogio);
    const ov = document.querySelector('.modo-prova');
    if (ov) ov.remove();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    M = null;
  };
}

function nomeProva(id) {
  for (const f of estado.catalogo.fontes) {
    const p = f.provas.find((x) => x.id === id);
    if (p) return { rotulo: `${f.banca} ${p.ano}`, ano: p.ano, fonte: f, prova: p };
  }
  return { rotulo: id, ano: null };
}

function ajudaSimulado(s) {
  return botaoAjuda('Como funciona o simulado', [
    `A cada ${s.intervalo} dias você faz uma prova inteira da OBMEP N3: 20 questões em 2h30 corridas, como no dia da prova.`,
    `Só em ${s.diasNomes}. Se a data liberada cair num dia de semana, o simulado espera o próximo dia permitido. Intervalo e dias mudam em Configurações.`,
    'A sugestão é a prova mais antiga da reserva (as mais recentes ficam para perto da prova), mas você pode escolher outra das reservadas.',
    'Antes de começar, o app pede para confirmar: 2h30 livres, papel e lápis, celular longe.',
    'Durante a prova o relógio não para, nem se você fechar o app. Marque as respostas no cartão à direita.',
    'Na entrega sai a correção. As questões erradas vão para o Caderno como "a analisar". Marcou errado no cartão sem querer? Corrija em Caderno → Histórico.',
    'Começou sem querer? Dá para descartar só nos primeiros 15 minutos.'
  ], 'Uma prova reservada que teve alguma questão vista no treino ou no chat sai da fila (aparece riscada), porque não é mais inédita. A reserva se edita em Configurações.');
}

function desenharInicio() {
  const d = M.d;
  const s = d.situacao;
  const resultado = M.params.resultado ? d.historico.find((x) => x.id === M.params.resultado) : null;
  const blocos = [];
  if (resultado) blocos.push(folhaResultado(resultado));
  blocos.push(folhaProximo(s, d));
  blocos.push(folhaFila(s, d));
  if (d.historico.length) blocos.push(folhaHistorico(d.historico));
  M.principal.replaceChildren(h('div', { class: 'principal-estreita' },
    h('div', { class: 'topo' },
      h('div', null, h('h1', null, 'Simulado'), h('div', { class: 'sub' }, `Prova inteira da OBMEP N3 · 20 questões · 2h30 corridas · a cada ${s.intervalo} dias, em ${s.diasNomes}`)),
      ajudaSimulado(s)),
    h('div', { class: 'coluna' }, blocos)));
}

function folhaProximo(s, d) {
  const sug = s.sugestao ? nomeProva(s.sugestao) : null;
  const corpo = [h('h3', { class: 'folha-titulo t-simulado', style: { margin: 0 } }, 'Próximo simulado')];
  if (!sug) {
    corpo.push(h('div', { class: 'status-grande' }, 'Sem prova disponível'));
    corpo.push(bloqueio('Todas as provas reservadas já foram usadas (ou ficaram riscadas porque apareceram no treino ou no chat). Em Configurações você pode reservar outras provas.',
      h('button', { class: 'btn', type: 'button', onclick: () => ir('config') }, 'Abrir Configurações')));
    return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo', style: { display: 'grid', gap: '14px' } }, corpo));
  }
  const ultimoTxt = s.ultimo ? `O último foi em ${dataCurta(s.ultimo.data)} (${s.ultimo.acertos}/${s.ultimo.total}).` : 'Nenhum simulado feito ainda: o primeiro serve de ponto de partida.';
  if (s.podeComecar) {
    corpo.push(h('div', { class: 'status-grande', style: { color: 'var(--simulado)' } },
      s.atrasado ? `Liberado · atrasado ${plural(s.atrasado, 'dia', 'dias')}` : 'Liberado hoje'));
    corpo.push(h('p', { style: { margin: 0, fontSize: '16px' } }, ultimoTxt));
    if (s.questaoDoTreinoAberta) {
      corpo.push(bloqueio('Tem uma questão do treino com o cronômetro ligado. Responda, pause ou encerre o treino antes de começar o simulado.',
        h('button', { class: 'btn', type: 'button', onclick: () => ir('treino') }, 'Ir para o treino')));
    } else {
      let escolhida = s.sugestao;
      const botao = h('button', { class: 'btn btn-simulado btn-grande', type: 'button', onclick: () => comecar(escolhida) }, `Começar: ${sug.rotulo}`);
      const sel = h('select', { class: 'entrada', style: { width: 'auto' } }, s.disponiveis.map((id) => h('option', { value: id, selected: id === s.sugestao }, `${nomeProva(id).rotulo}${id === s.sugestao ? ' (sugestão)' : ''}`)));
      sel.addEventListener('change', () => { escolhida = sel.value; botao.textContent = `Começar: ${nomeProva(escolhida).rotulo}`; });
      corpo.push(h('label', { class: 'campo' }, 'Prova', h('small', null, 'A sugestão é a mais antiga da reserva; as mais recentes ficam para perto da prova.'), sel));
      corpo.push(h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' } },
        botao,
        h('span', { class: 'ajuda' }, 'Faça num momento com 2h30 livres, sem interrupção.')));
    }
  } else {
    const dia = s.proximoDiaProva;
    const quando = s.diasParaProximo === 1 ? 'amanhã' : diaSemanaCurto(dia);
    corpo.push(h('div', { class: 'status-grande' }, `Próximo dia de prova: ${dataCurta(dia)} (${quando})`));
    const motivo = s.vencido
      ? `Já passou o intervalo de ${s.intervalo} dias, mas o simulado só acontece em ${s.diasNomes}.`
      : `O simulado é a cada ${s.intervalo} dias (libera em ${dataCurta(s.proximo)}), só em ${s.diasNomes}, sempre com prova inédita, para medir a evolução.`;
    corpo.push(bloqueio(`${motivo} ${ultimoTxt} Até lá, siga o treino do dia.`,
      h('div', { style: { color: 'var(--grafite)' } }, 'Sugestão de prova: ', h('strong', null, sug.rotulo), '.')));
  }
  return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo', style: { display: 'grid', gap: '14px' } }, corpo));
}

// Fila das provas reservadas: feitas, a da vez, as seguintes e as riscadas.
function folhaFila(s, d) {
  const itens = [];
  for (const x of d.historico) itens.push({ id: x.prova, tipo: 'feita', sim: x });
  s.fila.forEach((id, i) => itens.push({ id, tipo: i === 0 ? 'vez' : 'fila' }));
  for (const id of s.queimadas) itens.push({ id, tipo: 'queimada' });
  const vistos = new Set();
  const lista = itens.filter((x) => (vistos.has(x.id) ? false : vistos.add(x.id)))
    .map((x) => Object.assign(x, { p: nomeProva(x.id) }))
    .sort((a, b) => (a.p.ano || 0) - (b.p.ano || 0));
  const el = lista.map((x) => {
    if (x.tipo === 'feita') return h('span', { class: 'item-fila feita', title: `Feita em ${dataCurta(x.sim.data)}` }, `✓ ${x.p.ano} · ${x.sim.acertos}/${x.sim.total}`);
    if (x.tipo === 'vez') return h('span', { class: 'item-fila vez', title: 'Sugestão para o próximo simulado' }, `→ ${x.p.ano} (sugestão)`);
    if (x.tipo === 'queimada') return h('span', { class: 'item-fila queimada', title: 'Alguma questão desta prova já apareceu no treino: não é mais inédita.' }, String(x.p.ano));
    return h('span', { class: 'item-fila', title: 'Na fila' }, String(x.p.ano));
  });
  return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo' },
    h('h3', { class: 'folha-titulo t-simulado' }, 'Provas reservadas'),
    h('p', { class: 'ajuda', style: { margin: '0 0 12px' } }, 'Da mais antiga para a mais recente; as mais recentes ficam para perto da prova. Essas provas nunca aparecem no treino. ',
      h('button', { class: 'link', type: 'button', onclick: () => ir('config') }, 'editar a reserva')),
    lista.length ? h('div', { class: 'fila-provas' }, el) : h('p', { style: { margin: 0 } }, 'Nenhuma prova reservada.'),
    s.queimadas.length ? h('p', { class: 'ajuda', style: { margin: '12px 0 0' } }, `Riscadas: ${plural(s.queimadas.length, 'prova teve', 'provas tiveram')} questão vista no treino e não ${s.queimadas.length === 1 ? 'serve' : 'servem'} mais para simulado.`) : null));
}

function graficoNotas(hist) {
  const pts = hist.slice().sort((a, b) => (a.fim || 0) - (b.fim || 0));
  if (pts.length < 2) return null;
  const W = 640; const H = 180; const ml = 30; const mr = 16; const mt = 12; const mb = 26;
  const x = (i) => ml + (i * (W - ml - mr)) / (pts.length - 1);
  const y = (v) => mt + (1 - v / 20) * (H - mt - mb);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'grafico-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Acertos nos simulados: ${pts.map((p) => `${nomeProva(p.prova).ano} ${p.acertos}`).join(', ')}`);
  let html = '';
  for (const v of [0, 5, 10, 15, 20]) {
    html += `<line x1="${ml}" x2="${W - mr}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grade)" stroke-width="1"/>`;
    html += `<text x="${ml - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  }
  html += `<polyline fill="none" stroke="var(--simulado)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${pts.map((p, i) => `${x(i)},${y(p.acertos)}`).join(' ')}"/>`;
  pts.forEach((p, i) => {
    html += `<circle cx="${x(i)}" cy="${y(p.acertos)}" r="5" fill="var(--simulado)" stroke="var(--papel)" stroke-width="2"><title>${nomeProva(p.prova).rotulo} · ${dataCurta(p.data)}: ${p.acertos}/${p.total}</title></circle>`;
    html += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${dataCurta(p.data)}</text>`;
  });
  const u = pts[pts.length - 1];
  html += `<text x="${x(pts.length - 1)}" y="${y(u.acertos) - 10}" text-anchor="middle" style="fill:var(--grafite);font-weight:600">${u.acertos}</text>`;
  svg.innerHTML = html;
  return svg;
}

function folhaHistorico(hist) {
  const linhas = hist.map((s) => h('tr', null,
    h('td', null, dataCurta(s.data)),
    h('td', null, nomeProva(s.prova).rotulo, s.antecipado ? h('span', { class: 'ajuda' }, ' (antecipado)') : null, s.foraDaOrdem ? h('span', { class: 'ajuda' }, ' (escolhida fora da ordem)') : null),
    h('td', { class: 'num' }, `${s.acertos}/${s.total}`),
    h('td', { class: 'num' }, mmss(s.segundos)),
    h('td', null, h('button', { class: 'link', type: 'button', onclick: () => { M.params = { resultado: s.id }; desenharInicio(); window.scrollTo(0, 0); } }, 'ver correção'))));
  return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo' },
    h('h3', { class: 'folha-titulo' }, 'Histórico'),
    graficoNotas(hist),
    h('table', { class: 'tabela', style: { marginTop: '10px' } },
      h('thead', null, h('tr', null, h('th', null, 'Data'), h('th', null, 'Prova'), h('th', { style: { textAlign: 'right' } }, 'Acertos'), h('th', { style: { textAlign: 'right' } }, 'Tempo'), h('th', null, ''))),
      h('tbody', null, linhas))));
}

function folhaResultado(s) {
  const grade = h('div', { class: 'correcao-grade' }, (s.correcao || []).map((c) => {
    const cls = c.certo ? 'c-ok' : (c.resposta ? 'c-erro' : 'c-branco');
    return h('div', { class: `c ${cls}`, title: c.certo ? 'certa' : (c.resposta ? `marcou ${c.resposta}, era ${c.gabarito}` : `em branco, era ${c.gabarito}`) },
      h('div', { class: 'n' }, String(c.n)),
      h('div', null, c.certo ? '✓' : (c.resposta ? `${c.resposta}→${c.gabarito}` : `—→${c.gabarito}`)));
  }));
  const erradas = (s.correcao || []).filter((c) => !c.certo);
  const porAssunto = new Map();
  for (const c of s.correcao || []) {
    const a = c.questaoRevelada ? c.questaoRevelada.assuntoNome : '?';
    if (!porAssunto.has(a)) porAssunto.set(a, { n: 0, c: 0 });
    porAssunto.get(a).n++;
    if (c.certo) porAssunto.get(a).c++;
  }
  return h('section', { class: 'folha', style: { borderColor: 'var(--simulado)' } }, h('div', { class: 'folha-corpo', style: { display: 'grid', gap: '14px' } },
    h('h3', { class: 'folha-titulo t-simulado', style: { margin: 0 } }, `Correção · ${nomeProva(s.prova).rotulo} · ${dataCurta(s.data)}`),
    h('div', null, h('div', { class: 'placar' }, h('span', { class: 'num' }, String(s.acertos)), h('span', { class: 'de' }, `de ${s.total} · ${mmss(s.segundos)}${s.automatico ? ' (entregue quando o tempo acabou)' : ''}`))),
    grade,
    h('p', { class: 'ajuda', style: { margin: 0 } }, [...porAssunto].map(([a, v]) => `${a} ${v.c}/${v.n}`).join(' · ')),
    erradas.length
      ? h('div', { class: 'aviso-forte info', style: { display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' } },
        h('span', { style: { flex: 1, minWidth: '240px' } }, `Próximo passo: ${plural(erradas.length, 'questão foi', 'questões foram')} para o Caderno como "a analisar". Leia a solução oficial e registre onde quebrou; aí entram na agenda de revisão.`),
        h('button', { class: 'btn btn-primaria', type: 'button', onclick: () => ir('caderno', { filtro: 'analisar' }) }, 'Analisar agora', icone('seta')))
      : h('p', { style: { margin: 0 } }, 'Gabaritou. Nada para analisar.'),
    h('p', { class: 'ajuda', style: { margin: 0 } }, 'Marcou uma letra errada no cartão sem querer? Corrija em Caderno → Histórico; a nota e o Caderno se ajustam.')));
}

// Checklist antes de começar: o botão só liga com tudo marcado.
function checklist(p) {
  return new Promise((resolve) => {
    let ok = false;
    const itens = [
      'Tenho 2h30 livres agora, sem interrupção.',
      'Papel, lápis e borracha estão na mesa.',
      'Celular longe e nada de calculadora.',
      'Vou marcar as respostas no cartão à direita da prova.'
    ];
    const caixas = itens.map((t) => h('input', { type: 'checkbox' }));
    const botao = h('button', { class: 'btn btn-simulado', type: 'button', disabled: true }, 'Começar a prova (o relógio liga)');
    const atualizar = () => { botao.disabled = !caixas.every((c) => c.checked); };
    for (const c of caixas) c.addEventListener('change', atualizar);
    const m = modal({
      titulo: `Antes de começar: ${p.rotulo}`,
      corpo: h('div', { class: 'form' },
        h('p', { style: { margin: 0, fontSize: '15.5px', color: 'var(--grafite-2)' } }, 'O relógio de 2h30 não para depois que começa, nem se você fechar o app. Confirme cada item:'),
        h('div', { class: 'checklist' }, itens.map((t, i) => h('label', null, caixas[i], t)))),
      aoFechar: () => resolve(ok)
    });
    botao.addEventListener('click', () => { ok = true; m.fechar(); });
    m.caixa.append(h('div', { class: 'modal-rodape' }, h('button', { class: 'btn btn-sutil', type: 'button', onclick: () => m.fechar() }, 'Agora não'), botao));
  });
}

async function comecar(provaId) {
  const p = nomeProva(provaId);
  const ok = await checklist(p);
  if (!ok) return;
  try {
    const r = await api.post('/api/simulado/iniciar', { prova: provaId });
    try { await document.documentElement.requestFullscreen(); } catch (e) { /* segue sem tela cheia */ }
    abrirModoProva(r.simulado);
  } catch (e) {
    erroToast(e);
    ir('simulado', null, { forcar: true });
  }
}

function abrirModoProva(sim) {
  const p = nomeProva(sim.prova);
  const relogio = h('div', { class: 'relogio', 'aria-live': 'off' }, '--:--');
  const aviso = h('div', { class: 'aviso-30 escondido' });
  const paginas = h('div', { class: 'paginas' }, h('div', { class: 'carregando' }, 'Carregando a prova…'));
  const resumo = h('p', { class: 'resumo' });
  const linhas = sim.numeros.map((n) => {
    const linha = h('div', { class: 'linha-q' }, h('span', { class: 'n' }, String(n)));
    for (const l of LETRAS) {
      const b = h('button', { class: 'b', type: 'button', 'aria-pressed': String(sim.respostas[n] === l), 'aria-label': `Questão ${n}, alternativa ${l}` }, l);
      b.addEventListener('click', () => marcar(sim, n, l, linha));
      linha.append(b);
    }
    return linha;
  });
  const atualizarResumo = () => {
    const resp = Object.values(sim.respostas).filter((v) => v && v !== 'branco').length;
    resumo.textContent = `Marcadas: ${resp} · em branco: ${sim.numeros.length - resp}. Clique de novo numa letra para apagar.`;
  };
  M.atualizarResumo = atualizarResumo;
  atualizarResumo();
  definirGuarda(() => 'O simulado está em andamento e o relógio não para. Se sair, volte pela tela Simulado para continuar.');
  const entregarBtn = h('button', { class: 'btn btn-simulado', type: 'button', onclick: () => entregar(sim, false) }, 'Entregar a prova');
  const telaCheia = h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', title: 'Tela cheia', onclick: () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else document.documentElement.requestFullscreen().catch(() => {});
  } }, icone('telaCheia'));
  const sair = h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: async () => {
    const ok = await confirmar('Sair da prova?', 'O relógio continua correndo enquanto você estiver fora. Para voltar: tela Simulado → a prova abre de novo onde parou. As marcações já estão salvas.', { confirmar: 'Sair (o relógio continua)', cancelar: 'Continuar a prova' });
    if (!ok) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    ir('hoje', null, { forcar: true });
  } }, icone('voltar'), 'Sair');
  const descartar = h('button', { class: 'link', type: 'button', onclick: async () => {
    if (agora() > sim.descarteAte) { toast('Já passou o prazo para descartar. Termine e entregue a prova.', 'erro'); return; }
    const hora = new Date(sim.descarteAte - (estado.offset || 0)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const ok = await confirmarDigitando('Descartar este simulado?',
      `Use só se começou sem querer. As marcações somem e a prova volta para a fila. Dá para descartar até ${hora}.`, 'DESCARTAR', 'Descartar o simulado');
    if (!ok) return;
    try {
      await api.post('/api/simulado/descartar', { id: sim.id });
      toast('Simulado descartado.');
      definirGuarda(null);
      ir('simulado', null, { forcar: true });
    } catch (e) { erroToast(e); }
  } }, 'começou sem querer? descartar');
  const linhaDescarte = h('p', { class: 'ajuda' }, descartar);
  const ov = h('div', { class: 'modo-prova' },
    h('div', null,
      h('div', { class: 'modo-prova-topo' },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px' } }, sair, h('span', { class: 'titulo' }, `Simulado · ${p.rotulo} · Nível 3 · 1ª fase`)),
        relogio,
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, telaCheia, entregarBtn)),
      aviso),
    h('div', { class: 'modo-prova-corpo' },
      paginas,
      h('aside', { class: 'cartao-resposta' },
        h('div', { class: 'rotulo-campo' }, 'Cartão-resposta'),
        linhas,
        resumo,
        h('p', { class: 'ajuda' }, 'As marcações são salvas na hora.'),
        linhaDescarte)));
  document.body.append(ov);
  const largura = Math.min(900, Math.max(480, paginas.clientWidth - 48));
  desenharPaginas(paginas, sim.arquivo, { largura }).catch((e) => paginas.replaceChildren(h('div', { class: 'carregando' }, `Não consegui abrir a prova (${e.message}).`)));
  const fim = sim.fimPrevisto;
  let entregando = false;
  const tique = () => {
    const resta = (fim - agora()) / 1000;
    relogio.textContent = mmss(Math.max(0, resta));
    relogio.classList.toggle('alerta', resta <= 30 * 60 && resta > 5 * 60);
    relogio.classList.toggle('critico', resta <= 5 * 60);
    if (resta <= 30 * 60) {
      aviso.classList.remove('escondido');
      aviso.textContent = resta <= 5 * 60 ? 'Faltam menos de 5 minutos. Confira o cartão-resposta.' : `Faltam ${Math.ceil(resta / 60)} minutos. Comece a passar tudo para o cartão.`;
    }
    if (linhaDescarte.isConnected && agora() > sim.descarteAte) linhaDescarte.remove();
    if (resta <= 0 && !entregando) {
      entregando = true;
      entregar(sim, true);
    }
  };
  tique();
  M.relogio = setInterval(tique, 500);
}

async function marcar(sim, n, letra, linha) {
  const atual = sim.respostas[n];
  const nova = atual === letra ? null : letra;
  try {
    await api.post('/api/simulado/marcar', { id: sim.id, n, resposta: nova });
    if (nova) sim.respostas[n] = nova; else delete sim.respostas[n];
    for (const b of linha.querySelectorAll('.b')) b.setAttribute('aria-pressed', String(b.textContent === nova));
    if (M && M.atualizarResumo) M.atualizarResumo();
  } catch (e) { erroToast(e); }
}

async function entregar(sim, automatico) {
  if (!automatico) {
    const brancos = sim.numeros.filter((n) => !sim.respostas[n] || sim.respostas[n] === 'branco');
    const restaMin = Math.floor((sim.fimPrevisto - agora()) / 60000);
    const partes = [];
    if (restaMin > 30) partes.push(`Ainda faltam ${Math.floor(restaMin / 60)}h${String(restaMin % 60).padStart(2, '0')} de prova. Use o tempo para revisar as questões difíceis.`);
    if (brancos.length) partes.push(`Em branco: ${brancos.join(', ')}.`);
    partes.push('Depois de entregar não dá para mudar nada.');
    const ok = await confirmar(restaMin > 30 ? 'Entregar tão cedo?' : 'Entregar a prova?', partes.join(' '), { confirmar: 'Entregar agora', cancelar: 'Voltar para a prova', perigo: restaMin > 30 });
    if (!ok) return;
  }
  try {
    const r = await api.post('/api/simulado/entregar', { id: sim.id });
    if (M && M.relogio) clearInterval(M.relogio);
    definirGuarda(null);
    const ov = document.querySelector('.modo-prova');
    if (ov) ov.remove();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    toast(automatico ? 'O tempo acabou: prova entregue.' : 'Prova entregue.');
    ir('simulado', { resultado: r.simulado.id }, { forcar: true });
  } catch (e) {
    if (automatico) {
      // O servidor entrega sozinho quando o tempo acaba; recarrega para mostrar.
      definirGuarda(null);
      setTimeout(() => ir('simulado', null, { forcar: true }), 2500);
    } else erroToast(e);
  }
}
