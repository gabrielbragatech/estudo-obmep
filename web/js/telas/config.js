// Configurações: treino, prova, simulado, aparência, importar do chat, resumo da semana e backup.
import { api } from '../api.js';
import { estado, carregarEstado } from '../estado.js';
import { h, icone, toast, erroToast, confirmar, confirmarDigitando, copiarTexto, dataCurta, dataCompleta, plural, botaoAjuda, somarDias, mmss } from '../ui.js';
import { aplicarTema } from '../app.js';

let K = null;

export async function mostrar(principal, params) {
  K = { principal, params: params || {} };
  await recarregarEstado();
  await desenhar();
  return () => { K = null; };
}

async function recarregarEstado() {
  const d = await api.get('/api/estado');
  carregarEstado(d);
}

async function salvar(corpo, msg) {
  try {
    const r = await api.post('/api/config', corpo);
    estado.config = r.config;
    await recarregarEstado();
    toast(msg || 'Salvo.');
    return true;
  } catch (e) { erroToast(e); return false; }
}

async function desenhar() {
  const [bk, pv] = await Promise.all([api.get('/api/backups'), api.get('/api/provas')]);
  if (!K) return;
  const c = estado.config;
  K.principal.replaceChildren(h('div', { class: 'principal-estreita' },
    h('div', { class: 'topo' },
      h('div', null, h('h1', null, 'Configurações'), h('div', { class: 'sub' }, 'Tudo fica salvo neste computador, na pasta do app.')),
      botaoAjuda('O que dá para fazer aqui', [
        'Importar do chat: cole o bloco CADERNO-IMPORT v1 que o Claude gera (erros, questões feitas, lacunas e protocolos). O app mostra tudo antes de gravar.',
        'Resumo da semana: gera um texto para colar no chat com o Claude e planejar os próximos dias.',
        'Treino do dia: tamanho, teto de tempo por questão, faixa (automática com limites editáveis) e fontes.',
        'Revisões: em quantos dias cada erro volta (1ª e 2ª revisão).',
        'Simulado: intervalo, dias da semana permitidos e quais provas ficam guardadas só para simulado.',
        'Cópias de segurança: o app faz uma por dia sozinho. Restaurar troca os dados atuais pelos da cópia (o app guarda os atuais antes).'
      ], 'Na dúvida, não mexa: os padrões já seguem o plano de estudo.')),
    h('div', { class: 'config-grade' },
      secao('Importar do chat', 'Cole aqui o bloco que o Claude gera no chat (começa com CADERNO-IMPORT v1). O app confere tudo antes de gravar.', importar(), 'importar'),
      secao('Resumo da semana', 'Texto pronto para colar no chat com o Claude: acertos, erros, reflexos, lacunas e agenda.', resumoSemana()),
      secao('Treino do dia', 'Tamanho do bloco, teto de tempo, faixa das questões novas e fontes.', treino(c)),
      secao('Revisões', 'Em quantos dias cada erro volta para o treino.', revisoes(c)),
      secao('Prova', 'Data da 1ª fase da OBMEP 2027, para a contagem regressiva.', prova(c)),
      secao('Simulado', 'Intervalo, dias da semana e as provas guardadas só para simulado.', simulado(c, pv)),
      secao('Aparência', null, aparencia(c)),
      secao('Cópias de segurança', `Cópia automática uma vez por dia (guarda as 30 mais recentes) em ${bk.pasta}.`, backups(bk)),
      secao('Sobre', null, sobre()))));
  if (K.params.foco === 'importar') {
    const el = K.principal.querySelector('[data-secao="importar"] textarea');
    if (el) el.focus();
  }
}

function secao(titulo, desc, conteudo, id) {
  return h('section', { class: 'folha config-sec', 'data-secao': id || '' }, h('div', { class: 'folha-corpo' },
    h('h2', null, titulo), desc ? h('p', { class: 'desc' }, desc) : null, conteudo));
}

function segmentos(opcoes, atual, aoEscolher) {
  const el = h('div', { class: 'segmentos' });
  for (const [valor, nome] of opcoes) {
    const b = h('button', { type: 'button', 'aria-pressed': String(valor === atual) }, nome);
    b.addEventListener('click', async () => {
      const ok = await aoEscolher(valor);
      if (ok !== false) for (const x of el.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    });
    el.append(b);
  }
  return el;
}

function treino(c) {
  const fontes = h('div', { class: 'chips' }, estado.catalogo.fontes.map((f) => {
    const b = h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': String(c.treino.fontes.includes(f.id)) }, `${f.nome} (${f.provas.reduce((s, p) => s + p.questoes, 0)} questões)`);
    b.addEventListener('click', async () => {
      const atual = new Set(estado.config.treino.fontes);
      if (atual.has(f.id) && atual.size === 1) { toast('Deixe pelo menos uma fonte de questões ligada.', 'erro'); return; }
      if (atual.has(f.id)) atual.delete(f.id); else atual.add(f.id);
      if (await salvar({ treino: { fontes: [...atual] } }, 'Fontes atualizadas.')) b.setAttribute('aria-pressed', String(atual.has(f.id)));
    });
    return b;
  }));
  const faixaFixa = segmentos([[1, 'Fácil'], [2, 'Média'], [3, 'Difícil']], c.faixa.atual, (v) => salvar({ faixa: { atual: v } }, `Faixa ${v}.`));
  if (c.faixa.modo === 'auto') for (const b of faixaFixa.querySelectorAll('button')) { b.disabled = true; b.title = 'Na automática o app escolhe a faixa sozinho.'; }
  const tetoAtual = Number.isInteger(c.treino.teto) ? c.treino.teto : null;
  const tetoOpcoes = [[300, '5:00'], [360, '6:00'], [null, '7:30 (padrão)'], [540, '9:00'], [600, '10:00'], [720, '12:00']];
  if (tetoAtual !== null && !tetoOpcoes.some(([v]) => v === tetoAtual)) tetoOpcoes.push([tetoAtual, mmss(tetoAtual)]);
  const sobe = h('input', { class: 'entrada', type: 'number', min: '55', max: '95', style: { width: '80px' } }); sobe.value = c.faixa.sobe || 80;
  const desce = h('input', { class: 'entrada', type: 'number', min: '30', max: '90', style: { width: '80px' } }); desce.value = c.faixa.desce || 70;
  const janela = h('input', { class: 'entrada', type: 'number', min: '10', max: '40', style: { width: '80px' } }); janela.value = c.faixa.janela || 20;
  const salvarLimites = async () => {
    const v = { sobe: Number(sobe.value), desce: Number(desce.value), janela: Number(janela.value) };
    if (![v.sobe, v.desce, v.janela].every(Number.isInteger)) { toast('Use números inteiros.', 'erro'); return; }
    if (v.desce >= v.sobe) { desce.focus(); toast('O limite para descer precisa ser menor que o limite para subir.', 'erro'); return; }
    if (await salvar({ faixa: v }, 'Limites da faixa salvos.')) desenhar();
  };
  const limites = c.faixa.modo === 'auto' ? h('div', { style: { marginTop: '10px' } },
    h('div', { class: 'form-linha' },
      h('label', { class: 'campo' }, 'Sobe com mais de (%)', sobe),
      h('label', { class: 'campo' }, 'Desce com menos de (%)', desce),
      h('label', { class: 'campo' }, 'Nas últimas (novas)', janela),
      h('button', { class: 'btn', type: 'button', onclick: salvarLimites }, 'Salvar limites')),
    h('p', { class: 'ajuda', style: { margin: '6px 0 0' } }, 'Padrão: sobe com mais de 80% e desce com menos de 70% nas últimas 20 novas da faixa. Contam só questões novas do treino normal e do dia mínimo.')) : null;
  return h('div', { class: 'form' },
    h('div', null, h('div', { class: 'rotulo-campo' }, 'Questões por treino'),
      segmentos([[3, '3'], [4, '4'], [5, '5'], [6, '6'], [8, '8'], [10, '10']], c.treino.tamanho, (v) => salvar({ treino: { tamanho: v } }, `Treino de ${v} questões.`))),
    h('div', null, h('div', { class: 'rotulo-campo' }, 'Teto de tempo por questão'),
      segmentos(tetoOpcoes, tetoAtual, (v) => salvar({ treino: { teto: v } }, `Teto: ${v === null ? '7:30 (padrão)' : mmss(v)}.`)),
      h('p', { class: 'ajuda', style: { margin: '6px 0 0' } }, 'Passar do teto conta como "fora do tempo": a questão certa volta para revisão. O padrão 7:30 é o ritmo da prova (20 questões em 2h30).')),
    h('div', null, h('div', { class: 'rotulo-campo' }, 'Faixa das novas'),
      h('div', { class: 'form-linha' },
        segmentos([['auto', 'Automática'], ['fixa', 'Fixa']], c.faixa.modo, async (v) => {
          const ok = await salvar({ faixa: { modo: v } }, v === 'auto' ? 'Faixa automática.' : 'Faixa fixa: escolha a faixa ao lado.');
          if (ok) desenhar();
          return ok;
        }),
        faixaFixa),
      h('p', { class: 'ajuda', style: { margin: '6px 0 0' } }, c.faixa.modo === 'auto'
        ? `Automática (recomendado): agora está na faixa ${c.faixa.atual}. Sobe com mais de ${c.faixa.sobe || 80}% de acerto nas últimas ${c.faixa.janela || 20} novas e desce com menos de ${c.faixa.desce || 70}%.`
        : 'Fixa: as novas saem sempre da faixa escolhida ao lado.'),
      limites),
    h('div', null, h('div', { class: 'rotulo-campo' }, 'Fontes de questões'), fontes,
      h('p', { class: 'ajuda', style: { margin: '6px 0 0' } }, 'Novas fontes (OBM, OBMEP N2) chegam como arquivos novos do catálogo e aparecem aqui.')));
}

function revisoes(c) {
  const a = c.agenda || { etapa1: 7, etapa2: 21 };
  return h('div', { class: 'form' },
    h('div', null, h('div', { class: 'rotulo-campo' }, '1ª revisão: o erro volta em'),
      segmentos([[3, '3 dias'], [5, '5 dias'], [7, '7 dias'], [10, '10 dias'], [14, '14 dias']], a.etapa1, async (v) => {
        const ok = await salvar({ agenda: { etapa1: v } }, `1ª revisão em ${v} dias.`);
        if (ok) desenhar();
        return ok;
      })),
    h('div', null, h('div', { class: 'rotulo-campo' }, '2ª revisão: se a 1ª saiu limpa, volta em'),
      segmentos([[14, '14 dias'], [21, '21 dias'], [30, '30 dias'], [45, '45 dias'], [60, '60 dias']], a.etapa2, async (v) => {
        const ok = await salvar({ agenda: { etapa2: v } }, `2ª revisão em ${v} dias.`);
        if (ok) desenhar();
        return ok;
      })),
    h('p', { class: 'ajuda', style: { margin: 0 } }, `Hoje: ${a.etapa1} → ${a.etapa2} dias (padrão 7 → 21). Revisão limpa na 2ª etapa tira o erro da agenda. Mudar aqui vale para os próximos erros e revisões; as datas já marcadas ficam como estão (dá para mudar uma por uma no Caderno → Editar).`));
}

function prova(c) {
  const min = somarDias(estado.hoje, 1);
  const max = somarDias(estado.hoje, 730);
  const data = h('input', { class: 'entrada', type: 'date', min, max, style: { width: 'auto' } });
  data.value = c.dataProva;
  const btn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    if (!data.value || data.value < min || data.value > max) { data.focus(); toast(`A data da prova vai de ${dataCompleta(min)} até ${dataCompleta(max)}.`, 'erro'); return; }
    if (await salvar({ dataProva: data.value }, `Data da prova: ${dataCompleta(data.value)}.`)) desenhar();
  } }, 'Salvar data');
  return h('div', { class: 'form-linha' }, data, btn,
    h('span', { class: 'ajuda' }, c.dataProvaConfirmada ? 'Data confirmada por você.' : 'Hoje é uma estimativa (início de junho). Troque quando a OBMEP publicar o calendário de 2027.'));
}

const DIAS_SEMANA = [[1, 'Seg'], [2, 'Ter'], [3, 'Qua'], [4, 'Qui'], [5, 'Sex'], [6, 'Sáb'], [0, 'Dom']];

function simulado(c, pv) {
  const dias = new Set((c.simulado.dias && c.simulado.dias.length ? c.simulado.dias : [6, 0]).map(Number));
  const chipsDias = h('div', { class: 'chips' }, DIAS_SEMANA.map(([v, nome]) => {
    const b = h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': String(dias.has(v)) }, nome);
    b.addEventListener('click', async () => {
      const novo = new Set(dias);
      if (novo.has(v)) novo.delete(v); else novo.add(v);
      if (!novo.size) { toast('Deixe pelo menos um dia para o simulado.', 'erro'); return; }
      if (await salvar({ simulado: { dias: [...novo] } }, 'Dias do simulado salvos.')) {
        dias.clear();
        for (const x of novo) dias.add(x);
        b.setAttribute('aria-pressed', String(dias.has(v)));
      }
    });
    return b;
  }));
  return h('div', { class: 'form' },
    h('div', null, h('div', { class: 'rotulo-campo' }, 'Intervalo entre simulados'),
      segmentos([[7, '7 dias'], [10, '10 dias'], [15, '15 dias'], [21, '21 dias'], [30, '30 dias']], c.simulado.intervaloDias, (v) => salvar({ simulado: { intervaloDias: v } }, `Simulado a cada ${v} dias.`)),
      h('p', { class: 'ajuda', style: { margin: '6px 0 0' } }, 'O padrão do plano é 15 dias.')),
    h('div', null, h('div', { class: 'rotulo-campo' }, 'Dias da semana em que pode haver simulado'), chipsDias,
      h('p', { class: 'ajuda', style: { margin: '6px 0 0' } }, 'Padrão: sábado e domingo. Se a data liberada cair em outro dia, o simulado espera o próximo dia marcado.')),
    reservaProvas(pv));
}

// Lista das provas: marcar = guardada só para simulado (nunca aparece no treino).
function reservaProvas(pv) {
  const provas = pv.provas;
  const marcadas = new Set(provas.filter((p) => p.reservada).map((p) => p.id));
  const original = new Set(marcadas);
  const linhas = provas.map((p) => {
    const cx = h('input', { type: 'checkbox', checked: marcadas.has(p.id), disabled: !!p.usada });
    cx.addEventListener('change', () => { if (cx.checked) marcadas.add(p.id); else marcadas.delete(p.id); });
    let estadoTxt;
    if (p.usada) estadoTxt = `simulado em ${dataCurta(p.usada.data)}${p.usada.status === 'entregue' ? ` · ${p.usada.acertos}/${p.usada.total}` : ' (em andamento)'}`;
    else if (p.vistas) estadoTxt = `${plural(p.vistas, 'questão vista', 'questões vistas')}: não é mais inédita`;
    else estadoTxt = 'inédita';
    return h('label', { class: `prova-reserva${p.vistas && !p.usada ? ' queimada' : ''}`, title: p.rotulo }, cx,
      h('span', null, h('span', { class: 'ano' }, p.curto || p.rotulo), h('small', null, estadoTxt)));
  });
  const salvarBtn = h('button', { class: 'btn', type: 'button' }, 'Salvar reserva');
  salvarBtn.addEventListener('click', async () => {
    const liberadas = [...original].filter((id) => !marcadas.has(id));
    const novas = [...marcadas].filter((id) => !original.has(id));
    if (!liberadas.length && !novas.length) { toast('Nada mudou.'); return; }
    const nome = (id) => (provas.find((p) => p.id === id) || {}).ano;
    if (liberadas.length) {
      const ok = await confirmar('Liberar provas para o treino?',
        `As provas de ${liberadas.map(nome).sort().join(', ')} deixam de ser guardadas para simulado e passam a aparecer no treino. Depois que você fizer questões delas, não servem mais como simulado inédito.`,
        { confirmar: `Liberar ${plural(liberadas.length, 'prova', 'provas')}`, perigo: true });
      if (!ok) return;
    }
    const comVistas = novas.filter((id) => (provas.find((p) => p.id === id) || {}).vistas);
    if (comVistas.length) toast(`Atenção: ${comVistas.map(nome).join(', ')} já ${comVistas.length === 1 ? 'tem questão vista' : 'têm questões vistas'}: fica fora do treino, mas não aparece como simulado inédito.`);
    if (await salvar({ simulado: { provas: [...marcadas] } }, 'Reserva atualizada.')) desenhar();
  });
  const usadas = provas.filter((p) => p.usada).length;
  return h('div', null,
    h('div', { class: 'rotulo-campo' }, `Provas guardadas para simulado (${marcadas.size})`),
    h('p', { class: 'ajuda', style: { margin: '0 0 8px' } }, 'Marcada = fica só para simulado e nunca aparece no treino nem como questão nova. Desmarcar libera a prova para o treino. Prova já usada em simulado fica marcada.'),
    h('div', { class: 'lista-provas' }, linhas),
    h('div', { class: 'form-linha', style: { marginTop: '10px' } }, salvarBtn,
      h('span', { class: 'ajuda' }, `${usadas ? `${plural(usadas, 'prova já usada', 'provas já usadas')} em simulado. ` : ''}Riscada = alguma questão já apareceu no treino ou no chat.`)));
}

function aparencia(c) {
  return h('div', null, h('div', { class: 'rotulo-campo' }, 'Tema'),
    segmentos([['auto', 'Automático'], ['claro', 'Claro'], ['escuro', 'Escuro']], c.tema, async (v) => {
      const ok = await salvar({ tema: v }, 'Tema aplicado.');
      if (ok) aplicarTema(v);
      return ok;
    }));
}

const EXEMPLO = `CADERNO-IMPORT v1
{
  "erros": [
    {
      "id": "obm2012-1f-n3-q14",
      "questao": "OBM 2012 · 1ª fase N3 · Q14",
      "materia": "Álgebra",
      "familia": "al-produtos-fatoracao",
      "tipos": ["Conceito"],
      "quebrou": "…",
      "reflexo": "situação → ação",
      "data": "2026-10-01"
    }
  ],
  "feitas": [
    { "id": "…", "questao": "…", "data": "2026-10-01", "resultado": "acerto" }
  ],
  "protocolos": [
    {
      "id": "prot-leitura-texto",
      "titulo": "Leitura de problemas de texto",
      "area": "geral",
      "quando": "questão com muito texto",
      "passos": ["…", "…"],
      "treino": true
    }
  ]
}`;

function importar() {
  const texto = h('textarea', { class: 'entrada mono', rows: '8', placeholder: 'CADERNO-IMPORT v1\n{ … }' });
  const saida = h('div');
  const conferir = h('button', { class: 'btn btn-primaria', type: 'button' }, 'Conferir bloco');
  conferir.addEventListener('click', async () => {
    saida.replaceChildren();
    if (!texto.value.trim()) { toast('Cole o bloco primeiro.', 'erro'); return; }
    try {
      const v = await api.post('/api/importar/validar', { texto: texto.value });
      saida.replaceChildren(previa(v, texto, saida));
    } catch (e) { erroToast(e); }
  });
  const exemplo = h('details', { class: 'ver-tabela' }, h('summary', null, 'ver o formato do bloco'), h('div', { class: 'texto-resumo', style: { marginTop: '8px' } }, EXEMPLO),
    h('p', { class: 'ajuda' }, `Campos obrigatórios em cada erro: id, questao, tipos (Leitura, Modelagem, Conceito, Conta, Rigor, Tempo, Outro), quebrou, data. Opcionais: catalogo (id da questão no app), materia, familia, reflexo, link, refazer (AAAA-MM-DD, padrão: data + ${(estado.config.agenda && estado.config.agenda.etapa1) || 7}), lacuna, tipoOutro (o que é o "Outro"). Cada erro importado também conta como questão feita (errada).`),
    h('p', { class: 'ajuda' }, 'Em cada ideia: id, tema e texto. Opcionais: area, pratica, origem, protocolos (ids ou títulos dos protocolos ligados), acao (criar, atualizar, remover; use alvo para achar a ideia).'),
    h('p', { class: 'ajuda' }, 'Em cada protocolo: id, titulo, quando e passos (lista). Opcionais: area ("geral" ou um assunto; padrão: geral), familia, origem, treino (true para mostrar no treino), acao ("criar", "atualizar" ou "remover"; para mudar um que já existe, use alvo com o título atual).'));
  return h('div', { class: 'form' }, texto, h('div', { class: 'form-linha' }, conferir,
    h('button', { class: 'btn btn-sutil', type: 'button', onclick: async () => { if (await copiarTexto('Gere o bloco CADERNO-IMPORT v1 com os erros, as questões feitas e os protocolos novos de hoje, para eu colar no app.')) toast('Pedido copiado. Cole no chat com o Claude.'); } }, icone('copiar'), 'Copiar pedido para o chat')),
  exemplo, saida);
}

function previa(v, texto, saida) {
  if (!v.ok) {
    return h('div', { class: 'faixa-aviso erro', style: { marginTop: '4px' } },
      h('strong', null, 'Nada foi gravado. Corrija e confira de novo:'),
      h('ul', { style: { margin: '6px 0 0', paddingLeft: '18px' } }, v.problemas.map((p) => h('li', null, p))));
  }
  const c = v.contagem;
  const nomeArea = (a) => (a === 'geral' ? 'Geral' : ((estado.assuntos.get(a) || {}).nome || a));
  const classeChip = { erro: 'chip-erro', feita: 'chip-certo', lacuna: 'chip-aviso', protocolo: 'chip-nova', ideia: 'chip-irma' };
  const itens = v.itens.map((x) => h('div', { class: `it${x.duplicado ? ' dup' : ''}` },
    h('span', { class: `chip ${classeChip[x.tipo] || 'chip-aviso'}` }, x.tipo),
    h('div', null, x.tipo === 'lacuna' ? x.tema : x.tipo === 'protocolo' ? x.titulo : x.tipo === 'ideia' ? x.texto : x.rotulo,
      x.catalogoRotulo ? h('div', { class: 'ajuda' }, `ligada ao banco: ${x.catalogoRotulo}`) : null,
      x.tipo === 'erro' ? h('div', { class: 'ajuda' }, `${x.tipos.join(', ')} · revisão ${dataCurta(x.refazer)}`) : null,
      x.tipo === 'ideia' ? h('div', { class: 'ajuda' }, `${({ criar: 'nova', atualizar: 'reescreve', remover: 'remove' })[x.acao || 'criar']} · ${nomeArea(x.area)} › ${x.tema}${x.ligacoes && x.ligacoes.length ? ` · liga a: ${x.ligacoes.map((l) => l.titulo).join(', ')}` : ''}`) : null,
      x.tipo === 'protocolo' ? h('div', { class: 'ajuda' }, `${({ criar: 'novo', atualizar: `reescreve "${x.tituloAntes || x.titulo}"`, remover: 'remove' })[x.acao || 'criar']} · ${nomeArea(x.area)} · ${plural(x.passos.length, 'passo', 'passos')}${x.treino ? ' · no treino' : ''}`) : null),
    h('span', { class: 'ajuda' }, x.duplicado ? 'já existe' : (x.data ? dataCurta(x.data) : 'novo'))));
  const novos = c.erros + c.feitas + c.lacunas + (c.protocolos || 0) + (c.ideias || 0);
  const btn = h('button', { class: 'btn btn-primaria', type: 'button', disabled: !novos }, novos ? `Importar ${plural(novos, 'item', 'itens')}` : 'Nada novo para importar');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      const r = await api.post('/api/importar/confirmar', { texto: texto.value });
      const msg = `Importado: ${plural(r.importados, 'item', 'itens')}${r.duplicados ? ` (${r.duplicados} já existiam)` : ''}.`;
      toast(msg);
      texto.value = '';
      saida.replaceChildren(h('div', { class: 'faixa-aviso info', style: { margin: 0 } }, `${msg} Já está tudo no app: erros no Caderno e na agenda, protocolos em Protocolos, ideias em Ideias.`));
    } catch (e) { erroToast(e); btn.disabled = false; }
  });
  return h('div', { class: 'form', style: { marginTop: '4px' } },
    h('div', { class: 'faixa-aviso info', style: { margin: 0 } }, `Bloco válido: ${plural(c.erros, 'erro novo', 'erros novos')}, ${plural(c.feitas, 'questão feita', 'questões feitas')}, ${plural(c.lacunas, 'lacuna', 'lacunas')}, ${plural(c.protocolos || 0, 'protocolo', 'protocolos')}, ${plural(c.ideias || 0, 'ideia', 'ideias')}${c.duplicados ? `; ${c.duplicados} já estavam no app e serão ignorados` : ''}.`),
    v.avisos && v.avisos.length ? h('div', { class: 'faixa-aviso aviso', style: { margin: 0 } }, v.avisos.join(' ')) : null,
    h('div', { class: 'previa-import' }, itens),
    h('div', null, btn));
}

function resumoSemana() {
  let dias = 7;
  const caixa = h('div', { class: 'texto-resumo escondido' });
  const copiar = h('button', { class: 'btn escondido', type: 'button' }, icone('copiar'), 'Copiar');
  copiar.addEventListener('click', async () => { if (await copiarTexto(caixa.textContent)) toast('Resumo copiado. Cole no chat com o Claude.'); });
  const gerar = h('button', { class: 'btn btn-primaria', type: 'button' }, 'Gerar resumo');
  gerar.addEventListener('click', async () => {
    try {
      const r = await api.get(`/api/resumo?dias=${dias}`);
      caixa.textContent = r.texto;
      caixa.classList.remove('escondido');
      copiar.classList.remove('escondido');
    } catch (e) { erroToast(e); }
  });
  return h('div', { class: 'form' },
    h('div', { class: 'form-linha' }, segmentos([[7, '7 dias'], [14, '14 dias'], [30, '30 dias']], 7, (v) => { dias = v; return true; }), gerar, copiar),
    caixa);
}

function backups(bk) {
  const lista = bk.backups.slice(0, 12).map((b) => h('tr', null,
    h('td', null, b.nome),
    h('td', { class: 'num' }, b.erros === null ? '—' : String(b.erros)),
    h('td', { class: 'num' }, b.tentativas === null ? '—' : String(b.tentativas)),
    h('td', null, h('button', { class: 'link', type: 'button', onclick: () => restaurar(b.nome) }, 'restaurar'))));
  return h('div', { class: 'form' },
    h('div', { class: 'form-linha' },
      h('a', { class: 'btn', href: '/api/exportar', download: '' }, icone('baixar'), 'Exportar tudo (.json)'),
      h('span', { class: 'ajuda' }, 'Guarde o arquivo exportado num pen drive ou na nuvem de vez em quando.')),
    bk.backups.length
      ? h('table', { class: 'tabela' },
        h('thead', null, h('tr', null, h('th', null, 'Cópia'), h('th', { style: { textAlign: 'right' } }, 'Erros'), h('th', { style: { textAlign: 'right' } }, 'Questões feitas'), h('th', null, ''))),
        h('tbody', null, lista))
      : h('p', { class: 'ajuda' }, 'Nenhuma cópia ainda.'));
}

async function restaurar(nome) {
  const ok = await confirmarDigitando(`Restaurar a cópia ${nome}?`, 'Os dados atuais (caderno, treinos, simulados) são trocados pelos dessa cópia. Tudo o que você fez depois dela some da tela. Antes disso o app guarda o estado atual numa cópia extra ("antes-de-restaurar"), então dá para voltar.', 'RESTAURAR', 'Restaurar a cópia');
  if (!ok) return;
  try {
    await api.post('/api/backups/restaurar', { nome });
    toast('Cópia restaurada.');
    setTimeout(() => location.reload(), 600);
  } catch (e) { erroToast(e); }
}

function sobre() {
  const cat = estado.catalogo;
  const provas = cat.fontes.reduce((s, f) => s + f.provas.length, 0);
  return h('div', { class: 'form' },
    h('p', { style: { margin: 0 } }, `Estudo OBMEP ${estado.versao} · ${cat.totalQuestoes} questões oficiais em ${provas} provas.`),
    h('p', { class: 'ajuda', style: { margin: 0 } }, `Pasta do app: ${estado.pasta}. Os dados ficam em "dados", as cópias em "backups" e os PDFs oficiais em "provas".`),
    h('p', { class: 'ajuda', style: { margin: 0 } }, 'Provas e soluções: OBMEP (obmep.org.br). O app só mostra os arquivos oficiais, sem alterar enunciados.'),
    h('div', null, h('button', { class: 'btn btn-sutil', type: 'button', onclick: fecharApp }, 'Fechar o app (desligar o servidor)')));
}

async function fecharApp() {
  const ok = await confirmar('Fechar o app?', 'O servidor local desliga e esta janela para de funcionar. Tudo já está salvo. Para voltar, use o atalho Estudo OBMEP na área de trabalho.', { confirmar: 'Fechar' });
  if (!ok) return;
  try { await fetch('/api/sair', { method: 'POST', headers: { 'X-App': 'estudo' } }); } catch (e) { /* já fechou */ }
  document.body.replaceChildren(h('div', { style: { display: 'grid', placeItems: 'center', minHeight: '100vh', color: 'var(--grafite-2)', fontSize: '16px' } }, 'App fechado. Pode fechar esta janela.'));
  try { window.close(); } catch (e) { /* o navegador pode não deixar */ }
}
