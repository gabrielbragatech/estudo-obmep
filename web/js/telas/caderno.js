// Caderno: erros, reflexos (lista e flashcards), lacunas, favoritas e sinalizações.
import { api } from '../api.js';
import { estado, pref, DESC_TIPOS, LEGENDA_TIPOS } from '../estado.js';
import { h, icone, dataCurta, dataCompleta, toast, erroToast, modal, confirmar, plural, botaoAjuda, somarDias, mmss } from '../ui.js';
import { desenharRecorte } from '../pdf.js';
import { formRegistro } from './treino.js';

let C = null;

const MOTIVO = { duvida: 'certa com dúvida', chute: 'certa no chute', tempo: 'certa fora do tempo', rigor: 'certa sem rigor', dica: 'certa com dica', branco: 'em branco', erro: 'erro' };
const MOTIVOS_EDITAR = [['erro', 'Errei'], ['branco', 'Deixei em branco'], ['duvida', 'Certa com dúvida'], ['chute', 'Certa no chute'], ['tempo', 'Certa fora do tempo'], ['rigor', 'Certa sem rigor'], ['dica', 'Certa com dica']];
const NOME_CONF = { certeza: 'certeza', duvida: 'dúvida', chute: 'chute' };
const NOME_ORIGEM = { app: 'App', chat: 'Chat', simulado: 'Simulado' };

function intervalos() {
  const a = (estado.config && estado.config.agenda) || {};
  return { e1: a.etapa1 || 7, e2: a.etapa2 || 21 };
}

function statusLista() {
  const { e1, e2 } = intervalos();
  return [
    { id: 'ativos', nome: 'Na agenda', desc: 'Erros que ainda vão voltar para revisão.' },
    { id: 'analisar', nome: 'A analisar', desc: 'Erros do simulado esperando você ler a solução e registrar onde quebrou.' },
    { id: 'incompletos', nome: 'Incompletos', desc: 'Registros sem "onde quebrou" (inclusive os que você deixou para depois). Não travam nada, mas o erro só vira lição quando você completa.' },
    { id: 'resolvidos', nome: 'Resolvidos', desc: `Passaram nas duas revisões (${e1} e ${e2} dias) ou você marcou como resolvido. Saíram da agenda.` },
    { id: 'todos', nome: 'Todos', desc: 'Tudo o que já passou pelo caderno.' }
  ];
}
const DESC_ABA = {
  erros: 'Cada erro com onde quebrou e o reflexo. As revisões entram no treino sozinhas no dia certo: você não precisa marcar nada aqui.',
  historico: 'Todas as questões que você fez: no app, no chat e nos simulados. Aqui dá para corrigir uma marcação errada, tirar o que foi registrado por engano e registrar questão feita fora do app.',
  reflexos: 'Todos os reflexos (situação → ação) num lugar só. Use os flashcards para fixar antes da prova.',
  lacunas: 'Temas de teoria para estudar. Feche com um resumo de até 3 linhas; ele volta em 21 dias para você testar se lembra.',
  favoritas: 'Questões que você marcou com a estrela para rever.',
  sinalizacoes: 'Gabaritos ou recortes que você achou errados. Vão no resumo da semana para o Claude corrigir.'
};

function hoje() { return C.dados.hoje; }

export async function mostrar(principal, params) {
  const dados = await api.get('/api/caderno');
  const p = params || {};
  C = {
    principal,
    dados,
    aba: p.aba || (p.filtro ? 'erros' : pref.ler('caderno.aba', 'erros')),
    filtro: { status: p.filtro || 'ativos', assunto: null, tipo: null, busca: '' },
    hist: null,
    histFiltro: { origem: 'todas', resultado: 'todos', busca: '', limite: 60 },
    flash: null
  };
  if (C.aba === 'historico') await carregarHistorico();
  desenhar();
  return () => { C = null; };
}

async function carregarHistorico() {
  C.hist = await api.get('/api/historico');
}

async function recarregar() {
  const [dados, hist] = await Promise.all([
    api.get('/api/caderno'),
    C.aba === 'historico' || C.hist ? api.get('/api/historico') : Promise.resolve(null)
  ]);
  if (!C) return;
  C.dados = dados;
  if (hist) C.hist = hist;
  desenhar();
}

function desenhar() {
  const d = C.dados;
  const ativos = d.erros.filter((e) => e.status === 'ativo').length;
  const reflexos = d.erros.filter((e) => e.reflexo).length;
  const abertas = d.lacunas.filter((l) => l.status !== 'fechada').length;
  const abas = [
    { id: 'erros', nome: `Erros (${ativos})` },
    { id: 'historico', nome: 'Histórico' },
    { id: 'reflexos', nome: `Reflexos (${reflexos})` },
    { id: 'lacunas', nome: `Lacunas (${abertas} ${abertas === 1 ? 'aberta' : 'abertas'})` },
    { id: 'favoritas', nome: `Favoritas (${d.favoritas.length})` }
  ];
  if (d.sinalizacoes.length) abas.push({ id: 'sinalizacoes', nome: `Gabaritos sinalizados (${d.sinalizacoes.length})` });
  const barraAbas = h('div', { class: 'segmentos', role: 'tablist', style: { marginBottom: '18px' } }, abas.map((a) => h('button', {
    type: 'button', role: 'tab', 'aria-pressed': String(C.aba === a.id),
    onclick: async () => {
      C.aba = a.id;
      C.flash = null;
      pref.gravar('caderno.aba', a.id);
      if (a.id === 'historico' && !C.hist) {
        try { await carregarHistorico(); } catch (x) { erroToast(x); return; }
      }
      desenhar();
    }
  }, a.nome)));
  let conteudo;
  if (C.aba === 'historico') conteudo = abaHistorico();
  else if (C.aba === 'reflexos') conteudo = abaReflexos();
  else if (C.aba === 'lacunas') conteudo = abaLacunas();
  else if (C.aba === 'favoritas') conteudo = abaFavoritas();
  else if (C.aba === 'sinalizacoes') conteudo = abaSinalizacoes();
  else conteudo = abaErros();
  C.principal.replaceChildren(h('div', { class: 'principal-estreita' },
    h('div', { class: 'topo' },
      h('div', null, h('h1', null, 'Caderno'), h('div', { class: 'sub' }, 'Cada erro com onde quebrou e o reflexo para a próxima vez.')),
      h('div', { class: 'topo-acoes', style: { alignItems: 'center' } },
        h('button', { class: 'btn', type: 'button', onclick: registrarExterno }, icone('mais'), 'Registrar erro de fora do app'),
        botaoAjuda('Como usar o Caderno', [
          'Os erros do treino entram aqui sozinhos, com o que você escreveu em "onde quebrou".',
          `Não precisa marcar revisão: cada erro volta no treino em ${intervalos().e1} dias e, se sair limpo, de novo em ${intervalos().e2} dias. Depois disso vai para Resolvidos. Os intervalos mudam em Configurações.`,
          '"A analisar" são os erros do simulado: clique em Analisar, leia a solução oficial e registre onde quebrou.',
          '"Incompletos" são registros sem "onde quebrou" (inclusive os que você deixou para depois). Não travam o treino; complete quando puder.',
          'Para mudar um registro (tipo, motivo, família, etapa, data), marcar como resolvido, reabrir ou excluir: clique em Editar na ficha.',
          'Clicou na letra errada sem querer? Use "Corrigir marcação" na ficha ou na aba Histórico. A troca fica anotada com a marcação original.',
          'Errou uma questão fora do app (no papel ou no chat)? Use "Registrar erro de fora do app". Acertou fora do app? Registre na aba Histórico.',
          'O Caderno guarda o que deu errado. Estratégias e dicas que funcionaram ficam em Protocolos, na barra lateral.'
        ]))),
    barraAbas,
    DESC_ABA[C.aba] ? h('p', { class: 'ajuda', style: { margin: '-6px 0 16px', fontSize: '14.5px' } }, DESC_ABA[C.aba]) : null,
    conteudo));
}

// ---------- erros ----------
function filtrar(lista) {
  const f = C.filtro;
  const busca = f.busca.trim().toLowerCase();
  return lista.filter((e) => {
    if (f.status === 'ativos' && e.status !== 'ativo') return false;
    if (f.status === 'analisar' && e.status !== 'analisar') return false;
    if (f.status === 'incompletos' && !(e.incompleto && e.status === 'ativo')) return false;
    if (f.status === 'resolvidos' && e.status !== 'resolvido') return false;
    if (f.assunto && e.assuntoId !== f.assunto) return false;
    if (f.tipo && !(e.tipos || []).includes(f.tipo)) return false;
    if (busca) {
      const alvo = `${e.rotuloExibicao} ${e.quebrou} ${e.reflexo} ${e.nota} ${e.familiaNome} ${e.assuntoNome}`.toLowerCase();
      if (!alvo.includes(busca)) return false;
    }
    return true;
  });
}

function ordenar(lista) {
  const ordemStatus = { analisar: 0, ativo: 1, resolvido: 2 };
  return lista.slice().sort((a, b) => {
    const s = (ordemStatus[a.status] ?? 3) - (ordemStatus[b.status] ?? 3);
    if (s) return s;
    if (a.status === 'ativo' && b.status === 'ativo') return String(a.proxima).localeCompare(String(b.proxima));
    return (b.criado || 0) - (a.criado || 0);
  });
}

function abaErros() {
  const d = C.dados;
  const f = C.filtro;
  const contagem = {
    ativos: d.erros.filter((e) => e.status === 'ativo').length,
    analisar: d.erros.filter((e) => e.status === 'analisar').length,
    incompletos: d.erros.filter((e) => e.incompleto && e.status === 'ativo').length,
    resolvidos: d.erros.filter((e) => e.status === 'resolvido').length,
    todos: d.erros.length
  };
  const STATUS = statusLista();
  const status = h('div', { class: 'segmentos' }, STATUS.map((s) => h('button', {
    type: 'button', title: s.desc, 'aria-pressed': String(f.status === s.id), onclick: () => { f.status = s.id; desenhar(); }
  }, `${s.nome} ${contagem[s.id]}`)));
  const descStatus = STATUS.find((s) => s.id === f.status);
  const assuntos = h('div', { class: 'chips' },
    h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': String(!f.assunto), onclick: () => { f.assunto = null; desenhar(); } }, 'Todos os assuntos'),
    estado.catalogo.assuntos.map((a) => h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': String(f.assunto === a.id), onclick: () => { f.assunto = f.assunto === a.id ? null : a.id; desenhar(); } }, a.curto)));
  const tipos = h('div', { class: 'chips' }, estado.tiposErro.map((t) => h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': String(f.tipo === t), onclick: () => { f.tipo = f.tipo === t ? null : t; desenhar(); } }, t)));
  const busca = h('input', { class: 'entrada', type: 'search', placeholder: 'Buscar no caderno…', value: f.busca });
  busca.addEventListener('input', () => {
    f.busca = busca.value;
    const lista = C.principal.querySelector('.fichas-lista');
    if (lista) lista.replaceWith(listaFichas());
  });
  return h('div', null,
    h('div', { class: 'barra-filtros' }, status, busca),
    descStatus ? h('p', { class: 'ajuda', style: { margin: '-4px 0 12px' } }, descStatus.desc) : null,
    h('div', { class: 'barra-filtros' }, assuntos, h('span', { style: { width: '8px' } }), tipos),
    listaFichas());
}

function filtrosLigados() {
  const f = C.filtro;
  return !!(f.assunto || f.tipo || f.busca.trim());
}

function listaFichas() {
  const lista = ordenar(filtrar(C.dados.erros));
  if (!lista.length) {
    const vazio = [];
    if (!C.dados.erros.length) vazio.push('O caderno está vazio. Os erros entram aqui sozinhos durante o treino.');
    else if (C.filtro.status === 'incompletos' || C.filtro.status === 'analisar') vazio.push('Nada pendente aqui. Tudo em dia.');
    else vazio.push('Nada com esses filtros.');
    if (filtrosLigados()) {
      vazio.push(h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn btn-pequeno', type: 'button', onclick: () => { Object.assign(C.filtro, { assunto: null, tipo: null, busca: '' }); desenhar(); } }, 'Limpar filtros')));
    }
    return h('div', { class: 'fichas-lista' }, h('section', { class: 'folha' }, h('div', { class: 'folha-corpo vazio-leve' }, vazio)));
  }
  return h('div', { class: 'fichas fichas-lista' }, lista.map(ficha));
}

function statusChip(e) {
  if (e.status === 'analisar') return h('span', { class: 'chip chip-simulado' }, 'a analisar');
  if (e.status === 'resolvido') return h('span', { class: 'chip chip-certo' }, `resolvido ${e.resolvidoEm ? dataCurta(e.resolvidoEm) : ''}`);
  const vencida = e.proxima && e.proxima <= hoje();
  return h('span', { class: 'chip chip-revisao' }, `${vencida ? 'na fila desde' : 'revisão'} ${dataCurta(e.proxima)} · etapa ${e.etapa}`);
}

function ficha(e) {
  const meta = [e.assuntoNome, e.familiaNome, `desde ${dataCurta(e.data)}`].filter(Boolean).join(' · ');
  const NOME_RES = { ok: 'limpa', duvida: 'com dúvida', erro: 'errou', manual: 'marcado como resolvido', corrigida: 'marcação corrigida' };
  const hist = (e.historico || []).map((x) => `${dataCurta(x.data)} ${NOME_RES[x.resultado] || x.resultado}`);
  const irmas = e.irmas || [];
  const el = h('section', { class: `folha ficha${e.incompleto && e.status === 'ativo' ? ' incompleta' : ''}` },
    h('div', { class: 'ficha-topo' },
      h('div', null, h('div', { class: 'ficha-titulo' }, e.rotuloExibicao), h('div', { class: 'ficha-meta' }, meta)),
      h('div', { class: 'chips' }, e.motivo && e.motivo !== 'erro' ? h('span', { class: 'chip' }, MOTIVO[e.motivo]) : null, statusChip(e))),
    e.tipos && e.tipos.length ? h('div', { class: 'chips' }, e.tipos.map((t) => h('span', { class: 'chip chip-erro' }, t === 'Outro' && e.tipoOutro ? `Outro: ${e.tipoOutro}` : t))) : null,
    e.marcacao && e.marcacao.corrigida ? h('div', { class: 'ficha-meta' }, `Marcação corrigida (antes: ${e.marcacao.corrigida.de.resposta || 'em branco'}).`) : null,
    e.quebrou
      ? h('div', null, h('div', { class: 'rot' }, 'Onde quebrou'), h('div', { class: 'quebrou' }, e.quebrou))
      : (e.status === 'analisar' || e.incompleto ? h('div', { class: 'quebrou', style: { color: 'var(--caneta)' } }, 'Falta registrar onde quebrou.') : null),
    e.reflexo ? h('div', null, h('div', { class: 'rot' }, 'Reflexo'), h('div', { class: 'reflexo-mao' }, e.reflexo)) : null,
    e.nota ? h('div', null, h('div', { class: 'rot' }, 'Notas'), h('div', { style: { whiteSpace: 'pre-wrap', fontSize: '13.5px', color: 'var(--grafite-2)' } }, e.nota)) : null,
    hist.length || irmas.length ? h('div', { class: 'ficha-meta' }, [hist.length ? `Revisões: ${hist.join(' · ')}` : null, irmas.length ? `Irmãs: ${irmas.length} (${irmas.filter((x) => x.certo).length} certas)` : null].filter(Boolean).join('   ')) : null,
    h('div', { class: 'ficha-acoes' },
      e.questaoPublica ? h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: () => verQuestao(e.questaoPublica) }, icone('olho'), 'Ver questão') : null,
      !e.questaoPublica && e.link ? h('a', { class: 'btn btn-sutil btn-pequeno', href: e.link, target: '_blank', rel: 'noopener' }, icone('externo'), 'Abrir enunciado') : null,
      e.marcacao && e.questaoPublica ? h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', title: 'Clicou numa letra diferente da que tinha no papel?', onclick: () => abrirCorrecao({
        tentativa: e.marcacao.tentativa, resposta: e.marcacao.resposta, gabarito: e.marcacao.gabarito, origem: e.simulado ? 'simulado' : 'app', rotulo: e.rotuloExibicao, confianca: null
      }) }, 'Corrigir marcação') : null,
      e.status === 'analisar' || (e.incompleto && e.status === 'ativo')
        ? h('button', { class: 'btn btn-primaria btn-pequeno', type: 'button', onclick: () => analisar(e) }, e.status === 'analisar' ? 'Analisar' : 'Completar')
        : null,
      h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: () => editar(e, el) }, icone('lapis'), 'Editar')));
  return el;
}

async function excluir(e, aoExcluir) {
  const ok = await confirmar('Excluir do caderno?', `"${e.rotuloExibicao}" sai do caderno e da agenda de revisão. Não dá para desfazer aqui (a cópia de ontem fica na pasta backups). Se o registro só está errado, clique em Cancelar e edite.`, { confirmar: 'Excluir de vez', perigo: true });
  if (!ok) return;
  try {
    await api.post(`/api/erros/${e.id}/excluir`);
    toast('Excluído.');
    if (aoExcluir) aoExcluir();
    recarregar();
  } catch (x) { erroToast(x); }
}

function selectFamilia(atual) {
  return h('select', { class: 'entrada' },
    h('option', { value: '' }, '— sem família —'),
    estado.catalogo.assuntos.map((a) => h('optgroup', { label: a.nome }, estado.catalogo.familias.filter((f) => f.assunto === a.id).map((f) => h('option', { value: f.id, selected: f.id === atual }, f.nome)))));
}

function editar(e, el) {
  if (el.querySelector('.ficha-editar')) return;
  const { e1, e2 } = intervalos();
  const tiposAntes = [...(e.tipos || [])].sort().join('|');
  const tipos = new Set(e.tipos || []);
  const outroIn = h('input', { class: 'entrada', type: 'text', maxlength: '80', placeholder: 'Qual é o outro tipo?' });
  outroIn.value = e.tipoOutro || '';
  const outroCampo = h('label', { class: 'campo', style: { display: tipos.has('Outro') ? 'grid' : 'none' } }, 'Outro tipo', outroIn);
  const botoes = h('div', { class: 'tipos-erro' }, estado.tiposErro.map((t) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(tipos.has(t)), title: DESC_TIPOS[t] || '' }, t);
    b.addEventListener('click', () => {
      if (tipos.has(t)) tipos.delete(t); else tipos.add(t);
      b.setAttribute('aria-pressed', String(tipos.has(t)));
      outroCampo.style.display = tipos.has('Outro') ? 'grid' : 'none';
    });
    return b;
  }));
  const quebrou = h('textarea', { class: 'entrada', rows: '3' }); quebrou.value = e.quebrou || '';
  const reflexo = h('textarea', { class: 'entrada', rows: '2' }); reflexo.value = e.reflexo || '';
  const nota = h('textarea', { class: 'entrada', rows: '2' }); nota.value = e.nota || '';
  const motivo = h('select', { class: 'entrada', style: { width: 'auto' } }, MOTIVOS_EDITAR.map(([id, nome]) => h('option', { value: id, selected: id === e.motivo }, nome)));
  const familia = selectFamilia(e.familiaId || '');
  const campos = [
    h('div', { style: { display: 'flex', gap: '14px', flexWrap: 'wrap' } },
      h('label', { class: 'campo' }, 'Como foi', motivo),
      h('label', { class: 'campo', style: { flex: 1, minWidth: '220px' } }, 'Família', h('small', null, 'Serve para escolher irmãs e agrupar.'), familia)),
    h('div', null, h('div', { class: 'ajuda', style: { marginBottom: '6px' } }, 'Tipo de erro'), botoes, h('small', { class: 'tipos-legenda' }, LEGENDA_TIPOS)),
    outroCampo,
    h('label', { class: 'campo' }, 'Onde quebrou', quebrou),
    h('label', { class: 'campo' }, 'Reflexo', h('small', null, 'Formato: situação → ação.'), reflexo),
    h('label', { class: 'campo' }, 'Notas', nota)
  ];
  let rotulo = null;
  let link = null;
  if (e.externa) {
    rotulo = h('input', { class: 'entrada', type: 'text' }); rotulo.value = e.rotulo || '';
    link = h('input', { class: 'entrada', type: 'url' }); link.value = e.link || '';
    campos.unshift(h('label', { class: 'campo' }, 'Questão', rotulo), h('label', { class: 'campo' }, 'Link do enunciado', link));
  }
  let proxima = null;
  let etapa = null;
  if (e.status === 'ativo') {
    const min = hoje();
    const max = somarDias(hoje(), 120);
    proxima = h('input', { class: 'entrada', type: 'date', min, max, style: { width: 'auto' } }); proxima.value = e.proxima || '';
    etapa = h('select', { class: 'entrada', style: { width: 'auto' } },
      h('option', { value: '1', selected: Number(e.etapa) === 1 }, `Etapa 1 (depois volta em ${e1} dias)`),
      h('option', { value: '2', selected: Number(e.etapa) === 2 }, `Etapa 2 (última: depois sai da agenda)`));
    campos.push(h('div', { style: { display: 'flex', gap: '14px', flexWrap: 'wrap' } },
      h('label', { class: 'campo' }, 'Próxima revisão', h('small', null, `De hoje até ${dataCompleta(max)}.`), proxima),
      h('label', { class: 'campo' }, 'Etapa da revisão', h('small', null, `Limpa na etapa 1 → etapa 2 (${e2} dias).`), etapa)));
  }
  const salvar = h('button', { class: 'btn btn-primaria btn-pequeno', type: 'button' }, 'Salvar alterações');
  const cancelar = h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button' }, 'Cancelar');
  const acao = async (nome, msg) => {
    try {
      await api.post(`/api/erros/${e.id}`, { acao: nome });
      toast(msg);
      recarregar();
    } catch (x) { erroToast(x); }
  };
  const resolverBtn = e.status !== 'resolvido'
    ? h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: async () => {
      const ok = await confirmar('Marcar como resolvido?', 'O erro sai da agenda de revisão e vai para Resolvidos. Use quando você já domina a questão (por exemplo, refez com segurança fora do app).', { confirmar: 'Marcar como resolvido' });
      if (ok) acao('resolver', 'Marcado como resolvido.');
    } }, icone('certo'), 'Marcar como resolvido')
    : h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: () => acao('reabrir', `Voltou para a agenda: revisão em ${e1} dias.`) }, 'Reabrir (volta para a agenda)');
  const excluirBtn = h('button', { class: 'btn btn-sutil btn-pequeno btn-perigo', type: 'button', style: { marginLeft: 'auto' }, onclick: () => excluir(e) }, icone('lixo'), 'Excluir do caderno…');
  const caixa = h('div', { class: 'ficha-editar form' }, campos, h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, salvar, cancelar, resolverBtn, excluirBtn));
  cancelar.addEventListener('click', () => caixa.remove());
  salvar.addEventListener('click', async () => {
    const mot = motivo.value;
    const ehErro = mot === 'erro' || mot === 'branco';
    const tiposMudou = [...tipos].sort().join('|') !== tiposAntes;
    const quebrouMudou = quebrou.value !== (e.quebrou || '');
    if (ehErro && (quebrouMudou || e.quebrou) && quebrou.value.trim() && quebrou.value.trim().length < 8) { quebrou.classList.add('invalida'); quebrou.focus(); toast('"Onde quebrou" precisa de pelo menos uma frase.', 'erro'); return; }
    if (tipos.has('Outro') && !outroIn.value.trim()) { outroIn.classList.add('invalida'); outroIn.focus(); toast('Diga qual é o outro tipo de erro.', 'erro'); return; }
    const mudouData = proxima && proxima.value !== (e.proxima || '');
    if (mudouData && (!proxima.value || proxima.value < proxima.min || proxima.value > proxima.max)) { proxima.focus(); toast(`A próxima revisão vai de hoje até ${dataCompleta(proxima.max)}.`, 'erro'); return; }
    const corpo = { reflexo: reflexo.value, nota: nota.value };
    // Só manda tipo e "onde quebrou" se mudaram: dá para editar a família de um registro pendente sem completá-lo.
    if (tiposMudou || (e.tipoOutro || '') !== outroIn.value) { corpo.tipos = [...tipos]; corpo.tipoOutro = outroIn.value; }
    if (quebrouMudou) corpo.quebrou = quebrou.value;
    if (mot !== e.motivo) corpo.motivo = mot;
    if ((familia.value || '') !== (e.familiaId || '')) corpo.familia = familia.value || null;
    if (etapa && Number(etapa.value) !== Number(e.etapa)) corpo.etapa = Number(etapa.value);
    if (rotulo) corpo.rotulo = rotulo.value;
    if (link) corpo.link = link.value;
    if (mudouData) corpo.proxima = proxima.value;
    try {
      await api.post(`/api/erros/${e.id}`, corpo);
      toast('Registro atualizado.');
      recarregar();
    } catch (x) { erroToast(x); }
  });
  el.append(caixa);
  quebrou.focus();
}

// Análise de erro do simulado (ou registro incompleto): questão + solução ao lado do formulário.
function analisar(e) {
  const q = e.questaoPublica;
  const visor = q ? visorQuestao(q, 'solucao') : h('div', { class: 'vazio-leve' }, e.rotuloExibicao);
  const form = formRegistro({ registro: e }, () => { m.fechar(); recarregar(); });
  const m = modal({
    titulo: e.status === 'analisar' ? `Analisar: ${e.rotuloExibicao}` : `Completar: ${e.rotuloExibicao}`,
    largo: true,
    corpo: h('div', null,
      h('p', { class: 'ajuda', style: { margin: '0 0 12px', fontSize: '14.5px' } }, 'Leia a solução oficial à esquerda. Depois marque o tipo de erro e escreva onde quebrou: é isso que tira o erro da pendência e coloca na agenda de revisão.'),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(280px, 1fr)', gap: '18px', alignItems: 'start' } }, visor, form),
      h('div', { style: { marginTop: '14px', textAlign: 'right' } },
        h('button', { class: 'link', type: 'button', style: { color: 'var(--caneta)' }, onclick: () => excluir(e, () => m.fechar()) }, 'excluir este registro do caderno…')))
  });
}

// ---------- visor de questão (enunciado / solução) ----------
export function visorQuestao(q, abaInicial) {
  let aba = abaInicial || 'enunciado';
  const alvo = h('div', { class: 'recorte' });
  const area = h('div', { class: 'recorte-area', style: { padding: '14px', maxHeight: '64vh', overflowY: 'auto' } }, alvo);
  const b1 = h('button', { type: 'button', role: 'tab' }, 'Enunciado');
  const b2 = h('button', { type: 'button', role: 'tab' }, 'Solução oficial');
  const desenhar2 = () => {
    b1.setAttribute('aria-selected', String(aba === 'enunciado'));
    b2.setAttribute('aria-selected', String(aba === 'solucao'));
    alvo.replaceChildren(h('div', { class: 'carregando' }, 'Carregando…'));
    const largura = Math.max(320, (area.clientWidth || 640) - 30);
    const p = aba === 'solucao' && q.solucaoArquivo
      ? desenharRecorte(alvo, q.solucaoArquivo, q.solucaoRecorte, { escala: 1.3, larguraDisponivel: largura })
      : desenharRecorte(alvo, q.arquivo, q.recorte, { escala: 1.7, larguraDisponivel: largura });
    p.catch((x) => alvo.replaceChildren(h('div', { class: 'carregando' }, `Não consegui abrir o PDF (${x.message}).`)));
  };
  b1.addEventListener('click', () => { aba = 'enunciado'; desenhar2(); });
  b2.addEventListener('click', () => { aba = 'solucao'; desenhar2(); });
  const caixa = h('div', { class: 'folha' },
    h('div', { class: 'questao-cabecalho' },
      h('div', { class: 'fonte' }, q.rotuloCompleto || q.rotulo, h('small', null, `gabarito ${q.gabarito}`)),
      h('div', { class: 'abas', role: 'tablist' }, b1, q.solucaoArquivo ? b2 : null)),
    area);
  setTimeout(desenhar2, 0);
  return caixa;
}

export function verQuestao(q) {
  modal({ titulo: q.rotuloCompleto || q.rotulo, largo: true, corpo: visorQuestao(q, 'enunciado') });
}

// ---------- erro de fora do app ----------
function registrarExterno() {
  const rotulo = h('input', { class: 'entrada', type: 'text', placeholder: 'Ex.: OBM 2012 · 1ª fase N3 · Q14' });
  const minData = somarDias(hoje(), -365);
  const link = h('input', { class: 'entrada', type: 'url', placeholder: 'https://… (opcional)' });
  const familia = h('select', { class: 'entrada' },
    h('option', { value: '' }, '— família (opcional) —'),
    estado.catalogo.assuntos.map((a) => h('optgroup', { label: a.nome }, estado.catalogo.familias.filter((f) => f.assunto === a.id).map((f) => h('option', { value: f.id }, f.nome)))));
  const tipos = new Set();
  const outroIn = h('input', { class: 'entrada', type: 'text', maxlength: '80', placeholder: 'Qual é o outro tipo?' });
  const outroCampo = h('label', { class: 'campo', style: { display: 'none' } }, 'Outro tipo', outroIn);
  const botoes = h('div', { class: 'tipos-erro' }, estado.tiposErro.map((t) => {
    const b = h('button', { type: 'button', 'aria-pressed': 'false', title: DESC_TIPOS[t] || '' }, t);
    b.addEventListener('click', () => {
      if (tipos.has(t)) tipos.delete(t); else tipos.add(t);
      b.setAttribute('aria-pressed', String(tipos.has(t)));
      outroCampo.style.display = tipos.has('Outro') ? 'grid' : 'none';
    });
    return b;
  }));
  const quebrou = h('textarea', { class: 'entrada', rows: '3', placeholder: 'O passo exato em que o raciocínio saiu do trilho.' });
  const reflexo = h('textarea', { class: 'entrada', rows: '2', placeholder: 'Situação → ação' });
  const data = h('input', { class: 'entrada', type: 'date', min: minData, max: hoje(), style: { width: 'auto' } });
  data.value = hoje();
  modal({
    titulo: 'Registrar erro de fora do app',
    corpo: h('div', { class: 'form' },
      h('p', { class: 'ajuda', style: { margin: 0 } }, `Para questões resolvidas no papel ou no chat. Entra na agenda de revisão (${intervalos().e1} dias) e conta como questão feita (errada) no Histórico. Para vários de uma vez, use Configurações → Importar do chat.`),
      h('label', { class: 'campo' }, h('span', { class: 'obrigatorio' }, 'Questão'), h('small', null, 'Prova, ano e número, para você achar depois.'), rotulo),
      h('label', { class: 'campo' }, 'Link do enunciado', link),
      h('label', { class: 'campo' }, 'Família', h('small', null, 'Serve para escolher irmãs no dia da revisão.'), familia),
      h('div', null, h('div', { class: 'ajuda obrigatorio', style: { marginBottom: '6px' } }, 'Tipo de erro'), botoes, h('small', { class: 'tipos-legenda' }, LEGENDA_TIPOS)),
      outroCampo,
      h('label', { class: 'campo' }, h('span', { class: 'obrigatorio' }, 'Onde quebrou'), quebrou),
      h('label', { class: 'campo' }, 'Reflexo', reflexo),
      h('label', { class: 'campo' }, 'Data do erro', h('small', null, 'Hoje ou antes (até 1 ano atrás).'), data)),
    acoes: [
      { texto: 'Cancelar', classe: 'btn-sutil' },
      { texto: 'Registrar', classe: 'btn-primaria', onClick: async () => {
        if (!rotulo.value.trim()) { rotulo.focus(); toast('Diga qual é a questão.', 'erro'); return false; }
        if (!tipos.size) { toast('Marque pelo menos um tipo de erro.', 'erro'); return false; }
        if (tipos.has('Outro') && !outroIn.value.trim()) { outroIn.focus(); toast('Diga qual é o outro tipo de erro.', 'erro'); return false; }
        if (quebrou.value.trim().length < 8) { quebrou.classList.add('invalida'); quebrou.focus(); toast('Escreva onde quebrou numa frase.', 'erro'); return false; }
        if (!data.value || data.value > hoje() || data.value < minData) { data.focus(); toast('A data do erro vai de 1 ano atrás até hoje.', 'erro'); return false; }
        try {
          await api.post('/api/erros/novo', { rotulo: rotulo.value, link: link.value, familia: familia.value || null, tipos: [...tipos], tipoOutro: outroIn.value, quebrou: quebrou.value, reflexo: reflexo.value, data: data.value });
          toast('Registrado no caderno.');
          recarregar();
          return true;
        } catch (x) { erroToast(x); return false; }
      } }
    ]
  });
}

// ---------- histórico ----------
function filtrarHistorico() {
  const f = C.histFiltro;
  const busca = f.busca.trim().toLowerCase();
  return C.hist.itens.filter((x) => {
    if (f.origem !== 'todas' && x.origem !== f.origem) return false;
    if (f.resultado === 'certas' && x.certo !== true) return false;
    if (f.resultado === 'erradas' && x.certo !== false) return false;
    if (f.resultado === 'corrigidas' && !x.corrigida) return false;
    if (busca && !`${x.rotulo} ${x.modoNome}`.toLowerCase().includes(busca)) return false;
    return true;
  });
}

function abaHistorico() {
  if (!C.hist) return h('div', { class: 'carregando' }, 'Carregando…');
  const f = C.histFiltro;
  const itens = C.hist.itens;
  const cont = (o) => itens.filter((x) => o === 'todas' || x.origem === o).length;
  const origens = h('div', { class: 'segmentos' }, [['todas', 'Todas'], ['app', 'App'], ['chat', 'Chat'], ['simulado', 'Simulado']].map(([id, nome]) => h('button', {
    type: 'button', 'aria-pressed': String(f.origem === id), onclick: () => { f.origem = id; f.limite = 60; desenhar(); }
  }, `${nome} ${cont(id)}`)));
  const resultados = h('div', { class: 'segmentos' }, [['todos', 'Todas'], ['certas', 'Certas'], ['erradas', 'Erradas'], ['corrigidas', 'Corrigidas']].map(([id, nome]) => h('button', {
    type: 'button', 'aria-pressed': String(f.resultado === id), onclick: () => { f.resultado = id; f.limite = 60; desenhar(); }
  }, nome)));
  const busca = h('input', { class: 'entrada', type: 'search', placeholder: 'Buscar (prova, ano, número)…', value: f.busca });
  busca.addEventListener('input', () => {
    f.busca = busca.value;
    const el = C.principal.querySelector('.hist-lista');
    if (el) el.replaceWith(listaHistorico());
  });
  return h('div', null,
    h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '12px' } },
      h('button', { class: 'btn', type: 'button', onclick: registrarFeita }, icone('mais'), 'Registrar questão feita fora do app'),
      h('span', { class: 'ajuda' }, 'Errou fora do app? Use "Registrar erro de fora do app" na aba Erros: assim ele entra na agenda de revisão.')),
    h('div', { class: 'barra-filtros' }, origens, resultados, busca),
    listaHistorico());
}

function listaHistorico() {
  const f = C.histFiltro;
  const lista = filtrarHistorico();
  if (!lista.length) {
    return h('div', { class: 'hist-lista' }, h('section', { class: 'folha' }, h('div', { class: 'folha-corpo vazio-leve' },
      C.hist.itens.length ? 'Nada com esses filtros.' : 'Nenhuma questão feita ainda.')));
  }
  const visiveis = lista.slice(0, f.limite);
  const mais = lista.length > visiveis.length
    ? h('div', { style: { marginTop: '12px' } }, h('button', { class: 'btn btn-pequeno', type: 'button', onclick: () => { f.limite += 100; desenhar(); } }, `Mostrar mais (${lista.length - visiveis.length})`))
    : null;
  return h('div', { class: 'hist-lista' },
    h('section', { class: 'folha' }, h('div', { class: 'folha-corpo', style: { padding: '6px 18px' } }, visiveis.map(linhaHistorico))),
    mais);
}

function textoAntes(c) {
  if (!c || !c.de) return '';
  if (c.de.resposta !== undefined) return `${c.de.resposta || 'em branco'}${c.de.confianca ? ` · ${NOME_CONF[c.de.confianca]}` : ''}`;
  return c.de.certo ? 'certa' : 'errada';
}

function linhaHistorico(x) {
  let res;
  if (x.certo === true) res = h('span', { class: 'chip chip-certo' }, 'certa');
  else if (x.certo === false) res = h('span', { class: 'chip chip-erro' }, x.origem === 'simulado' && !x.resposta ? 'em branco' : 'errada');
  else res = h('span', { class: 'chip' }, '—');
  const det = [NOME_ORIGEM[x.origem]];
  if (x.origem === 'app') det.push(x.modoNome);
  if (x.resposta || (x.origem !== 'chat' && x.gabarito)) det.push(`marcou ${x.resposta || '—'} · gabarito ${x.gabarito || '—'}`);
  if (x.confianca) det.push(NOME_CONF[x.confianca]);
  if (x.contaTempo && typeof x.segundos === 'number') det.push(`${mmss(x.segundos)}${x.noTempo === false ? ' (fora do tempo)' : ''}`);
  if (x.manual) det.push('registrada à mão');
  if (x.erro) det.push(x.erro.status === 'resolvido' ? 'no caderno: resolvido' : x.erro.incompleto ? 'no caderno: falta "onde quebrou"' : 'no caderno');
  const corr = x.corrigida
    ? h('div', { class: 'ficha-meta', style: { color: 'var(--aviso)' } }, `Corrigida em ${dataCurta(x.corrigida.em)} (antes: ${textoAntes(x.corrigida)})${x.corrigida.motivo ? ` · ${x.corrigida.motivo}` : ''}`)
    : null;
  // Três posições fixas (ver · corrigir · tirar) para as colunas ficarem alinhadas linha a linha.
  const vazio = () => h('span', { class: 'hist-vazio', 'aria-hidden': 'true' });
  const acoes = h('div', { class: 'hist-acoes' },
    x.questao ? h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', title: 'Ver a questão e a solução', 'aria-label': 'Ver a questão e a solução', onclick: () => verQuestao(x.questao) }, icone('olho')) : vazio(),
    x.podeCorrigir ? h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', title: x.avisoCorrigir || 'Corrigir a marcação', onclick: () => abrirCorrecao(x) }, 'Corrigir') : vazio(),
    x.podeExcluir ? h('button', { class: 'btn btn-sutil btn-pequeno btn-perigo', type: 'button', title: 'Tirar do histórico (registro por engano)', 'aria-label': 'Tirar do histórico', onclick: () => excluirDoHistorico(x) }, icone('lixo')) : vazio());
  return h('div', { class: 'hist-item' },
    h('div', { class: 'hist-data' }, dataCurta(x.data)),
    h('div', { class: 'hist-corpo' },
      h('div', { class: 'hist-titulo' }, x.rotulo),
      h('div', { class: 'ficha-meta' }, det.filter(Boolean).join(' · ')),
      corr),
    res,
    acoes);
}

// Corrigir a marcação de uma questão feita (app, simulado ou chat). x: item do histórico ou { tentativa, resposta, origem, ... }.
function abrirCorrecao(x) {
  const id = x.tentativa || x.id;
  const motivo = h('input', { class: 'entrada', type: 'text', maxlength: '200', placeholder: 'Ex.: no papel deu C, cliquei no B' });
  if (x.origem === 'chat') {
    const vira = !x.certo;
    modal({
      titulo: 'Corrigir questão do chat',
      corpo: h('div', { class: 'form' },
        h('p', { style: { margin: 0, color: 'var(--grafite-2)' } }, `${x.rotulo}: hoje está como ${x.certo ? 'certa' : 'errada'}. Mudar para ${vira ? 'certa' : 'errada'}?`),
        x.erro && vira ? h('p', { class: 'ajuda', style: { margin: 0 } }, 'O registro dela no Caderno continua. Se ele não faz mais sentido, exclua lá (Editar → Excluir).') : null,
        h('label', { class: 'campo' }, 'Motivo (opcional)', motivo)),
      acoes: [
        { texto: 'Cancelar', classe: 'btn-sutil' },
        { texto: `Mudar para ${vira ? 'certa' : 'errada'}`, classe: 'btn-primaria', onClick: async () => {
          try { await api.post(`/api/tentativas/${id}/corrigir`, { certo: vira, motivo: motivo.value }); toast('Corrigida.'); recarregar(); return true; } catch (e) { erroToast(e); return false; }
        } }
      ]
    });
    return;
  }
  const simulado = x.origem === 'simulado';
  const esc = { letra: x.resposta || (simulado ? 'branco' : null), confianca: simulado ? null : (x.confianca || null) };
  const letras = h('div', { class: 'alternativas-cartao', role: 'group', 'aria-label': 'Letra' });
  const confs = h('div', { class: 'confianca', role: 'group', 'aria-label': 'Confiança' });
  const redesenhar = () => {
    const ops = ['A', 'B', 'C', 'D', 'E'].concat(simulado ? ['branco'] : []);
    letras.replaceChildren(...ops.map((l) => h('button', { class: 'alt', type: 'button', 'aria-pressed': String(esc.letra === l), onclick: () => { esc.letra = l; redesenhar(); } }, l === 'branco' ? '—' : l)));
    if (!simulado) confs.replaceChildren(...[['certeza', 'Certeza'], ['duvida', 'Dúvida'], ['chute', 'Chute']].map(([c, nome]) => h('button', { type: 'button', 'aria-pressed': String(esc.confianca === c), onclick: () => { esc.confianca = c; redesenhar(); } }, nome)));
  };
  redesenhar();
  modal({
    titulo: 'Corrigir marcação',
    corpo: h('div', { class: 'form' },
      h('p', { style: { margin: 0, color: 'var(--grafite-2)' } }, `${x.rotulo}. Use só se você marcou uma letra diferente da que tinha no papel. A troca fica anotada no histórico, com a marcação original, e o Caderno se ajusta sozinho.`),
      x.avisoCorrigir ? h('p', { class: 'ajuda', style: { margin: 0 } }, x.avisoCorrigir) : null,
      h('div', null, h('div', { class: 'rotulo-campo' }, simulado ? 'Letra do seu cartão-resposta (— = em branco)' : 'Letra do seu papel'), letras),
      simulado ? null : h('div', null, h('div', { class: 'rotulo-campo' }, 'Confiança'), confs),
      h('label', { class: 'campo' }, 'Motivo (opcional)', motivo)),
    acoes: [
      { texto: 'Cancelar', classe: 'btn-sutil' },
      { texto: 'Salvar correção', classe: 'btn-primaria', onClick: async () => {
        if (!esc.letra || (!simulado && !esc.confianca)) { toast(simulado ? 'Marque a letra.' : 'Marque a letra e a confiança.', 'erro'); return false; }
        const corpo = { resposta: esc.letra === 'branco' ? null : esc.letra, motivo: motivo.value };
        if (!simulado) corpo.confianca = esc.confianca;
        try {
          const r = await api.post(`/api/tentativas/${id}/corrigir`, corpo);
          const ro = r.roteamento;
          toast(ro && ro.tipo === 'feita' ? 'Corrigida: certa com certeza, saiu do caderno.' : 'Marcação corrigida.');
          recarregar();
          return true;
        } catch (e) { erroToast(e); return false; }
      } }
    ]
  });
}

function excluirDoHistorico(x) {
  const comErro = h('input', { type: 'checkbox' });
  modal({
    titulo: 'Tirar do histórico?',
    corpo: h('div', { class: 'form' },
      h('p', { style: { margin: 0, color: 'var(--grafite-2)' } }, `${x.rotulo} sai do histórico e das estatísticas. Use para registro feito por engano. Se a questão é do banco do app e não tem registro no Caderno, ela pode voltar como nova.`),
      x.erro ? h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, comErro, 'Também excluir o registro dela no Caderno') : null),
    acoes: [
      { texto: 'Cancelar', classe: 'btn-sutil' },
      { texto: 'Tirar do histórico', classe: 'btn-perigo', onClick: async () => {
        try {
          await api.post(`/api/tentativas/${x.id}/excluir`, { comErro: !!(x.erro && comErro.checked) });
          toast('Tirada do histórico.');
          recarregar();
          return true;
        } catch (e) { erroToast(e); return false; }
      } }
    ]
  });
}

// Questão feita fora do app (papel, livro, chat): entra no histórico e nas estatísticas.
function registrarFeita() {
  const provas = [];
  for (const f of estado.catalogo.fontes) for (const p of f.provas) provas.push(Object.assign({ fonteNome: f.curto || f.nome }, p));
  provas.sort((a, b) => b.ano - a.ano);
  let doBanco = true;
  let certo = true;
  const selProva = h('select', { class: 'entrada' }, provas.map((p) => h('option', { value: p.id }, `${p.fonteNome} ${p.ano}`)));
  const num = h('input', { class: 'entrada', type: 'number', min: '1', max: '20', value: '1', style: { width: '90px' } });
  const avisoReserva = h('p', { class: 'ajuda', style: { margin: 0, color: 'var(--aviso)' } });
  const atualizarAviso = () => {
    const p = provas.find((x) => x.id === selProva.value);
    avisoReserva.textContent = p && p.reservada ? 'Essa prova está reservada para simulado. Registrar uma questão dela tira a prova da reserva.' : '';
  };
  selProva.addEventListener('change', atualizarAviso);
  atualizarAviso();
  const rotulo = h('input', { class: 'entrada', type: 'text', placeholder: 'Ex.: OBM 2014 · 2ª fase N3 · P2' });
  const campoBanco = h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'end' } },
    h('label', { class: 'campo', style: { flex: 1, minWidth: '180px' } }, 'Prova', selProva),
    h('label', { class: 'campo' }, 'Questão nº', num));
  const campoFora = h('label', { class: 'campo', style: { display: 'none' } }, 'Questão', h('small', null, 'Prova, ano e número.'), rotulo);
  const origem = h('div', { class: 'segmentos' },
    [['banco', 'Do banco do app'], ['fora', 'De fora do banco']].map(([id, nome]) => {
      const b = h('button', { type: 'button', 'aria-pressed': String(id === 'banco') }, nome);
      b.addEventListener('click', () => {
        doBanco = id === 'banco';
        for (const x of origem.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
        campoBanco.style.display = doBanco ? 'flex' : 'none';
        avisoReserva.style.display = doBanco ? 'block' : 'none';
        campoFora.style.display = doBanco ? 'none' : 'grid';
      });
      return b;
    }));
  const avisoErro = h('p', { class: 'ajuda', style: { margin: 0, display: 'none' } }, 'Errou? Aqui fica só a contagem. Para o erro entrar na agenda de revisão, use "Registrar erro de fora do app" na aba Erros.');
  const resultado = h('div', { class: 'segmentos' },
    [[true, 'Acertei'], [false, 'Errei']].map(([v, nome]) => {
      const b = h('button', { type: 'button', 'aria-pressed': String(v === true) }, nome);
      b.addEventListener('click', () => {
        certo = v;
        for (const x of resultado.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
        avisoErro.style.display = certo ? 'none' : 'block';
      });
      return b;
    }));
  const data = h('input', { class: 'entrada', type: 'date', min: somarDias(hoje(), -365), max: hoje(), style: { width: 'auto' } });
  data.value = hoje();
  modal({
    titulo: 'Registrar questão feita fora do app',
    corpo: h('div', { class: 'form' },
      h('p', { class: 'ajuda', style: { margin: 0 } }, 'Para questões resolvidas no papel, num livro ou no chat. Entram no histórico e na Evolução (origem: chat). Questão do banco registrada aqui não volta como nova no treino.'),
      origem, campoBanco, avisoReserva, campoFora,
      h('div', null, h('div', { class: 'rotulo-campo' }, 'Resultado'), resultado),
      avisoErro,
      h('label', { class: 'campo' }, 'Data', data)),
    acoes: [
      { texto: 'Cancelar', classe: 'btn-sutil' },
      { texto: 'Registrar', classe: 'btn-primaria', onClick: async () => {
        const corpo = { certo, data: data.value };
        if (doBanco) {
          const n = Number(num.value);
          const p = provas.find((x) => x.id === selProva.value);
          if (!p || !Number.isInteger(n) || n < 1 || n > p.questoes) { num.focus(); toast(`O número da questão vai de 1 a ${p ? p.questoes : 20}.`, 'erro'); return false; }
          corpo.catalogo = `${p.id}-q${String(n).padStart(2, '0')}`;
        } else {
          if (!rotulo.value.trim()) { rotulo.focus(); toast('Diga qual é a questão.', 'erro'); return false; }
          corpo.rotulo = rotulo.value;
        }
        try {
          await api.post('/api/tentativas/novo', corpo);
          toast('Registrada no histórico.');
          recarregar();
          return true;
        } catch (e) { erroToast(e); return false; }
      } }
    ]
  });
}

// ---------- reflexos ----------
function partes(reflexo) {
  const i = reflexo.search(/→|->|⇒/);
  if (i < 0) return null;
  const tam = reflexo.slice(i).startsWith('->') ? 2 : 1;
  return { frente: reflexo.slice(0, i).trim(), verso: reflexo.slice(i + tam).trim() };
}

function abaReflexos() {
  const lista = C.dados.erros.filter((e) => e.reflexo);
  if (!lista.length) return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo vazio-leve' }, 'Nenhum reflexo ainda. Eles nascem no registro dos erros.'));
  if (C.flash) return flashcards();
  const porAssunto = new Map();
  for (const e of lista) {
    const k = e.assuntoNome || 'Sem assunto';
    if (!porAssunto.has(k)) porAssunto.set(k, []);
    porAssunto.get(k).push(e);
  }
  const blocos = [];
  for (const [ass, es] of porAssunto) {
    blocos.push(h('h3', { class: 'folha-titulo', style: { margin: '18px 0 8px' } }, `${ass} (${es.length})`));
    blocos.push(h('div', { class: 'reflexos-lista' }, es.map((e) => h('section', { class: 'folha reflexo-item' },
      h('div', { class: 'reflexo-mao' }, e.reflexo),
      h('small', null, `${e.rotuloExibicao}${e.familiaNome ? ` · ${e.familiaNome}` : ''}`)))));
  }
  return h('div', null,
    h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' } },
      h('button', { class: 'btn btn-primaria', type: 'button', onclick: () => { C.flash = iniciarFlash(lista); desenhar(); } }, icone('cartas'), 'Treinar com flashcards'),
      h('span', { class: 'ajuda' }, 'A frente mostra a situação (antes da seta); tente lembrar a ação antes de virar.')),
    blocos);
}

function iniciarFlash(lista) {
  const cartas = lista.map((e) => {
    const p = partes(e.reflexo);
    return {
      frente: p ? p.frente : `Qual é o reflexo desta questão? ${e.rotuloExibicao}`,
      verso: p ? p.verso : e.reflexo,
      origem: `${e.rotuloExibicao}${e.familiaNome ? ` · ${e.familiaNome}` : ''}`
    };
  });
  for (let i = cartas.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cartas[i], cartas[j]] = [cartas[j], cartas[i]];
  }
  return { cartas, i: 0, virada: false, lembrei: 0, esqueci: 0 };
}

function flashcards() {
  const f = C.flash;
  if (f.i >= f.cartas.length) {
    return h('section', { class: 'folha flashcard' },
      h('div', { class: 'frente' }, 'Fim do baralho'),
      h('div', null, `Lembrei ${f.lembrei} · Esqueci ${f.esqueci}`),
      h('div', { style: { display: 'flex', gap: '8px' } },
        h('button', { class: 'btn', type: 'button', onclick: () => { C.flash = iniciarFlash(C.dados.erros.filter((e) => e.reflexo)); desenhar(); } }, 'Embaralhar de novo'),
        h('button', { class: 'btn btn-primaria', type: 'button', onclick: () => { C.flash = null; desenhar(); } }, 'Voltar para a lista')));
  }
  const c = f.cartas[f.i];
  const proximo = (lembrou) => { if (lembrou) f.lembrei++; else f.esqueci++; f.i++; f.virada = false; desenhar(); };
  return h('div', null,
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
      h('span', { class: 'ajuda' }, `Carta ${f.i + 1} de ${f.cartas.length}`),
      h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: () => { C.flash = null; desenhar(); } }, 'Sair dos flashcards')),
    h('section', { class: 'folha flashcard' },
      h('div', { class: 'frente' }, c.frente, c.verso && !f.virada ? ' →' : ''),
      f.virada ? h('div', { class: 'verso' }, c.verso) : null,
      h('div', { class: 'origem' }, c.origem),
      f.virada
        ? h('div', { style: { display: 'flex', gap: '8px' } },
          h('button', { class: 'btn btn-perigo', type: 'button', onclick: () => proximo(false) }, 'Não lembrei'),
          h('button', { class: 'btn btn-primaria', type: 'button', onclick: () => proximo(true) }, 'Lembrei'))
        : h('button', { class: 'btn btn-primaria', type: 'button', onclick: () => { f.virada = true; desenhar(); } }, 'Virar')));
}

// ---------- lacunas ----------
function abaLacunas() {
  const lista = C.dados.lacunas.slice().sort((a, b) => ({ aberta: 0, estudando: 1, fechada: 2 }[a.status] - { aberta: 0, estudando: 1, fechada: 2 }[b.status]));
  const nova = h('button', { class: 'btn', type: 'button', onclick: novaLacuna }, icone('mais'), 'Nova lacuna');
  if (!lista.length) {
    return h('div', null, h('div', { style: { marginBottom: '12px' } }, nova),
      h('section', { class: 'folha' }, h('div', { class: 'folha-corpo vazio-leve' }, 'Nenhuma lacuna. Erros do tipo Conceito criam lacunas sozinhos.')));
  }
  return h('div', null,
    h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap' } }, nova,
      h('span', { class: 'ajuda' }, 'Estude o tema, feche com um resumo de até 3 linhas com as suas palavras; ele volta em 21 dias para você testar.')),
    h('div', { class: 'fichas' }, lista.map(lacunaFicha)));
}

function lacunaFicha(l) {
  let status = l.status;
  const tema = h('input', { class: 'entrada', type: 'text' }); tema.value = l.tema;
  const resumo = h('textarea', { class: 'entrada', rows: '3', placeholder: 'Até 3 linhas, com as suas palavras.' }); resumo.value = l.resumo || '';
  const seg = h('div', { class: 'segmentos' }, [['aberta', 'Aberta'], ['estudando', 'Estudando'], ['fechada', 'Fechada']].map(([id, nome]) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(status === id) }, nome);
    b.addEventListener('click', () => { status = id; for (const x of seg.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b)); });
    return b;
  }));
  const salvar = h('button', { class: 'btn btn-primaria btn-pequeno', type: 'button' }, 'Salvar');
  salvar.addEventListener('click', async () => {
    if (status === 'fechada' && !resumo.value.trim()) { resumo.classList.add('invalida'); resumo.focus(); toast('Para fechar a lacuna, escreva o resumo (até 3 linhas).', 'erro'); return; }
    if (resumo.value.split('\n').length > 3) { resumo.classList.add('invalida'); resumo.focus(); toast('O resumo tem no máximo 3 linhas.', 'erro'); return; }
    try {
      await api.post(`/api/lacunas/${l.id}`, { tema: tema.value, resumo: resumo.value, status });
      toast(status === 'fechada' && l.status !== 'fechada' ? 'Lacuna fechada. Ela volta em 21 dias.' : 'Lacuna salva.');
      recarregar();
    } catch (x) { erroToast(x); }
  });
  const excluirBtn = h('button', { class: 'btn btn-sutil btn-pequeno btn-perigo', type: 'button' }, icone('lixo'), 'Excluir');
  excluirBtn.addEventListener('click', async () => {
    const ok = await confirmar('Excluir a lacuna?', `"${l.tema}" some da lista de teoria. Se você já estudou, prefira marcar como Fechada com o resumo.`, { confirmar: 'Excluir de vez', perigo: true });
    if (!ok) return;
    try { await api.post(`/api/lacunas/${l.id}/excluir`); recarregar(); } catch (x) { erroToast(x); }
  });
  const info = [l.origemRotulo ? `veio de: ${l.origemRotulo}` : 'criada à mão', `desde ${dataCurta(l.criada)}`];
  if (l.fechadaEm) info.push(`fechada ${dataCurta(l.fechadaEm)}`);
  if (l.revisar) info.push(`volta ${dataCurta(l.revisar)}`);
  if (l.consolidada) info.push('consolidada');
  return h('section', { class: 'folha ficha' },
    h('div', { class: 'ficha-topo' },
      h('div', { style: { flex: 1, minWidth: '240px' } }, tema, h('div', { class: 'ficha-meta', style: { marginTop: '6px' } }, info.join(' · '))),
      seg),
    h('label', { class: 'campo' }, 'Resumo', h('small', null, 'Obrigatório para fechar. Até 3 linhas, com as suas palavras.'), resumo),
    h('div', { style: { display: 'flex', gap: '8px' } }, salvar, excluirBtn));
}

function novaLacuna() {
  const tema = h('input', { class: 'entrada', type: 'text', placeholder: 'Ex.: Teorema do fator' });
  modal({
    titulo: 'Nova lacuna de teoria',
    corpo: h('label', { class: 'campo' }, 'Tema', tema),
    acoes: [
      { texto: 'Cancelar', classe: 'btn-sutil' },
      { texto: 'Criar', classe: 'btn-primaria', onClick: async () => {
        try { await api.post('/api/lacunas/novo', { tema: tema.value }); recarregar(); return true; } catch (x) { erroToast(x); return false; }
      } }
    ]
  });
}

// ---------- favoritas ----------
function abaFavoritas() {
  const lista = C.dados.favoritas;
  if (!lista.length) return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo vazio-leve' }, 'Nenhuma favorita. Use a estrela depois de conferir uma questão que vale a pena rever.'));
  return h('div', { class: 'fichas' }, lista.map((f) => {
    const q = f.questaoRevelada;
    const nota = h('input', { class: 'entrada', type: 'text', placeholder: 'Por que vale rever? (opcional)' });
    nota.value = f.nota || '';
    nota.addEventListener('change', async () => {
      try { await api.post('/api/favoritas/alternar', { questao: f.questao, nota: nota.value }); toast('Nota salva.'); } catch (x) { erroToast(x); }
    });
    return h('section', { class: 'folha ficha' },
      h('div', { class: 'ficha-topo' },
        h('div', null, h('div', { class: 'ficha-titulo' }, q ? q.rotuloCompleto : f.questao), h('div', { class: 'ficha-meta' }, q ? `${q.assuntoNome} · ${q.familiaNome} · guardada em ${dataCurta(f.data)}` : '')),
        h('div', { class: 'ficha-acoes' },
          q ? h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: () => verQuestao(q) }, icone('olho'), 'Ver') : null,
          h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: async () => { try { await api.post('/api/favoritas/alternar', { questao: f.questao }); recarregar(); } catch (x) { erroToast(x); } } }, 'Remover'))),
      nota);
  }));
}

// ---------- sinalizações ----------
function abaSinalizacoes() {
  return h('div', { class: 'fichas' }, C.dados.sinalizacoes.map((s) => h('section', { class: 'folha ficha' },
    h('div', { class: 'ficha-topo' },
      h('div', null, h('div', { class: 'ficha-titulo' }, s.rotulo), h('div', { class: 'ficha-meta' }, `sinalizado em ${dataCurta(s.data)} · vai no resumo da semana`)),
      h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: async () => { try { await api.post(`/api/sinalizacoes/${s.id}/excluir`); recarregar(); } catch (x) { erroToast(x); } } }, 'Remover')),
    h('div', null, s.texto))));
}

