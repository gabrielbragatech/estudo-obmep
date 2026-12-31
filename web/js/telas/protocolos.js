// Protocolos: estratégias e dicas que funcionam, do geral para o específico.
// Hierarquia: Área (Geral ou assunto) → família (opcional) → protocolo → passos em ordem.
import { api } from '../api.js';
import { estado, pref } from '../estado.js';
import { h, icone, toast, erroToast, modal, confirmar, botaoAjuda } from '../ui.js';
import { carregarDiario, seletorVisao, desenharDiario } from '../diario.js';

let P = null;

// Palavras vagas: dizem "o quê" sem dizer "como". Um protocolo bom é ação concreta + exemplo.
const VAGAS = ['atencao', 'cuidado', 'cuidadosamente', 'bem', 'direito', 'corretamente', 'adequado', 'adequada', 'importante',
  'entender', 'compreender', 'tentar', 'tente', 'melhor', 'bom', 'boa', 'legal', 'coisa', 'coisas', 'algo', 'etc', 'basicamente', 'geralmente'];
function palavrasVagas(textos) {
  const achadas = new Set();
  for (const t of textos) {
    const n = String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const v of VAGAS) if (new RegExp(`\\b${v}\\b`).test(n)) achadas.add(v);
  }
  return [...achadas];
}

export async function mostrar(principal) {
  const d = await api.get('/api/protocolos');
  P = { principal, lista: d.protocolos, areas: d.areas, maxPassos: d.maxPassos, porQue: d.ideiasPorProtocolo || {}, filtro: pref.ler('protocolos.filtro', 'todas'), testes: new Map(), visao: pref.ler('protocolos.visao', 'assunto'), diario: null };
  if (P.filtro !== 'todas' && !P.areas.some((a) => a.id === P.filtro)) P.filtro = 'todas';
  if (P.visao === 'dia') P.diario = await carregarDiario();
  desenhar();
  return () => { P = null; };
}

async function recarregar() {
  const d = await api.get('/api/protocolos');
  if (!P) return;
  P.lista = d.protocolos;
  P.porQue = d.ideiasPorProtocolo || {};
  P.diario = null;
  desenhar();
}

async function trocarVisao(v) {
  P.visao = v;
  pref.gravar('protocolos.visao', v);
  if (v === 'dia' && !P.diario) {
    try { P.diario = await carregarDiario(); } catch (e) { erroToast(e); return; }
    if (!P) return;
  }
  desenhar();
}

function desenhar() {
  const conta = new Map();
  for (const p of P.lista) conta.set(p.area, (conta.get(p.area) || 0) + 1);
  const filtros = h('div', { class: 'chips', style: { marginBottom: '6px' } },
    h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': String(P.filtro === 'todas'), onclick: () => filtrar('todas') }, `Todas (${P.lista.length})`),
    P.areas.map((a) => h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': String(P.filtro === a.id), onclick: () => filtrar(a.id) }, `${a.curto} (${conta.get(a.id) || 0})`)));
  const blocos = [];
  const areasMostradas = P.areas.filter((a) => (P.filtro === 'todas' ? conta.get(a.id) : a.id === P.filtro));
  for (const a of areasMostradas) blocos.push(blocoArea(a));
  if (!blocos.length) {
    blocos.push(h('section', { class: 'folha' }, h('div', { class: 'folha-corpo vazio-leve' },
      P.filtro === 'todas'
        ? 'Nenhum protocolo ainda. Quando uma estratégia funcionar (ou uma dica destravar uma questão), guarde aqui em passos curtos.'
        : 'Nenhum protocolo nesta área ainda.',
      h('div', { style: { marginTop: '12px' } }, h('button', { class: 'btn btn-primaria', type: 'button', onclick: () => editar(null, P.filtro === 'todas' ? 'geral' : P.filtro) }, icone('mais'), 'Novo protocolo')))));
  }
  P.principal.replaceChildren(h('div', { class: 'principal-estreita' },
    h('div', { class: 'topo' },
      h('div', null, h('h1', null, 'Protocolos'), h('div', { class: 'sub' }, 'Estratégias e dicas que funcionam, do geral para o específico.')),
      h('div', { class: 'topo-acoes', style: { alignItems: 'center' } },
        h('button', { class: 'btn btn-primaria', type: 'button', onclick: () => editar(null, P.filtro === 'todas' ? 'geral' : P.filtro) }, icone('mais'), 'Novo protocolo'),
        botaoAjuda('Como usar os Protocolos', [
          'O Caderno guarda o que deu errado; aqui fica o que funciona: estratégias, passo a passo e dicas que destravaram questões.',
          'A ordem vai do geral para o específico: Geral (vale para qualquer questão) → assunto (Álgebra, Geometria…) → família (um tipo de problema dentro do assunto).',
          'Cada protocolo tem título, quando usar (obrigatório: nada solto sem contexto) e os passos em ordem. Uma dica solta pode ser um protocolo de um passo só.',
          'Como escrever: mínimo de palavras, máximo de detalhe. Verbo + o quê + exemplo concreto. Sem palavras vagas (atenção, cuidado, bem, entender, importante): o editor avisa quando aparecer uma.',
          'Protocolos gerais podem aparecer no cartão do treino ("Mostrar no treino"), para você lembrar antes de começar a questão.',
          'Depois de conferir uma questão, o treino mostra os seus protocolos do assunto dela.',
          'Use "Testar de memória" para treinar os passos sem olhar: na prova você não terá o app.',
          '"Por dia" mostra protocolos e ideias juntos, agrupados pelo dia em que nasceram ou foram editados: o que você aprendeu em cada dia e por quê.',
          'Os protocolos vão no Resumo da semana. Pelo chat, o Claude pode criar, reescrever ou remover protocolos quando o computador estiver ligado a ele.'
        ]))),
    seletorVisao(P.visao, trocarVisao),
    P.visao === 'dia' ? desenharDiario(P.diario) : [
      filtros,
      h('p', { class: 'ajuda', style: { margin: '0 0 6px' } }, 'Filtre por área ou veja todas. As setas mudam a ordem dentro do grupo.'),
      blocos
    ]));
}

function filtrar(f) {
  P.filtro = f;
  pref.gravar('protocolos.filtro', f);
  desenhar();
}

function blocoArea(a) {
  const doArea = P.lista.filter((p) => p.area === a.id);
  const grupos = new Map();
  for (const p of doArea) {
    const k = p.familia || '';
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(p);
  }
  const partes = [];
  const desc = a.id === 'geral' ? 'vale para qualquer questão' : 'vale para o assunto todo, ou para uma família dele';
  partes.push(h('div', { class: `prot-area${a.id === 'geral' ? ' geral' : ''}` },
    h('h2', null, a.nome), h('small', null, desc),
    h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', style: { marginLeft: 'auto' }, onclick: () => editar(null, a.id) }, icone('mais'), `Novo em ${a.curto}`)));
  if (!doArea.length) {
    partes.push(h('p', { class: 'ajuda', style: { margin: '0 0 8px' } }, 'Nenhum protocolo aqui ainda.'));
  }
  for (const [fam, lista] of grupos) {
    if (fam) partes.push(h('div', { class: 'prot-familia' }, lista[0].familiaNome || fam));
    else if (a.id !== 'geral' && grupos.size > 1) partes.push(h('div', { class: 'prot-familia' }, `${a.curto} em geral`));
    partes.push(h('div', { class: 'prot-lista' }, lista.map((p, i) => cartao(p, i === 0, i === lista.length - 1))));
  }
  return h('section', null, partes);
}

function cartao(p, primeiro, ultimo) {
  const teste = P.testes.get(p.id);
  const mostrados = teste ? teste.mostrados : p.passos.length;
  const passos = h('ol', { class: 'prot-passos' }, p.passos.map((t, i) => (i < mostrados
    ? h('li', null, h('span', null, t))
    : h('li', { class: 'oculto' }, h('span', null, 'tente lembrar este passo antes de mostrar')))));
  const chips = [];
  if (p.treino) chips.push(h('span', { class: 'chip chip-certo', title: 'Aparece no cartão da questão durante o treino' }, 'no treino'));
  if (p.familiaNome) chips.push(h('span', { class: 'chip' }, p.familiaNome));
  let acoes;
  if (teste) {
    const acabou = mostrados >= p.passos.length;
    acoes = h('div', { class: 'prot-acoes' },
      acabou ? null : h('button', { class: 'btn btn-primaria btn-pequeno', type: 'button', onclick: () => { teste.mostrados++; desenhar(); } }, `Mostrar o passo ${mostrados + 1}`),
      acabou ? null : h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: () => { teste.mostrados = p.passos.length; desenhar(); } }, 'Mostrar todos'),
      h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: () => { P.testes.delete(p.id); desenhar(); } }, acabou ? 'Terminar o teste' : 'Sair do teste'));
  } else {
    acoes = h('div', { class: 'prot-acoes' },
      h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: () => { P.testes.set(p.id, { mostrados: 0 }); desenhar(); } }, icone('cartas'), 'Testar de memória'),
      h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: () => editar(p) }, icone('lapis'), 'Editar'),
      h('span', { style: { flex: 1 } }),
      h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', title: 'Subir na ordem', 'aria-label': 'Subir na ordem', disabled: primeiro, onclick: () => mover(p, -1) }, icone('cima')),
      h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', title: 'Descer na ordem', 'aria-label': 'Descer na ordem', disabled: ultimo, onclick: () => mover(p, 1) }, icone('baixo')));
  }
  return h('section', { class: `folha prot-card${teste ? ' testando' : ''}` }, h('div', { class: 'folha-corpo' },
    h('div', { class: 'prot-topo' }, h('div', { class: 'prot-titulo' }, p.titulo), chips.length ? h('div', { class: 'chips' }, chips) : null),
    p.quando ? h('div', { class: 'prot-quando' }, h('strong', null, 'Quando usar: '), p.quando) : null,
    teste ? h('div', { class: 'aviso-forte info', style: { fontSize: '14.5px', padding: '10px 12px' } }, `Teste de memória: diga o passo ${Math.min(mostrados + 1, p.passos.length)} em voz alta (ou escreva) antes de mostrar.`) : null,
    passos,
    p.origem ? h('div', { class: 'prot-origem' }, `Nasceu em: ${p.origem}`) : null,
    (P.porQue[p.id] || []).length ? h('div', { class: 'prot-porque' }, h('strong', null, 'Por quê (ideia): '), P.porQue[p.id].map((x) => x.texto).join(' · ')) : null,
    (P.porQue[p.id] || []).filter((x) => x.linhagem && x.linhagem.length > 1).map((x) => h('div', { class: 'ideia-linhagem' },
      h('span', null, 'Na árvore: '), x.linhagem.map((l) => l.nome).join(' › '))),
    acoes));
}

async function mover(p, dir) {
  try {
    await api.post(`/api/protocolos/${p.id}/mover`, { dir });
    recarregar();
  } catch (e) { erroToast(e); }
}

// ---------- criar / editar ----------
function editar(p, areaInicial) {
  const novo = !p;
  const inicial = p ? JSON.stringify([p.area, p.familia || '', p.titulo, p.quando || '', p.passos, p.origem || '', !!p.treino]) : null;
  const area = h('select', { class: 'entrada' }, P.areas.map((a) => h('option', { value: a.id }, a.id === 'geral' ? 'Geral (vale para qualquer questão)' : a.nome)));
  area.value = p ? p.area : (areaInicial || 'geral');
  const familia = h('select', { class: 'entrada' });
  const preencherFamilias = () => {
    const fams = estado.catalogo.familias.filter((f) => f.assunto === area.value);
    familia.replaceChildren(h('option', { value: '' }, area.value === 'geral' ? '— não se aplica —' : '— sem família (vale para o assunto todo) —'), fams.map((f) => h('option', { value: f.id }, f.nome)));
    familia.disabled = area.value === 'geral';
    treinoCaixa.disabled = area.value !== 'geral';
    if (area.value !== 'geral') treinoCaixa.checked = false;
    treinoLinha.classList.toggle('desativado', area.value !== 'geral');
  };
  const titulo = h('input', { class: 'entrada', type: 'text', maxlength: '120', placeholder: 'Ex.: Leitura de problemas de texto' });
  titulo.value = p ? p.titulo : '';
  const quando = h('input', { class: 'entrada', type: 'text', maxlength: '300', placeholder: 'Ex.: enunciado com história ou 2+ condições' });
  quando.value = p ? p.quando || '' : '';
  const origem = h('input', { class: 'entrada', type: 'text', maxlength: '200', placeholder: 'Ex.: OBMEP 2008 Q11 (ônibus)' });
  origem.value = p ? p.origem || '' : '';
  const treinoCaixa = h('input', { type: 'checkbox' });
  treinoCaixa.checked = p ? !!p.treino : false;
  const treinoLinha = h('label', { class: 'check-linha' }, treinoCaixa,
    h('span', null, h('strong', null, 'Mostrar no treino'), h('small', null, 'Aparece no cartão da questão para você lembrar antes de começar. Só para protocolos gerais, para não entregar o assunto da questão.')));

  const passos = (p ? p.passos.slice() : ['']).map((t) => ({ t }));
  const avisoVagas = h('p', { class: 'motivo-bloqueio', style: { display: 'none', margin: '8px 0 0' } });
  const conferirVagas = () => {
    const achadas = palavrasVagas([titulo.value, quando.value].concat(passos.map((x) => x.t)));
    avisoVagas.style.display = achadas.length ? 'block' : 'none';
    avisoVagas.textContent = achadas.length ? `Palavras vagas: ${achadas.map((w) => `"${w}"`).join(', ')}. Troque por uma ação concreta com exemplo.` : '';
  };
  const listaPassos = h('div', { class: 'passos-editor' });
  const desenharPassos = () => {
    listaPassos.replaceChildren(...passos.map((x, i) => {
      const campo = h('textarea', { class: 'entrada', rows: '2', maxlength: '400', placeholder: i === 0 ? 'Primeiro passo: uma ação curta e concreta' : `Passo ${i + 1}` });
      campo.value = x.t;
      campo.addEventListener('input', () => { x.t = campo.value; conferirVagas(); });
      return h('div', { class: 'linha-passo' },
        h('span', { class: 'num' }, String(i + 1)),
        campo,
        h('div', { class: 'botoes-passo' },
          h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', title: 'Subir', 'aria-label': `Subir o passo ${i + 1}`, disabled: i === 0, onclick: () => { [passos[i - 1], passos[i]] = [passos[i], passos[i - 1]]; desenharPassos(); } }, icone('cima')),
          h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', title: 'Descer', 'aria-label': `Descer o passo ${i + 1}`, disabled: i === passos.length - 1, onclick: () => { [passos[i + 1], passos[i]] = [passos[i], passos[i + 1]]; desenharPassos(); } }, icone('baixo')),
          h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', title: 'Tirar este passo', 'aria-label': `Tirar o passo ${i + 1}`, disabled: passos.length === 1, onclick: () => { passos.splice(i, 1); desenharPassos(); } }, icone('fechar'))));
    }));
    addBtn.disabled = passos.length >= P.maxPassos;
    addBtn.lastChild.textContent = passos.length >= P.maxPassos ? `Limite de ${P.maxPassos} passos` : 'Adicionar passo';
  };
  const addBtn = h('button', { class: 'btn btn-pequeno', type: 'button', onclick: () => {
    passos.push({ t: '' });
    desenharPassos();
    const campos = listaPassos.querySelectorAll('textarea');
    campos[campos.length - 1].focus();
  } }, icone('mais'), h('span', null, 'Adicionar passo'));
  area.addEventListener('change', preencherFamilias);
  titulo.addEventListener('input', conferirVagas);
  quando.addEventListener('input', conferirVagas);
  preencherFamilias();
  familia.value = p && p.familia ? p.familia : '';
  desenharPassos();
  conferirVagas();

  const valores = () => ({
    area: area.value,
    familia: familia.value || null,
    titulo: titulo.value.trim(),
    quando: quando.value.trim(),
    passos: passos.map((x) => x.t.trim()).filter(Boolean),
    origem: origem.value.trim(),
    treino: area.value === 'geral' && treinoCaixa.checked
  });
  const mudou = () => {
    const v = valores();
    const agora = JSON.stringify([v.area, v.familia || '', v.titulo, v.quando, v.passos, v.origem, !!v.treino]);
    if (novo) return !!(v.titulo || v.quando || v.passos.length || v.origem);
    return agora !== inicial;
  };

  const excluirBtn = novo ? null : h('div', { style: { borderTop: '1px solid var(--traco)', paddingTop: '12px', textAlign: 'right' } },
    h('button', { class: 'link', type: 'button', style: { color: 'var(--caneta)' }, onclick: async () => {
      const ok = await confirmar('Excluir o protocolo?', `"${p.titulo}" some da lista. Se ele só precisa de ajuste, clique em Cancelar e edite os passos.`, { confirmar: 'Excluir de vez', perigo: true });
      if (!ok) return;
      try {
        await api.post(`/api/protocolos/${p.id}/excluir`);
        toast('Protocolo excluído.');
        m.fechar();
        recarregar();
      } catch (e) { erroToast(e); }
    } }, 'excluir este protocolo…'));

  const m = modal({
    titulo: novo ? 'Novo protocolo' : 'Editar protocolo',
    largo: true,
    protegido: mudou,
    corpo: h('div', { class: 'form' },
      h('div', { class: 'form-linha', style: { alignItems: 'flex-start' } },
        h('label', { class: 'campo', style: { flex: 1, minWidth: '220px' } }, h('span', { class: 'obrigatorio' }, 'Área'), area),
        h('label', { class: 'campo', style: { flex: 1, minWidth: '220px' } }, 'Família', familia)),
      h('label', { class: 'campo' }, h('span', { class: 'obrigatorio' }, 'Título'), titulo),
      h('label', { class: 'campo' }, h('span', { class: 'obrigatorio' }, 'Quando usar'), h('small', null, 'A situação da questão que dispara este protocolo. Sem isso ele vira informação solta.'), quando),
      h('div', null,
        h('div', { class: 'rotulo-campo obrigatorio' }, 'Passos, em ordem'),
        h('p', { class: 'ajuda', style: { margin: '0 0 8px' } }, 'Mínimo de palavras, máximo de detalhe: verbo + o quê + exemplo ("46 passageiros", não "46 alunos"). Uma dica solta pode ter um passo só.'),
        listaPassos,
        avisoVagas,
        h('div', { style: { marginTop: '8px' } }, addBtn)),
      h('label', { class: 'campo' }, 'De onde veio', h('small', null, 'Questão ou situação em que você aprendeu isso (opcional).'), origem),
      treinoLinha,
      excluirBtn),
    acoes: [
      { texto: 'Cancelar', classe: 'btn-sutil' },
      { texto: novo ? 'Criar protocolo' : 'Salvar alterações', classe: 'btn-primaria', onClick: async () => {
        const v = valores();
        if (!v.titulo) { titulo.classList.add('invalida'); titulo.focus(); toast('Dê um título ao protocolo.', 'erro'); return false; }
        if (!v.quando) { quando.classList.add('invalida'); quando.focus(); toast('Diga quando usar: a situação que dispara este protocolo.', 'erro'); return false; }
        if (!v.passos.length) { const c = listaPassos.querySelector('textarea'); if (c) { c.classList.add('invalida'); c.focus(); } toast('Escreva pelo menos um passo.', 'erro'); return false; }
        try {
          if (novo) await api.post('/api/protocolos/novo', v);
          else await api.post(`/api/protocolos/${p.id}`, v);
          toast(novo ? 'Protocolo criado.' : 'Protocolo salvo.');
          if (P && P.filtro !== 'todas' && P.filtro !== v.area) { P.filtro = v.area; pref.gravar('protocolos.filtro', v.area); }
          recarregar();
          return true;
        } catch (e) { erroToast(e); return false; }
      } }
    ]
  });
}

