// Ideias: insights e princípios (o porquê), do geral para o específico.
// Hierarquia: Área (Geral ou assunto) → tema → ideia. Cada ideia pode apontar para os protocolos (o como).
import { api } from '../api.js';
import { pref } from '../estado.js';
import { h, icone, toast, erroToast, modal, confirmar, botaoAjuda } from '../ui.js';
import { ir } from '../app.js';
import { carregarDiario, seletorVisao, desenharDiario } from '../diario.js';

let I = null;

export async function mostrar(principal) {
  const d = await api.get('/api/ideias');
  I = { principal, d, filtro: pref.ler('ideias.filtro', 'todas'), visao: pref.ler('ideias.visao', 'assunto'), diario: null };
  if (I.filtro !== 'todas' && !d.areas.some((a) => a.id === I.filtro)) I.filtro = 'todas';
  if (I.visao === 'dia') I.diario = await carregarDiario();
  desenhar();
  return () => { I = null; };
}

async function recarregar() {
  const d = await api.get('/api/ideias');
  if (!I) return;
  I.d = d;
  I.diario = null;
  desenhar();
}

async function trocarVisao(v) {
  I.visao = v;
  pref.gravar('ideias.visao', v);
  if (v === 'dia' && !I.diario) {
    try { I.diario = await carregarDiario(); } catch (e) { erroToast(e); return; }
    if (!I) return;
  }
  desenhar();
}

function filtrar(f) {
  I.filtro = f;
  pref.gravar('ideias.filtro', f);
  desenhar();
}

function desenhar() {
  const { ideias, areas } = I.d;
  const conta = new Map();
  for (const x of ideias) conta.set(x.area, (conta.get(x.area) || 0) + 1);
  // Árvore: cada ideia aparece uma vez só. Se o pai dela está visível, ela aparece como ramo dele;
  // se não (filtro de área), aparece no próprio tema com a linhagem escrita.
  const visiveis = ideias.filter((x) => I.filtro === 'todas' || x.area === I.filtro);
  const ids = new Set(visiveis.map((x) => x.id));
  I.porId = new Map(ideias.map((x) => [x.id, x]));
  I.filhos = new Map();
  for (const x of visiveis) {
    if (x.pai && ids.has(x.pai)) {
      if (!I.filhos.has(x.pai)) I.filhos.set(x.pai, []);
      I.filhos.get(x.pai).push(x);
    }
  }
  I.raizes = visiveis.filter((x) => !x.pai || !ids.has(x.pai));
  const filtros = h('div', { class: 'chips', style: { marginBottom: '6px' } },
    h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': String(I.filtro === 'todas'), onclick: () => filtrar('todas') }, `Todas (${ideias.length})`),
    areas.map((a) => h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': String(I.filtro === a.id), onclick: () => filtrar(a.id) }, `${a.curto} (${conta.get(a.id) || 0})`)));
  const mostradas = areas.filter((a) => (I.filtro === 'todas' ? conta.get(a.id) : a.id === I.filtro));
  const blocos = mostradas.map(blocoArea);
  if (!blocos.length) {
    blocos.push(h('section', { class: 'folha' }, h('div', { class: 'folha-corpo vazio-leve' },
      I.filtro === 'todas' ? 'Nenhuma ideia ainda. Guarde aqui os insights e princípios: o porquê por trás dos protocolos.' : 'Nenhuma ideia nesta área ainda.',
      h('div', { style: { marginTop: '12px' } }, h('button', { class: 'btn btn-primaria', type: 'button', onclick: () => editar(null, I.filtro === 'todas' ? 'geral' : I.filtro) }, icone('mais'), 'Nova ideia')))));
  }
  I.principal.replaceChildren(h('div', { class: 'principal-estreita' },
    h('div', { class: 'topo' },
      h('div', null, h('h1', null, 'Ideias'), h('div', { class: 'sub' }, 'Insights e princípios: o porquê. Os protocolos são o como.')),
      h('div', { class: 'topo-acoes', style: { alignItems: 'center' } },
        h('button', { class: 'btn btn-primaria', type: 'button', onclick: () => editar(null, I.filtro === 'todas' ? 'geral' : I.filtro) }, icone('mais'), 'Nova ideia'),
        botaoAjuda('Como usar as Ideias', [
          'Aqui ficam os insights e princípios: o porquê das coisas. O como (passo a passo) fica em Protocolos; o que deu errado, no Caderno.',
          'Hierarquia: Área (Geral ou um assunto) → tema → ideia. Toda ideia precisa de um tema: nada solto sem contexto.',
          'Árvore: uma ideia pode ser "ramo de" outra (a ideia maior da qual ela nasce). Os ramos aparecem logo abaixo do pai, com a linha da árvore. "Novo ramo" cria uma ideia já pendurada naquela.',
          'O tema é livre, mas o app reaproveita a grafia de um tema que já existe na área, para não criar dois iguais.',
          '"Na prática" liga a ideia a uma ação de estudo. "Protocolos ligados" mostra quais protocolos nasceram dela, e o protocolo mostra de volta a ideia por trás.',
          '"Por dia" mostra ideias e protocolos juntos, agrupados pelo dia em que nasceram ou foram editados: o que você aprendeu em cada dia e por quê.',
          'Pelo chat, o Claude pode criar, reescrever ou remover ideias quando o computador estiver ligado a ele.'
        ]))),
    seletorVisao(I.visao, trocarVisao),
    I.visao === 'dia' ? desenharDiario(I.diario) : [
      filtros,
      h('p', { class: 'ajuda', style: { margin: '0 0 6px' } }, 'Filtre por área ou veja todas. Os ramos ficam logo abaixo da ideia de que nascem; as setas mudam a ordem dentro do tema.'),
      blocos
    ]));
}

// Linhagem (da raiz até o pai) em nomes curtos: "A › B › C".
function linhagemTexto(x) {
  const nomes = [];
  const vistos = new Set();
  let p = x.pai ? I.porId.get(x.pai) : null;
  while (p && !vistos.has(p.id)) {
    vistos.add(p.id);
    nomes.unshift(p.nome);
    p = p.pai ? I.porId.get(p.pai) : null;
  }
  return nomes.join(' › ');
}

function blocoArea(a) {
  const doArea = I.raizes.filter((x) => x.area === a.id);
  const grupos = new Map();
  for (const x of doArea) {
    if (!grupos.has(x.tema)) grupos.set(x.tema, []);
    grupos.get(x.tema).push(x);
  }
  // Ideias desta área que estão penduradas como ramo de uma ideia de outra área.
  const emOutraArea = I.d.ideias.filter((x) => x.area === a.id && !I.raizes.includes(x) && (I.porId.get(x.pai) || {}).area !== a.id);
  const partes = [h('div', { class: `prot-area${a.id === 'geral' ? ' geral ideia' : ' ideia'}` },
    h('h2', null, a.nome), h('small', null, a.id === 'geral' ? 'vale para qualquer estudo' : 'vale para este assunto'),
    h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', style: { marginLeft: 'auto' }, onclick: () => editar(null, a.id) }, icone('mais'), `Nova em ${a.curto}`))];
  if (!doArea.length && !emOutraArea.length) partes.push(h('p', { class: 'ajuda', style: { margin: '0 0 8px' } }, 'Nenhuma ideia aqui ainda.'));
  for (const [tema, lista] of grupos) {
    partes.push(h('div', { class: 'prot-familia' }, tema));
    partes.push(h('div', { class: 'prot-lista' }, lista.map((x, i) => no(x, 0, i === 0, i === lista.length - 1))));
  }
  if (emOutraArea.length) {
    partes.push(h('p', { class: 'ajuda ramos-fora' }, `Desta área, pendurada${emOutraArea.length > 1 ? 's' : ''} como ramo em outra área: `,
      emOutraArea.map((x, i) => [i ? ' · ' : '', h('strong', null, x.nome), ` (ramo de ${(I.porId.get(x.pai) || {}).nome || '?'})`])));
  }
  return h('section', null, partes);
}

// Um nó da árvore: o cartão da ideia e, abaixo dele, os ramos (recursivo).
function no(x, nivel, primeiro, ultimo) {
  const filhos = (I.filhos.get(x.id) || []).slice()
    .sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || String(a.criado || '').localeCompare(String(b.criado || '')));
  return h('div', { class: `ideia-no${nivel ? ' ramo' : ''}` },
    cartao(x, nivel, primeiro, ultimo, filhos.length),
    filhos.length ? h('div', { class: 'ideia-ramos' }, filhos.map((f) => no(f, nivel + 1, true, true))) : null);
}

function cartao(x, nivel, primeiro, ultimo, nRamos) {
  const pai = x.pai ? I.porId.get(x.pai) : null;
  const outroGrupo = nivel && pai && (pai.area !== x.area || pai.tema !== x.tema);
  return h('section', { class: 'folha ideia-card' }, h('div', { class: 'folha-corpo' },
    !nivel && pai ? h('div', { class: 'ideia-linhagem' }, h('span', null, 'Ramo de: '), linhagemTexto(x)) : null,
    outroGrupo ? h('div', { class: 'chips' }, h('span', { class: 'chip chip-livre' }, `${x.areaNome} · ${x.tema}`)) : null,
    h('div', { class: 'ideia-texto' }, x.texto),
    x.pratica ? h('div', { class: 'prot-quando' }, h('strong', null, 'Na prática: '), x.pratica) : null,
    x.protocolosLigados && x.protocolosLigados.length
      ? h('div', { class: 'chips' }, h('span', { class: 'ajuda' }, 'Protocolos ligados:'), x.protocolosLigados.map((p) => h('button', {
        class: 'chip chip-certo', type: 'button', title: 'Abrir em Protocolos', onclick: () => { pref.gravar('protocolos.filtro', 'todas'); ir('protocolos'); }
      }, p.titulo)))
      : null,
    x.origem ? h('div', { class: 'prot-origem' }, `De onde veio: ${x.origem}`) : null,
    h('div', { class: 'prot-acoes' },
      h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', onclick: () => editar(x) }, icone('lapis'), 'Editar'),
      h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', title: 'Nova ideia que nasce desta', onclick: () => editar(null, x.area, x) }, icone('mais'), 'Novo ramo'),
      nRamos ? h('span', { class: 'ajuda', style: { margin: 0 } }, `${nRamos} ${nRamos === 1 ? 'ramo' : 'ramos'} abaixo`) : null,
      h('span', { style: { flex: 1 } }),
      nivel ? null : h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', title: 'Subir na ordem', 'aria-label': 'Subir na ordem', disabled: primeiro, onclick: () => mover(x, -1) }, icone('cima')),
      nivel ? null : h('button', { class: 'btn btn-sutil btn-pequeno', type: 'button', title: 'Descer na ordem', 'aria-label': 'Descer na ordem', disabled: ultimo, onclick: () => mover(x, 1) }, icone('baixo')))));
}

async function mover(x, dir) {
  try {
    await api.post(`/api/ideias/${x.id}/mover`, { dir });
    recarregar();
  } catch (e) { erroToast(e); }
}

function editar(x, areaInicial, paiInicial) {
  const nova = !x;
  const area = h('select', { class: 'entrada' }, I.d.areas.map((a) => h('option', { value: a.id }, a.id === 'geral' ? 'Geral (vale para qualquer estudo)' : a.nome)));
  area.value = x ? x.area : (areaInicial || 'geral');
  const listaTemas = h('datalist', { id: `temas-${Date.now()}` });
  const tema = h('input', { class: 'entrada', type: 'text', maxlength: '60', list: listaTemas.id, placeholder: 'Ex.: Metacognição e vieses' });
  tema.value = x ? x.tema : (paiInicial ? paiInicial.tema : '');
  // "Ramo de": a ideia-pai. Não pode ser ela mesma nem um ramo dela (não vira ciclo).
  const proibidos = new Set();
  if (x) {
    proibidos.add(x.id);
    const fila = [x.id];
    while (fila.length) { const id = fila.shift(); for (const y of I.d.ideias) if (y.pai === id && !proibidos.has(y.id)) { proibidos.add(y.id); fila.push(y.id); } }
  }
  const pai = h('select', { class: 'entrada' },
    h('option', { value: '' }, '— nenhuma: é uma ideia-raiz —'),
    I.d.areas.map((a) => {
      const daArea = I.d.ideias.filter((y) => y.area === a.id && !proibidos.has(y.id));
      return daArea.length ? h('optgroup', { label: a.nome }, daArea.map((y) => h('option', { value: y.id }, `${y.tema} › ${y.nome}`))) : null;
    }));
  pai.value = x ? (x.pai || '') : (paiInicial ? paiInicial.id : '');
  const textoIdeia = h('textarea', { class: 'entrada', rows: '3', maxlength: '400', placeholder: 'A ideia em 1 ou 2 frases, com as suas palavras.' });
  textoIdeia.value = x ? x.texto : '';
  const pratica = h('input', { class: 'entrada', type: 'text', maxlength: '300', placeholder: 'Ex.: ao travar, reler as premissas antes de repetir a conta' });
  pratica.value = x ? x.pratica || '' : '';
  const origem = h('input', { class: 'entrada', type: 'text', maxlength: '200', placeholder: 'Ex.: conversa sobre filosofia e matemática, 30/09' });
  origem.value = x ? x.origem || '' : '';
  const marcados = new Set(x ? x.protocolos || [] : []);
  const caixaProt = h('div', { class: 'lista-ligacoes' });
  const desenharTemasEProts = () => {
    const temas = (I.d.temas[area.value] || []);
    listaTemas.replaceChildren(...temas.map((t) => h('option', { value: t })));
    const prots = I.d.protocolos.filter((p) => p.area === 'geral' || p.area === area.value);
    if (!prots.length) {
      caixaProt.replaceChildren(h('p', { class: 'ajuda', style: { margin: 0 } }, 'Nenhum protocolo nesta área ainda.'));
      return;
    }
    caixaProt.replaceChildren(...prots.map((p) => {
      const c = h('input', { type: 'checkbox' });
      c.checked = marcados.has(p.id);
      c.addEventListener('change', () => { if (c.checked) marcados.add(p.id); else marcados.delete(p.id); });
      return h('label', { class: 'check-linha compacta' }, c, h('span', null, p.titulo, h('small', null, `${p.areaNome}${p.familiaNome ? ` › ${p.familiaNome}` : ''}`)));
    }));
  };
  area.addEventListener('change', desenharTemasEProts);
  desenharTemasEProts();

  const valores = () => ({
    area: area.value,
    tema: tema.value.trim(),
    texto: textoIdeia.value.trim(),
    pratica: pratica.value.trim(),
    origem: origem.value.trim(),
    protocolos: [...marcados],
    pai: pai.value || null
  });
  const inicial = x ? JSON.stringify([x.area, x.tema, x.texto, x.pratica || '', x.origem || '', (x.protocolos || []).slice().sort(), x.pai || null]) : null;
  const mudou = () => {
    const v = valores();
    if (nova) return !!(v.texto || v.pratica || v.origem || v.protocolos.length);
    return JSON.stringify([v.area, v.tema, v.texto, v.pratica, v.origem, v.protocolos.slice().sort(), v.pai]) !== inicial;
  };
  const excluirBtn = nova ? null : h('div', { style: { borderTop: '1px solid var(--traco)', paddingTop: '12px', textAlign: 'right' } },
    h('button', { class: 'link', type: 'button', style: { color: 'var(--caneta)' }, onclick: async () => {
      const ok = await confirmar('Excluir a ideia?', `"${x.texto}" some da lista. Se ela só precisa de ajuste, clique em Cancelar e edite.`, { confirmar: 'Excluir de vez', perigo: true });
      if (!ok) return;
      try {
        await api.post(`/api/ideias/${x.id}/excluir`);
        toast('Ideia excluída.');
        m.fechar();
        recarregar();
      } catch (e) { erroToast(e); }
    } }, 'excluir esta ideia…'));
  const m = modal({
    titulo: nova ? 'Nova ideia' : 'Editar ideia',
    largo: true,
    protegido: mudou,
    corpo: h('div', { class: 'form' },
      h('div', { class: 'form-linha', style: { alignItems: 'flex-start' } },
        h('label', { class: 'campo', style: { flex: 1, minWidth: '220px' } }, h('span', { class: 'obrigatorio' }, 'Área'), area),
        h('label', { class: 'campo', style: { flex: 1, minWidth: '220px' } }, h('span', { class: 'obrigatorio' }, 'Tema'), h('small', null, 'O grupo da ideia. Escolha um que já existe ou crie outro.'), tema, listaTemas)),
      h('label', { class: 'campo' }, 'Ramo de', h('small', null, 'A ideia maior da qual esta nasce. É o que monta a árvore: cada ideia ligada ao seu porquê.'), pai),
      h('label', { class: 'campo' }, h('span', { class: 'obrigatorio' }, 'Ideia'), h('small', null, 'Comece por um nome curto seguido de dois-pontos ou ponto ("Existe × para todo: ..."). Ele aparece na linhagem.'), textoIdeia),
      h('label', { class: 'campo' }, 'Na prática', h('small', null, 'A ação de estudo que sai dessa ideia (opcional).'), pratica),
      h('div', null, h('div', { class: 'rotulo-campo' }, 'Protocolos ligados'), h('p', { class: 'ajuda', style: { margin: '0 0 8px' } }, 'Os protocolos (o como) que nascem desta ideia (o porquê).'), caixaProt),
      h('label', { class: 'campo' }, 'De onde veio', origem),
      excluirBtn),
    acoes: [
      { texto: 'Cancelar', classe: 'btn-sutil' },
      { texto: nova ? 'Guardar ideia' : 'Salvar alterações', classe: 'btn-primaria', onClick: async () => {
        const v = valores();
        if (!v.tema) { tema.classList.add('invalida'); tema.focus(); toast('Diga o tema da ideia: nada solto sem contexto.', 'erro'); return false; }
        if (!v.texto) { textoIdeia.classList.add('invalida'); textoIdeia.focus(); toast('Escreva a ideia.', 'erro'); return false; }
        try {
          if (nova) await api.post('/api/ideias/novo', v);
          else await api.post(`/api/ideias/${x.id}`, v);
          toast(nova ? 'Ideia guardada.' : 'Ideia salva.');
          if (I && I.filtro !== 'todas' && I.filtro !== v.area) { I.filtro = v.area; pref.gravar('ideias.filtro', v.area); }
          recarregar();
          return true;
        } catch (e) { erroToast(e); return false; }
      } }
    ]
  });
}
