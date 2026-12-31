// Tela da questão: começar → responder no cartão → conferir → roteamento para o caderno.
import { api } from '../api.js';
import { estado, agora, pref, DESC_TIPOS, LEGENDA_TIPOS } from '../estado.js';
import { h, icone, mmss, dataCurta, toast, erroToast, modal, confirmar, bolhaTipo, NOMES_TIPO, plural, hojeLocal, botaoAjuda, bloqueio } from '../ui.js';
import { desenharRecorte, desenharPaginas } from '../pdf.js';
import { ir } from '../app.js';

const LETRAS = ['A', 'B', 'C', 'D', 'E'];
const CONF = [
  { id: 'certeza', nome: 'Certeza', tecla: '1' },
  { id: 'duvida', nome: 'Dúvida', tecla: '2' },
  { id: 'chute', nome: 'Chute', tecla: '3' }
];
const NOME_CONF = { certeza: 'certeza', duvida: 'dúvida', chute: 'chute' };
const PASSOS = ['Começar', 'Resolver', 'Conferir', 'Seguir'];
// Depois de conferir, o Enter só leva para a próxima questão depois deste tempo (evita pular a correção sem ler).
const TRAVA_ENTER_MS = 1800;
const AUTO_EXTERNA = {
  ok: 'Acertei com certeza',
  duvida: 'Acertei, mas com dúvida',
  erro: 'Errei'
};

let S = null;

export async function mostrar(principal) {
  const [r, pr] = await Promise.all([
    api.get('/api/treino'),
    api.get('/api/protocolos').catch(() => ({ protocolos: [] }))
  ]);
  if (!r.sessao) {
    ir('hoje');
    return null;
  }
  S = {
    principal,
    sessao: r.sessao,
    idx: r.sessao.atual,
    escolha: { letra: null, confianca: null },
    aba: 'enunciado',
    paginaInteira: false,
    zoom: pref.ler('zoom', 1),
    relogio: null,
    ocupado: false,
    respondidoEm: 0,
    simuladoAtivo: !!r.simuladoAtivo,
    protocolos: pr.protocolos || [],
    protEstado: new Map(),
    mostrarResumo: !!r.sessao.concluida
  };
  desenhar();
  const teclas = (ev) => tecla(ev);
  document.addEventListener('keydown', teclas);
  const redim = () => { if (S && !S.sessao.concluida) desenharFolha(); };
  let t = null;
  const aoRedimensionar = () => { clearTimeout(t); t = setTimeout(redim, 200); };
  window.addEventListener('resize', aoRedimensionar);
  // Fechar a janela no meio de uma questão: pausa sozinho (o tempo fora não conta).
  const aoFecharJanela = () => pausarAoSair(true);
  window.addEventListener('pagehide', aoFecharJanela);
  return () => {
    document.removeEventListener('keydown', teclas);
    window.removeEventListener('resize', aoRedimensionar);
    window.removeEventListener('pagehide', aoFecharJanela);
    pausarAoSair(false);
    if (S && S.relogio) clearInterval(S.relogio);
    S = null;
  };
}

// Sair da tela (ou fechar a janela) com a questão aberta: o app pausa sozinho.
function pausarAoSair(janelaFechando) {
  if (!S || S.sessao.concluida) return;
  const it = S.sessao.itens.find((x) => x.estado === 'andamento' && !x.pausadoEm);
  if (!it) return;
  if (janelaFechando) {
    try {
      fetch('/api/treino/pausar', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', 'X-App': 'estudo' },
        body: JSON.stringify({ idx: it.idx })
      });
    } catch (e) { /* a janela está fechando */ }
  } else {
    api.post('/api/treino/pausar', { idx: it.idx }).catch(() => {});
  }
  it.pausadoEm = agora();
}

// Tempo gasto na questão, sem as pausas.
function segundosDe(it) {
  if (!it || !it.inicio) return 0;
  const fim = it.pausadoEm || agora();
  return Math.max(0, (fim - it.inicio - (it.pausaMs || 0)) / 1000);
}

function tetoPadrao() {
  const t = estado.config && estado.config.treino ? Number(estado.config.treino.teto) : NaN;
  return Number.isInteger(t) && t >= 60 ? t : 450;
}

function item() { return S.sessao.itens[S.idx]; }

// Protocolos (o que funciona): os gerais marcados aparecem antes/durante; os do assunto, depois de conferir.
function protocolosGerais() { return S.protocolos.filter((p) => p.area === 'geral' && p.treino); }
function protocolosDoAssunto(q) {
  if (!q || !q.assunto) return [];
  return S.protocolos.filter((p) => p.area === q.assunto)
    .sort((a, b) => Number(b.familia === q.familia || b.familia === q.familia2) - Number(a.familia === q.familia || a.familia === q.familia2));
}
function blocoProtocolos(lista, rotulo, abertos) {
  if (!lista.length) return null;
  return h('div', { class: 'protocolos-treino' },
    h('div', { class: 'rot-prot' }, rotulo),
    lista.map((p, idx) => {
      const aberto = S.protEstado.has(p.id) ? S.protEstado.get(p.id) : (!!abertos && idx === 0);
      const el = h('details', { open: aberto },
        h('summary', null, p.titulo, p.familiaNome ? h('span', { class: 'ajuda', style: { fontWeight: 400 } }, ` · ${p.familiaNome}`) : null),
        p.quando ? h('div', { class: 'ajuda', style: { padding: '0 12px 8px', margin: 0 } }, `Quando usar: ${p.quando}`) : null,
        h('ol', { class: 'prot-passos' }, p.passos.map((t) => h('li', null, h('span', null, t)))));
      el.addEventListener('toggle', () => { S.protEstado.set(p.id, el.open); });
      return el;
    }));
}

function desenhar() {
  if (S.relogio) { clearInterval(S.relogio); S.relogio = null; }
  const visivel = S.sessao.itens[S.idx];
  if (S.sessao.concluida && (!visivel || visivel.estado !== 'respondido' || S.mostrarResumo)) {
    desenharResumo();
    return;
  }
  const it = item();
  S.escolha = { letra: null, confianca: null, auto: null };
  S.aba = 'enunciado';
  S.paginaInteira = false;
  S.el = {};
  S.el.folha = h('section', { class: 'folha questao-folha' });
  S.el.cartao = h('aside', { class: 'folha cartao' });
  S.principal.replaceChildren(
    topoTreino(),
    h('div', { class: 'questao-grade' }, S.el.folha, S.el.cartao));
  desenharFolha();
  desenharCartao();
  if (it.estado === 'andamento') iniciarRelogio();
}

function topoTreino() {
  const it = item();
  const bolhas = S.sessao.itens.map((x, i) => {
    let extra = '';
    if (x.estado === 'respondido') extra = x.resultado && x.resultado.certo ? 'b-ok' : 'b-erro';
    if (x.estado === 'pulado' || x.estado === 'abandonado') extra = 'b-pulada';
    if (i === S.idx) extra += ' atual';
    return bolhaTipo(x.tipo, extra.trim());
  });
  const validos = S.sessao.itens.filter((x) => x.estado !== 'pulado');
  const pos = validos.indexOf(it) + 1;
  const tipoTexto = it.tipo === 'revisao' && it.revisao ? `Revisão · etapa ${it.revisao.etapa}` : (it.tipo === 'livre' ? 'Treino livre · sem cronômetro' : NOMES_TIPO[it.tipo]);
  return h('div', { class: 'treino-topo' },
    h('div', { class: 'progresso', 'aria-label': `Questão ${pos} de ${validos.length}` },
      bolhas,
      h('span', { class: 'rotulo' }, `Questão ${pos} de ${validos.length} · `, h('span', { class: `t-${it.tipo}`, style: { fontWeight: 600 } }, tipoTexto))),
    h('div', { class: 'topo-acoes', style: { alignItems: 'center' } },
      h('button', { class: 'btn btn-sutil', type: 'button', onclick: encerrar }, 'Encerrar treino…'),
      ajudaTreino()));
}

function ajudaTreino() {
  const teto = mmss(tetoPadrao());
  const e1 = (estado.config && estado.config.agenda && estado.config.agenda.etapa1) || 7;
  return botaoAjuda('Como funciona o treino', [
    'Clique em Começar: a questão aparece e o cronômetro liga. Resolva no papel.',
    'Marque a letra (teclas A–E) e a sua confiança (1 = certeza, 2 = dúvida, 3 = chute). Seja honesto: é a confiança que decide se a questão volta.',
    'Clique em Conferir. O botão mostra o que vai ser enviado.',
    'Clicou numa letra diferente da que tinha no papel? Depois de conferir, use "Marquei a letra errada sem querer". A troca fica anotada no histórico.',
    'Se errou, leia a solução oficial e escreva onde quebrou. Se não der agora, clique em "Registrar depois": o erro fica pendente no Caderno e o treino segue.',
    `Certa com certeza e no tempo (até ${teto}) não volta. Certa com dúvida, no chute ou fora do tempo volta para revisão em ${e1} dias.`,
    'Precisa parar? Clique em Pausar (ou tecla P): a questão some e o cronômetro para. Se você sair da tela ou fechar a janela no meio da questão, o app pausa sozinho. Para voltar: Hoje → Continuar treino.',
    'Protocolos: os gerais marcados com "Mostrar no treino" aparecem no cartão; depois de conferir, aparecem os do assunto da questão.'
  ], `O teto (${teto}) muda em Configurações. O padrão 7:30 é o ritmo da prova: 20 questões em 2h30.`);
}

async function encerrar() {
  const faltam = S.sessao.itens.filter((x) => x.estado === 'novo').length;
  const aberta = S.sessao.itens.some((x) => x.estado === 'andamento');
  const semRegistro = S.sessao.itens.filter((x) => x.pendenteRegistro).length;
  const partes = [];
  if (aberta) partes.push('A questão aberta agora fica sem resposta e conta como vista (não volta como nova).');
  if (faltam) partes.push(`${plural(faltam, 'questão ainda não aberta volta', 'questões ainda não abertas voltam')} para o banco.`);
  if (semRegistro) partes.push(`${plural(semRegistro, 'erro fica', 'erros ficam')} sem "onde quebrou", pendente no Caderno.`);
  partes.push('O que você já respondeu fica salvo.');
  partes.push('Se é só uma pausa, clique em "Continuar aqui" e use Pausar: o treino fica esperando.');
  const ok = await confirmar('Encerrar o treino de vez?', partes.join(' '), { confirmar: 'Encerrar o treino', cancelar: 'Continuar aqui', perigo: aberta });
  if (!ok) return;
  try {
    await api.post('/api/treino/encerrar');
    ir('hoje');
  } catch (e) { erroToast(e); }
}

// ---------- folha da esquerda (enunciado / solução) ----------
function desenharFolha() {
  const it = item();
  if (!it) return;
  const q = it.questao;
  const respondido = it.estado === 'respondido';
  const cab = h('div', { class: 'questao-cabecalho' });
  const fonteTxt = q ? (respondido ? q.rotuloCompleto || q.rotulo : q.rotulo) : (it.externa ? it.externa.rotulo : 'Questão');
  cab.append(h('div', { class: 'fonte' }, fonteTxt));
  const direita = h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } });
  if (q && respondido && q.solucaoArquivo) {
    const abas = h('div', { class: 'abas', role: 'tablist' },
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(S.aba === 'enunciado'), onclick: () => { S.aba = 'enunciado'; desenharFolha(); } }, 'Enunciado'),
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(S.aba === 'solucao'), onclick: () => { S.aba = 'solucao'; desenharFolha(); } }, 'Solução oficial'));
    direita.append(abas);
  }
  if (q) {
    direita.append(h('div', { class: 'zoom' },
      h('button', { type: 'button', title: 'Diminuir', onclick: () => mudarZoom(-0.1) }, '−'),
      h('span', null, `${Math.round(S.zoom * 100)}%`),
      h('button', { type: 'button', title: 'Aumentar', onclick: () => mudarZoom(0.1) }, '+')));
    if (S.aba === 'enunciado') {
      direita.append(h('button', { class: 'link', type: 'button', onclick: () => { S.paginaInteira = !S.paginaInteira; desenharFolha(); } }, S.paginaInteira ? 'ver só a questão' : 'ver página inteira'));
    }
  }
  cab.append(direita);
  const area = h('div', { class: 'recorte-area' });
  const alvo = h('div', { class: 'recorte' }, h('div', { class: 'carregando' }, 'Carregando a prova…'));
  area.append(alvo);
  if (!q) {
    S.el.folha.replaceChildren(cab, externa(it));
    return;
  }
  if (it.estado === 'novo') {
    area.classList.add('velada');
    area.append(h('div', { class: 'veu' },
      h('strong', null, 'Papel e lápis na mão?'),
      h('span', null, 'A questão aparece quando você clicar em Começar. O cronômetro liga na mesma hora.')));
  } else if (it.estado === 'andamento' && it.pausadoEm) {
    area.classList.add('velada');
    area.append(h('div', { class: 'veu' },
      h('strong', null, 'Pausado'),
      h('span', null, 'A questão fica escondida e o cronômetro parado. O tempo da pausa não conta.'),
      h('button', { class: 'btn btn-primaria', type: 'button', onclick: retomar }, icone('play'), 'Retomar')));
  }
  S.el.folha.replaceChildren(cab, area);
  const larguraDisponivel = Math.max(320, area.clientWidth - 44);
  const erroDesenho = (e) => {
    alvo.replaceChildren(h('div', { class: 'carregando' }, `Não consegui abrir o PDF (${e.message}). Confira se a pasta provas/ está completa.`));
  };
  if (S.aba === 'solucao' && q.solucaoArquivo) {
    desenharRecorte(alvo, q.solucaoArquivo, q.solucaoRecorte, { escala: 1.45 * S.zoom, larguraDisponivel, ajustar: S.zoom <= 1 }).catch(erroDesenho);
  } else if (S.paginaInteira) {
    const paginas = [...new Set(q.recorte.map((p) => p[0]))];
    desenharPaginas(alvo, q.arquivo, { paginas, largura: Math.min(larguraDisponivel, 900 * S.zoom) }).catch(erroDesenho);
  } else {
    desenharRecorte(alvo, q.arquivo, q.recorte, { escala: 1.85 * S.zoom, larguraDisponivel, ajustar: S.zoom <= 1 }).catch(erroDesenho);
  }
}

function mudarZoom(d) {
  S.zoom = Math.min(1.8, Math.max(0.6, Math.round((S.zoom + d) * 10) / 10));
  pref.gravar('zoom', S.zoom);
  desenharFolha();
}

function externa(it) {
  const e = it.externa || {};
  return h('div', { class: 'externa' },
    h('span', { class: 'chip chip-borda', style: { justifySelf: 'start' } }, 'Fora do banco do app'),
    h('div', { class: 'rotulo' }, e.rotulo || 'Questão externa'),
    h('p', { style: { margin: 0, color: 'var(--grafite-2)' } }, 'Esta questão veio do chat. Resolva no papel, sem olhar o registro antigo, e depois diga como foi.'),
    e.link ? h('div', null, h('a', { class: 'btn', href: e.link, target: '_blank', rel: 'noopener' }, icone('externo'), 'Abrir enunciado')) : null);
}

// ---------- cartão-resposta (direita) ----------
function desenharCartao() {
  const it = item();
  const corpo = h('div', { class: 'folha-corpo' });
  if (it.estado === 'novo') corpo.append(...antesDeComecar(it));
  else if (it.estado === 'andamento') corpo.append(...respondendo(it));
  else corpo.append(...depois(it));
  S.el.cartao.replaceChildren(corpo);
}

function nomeTipoGrande(it) {
  if (it.tipo === 'revisao') return it.revisao ? `Revisão · etapa ${it.revisao.etapa}` : 'Revisão';
  if (it.tipo === 'livre') return 'Treino livre';
  if (it.tipo === 'irma') return 'Irmã (mesma família)';
  return 'Questão nova';
}

function tipoGrande(it) {
  return h('span', { class: `tipo-grande t-${it.tipo}` }, bolhaTipo(it.tipo), nomeTipoGrande(it));
}

function passos(it) {
  let atual;
  let titulo;
  let sub;
  if (it.estado === 'novo') {
    atual = 0; titulo = 'Passo 1 de 4 · Começar';
    sub = 'Papel e lápis na mão. O cronômetro liga quando você clicar em Começar.';
  } else if (it.estado === 'andamento') {
    atual = 1; titulo = 'Passo 2 de 4 · Resolver';
    sub = it.questao ? 'Resolva no papel. Depois marque a letra e a confiança e clique em Conferir.' : 'Resolva no papel, escolha como foi e confirme.';
  } else if (it.pendenteRegistro) {
    atual = 2; titulo = 'Passo 3 de 4 · Registrar o erro';
    sub = 'Leia a solução oficial e escreva onde quebrou. Se não der agora, clique em "Registrar depois".';
  } else {
    atual = 3; titulo = S.sessao.concluida ? 'Passo 4 de 4 · Ver o resumo' : 'Passo 4 de 4 · Próxima questão';
    sub = 'Leia a correção com calma antes de seguir.';
  }
  const bolas = [];
  PASSOS.forEach((nome, i) => {
    if (i) bolas.push(h('span', { class: 'ligacao' }));
    bolas.push(h('span', { class: `p${i < atual ? ' feito' : i === atual ? ' atual' : ''}`, title: nome }, i < atual ? '✓' : String(i + 1)));
  });
  return h('div', null, h('div', { class: 'passos', 'aria-hidden': 'true' }, bolas), h('div', { class: 'passo-atual' }, titulo, h('small', null, sub)));
}

function antesDeComecar(it) {
  const partes = [];
  partes.push(tipoGrande(it));
  partes.push(passos(it));
  const explica = {
    nova: 'Questão nova, de uma prova que você ainda não viu.',
    revisao: `Você errou (ou ficou em dúvida) nesta questão em ${it.revisao ? dataCurta(it.revisao.desde) : 'outro dia'}. Refaça do zero; o registro antigo só aparece depois.`,
    irma: 'Irmã: questão nova da mesma família de uma revisão de hoje.',
    livre: 'Treino livre: sem cronômetro na tela e fora da estatística de tempo.'
  };
  partes.push(h('p', { style: { margin: 0, color: 'var(--grafite-2)', fontSize: '15px' } }, explica[it.tipo] || ''));
  const teto = it.questao ? it.questao.teto : null;
  if (S.simuladoAtivo) {
    partes.push(bloqueio('Tem um simulado em andamento. O treino fica travado até você entregar a prova.',
      h('button', { class: 'btn btn-simulado', type: 'button', onclick: () => ir('simulado') }, 'Voltar para a prova')));
    return partes;
  }
  partes.push(h('button', { class: 'btn btn-primaria btn-grande', type: 'button', onclick: comecar }, 'Começar', h('span', { class: 'atalho' }, 'Enter')));
  if (teto && !it.semTempo) partes.push(h('p', { class: 'ajuda', style: { margin: 0 } }, `Teto de tempo: ${mmss(teto)} por questão (ritmo da prova).`));
  if (it.tipo !== 'revisao') partes.push(h('div', null, h('button', { class: 'link', type: 'button', onclick: pular }, 'pular esta questão (ela volta para o banco)')));
  partes.push(blocoProtocolos(protocolosGerais(), 'Seus protocolos para começar', true));
  return partes.filter(Boolean);
}

async function comecar() {
  if (S.ocupado) return;
  S.ocupado = true;
  try {
    const r = await api.post('/api/treino/iniciar', { idx: S.idx });
    S.sessao = r.sessao;
    const area = S.el.folha.querySelector('.recorte-area.velada');
    if (area) {
      area.classList.remove('velada');
      const veu = area.querySelector('.veu');
      if (veu) veu.remove();
    } else {
      desenharFolha();
    }
    desenharCartao();
    iniciarRelogio();
  } catch (e) { erroToast(e); } finally { S.ocupado = false; }
}

async function pular() {
  try {
    const r = await api.post('/api/treino/pular', { idx: S.idx });
    S.sessao = r.sessao;
    S.idx = r.sessao.atual;
    desenhar();
  } catch (e) { erroToast(e); }
}

function iniciarRelogio() {
  if (S.relogio) { clearInterval(S.relogio); S.relogio = null; }
  const it = item();
  if (!it || it.estado !== 'andamento') return;
  const atualizar = () => {
    const el = document.getElementById('tempo-questao');
    const caixa = document.getElementById('caixa-cronometro');
    if (!el) return;
    const seg = segundosDe(it);
    el.textContent = mmss(seg);
    const teto = it.questao ? it.questao.teto : tetoPadrao();
    if (caixa) {
      caixa.classList.toggle('alerta', seg > teto * 0.8 && seg <= teto);
      caixa.classList.toggle('estourou', seg > teto);
      caixa.classList.toggle('pausado', !!it.pausadoEm);
    }
  };
  atualizar();
  if (!it.pausadoEm) S.relogio = setInterval(atualizar, 250);
}

async function pausar() {
  const it = item();
  if (S.ocupado || !it || it.estado !== 'andamento' || it.pausadoEm) return;
  S.ocupado = true;
  try {
    const r = await api.post('/api/treino/pausar', { idx: S.idx });
    S.sessao = r.sessao;
    desenharFolha();
    desenharCartao();
    iniciarRelogio();
  } catch (e) { erroToast(e); } finally { S.ocupado = false; }
}

async function retomar() {
  const it = item();
  if (S.ocupado || !it || it.estado !== 'andamento' || !it.pausadoEm) return;
  S.ocupado = true;
  try {
    const r = await api.post('/api/treino/retomar', { idx: S.idx });
    S.sessao = r.sessao;
    desenharFolha();
    desenharCartao();
    iniciarRelogio();
  } catch (e) { erroToast(e); } finally { S.ocupado = false; }
}

function respondendo(it) {
  const partes = [tipoGrande(it), passos(it)];
  const teto = it.questao ? it.questao.teto : null;
  if (it.pausadoEm) {
    if (!it.semTempo) {
      partes.push(h('div', { class: 'cronometro pausado', id: 'caixa-cronometro' },
        h('div', { class: 'tempo', id: 'tempo-questao' }, mmss(segundosDe(it))),
        h('div', { class: 'teto' }, 'pausado', h('br'), `teto ${mmss(teto)}`)));
    }
    partes.push(h('p', { style: { margin: 0, color: 'var(--grafite-2)', fontSize: '15px' } }, 'Questão pausada. Ela fica escondida até você retomar; o tempo da pausa não conta.'));
    partes.push(h('button', { class: 'btn btn-primaria btn-grande', type: 'button', onclick: retomar }, icone('play'), 'Retomar', h('span', { class: 'atalho' }, 'Enter')));
    return partes;
  }
  const minutos = Math.floor(segundosDe(it) / 60);
  if (minutos >= 30) {
    partes.push(h('div', { class: 'aviso-forte aviso' }, `O cronômetro desta questão está em ${minutos} min. Se você parou no meio, da próxima vez use Pausar. Termine normalmente: ela só vai contar como fora do tempo.`));
  }
  const botaoPausa = h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: pausar, title: 'Pausar (tecla P)' }, icone('pausa'), 'Pausar', h('span', { class: 'atalho' }, 'P'));
  if (!it.semTempo) {
    partes.push(h('div', { class: 'cronometro', id: 'caixa-cronometro' },
      h('div', { class: 'tempo', id: 'tempo-questao' }, '0:00'),
      h('div', { class: 'teto' }, 'teto', h('br'), mmss(teto))));
    partes.push(h('div', { class: 'linha-pausa' }, botaoPausa, h('small', null, 'A questão some e o cronômetro para.')));
  } else {
    partes.push(h('div', { class: 'cronometro' }, h('div', { class: 'teto', style: { textAlign: 'left' } }, it.questao ? 'Treino livre — sem cronômetro.' : 'Resolva no papel, no seu ritmo.'), h('span', { id: 'tempo-questao', class: 'escondido' })));
    partes.push(h('div', { class: 'linha-pausa' }, botaoPausa));
  }
  if (!it.questao) {
    const opcoes = h('div', { class: 'confianca', style: { gridTemplateColumns: '1fr' }, role: 'group', 'aria-label': 'Como foi' }, Object.keys(AUTO_EXTERNA).map((k) => h('button', {
      type: 'button', 'aria-pressed': String(S.escolha.auto === k),
      onclick: () => { S.escolha.auto = k; desenharCartao(); }
    }, AUTO_EXTERNA[k])));
    partes.push(h('div', null, h('div', { class: 'rotulo-campo' }, 'Como foi?'), opcoes));
    partes.push(h('button', { class: 'btn btn-primaria btn-grande', type: 'button', disabled: !S.escolha.auto, onclick: () => enviarExterna(S.escolha.auto) },
      S.escolha.auto ? `Confirmar: ${AUTO_EXTERNA[S.escolha.auto].toLowerCase()}` : 'Confirmar'));
    if (!S.escolha.auto) partes.push(h('p', { class: 'motivo-bloqueio' }, 'Escolha uma das opções acima.'));
    return partes;
  }
  const alts = h('div', { class: 'alternativas-cartao', role: 'group', 'aria-label': 'Alternativas' }, LETRAS.map((l) => h('button', {
    class: 'alt', type: 'button', 'aria-pressed': String(S.escolha.letra === l), 'data-letra': l,
    onclick: () => { S.escolha.letra = l; desenharCartao(); }
  }, l)));
  const conf = h('div', { class: 'confianca', role: 'group', 'aria-label': 'Confiança' }, CONF.map((c) => h('button', {
    type: 'button', 'aria-pressed': String(S.escolha.confianca === c.id),
    onclick: () => { S.escolha.confianca = c.id; desenharCartao(); }
  }, c.nome, h('span', { class: 'tecla' }, c.tecla))));
  const pronto = S.escolha.letra && S.escolha.confianca;
  let falta = null;
  if (!S.escolha.letra && !S.escolha.confianca) falta = 'Falta marcar a letra e a confiança.';
  else if (!S.escolha.letra) falta = 'Falta marcar a letra (A–E).';
  else if (!S.escolha.confianca) falta = 'Falta marcar a confiança (1, 2 ou 3).';
  partes.push(
    h('div', null, h('div', { class: 'rotulo-campo' }, 'Sua resposta', h('span', { class: 'tecla', style: { opacity: 0.8 } }, 'A–E')), alts),
    h('div', null, h('div', { class: 'rotulo-campo' }, 'Confiança'), conf),
    h('button', { class: 'btn btn-primaria btn-grande', type: 'button', disabled: !pronto, onclick: conferir },
      pronto ? `Conferir: ${S.escolha.letra} · ${NOME_CONF[S.escolha.confianca]}` : 'Conferir', h('span', { class: 'atalho' }, 'Enter')));
  if (falta) partes.push(h('p', { class: 'motivo-bloqueio' }, falta));
  partes.push(h('p', { class: 'ajuda', style: { margin: 0 } }, pronto
    ? 'Confira se a letra marcada é a que está no seu papel.'
    : 'Seja honesto na confiança: é ela que decide se a questão volta.'));
  partes.push(blocoProtocolos(protocolosGerais(), 'Seus protocolos', false));
  return partes.filter(Boolean);
}

async function conferir() {
  if (S.ocupado || !S.escolha.letra || !S.escolha.confianca) return;
  S.ocupado = true;
  try {
    const r = await api.post('/api/treino/responder', { idx: S.idx, resposta: S.escolha.letra, confianca: S.escolha.confianca });
    aposResponder(r);
  } catch (e) { erroToast(e); } finally { S.ocupado = false; }
}

async function enviarExterna(auto) {
  if (S.ocupado || !auto) return;
  S.ocupado = true;
  try {
    const r = await api.post('/api/treino/responder', { idx: S.idx, autoavaliacao: auto });
    aposResponder(r);
  } catch (e) { erroToast(e); } finally { S.ocupado = false; }
}

function aposResponder(r) {
  if (S.relogio) { clearInterval(S.relogio); S.relogio = null; }
  S.respondidoEm = Date.now();
  S.sessao = r.sessao;
  const it = item();
  if (it.questao && it.questao.solucaoArquivo && it.resultado && !it.resultado.certo) S.aba = 'solucao';
  S.principal.querySelector('.treino-topo').replaceWith(topoTreino());
  desenharFolha();
  desenharCartao();
  if (it.mudancaFaixa) {
    const m = it.mudancaFaixa;
    const jan = (estado.config && estado.config.faixa && estado.config.faixa.janela) || 20;
    toast(m.para > m.de ? `Subiu para a faixa ${m.para}: ${m.acerto}% de acerto nas últimas ${jan} novas.` : `Voltou para a faixa ${m.para}: ${m.acerto}% nas últimas ${jan} novas.`);
  }
}

function marcaCaneta(texto, cor) {
  return h('span', { class: `nota-caneta${cor === true || cor === 'verde' ? ' verde' : cor === 'ocre' ? ' ocre' : ''}` }, texto);
}

function depois(it) {
  const partes = [tipoGrande(it), passos(it)];
  const r = it.resultado || {};
  const q = it.questao;
  if (q) {
    const alts = h('div', { class: 'alternativas-cartao' }, LETRAS.map((l) => {
      let cls = 'alt';
      if (l === r.gabarito) cls += ' correta';
      else if (l === r.resposta) cls += ' errada';
      return h('button', { class: cls, type: 'button', disabled: true, 'aria-pressed': String(l === r.resposta) }, l);
    }));
    const c = r.corrigida;
    partes.push(h('div', null,
      h('div', { class: 'rotulo-campo' }, 'Correção'),
      alts,
      h('div', { style: { marginTop: '12px' } }, r.certo ? marcaCaneta('certo!', true) : marcaCaneta(`era ${r.gabarito}`)),
      c ? h('p', { class: 'ajuda', style: { margin: '10px 0 0' } }, `Marcação corrigida (antes: ${c.de.resposta || '—'} · ${NOME_CONF[c.de.confianca] || '—'}).`) : null,
      r.tentativa ? h('div', { style: { marginTop: '6px' } }, h('button', { class: 'link', type: 'button', onclick: () => corrigirMarcacao(it) }, c ? 'corrigir de novo' : 'Marquei a letra errada sem querer')) : null));
    const linhas = [];
    if (!it.semTempo) {
      linhas.push(h('div', { class: 'linha' }, h('span', { class: 'rot' }, 'Tempo'),
        h('span', null, h('span', { class: 'mono', style: { marginRight: '8px' } }, mmss(r.segundos)),
          h('span', { class: `chip ${r.noTempo ? 'chip-certo' : 'chip-erro'}` }, r.noTempo ? 'no tempo' : 'fora do tempo'))));
    }
    linhas.push(h('div', { class: 'linha' }, h('span', { class: 'rot' }, 'Confiança'), h('span', { class: 'chip' }, NOME_CONF[r.confianca] || '—')));
    partes.push(h('div', { class: 'resultado' }, linhas));
  } else {
    partes.push(h('div', null, r.certo ? marcaCaneta(r.confianca === 'certeza' ? 'acertei!' : 'acertei, com dúvida', r.confianca === 'certeza' ? 'verde' : 'ocre') : marcaCaneta('errei de novo')));
  }
  partes.push(roteamento(it));
  if (q) {
    partes.push(h('div', { class: 'revelado' },
      h('div', { class: 'assunto' }, q.assuntoNome),
      h('div', { class: 'familia' }, q.familiaNome, q.familia2Nome ? ` · também: ${q.familia2Nome}` : ''),
      q.apelido ? h('div', { class: 'apelido' }, `“${q.apelido}”`) : null));
  }
  if (q) partes.push(blocoProtocolos(protocolosDoAssunto(q), `Seus protocolos de ${q.assuntoNome}`, false));
  if (it.irmaDe) partes.push(h('p', { class: 'ajuda', style: { margin: 0 } }, `Irmã de: ${it.irmaDe}`));
  if (it.tipo === 'revisao' && it.registroAnterior) partes.push(registroAntigo(it.registroAnterior));
  if (it.registro && (it.pendenteRegistro || (it.registroAdiado && it.registro.incompleto))) partes.push(formRegistro(it));
  else if (it.roteamento && it.roteamento.tipo === 'registrar' && it.registro) partes.push(registroSalvo(it.registro));
  else if (it.registro && it.roteamento && it.roteamento.tipo === 'revisar') partes.push(notaOpcional(it, 'O que te deixou inseguro? (opcional)'));
  else if (it.tipo === 'revisao' && it.roteamento && it.roteamento.resultado === 'erro' && it.registro) partes.push(notaOpcional(it, 'O que aconteceu desta vez? (opcional)'));
  partes.push(acoesFinais(it));
  return partes.filter(Boolean);
}

function roteamento(it) {
  const ro = it.roteamento || {};
  let cls = 'neutro';
  let txt = '';
  if (ro.tipo === 'feita') { cls = 'feita'; txt = 'Feita: certa, com certeza e no tempo. Não volta.'; }
  else if (ro.tipo === 'revisar') {
    cls = 'revisar';
    const mot = { duvida: 'com dúvida', chute: 'no chute', tempo: 'fora do tempo' }[ro.motivo] || '';
    txt = `Certa, mas ${mot}. Volta para revisão em ${dataCurta(ro.proxima)}.`;
  } else if (ro.tipo === 'registrar') {
    cls = 'registrar';
    txt = it.pendenteRegistro || !(it.registro && it.registro.incompleto)
      ? `Errada. Registre o erro abaixo; a questão volta em ${dataCurta(ro.proxima)}.`
      : `Errada. Registro adiado: fica pendente no Caderno. A questão volta em ${dataCurta(ro.proxima)}.`;
  }
  else if (ro.tipo === 'revisao') {
    const e2 = (estado.config && estado.config.agenda && estado.config.agenda.etapa2) || 21;
    if (ro.status === 'resolvido') { cls = 'feita'; txt = 'Revisão limpa na etapa 2: resolvido! Saiu do caderno.'; }
    else if (ro.resultado === 'ok') { cls = 'feita'; txt = `Revisão limpa. Etapa 2: volta em ${dataCurta(ro.proxima)} (${e2} dias).`; }
    else if (ro.resultado === 'duvida') { cls = 'revisar'; txt = `Certa, mas com dúvida ou fora do tempo: repete a etapa ${ro.etapa} (volta em ${dataCurta(ro.proxima)}).`; }
    else { cls = 'registrar'; txt = `Errou de novo: volta para a etapa 1 (${dataCurta(ro.proxima)}).`; }
  }
  return h('div', { class: `roteamento ${cls}` }, txt);
}

function registroSalvo(reg) {
  return h('div', { class: 'registro-antigo', style: { borderLeftColor: 'var(--caneta)' } },
    h('div', { class: 'quem' }, 'Registrado no caderno'),
    reg.tipos && reg.tipos.length ? h('div', { class: 'chips' }, reg.tipos.map((t) => h('span', { class: 'chip chip-erro' }, t))) : null,
    reg.quebrou ? h('div', null, h('strong', null, 'Onde quebrou: '), reg.quebrou) : null,
    reg.reflexo ? h('div', { class: 'reflexo-mao' }, reg.reflexo) : null,
    h('div', null, h('button', { class: 'link', type: 'button', onclick: () => ir('caderno') }, 'editar no caderno')));
}

function registroAntigo(reg) {
  return h('div', { class: 'registro-antigo' },
    h('div', { class: 'quem' }, `Seu registro de ${dataCurta(reg.data)}`),
    reg.tipos && reg.tipos.length ? h('div', { class: 'chips' }, reg.tipos.map((t) => h('span', { class: 'chip chip-erro' }, t))) : null,
    reg.quebrou ? h('div', null, h('strong', null, 'Onde quebrou: '), reg.quebrou) : null,
    reg.reflexo ? h('div', { class: 'reflexo-mao' }, reg.reflexo) : null);
}

export function formRegistro(it, aoSalvar) {
  const reg = it.registro;
  const tipos = new Set(reg.tipos || []);
  const outroIn = h('input', { class: 'entrada', type: 'text', maxlength: '80', placeholder: 'Ex.: marquei sem ler a última alternativa' });
  outroIn.value = reg.tipoOutro || '';
  const outroCampo = h('label', { class: 'campo', style: { display: tipos.has('Outro') ? 'grid' : 'none' } }, 'Qual é o outro tipo?', h('small', null, 'Uma expressão curta. Aparece no Caderno e no resumo da semana.'), outroIn);
  const botoesTipo = h('div', { class: 'tipos-erro', role: 'group', 'aria-label': 'Tipo de erro' }, estado.tiposErro.map((t) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(tipos.has(t)), title: DESC_TIPOS[t] || '' }, t);
    b.addEventListener('click', () => {
      if (tipos.has(t)) tipos.delete(t); else tipos.add(t);
      b.setAttribute('aria-pressed', String(tipos.has(t)));
      lacunaCampo.style.display = tipos.has('Conceito') ? 'grid' : 'none';
      outroCampo.style.display = tipos.has('Outro') ? 'grid' : 'none';
      if (t === 'Outro' && tipos.has('Outro')) outroIn.focus();
    });
    return b;
  }));
  const quebrou = h('textarea', { class: 'entrada', rows: '3', placeholder: 'Ex.: supus que os carros saíam juntos; não conferi o domínio…' });
  quebrou.value = reg.quebrou || '';
  const reflexo = h('textarea', { class: 'entrada', rows: '2', placeholder: 'Situação → o que fazer da próxima vez' });
  reflexo.value = reg.reflexo || '';
  const lacunaIn = h('input', { class: 'entrada', type: 'text', placeholder: 'Tema para estudar' });
  lacunaIn.value = reg.familiaNome || '';
  const lacunaCampo = h('label', { class: 'campo', style: { display: tipos.has('Conceito') ? 'grid' : 'none' } }, 'Lacuna de teoria', h('small', null, 'Erro de conceito vira um tema para estudar e fechar com um resumo.'), lacunaIn);
  const dica = reg.familiaDica ? h('div', { class: 'sugestao' },
    h('div', { style: { flex: 1 } }, h('strong', null, 'Reflexo típico da família: '), reg.familiaDica),
    h('button', { class: 'link', type: 'button', onclick: () => { reflexo.value = reg.familiaDica; reflexo.focus(); } }, 'usar e editar')) : null;
  const salvar = h('button', { class: 'btn btn-primaria', type: 'button' }, 'Salvar no caderno');
  salvar.addEventListener('click', async () => {
    if (!tipos.size) { toast('Marque pelo menos um tipo de erro.', 'erro'); return; }
    if (tipos.has('Outro') && !outroIn.value.trim()) { outroIn.classList.add('invalida'); outroIn.focus(); toast('Diga qual é o outro tipo de erro.', 'erro'); return; }
    if (quebrou.value.trim().length < 8) { quebrou.classList.add('invalida'); quebrou.focus(); toast('Escreva onde quebrou numa frase (o passo exato em que errou).', 'erro'); return; }
    salvar.disabled = true;
    try {
      const r = await api.post(`/api/erros/${reg.id}`, { tipos: [...tipos], tipoOutro: outroIn.value, quebrou: quebrou.value, reflexo: reflexo.value, lacuna: lacunaIn.value });
      if (r.lacuna) toast(`Lacuna criada: ${r.lacuna.tema}`);
      else toast('Registrado no caderno.');
      if (aoSalvar) aoSalvar(r);
      else if (S) {
        S.sessao = r.sessao;
        desenharCartao();
        S.principal.querySelector('.treino-topo').replaceWith(topoTreino());
      }
    } catch (e) { erroToast(e); salvar.disabled = false; }
  });
  // No treino: "Registrar depois" deixa o erro pendente no Caderno e libera a próxima questão.
  let depoisBtn = null;
  if (!aoSalvar && S && it.pendenteRegistro) {
    depoisBtn = h('button', { class: 'btn btn-sutil', type: 'button', title: 'O erro fica no Caderno sem "onde quebrou" até você completar' }, 'Registrar depois');
    depoisBtn.addEventListener('click', async () => {
      depoisBtn.disabled = true;
      try {
        const r = await api.post('/api/treino/adiar-registro', { idx: it.idx });
        S.sessao = r.sessao;
        toast('Fica pendente no Caderno. Complete quando puder.');
        desenharCartao();
        S.principal.querySelector('.treino-topo').replaceWith(topoTreino());
      } catch (e) { erroToast(e); depoisBtn.disabled = false; }
    });
  }
  const adiado = !it.pendenteRegistro && it.registroAdiado && reg.incompleto;
  return h('div', { class: 'form', style: { borderTop: '1px solid var(--traco)', paddingTop: '16px' } },
    h('div', { class: 'rotulo-campo', style: { marginBottom: 0 } }, 'Registro do erro'),
    adiado ? h('p', { class: 'ajuda', style: { margin: 0 } }, 'Registro adiado. Se quiser, preencha agora; senão, ele espera no Caderno.') : null,
    h('div', null, h('div', { class: 'ajuda obrigatorio', style: { marginBottom: '6px' } }, 'Tipo de erro (pode marcar mais de um)'), botoesTipo, h('small', { class: 'tipos-legenda' }, LEGENDA_TIPOS)),
    outroCampo,
    h('label', { class: 'campo' }, h('span', { class: 'obrigatorio' }, 'Onde quebrou?'), h('small', null, 'O passo exato em que o raciocínio saiu do trilho, numa frase.'), quebrou),
    h('label', { class: 'campo' }, 'Reflexo', h('small', null, 'Leia a solução oficial antes. Formato: situação → ação. Opcional, mas é o que mais ajuda.'), reflexo),
    dica,
    lacunaCampo,
    h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, salvar, depoisBtn));
}

// "Marquei a letra errada sem querer": troca a marcação (fica anotado no histórico com a original).
function corrigirMarcacao(it) {
  const r = it.resultado || {};
  const esc = { letra: r.resposta || null, confianca: r.confianca || null };
  const alts = h('div', { class: 'alternativas-cartao', role: 'group', 'aria-label': 'Letra do seu papel' });
  const confs = h('div', { class: 'confianca', role: 'group', 'aria-label': 'Confiança' });
  const redesenhar = () => {
    alts.replaceChildren(...LETRAS.map((l) => h('button', { class: 'alt', type: 'button', 'aria-pressed': String(esc.letra === l), onclick: () => { esc.letra = l; redesenhar(); } }, l)));
    confs.replaceChildren(...CONF.map((c) => h('button', { type: 'button', 'aria-pressed': String(esc.confianca === c.id), onclick: () => { esc.confianca = c.id; redesenhar(); } }, c.nome)));
  };
  redesenhar();
  const motivo = h('input', { class: 'entrada', type: 'text', maxlength: '200', placeholder: 'Ex.: no papel deu C, cliquei no B' });
  modal({
    titulo: 'Marquei a letra errada',
    corpo: h('div', { class: 'form' },
      h('p', { style: { margin: 0, color: 'var(--grafite-2)', fontSize: '15px' } },
        'Use só se você clicou numa letra diferente da que tinha no papel. A troca fica anotada no histórico, com a marcação original.'),
      h('div', null, h('div', { class: 'rotulo-campo' }, 'Letra que estava no seu papel'), alts),
      h('div', null, h('div', { class: 'rotulo-campo' }, 'Confiança'), confs),
      h('label', { class: 'campo' }, 'Motivo (opcional)', motivo)),
    acoes: [
      { texto: 'Cancelar', classe: 'btn-sutil' },
      { texto: 'Salvar correção', classe: 'btn-primaria', onClick: async () => {
        if (!esc.letra || !esc.confianca) { toast('Marque a letra e a confiança.', 'erro'); return false; }
        try {
          const resp = await api.post(`/api/tentativas/${r.tentativa}/corrigir`, { resposta: esc.letra, confianca: esc.confianca, motivo: motivo.value });
          if (S && resp.sessao) {
            S.sessao = resp.sessao;
            const novo = item();
            if (novo && novo.resultado && novo.resultado.certo) S.aba = 'enunciado';
            S.principal.querySelector('.treino-topo').replaceWith(topoTreino());
            desenharFolha();
            desenharCartao();
          }
          toast('Marcação corrigida.');
          return true;
        } catch (e) { erroToast(e); return false; }
      } }
    ]
  });
}

function notaOpcional(it, rotulo) {
  const reg = it.registro;
  const campo = h('textarea', { class: 'entrada', rows: '2' });
  const btn = h('button', { class: 'btn btn-pequeno', type: 'button' }, 'Salvar nota');
  btn.addEventListener('click', async () => {
    const txt = campo.value.trim();
    if (!txt) return;
    const nota = [reg.nota, `${dataCurta(hojeLocal())}: ${txt}`].filter(Boolean).join('\n');
    try {
      await api.post(`/api/erros/${reg.id}`, { nota });
      reg.nota = nota;
      btn.disabled = true;
      toast('Nota salva no caderno.');
    } catch (e) { erroToast(e); }
  });
  return h('div', { class: 'form' }, h('label', { class: 'campo' }, rotulo, campo), h('div', null, btn));
}

function acoesFinais(it) {
  const q = it.questao;
  const ultimo = S.sessao.concluida;
  const prox = h('button', { class: 'btn btn-primaria', type: 'button', disabled: !!it.pendenteRegistro, onclick: proxima },
    ultimo ? 'Ver resumo do treino' : 'Próxima questão', h('span', { class: 'atalho' }, 'Enter'));
  const esquerda = h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } });
  if (q) {
    const estrela = h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', title: 'Guardar nas favoritas' }, icone('estrela'), it.favorita ? 'Favorita' : 'Favoritar');
    estrela.addEventListener('click', async () => {
      try {
        const r = await api.post('/api/favoritas/alternar', { questao: q.id });
        it.favorita = r.favorita;
        estrela.lastChild.textContent = r.favorita ? 'Favorita' : 'Favoritar';
        toast(r.favorita ? 'Guardada nas favoritas.' : 'Removida das favoritas.');
      } catch (e) { erroToast(e); }
    });
    esquerda.append(estrela, h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: () => sinalizarGabarito(q) }, icone('bandeira'), 'Gabarito errado?'));
  }
  const bloco = it.pendenteRegistro
    ? h('div', { style: { display: 'grid', gap: '6px', justifyItems: 'end' } }, prox, h('p', { class: 'motivo-bloqueio' }, 'Salve o registro ou clique em "Registrar depois".'))
    : prox;
  return h('div', { class: 'acoes-fim' }, esquerda, bloco);
}

function sinalizarGabarito(q) {
  const txt = h('textarea', { class: 'entrada', rows: '3', placeholder: 'Ex.: pela solução oficial a resposta é D, mas o app marcou C.' });
  modal({
    titulo: 'Gabarito ou recorte com problema?',
    corpo: h('div', { class: 'form' },
      h('p', { class: 'ajuda', style: { margin: 0 } }, `${q.rotuloCompleto || q.rotulo}. A sinalização entra no resumo da semana para o Claude corrigir o catálogo.`),
      txt),
    acoes: [
      { texto: 'Cancelar', classe: 'btn-sutil' },
      { texto: 'Enviar', classe: 'btn-primaria', onClick: async () => {
        if (!txt.value.trim()) { toast('Descreva o problema.', 'erro'); return false; }
        try { await api.post('/api/sinalizacoes/novo', { questao: q.id, texto: txt.value }); toast('Sinalizado.'); return true; } catch (e) { erroToast(e); return false; }
      } }
    ]
  });
}

function proxima() {
  const it = item();
  if (it && it.pendenteRegistro) return;
  if (S.sessao.concluida) {
    S.mostrarResumo = true;
    desenhar();
    return;
  }
  S.idx = S.sessao.atual;
  desenhar();
}

// ---------- resumo do treino ----------
function desenharResumo() {
  const s = S.sessao;
  const resp = s.itens.filter((x) => x.estado === 'respondido');
  const certas = resp.filter((x) => x.resultado && x.resultado.certo).length;
  const comTempo = resp.filter((x) => !x.semTempo && x.resultado && typeof x.resultado.segundos === 'number');
  const media = comTempo.length ? comTempo.reduce((a, x) => a + x.resultado.segundos, 0) / comTempo.length : null;
  const paraRevisao = resp.filter((x) => x.roteamento && (x.roteamento.tipo === 'revisar' || x.roteamento.tipo === 'registrar')).length;
  const lista = s.itens.filter((x) => x.estado !== 'pulado').map((x) => {
    const q = x.questao;
    const r = x.resultado;
    const rot = q ? (q.rotuloCompleto || q.rotulo) : (x.externa ? x.externa.rotulo : '');
    let fim = '';
    if (x.estado !== 'respondido') fim = 'não respondida';
    else if (x.roteamento) {
      const ro = x.roteamento;
      fim = ro.tipo === 'feita' ? 'feita' : ro.tipo === 'revisar' ? `revisão em ${dataCurta(ro.proxima)}` : ro.tipo === 'registrar' ? `registrada · volta ${dataCurta(ro.proxima)}` : ro.status === 'resolvido' ? 'resolvida' : `próxima: ${dataCurta(ro.proxima)}`;
    }
    const b = bolhaTipo(x.tipo, x.estado === 'respondido' ? (r && r.certo ? 'b-ok' : 'b-erro') : 'b-pulada');
    return h('div', { class: 'item' }, b,
      h('div', null, rot, h('br'), h('small', null, `${NOMES_TIPO[x.tipo]}${q && q.assuntoNome ? ` · ${q.assuntoNome}` : ''}${r && !x.semTempo && typeof r.segundos === 'number' ? ` · ${mmss(r.segundos)}` : ''}`)),
      h('small', null, fim));
  });
  S.principal.replaceChildren(h('div', { class: 'fim-treino' },
    h('div', { class: 'topo' }, h('div', null, h('h1', null, s.encerradaAntes ? 'Treino encerrado' : 'Treino concluído'), h('div', { class: 'sub' }, ({ livre: 'Treino livre', minimo: 'Dia mínimo', revisoes: 'Só revisões' })[s.modo] || 'Treino do dia'))),
    h('section', { class: 'folha' }, h('div', { class: 'folha-corpo' },
      h('div', { class: 'placar' }, h('span', { class: 'num' }, String(certas)), h('span', { class: 'de' }, `de ${resp.length} certas`)),
      h('p', { style: { color: 'var(--grafite-2)', margin: '10px 0 0' } },
        [media !== null ? `Tempo médio ${mmss(media)} (teto ${mmss((comTempo[0].questao && comTempo[0].questao.teto) || tetoPadrao())}).` : null, paraRevisao ? `${plural(paraRevisao, 'questão entrou', 'questões entraram')} na agenda de revisão.` : 'Nada novo para revisar.'].filter(Boolean).join(' ')),
      h('div', { class: 'lista-itens' }, lista),
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '20px', flexWrap: 'wrap' } },
        h('button', { class: 'btn btn-primaria btn-grande', type: 'button', onclick: () => ir('hoje') }, 'Voltar para Hoje', icone('seta')),
        h('button', { class: 'btn', type: 'button', onclick: () => ir('caderno') }, 'Abrir o caderno'))))));
}

// ---------- teclado ----------
function tecla(ev) {
  if (!S || document.querySelector('.modal-fundo')) return;
  const alvo = ev.target;
  if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT')) return;
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const it = S.sessao.itens[S.idx];
  if (!it || (S.sessao.concluida && S.mostrarResumo)) return;
  const k = ev.key;
  if (k === 'Enter') {
    if (ev.repeat) { ev.preventDefault(); return; }
    if (alvo && alvo.tagName === 'BUTTON' && !alvo.classList.contains('alt') && alvo.closest('.confianca') === null) return;
    ev.preventDefault();
    if (it.estado === 'novo') { if (!S.simuladoAtivo) comecar(); }
    else if (it.estado === 'andamento' && it.pausadoEm) retomar();
    else if (it.estado === 'andamento' && it.questao) conferir();
    else if (it.estado === 'respondido') {
      if (Date.now() - S.respondidoEm < TRAVA_ENTER_MS) return;
      proxima();
    }
    return;
  }
  if (it.estado === 'andamento' && (k === 'p' || k === 'P')) {
    ev.preventDefault();
    if (it.pausadoEm) retomar(); else pausar();
    return;
  }
  if (it.estado !== 'andamento' || !it.questao || it.pausadoEm) return;
  const up = k.toUpperCase();
  if (LETRAS.includes(up) && k.length === 1) {
    S.escolha.letra = up;
    desenharCartao();
    ev.preventDefault();
  } else if (['1', '2', '3'].includes(k)) {
    S.escolha.confianca = CONF[Number(k) - 1].id;
    desenharCartao();
    ev.preventDefault();
  }
}
