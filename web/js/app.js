// Início do app: navegação lateral, rotas, tema, travas de saída e aviso de versão nova.
// Menu enxuto (06/12/2026, pedido do Gabriel): Mapa, Revisar, Placar, Feitas e Mais.
// As telas antigas continuam todas existindo; o caminho para elas é a tela Mais.
import { api, iniciarPing } from './api.js';
import { carregarEstado } from './estado.js';
import { h, icone, erroToast, plural, confirmar } from './ui.js';
import * as hoje from './telas/hoje.js';
import * as treino from './telas/treino.js';
import * as caderno from './telas/caderno.js';
import * as simulado from './telas/simulado.js';
import * as evolucao from './telas/evolucao.js';
import * as config from './telas/config.js';
import * as protocolos from './telas/protocolos.js';
import * as ideias from './telas/ideias.js';
import * as mapa from './telas/mapa.js';
import * as revisar from './telas/revisar.js';
import * as placar from './telas/placar.js';
import * as feitas from './telas/feitas.js';
import * as mais from './telas/mais.js';

export const VERSAO_WEB = '1.8.1';

const TELAS = { mapa, revisar, placar, feitas, mais, hoje, treino, caderno, protocolos, ideias, simulado, evolucao, config };
const NAV = [
  { id: 'mapa', nome: 'Mapa', desc: 'meu mapa metacognitivo', icone: 'mapa' },
  { id: 'revisar', nome: 'Revisar', desc: 'o que revisar hoje', icone: 'revisar' },
  { id: 'placar', nome: 'Placar', desc: 'como estou indo', icone: 'evolucao' },
  { id: 'feitas', nome: 'Feitas', desc: 'o que já fiz', icone: 'historico' },
  { id: 'mais', nome: 'Mais', desc: 'todo o resto', icone: 'grade' }
];
// Tela que abre primeiro.
const INICIAL = 'mapa';
// Em qual botão do menu cada tela antiga fica acesa.
const BOTAO_DA_TELA = { hoje: 'mais', treino: 'mais', caderno: 'mais', protocolos: 'mais', ideias: 'mais', simulado: 'mais', config: 'mais', evolucao: 'placar' };

let limpeza = null;
let paramsPendentes = null;
let contador = 0;
let guarda = null;
let hashAceito = null;
let voltando = false;
let forcarProxima = false;

// Cada tela pode registrar uma "guarda": função que devolve um aviso se sair agora for má ideia.
export function definirGuarda(fn) { guarda = fn; }

export function ir(tela, params, opcoes) {
  paramsPendentes = params || null;
  if (opcoes && opcoes.forcar) forcarProxima = true;
  const alvo = `#/${tela}`;
  if (location.hash === alvo) rota();
  else location.hash = alvo;
}

export function aplicarTema(t) {
  try { localStorage.setItem('estudo.tema', t); } catch (e) { /* ignora */ }
  const escuro = t === 'escuro' || (t === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', escuro ? 'escuro' : 'claro');
}

function montarNav() {
  const nav = document.getElementById('nav');
  nav.replaceChildren(...NAV.map((n) => h('a', { href: `#/${n.id}`, 'data-tela': n.id },
    icone(n.icone), h('span', { class: 'nav-txt' }, h('span', null, n.nome), h('small', null, n.desc)))));
}

function marcarNav(tela) {
  for (const a of document.querySelectorAll('#nav a')) {
    if (a.dataset.tela === tela) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

function contadorNav(tela, texto, titulo, estilo) {
  const a = document.querySelector(`#nav a[data-tela="${tela}"]`);
  if (!a) return;
  const velho = a.querySelector('.contador');
  if (velho) velho.remove();
  if (texto) a.append(h('span', { class: 'contador', title: titulo || '', style: estilo || null }, texto));
}

export async function atualizarLateral() {
  try {
    const d = await api.get('/api/lateral');
    const rodape = document.getElementById('rodape-lateral');
    const partes = [];
    if (d.contagem.dias !== null) {
      partes.push(h('div', { class: 'contagem-regressiva' },
        h('div', { class: 'num' }, String(Math.max(0, d.contagem.dias))),
        h('div', { class: 'txt' }, `dias para a 1ª fase${d.contagem.confirmada ? '' : ' (data estimada)'}`)));
    }
    const bolhas = d.semana.map((x) => h('i', { class: x.estudou ? 'cheia' : '', title: x.data }));
    partes.push(h('div', { class: 'seq' }, h('span', { class: 'seq-bolhas', 'aria-hidden': 'true' }, bolhas), plural(d.sequencia, 'dia seguido', 'dias seguidos')));
    partes.push(h('div', { class: 'salvo', id: 'indicador-salvo' }, 'Tudo salvo neste computador'));
    rodape.replaceChildren(...partes);
    // Revisar: quantas das revisões de hoje ainda faltam (nunca o tamanho da fila: é piso, não dívida).
    contadorNav('revisar', d.revisoesHoje ? String(d.revisoesHoje) : '', `${plural(d.revisoesHoje || 0, 'revisão', 'revisões')} para hoje`, { background: 'var(--revisao-fundo)', color: 'var(--revisao)' });
    // Mais: simulado em andamento ou pendências do Caderno (registro sem "onde quebrou", erro do simulado a analisar).
    const pend = d.analisar + d.incompletos;
    if (d.simuladoEmAndamento) contadorNav('mais', '●', 'Simulado em andamento', { background: 'var(--simulado-fundo)', color: 'var(--simulado)' });
    else contadorNav('mais', pend ? String(pend) : '', `Caderno: ${d.incompletos} registro(s) sem "onde quebrou", ${d.analisar} erro(s) do simulado a analisar`, { background: 'var(--caneta-fundo)', color: 'var(--caneta)' });
  } catch (e) { /* a lateral é só informativa */ }
}

async function rota() {
  if (voltando) { voltando = false; return; }
  const forcar = forcarProxima;
  forcarProxima = false;
  if (!forcar && guarda && hashAceito !== null && location.hash !== hashAceito) {
    const aviso = guarda();
    if (aviso) {
      const destino = location.hash;
      voltando = true;
      location.hash = hashAceito;
      const ok = await confirmar('Sair desta tela?', aviso, { confirmar: 'Sair mesmo assim', cancelar: 'Ficar' });
      if (!ok) return;
      forcarProxima = true;
      location.hash = destino;
      return;
    }
  }
  hashAceito = location.hash || `#/${INICIAL}`;
  // Mensagem de erro de outra tela não deve ficar aparecendo aqui.
  for (const t of document.querySelectorAll('#toasts .toast.erro')) {
    if (Date.now() - Number(t.dataset.criado || 0) > 1500) t.remove();
  }
  const meu = ++contador;
  const nome = (location.hash.replace(/^#\/?/, '') || INICIAL).split('?')[0];
  const tela = TELAS[nome] ? nome : INICIAL;
  if (limpeza) {
    try { limpeza(); } catch (e) { /* ignora */ }
    limpeza = null;
  }
  guarda = null;
  marcarNav(BOTAO_DA_TELA[tela] || tela);
  const principal = document.getElementById('principal');
  principal.replaceChildren(h('div', { class: 'carregando' }, 'Carregando…'));
  const params = paramsPendentes;
  paramsPendentes = null;
  window.scrollTo(0, 0);
  try {
    const l = await TELAS[tela].mostrar(principal, params);
    if (meu !== contador) {
      if (typeof l === 'function') l();
      return;
    }
    limpeza = typeof l === 'function' ? l : null;
  } catch (e) {
    if (meu !== contador) return;
    principal.replaceChildren(h('div', { class: 'principal-estreita' }, h('div', { class: 'faixa-aviso erro' }, `Não consegui abrir esta tela: ${e.message}`)));
    erroToast(e);
  }
  atualizarLateral();
}

let avisoVersaoMostrado = false;
function avisarVersaoNova(versaoServidor) {
  if (avisoVersaoMostrado) return;
  avisoVersaoMostrado = true;
  document.body.append(h('div', { class: 'sem-conexao' },
    h('div', { class: 'folha' },
      h('h3', { style: { margin: 0 } }, 'O app foi atualizado'),
      h('p', { style: { margin: 0, color: 'var(--grafite-2)', fontSize: '15.5px' } },
        `Esta janela está com a versão ${VERSAO_WEB} e o servidor ainda está com a ${versaoServidor}. Seus dados estão salvos.`),
      h('p', { style: { margin: 0, color: 'var(--grafite-2)', fontSize: '15.5px' } },
        'Feche esta janela e abra de novo pelo atalho "Estudo OBMEP" na área de trabalho. O atalho troca o servidor pela versão nova sozinho.'))));
}

async function iniciar() {
  let d;
  try {
    d = await api.get('/api/estado');
    carregarEstado(d);
    aplicarTema(d.config.tema || 'auto');
  } catch (e) {
    document.getElementById('principal').replaceChildren(h('div', { class: 'faixa-aviso erro' }, `O app não conseguiu carregar os dados: ${e.message}`));
    return;
  }
  if (d.versao !== VERSAO_WEB) {
    avisarVersaoNova(d.versao);
    return;
  }
  if (window.matchMedia) {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      let t = 'auto';
      try { t = localStorage.getItem('estudo.tema') || 'auto'; } catch (e) { /* ignora */ }
      if (t === 'auto') aplicarTema('auto');
    });
  }
  montarNav();
  window.addEventListener('hashchange', rota);
  window.addEventListener('beforeunload', (ev) => {
    const aviso = guarda ? guarda() : null;
    if (aviso) {
      ev.preventDefault();
      ev.returnValue = '';
    }
  });
  iniciarPing((p) => { if (p.versao && p.versao !== VERSAO_WEB) avisarVersaoNova(p.versao); });
  rota();
}

iniciar();
