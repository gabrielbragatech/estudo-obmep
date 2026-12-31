// Tela Hoje: o próximo passo em destaque, as formas de treinar e o que está pendente.
import { api } from '../api.js';
import { estado, agora } from '../estado.js';
import { h, icone, dataLonga, dataCurta, diaSemanaCurto, plural, toast, erroToast, modal, confirmar, bolhaTipo, quando, mmss, botaoAjuda, bloqueio } from '../ui.js';
import { ir } from '../app.js';

export async function mostrar(principal) {
  const d = await api.get('/api/hoje');
  principal.replaceChildren(
    h('div', { class: 'principal-estreita' },
      h('div', { class: 'topo' },
        h('div', null, h('h1', null, 'Hoje'), h('div', { class: 'sub' }, primeiraMaiuscula(dataLonga(d.data)))),
        botaoAjuda('Como usar a tela Hoje', [
          'O quadro "Agora" no topo diz exatamente o que fazer. Siga ele de cima para baixo e não tem erro.',
          `Treino do dia: ${d.tamanho} questões. Primeiro as revisões que venceram, depois uma irmã para cada revisão e o resto de questões novas.`,
          'Dia mínimo (2 fáceis) é para dias corridos: conta como dia estudado.',
          'Treino livre: você escolhe o assunto e a faixa; não tem cronômetro. Lógica: 3 questões de lógica do banco, para aquecer o raciocínio.',
          'Errou uma questão? Escreva onde quebrou. Se não der na hora, use "Registrar depois": o erro fica pendente no Caderno.',
          `Simulado: a cada ${d.simulado.intervalo} dias, só em ${d.simulado.diasNomes} (muda em Configurações). Fora disso o botão fica travado.`,
          'Na barra lateral: Protocolos guarda o como (passo a passo) e Ideias guarda o porquê (princípios).'
        ])),
      avisosGerais(),
      cartaoAgora(d),
      h('div', { class: 'grade-hoje' },
        h('div', { class: 'coluna' }, cartaoOpcoes(d), cartaoPendencias(d)),
        h('div', { class: 'coluna' }, cartaoRevisoes(d), cartaoSimulado(d), cartaoBanco(d)))));
  const teclas = (ev) => {
    if (ev.key !== 'Enter' || document.querySelector('.modal-fundo')) return;
    const alvo = ev.target;
    if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'BUTTON' || alvo.tagName === 'A')) return;
    const b = principal.querySelector('[data-principal]');
    if (b && !b.disabled) { ev.preventDefault(); b.click(); }
  };
  document.addEventListener('keydown', teclas);
  const relogio = setInterval(() => {
    const el = principal.querySelector('[data-restante]');
    if (el) el.textContent = mmss(Math.max(0, (Number(el.dataset.restante) - agora()) / 1000));
  }, 1000);
  return () => { document.removeEventListener('keydown', teclas); clearInterval(relogio); };
}

function primeiraMaiuscula(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

function avisosGerais() {
  if (!estado.avisos || !estado.avisos.length) return null;
  return h('div', null, estado.avisos.map((a) => h('div', { class: 'faixa-aviso aviso' }, a)));
}

function composicao(c) {
  const bolhas = [];
  for (let i = 0; i < c.revisoes; i++) bolhas.push(bolhaTipo('revisao'));
  for (let i = 0; i < c.irmas; i++) bolhas.push(bolhaTipo('irma'));
  for (let i = 0; i < c.novas; i++) bolhas.push(bolhaTipo('nova'));
  const leg = [];
  if (c.revisoes) leg.push(h('span', null, bolhaTipo('revisao'), plural(c.revisoes, 'revisão', 'revisões')));
  if (c.irmas) leg.push(h('span', null, bolhaTipo('irma'), plural(c.irmas, 'irmã', 'irmãs')));
  if (c.novas) leg.push(h('span', null, bolhaTipo('nova'), plural(c.novas, 'nova', 'novas')));
  return h('div', { class: 'composicao treino-dia' }, h('div', { class: 'fileira', 'aria-hidden': 'true' }, bolhas), h('div', { class: 'fileira-legenda', style: { marginTop: '10px' } }, leg));
}

function textoComposicao(c) {
  const partes = [];
  if (c.revisoes) partes.push(plural(c.revisoes, 'revisão', 'revisões'));
  if (c.irmas) partes.push(plural(c.irmas, 'irmã', 'irmãs'));
  if (c.novas) partes.push(plural(c.novas, 'nova', 'novas'));
  return partes.join(', ').replace(/, ([^,]*)$/, ' e $1');
}

async function criar(pedido) {
  try {
    await api.post('/api/treino/criar', pedido);
    ir('treino');
  } catch (e) {
    erroToast(e);
    if (e.codigo === 'registro-pendente' || e.codigo === 'simulado-ativo') ir('hoje');
  }
}

async function comecar(pedido, d) {
  const s = d.sessao;
  const velhaSemNadaAberto = s && s.data !== d.data && !s.abertaAgora;
  if (s && !s.concluida && s.respondidas < s.total && !velhaSemNadaAberto) {
    const ok = await confirmar('Descartar o treino em andamento?',
      `Você tem um treino em andamento (${d.sessao.respondidas} de ${d.sessao.total} respondidas). Se começar outro, as questões que faltam voltam para o banco; uma questão já aberta conta como vista. Para continuar o que já começou, clique em Cancelar e use "Continuar treino".`,
      { confirmar: 'Descartar e começar outro' });
    if (!ok) return;
  }
  criar(comFontes(pedido));
}

// ---------- o quadro "Agora": um único próximo passo ----------
function cartaoAgora(d) {
  const s = d.sessao;
  const sim = d.simulado;
  const b = d.bloqueio;
  let cls = 'c-nova';
  let rot = 'Agora';
  let titulo = '';
  let desc = null;
  const acoes = [];
  const extras = [];

  const treinoAberto = s && !s.concluida;
  const td = d.treinoDoDia || { feito: false, feitas: 0, certas: 0 };
  const feitoHoje = td.feito;
  const p = d.previa;

  if (sim.emAndamento) {
    cls = 'c-simulado';
    rot = 'Simulado em andamento';
    titulo = 'Volte para a prova: o relógio não para';
    desc = h('span', null, 'Faltam ', h('strong', { class: 'mono', 'data-restante': String(sim.emAndamentoFim) }, mmss((sim.emAndamentoFim - agora()) / 1000)), '. Enquanto o simulado está aberto, o treino fica travado.');
    acoes.push(h('button', { class: 'btn btn-simulado btn-grande', type: 'button', 'data-principal': '1', onclick: () => ir('simulado') }, 'Voltar para a prova'));
  } else if (treinoAberto && s.data !== d.data && !feitoHoje && p && p.total) {
    cls = 'c-nova';
    rot = 'Passo de hoje';
    titulo = 'Faça o treino do dia';
    desc = h('div', null,
      h('div', null, `${plural(p.total, 'questão', 'questões')}: ${textoComposicao(p)}. Tenha papel e lápis; o cronômetro liga quando você clicar em Começar.`),
      composicao(p),
      h('div', { class: 'aviso-forte aviso', style: { marginTop: '12px' } },
        `O treino de ${dataCurta(s.data)} ficou pela metade (${s.respondidas} de ${s.total} respondidas). Ao começar o de hoje, as questões que faltaram voltam para o banco${s.abertaAgora ? ' e a questão que ficou aberta conta como vista' : ''}.`));
    acoes.push(h('button', { class: 'btn btn-primaria btn-grande', type: 'button', 'data-principal': '1', onclick: () => comecar({ modo: 'normal' }, d) }, 'Começar treino', h('span', { class: 'atalho' }, 'Enter')));
    acoes.push(h('button', { class: 'btn', type: 'button', onclick: () => ir('treino') }, `Terminar o de ${dataCurta(s.data)}`));
  } else if (treinoAberto) {
    cls = 'c-nova';
    rot = s.data === d.data ? 'Treino em andamento' : 'Treino de outro dia ainda aberto';
    titulo = s.pausada ? 'Continue o treino: a questão está pausada' : 'Continue o treino de onde parou';
    const partesDesc = [`${s.respondidas} de ${s.total} respondidas.`];
    if (s.pausada) partesDesc.push('A questão aberta está pausada: o cronômetro volta quando você clicar em Retomar.');
    if (s.pendenteRegistro) partesDesc.push('Falta registrar o erro da última questão (ou clicar em "Registrar depois").');
    partesDesc.push('Pegue papel e lápis.');
    desc = partesDesc.join(' ');
    acoes.push(h('button', { class: 'btn btn-primaria btn-grande', type: 'button', 'data-principal': '1', onclick: () => ir('treino') }, 'Continuar treino', h('span', { class: 'atalho' }, 'Enter')));
  } else if (!feitoHoje && p && p.total) {
    cls = 'c-nova';
    rot = 'Passo de hoje';
    titulo = 'Faça o treino do dia';
    desc = h('div', null,
      h('div', null, `${plural(p.total, 'questão', 'questões')}: ${textoComposicao(p)}. Tenha papel e lápis; o cronômetro liga quando você clicar em Começar.`),
      composicao(p));
    acoes.push(h('button', { class: 'btn btn-primaria btn-grande', type: 'button', 'data-principal': '1', onclick: () => comecar({ modo: 'normal' }, d) }, 'Começar treino', h('span', { class: 'atalho' }, 'Enter')));
    if (sim.podeComecar && sim.sugestao) {
      extras.push(h('div', { class: 'aviso-forte info', style: { marginTop: '12px', display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' } },
        h('span', { style: { flex: 1 } }, sim.primeiro ? 'Hoje é dia de simulado: o primeiro está liberado. Faça com 2h30 livres.' : `Hoje é dia de simulado${sim.atrasado ? ` (atrasado ${plural(sim.atrasado, 'dia', 'dias')})` : ''}. Faça com 2h30 livres.`),
        h('button', { class: 'btn btn-simulado', type: 'button', onclick: () => ir('simulado') }, 'Ver o simulado')));
    }
  } else if (!feitoHoje) {
    cls = 'c-erro';
    rot = 'Banco vazio';
    titulo = 'Não há questões para o treino normal';
    desc = 'As questões novas das fontes selecionadas acabaram. Em Configurações você pode ligar outras fontes ou reservar menos provas para o simulado.';
    acoes.push(h('button', { class: 'btn btn-primaria btn-grande', type: 'button', 'data-principal': '1', onclick: () => ir('config') }, 'Abrir Configurações'));
  } else {
    cls = 'c-certo';
    rot = 'Feito';
    titulo = `Treino de hoje feito: ${td.certas} de ${td.feitas} certas`;
    if (sim.podeComecar && sim.sugestao) {
      desc = 'Hoje é dia de simulado. Se tiver 2h30 livres, faça agora. Se não, descanse: amanhã tem mais.';
      acoes.push(h('button', { class: 'btn btn-simulado btn-grande', type: 'button', 'data-principal': '1', onclick: () => ir('simulado') }, 'Ir para o simulado'));
    } else {
      desc = 'Missão do dia cumprida. Se quiser mais, use as opções abaixo; se não, descanse.';
    }
  }
  return h('section', { class: `agora ${cls}` },
    h('div', null, h('div', { class: 'rot' }, rot), h('div', { class: 'titulo' }, titulo), desc ? h('div', { class: 'desc' }, desc) : null, extras),
    h('div', { class: 'acoes-agora' }, acoes));
}

// ---------- outras formas de treinar ----------
function cartaoOpcoes(d) {
  const b = d.bloqueio;
  const p = d.previa;
  const travado = !!b;
  const linha = (titulo, texto, botao) => h('div', { class: 'pendencia' },
    h('div', { class: 'txt' }, h('strong', null, titulo), h('small', null, texto)), botao);
  const itens = [];
  itens.push(linha('Dia mínimo · 2 fáceis', 'Para dias corridos. Conta como dia estudado.',
    h('button', { class: 'btn btn-pequeno', type: 'button', disabled: travado, onclick: () => comecar({ modo: 'minimo' }, d) }, 'Começar')));
  itens.push(linha('Treino livre', 'Você escolhe assunto e faixa. Sem cronômetro; fora da estatística de tempo.',
    h('button', { class: 'btn btn-pequeno', type: 'button', disabled: travado, onclick: () => abrirLivre(d) }, 'Escolher')));
  const nLogica = (d.banco.porAssunto && d.banco.porAssunto.logica) || 0;
  itens.push(linha('Lógica · aquecimento', nLogica
    ? `${Math.min(3, nLogica)} questões de lógica do banco (verdade e mentira, organização, jogos). Sem cronômetro. Restam ${nLogica}.`
    : 'As questões de lógica do banco acabaram (as das provas reservadas ficam para o simulado).',
  h('button', { class: 'btn btn-pequeno', type: 'button', disabled: travado || !nLogica, onclick: () => comecar({ modo: 'livre', filtros: { assuntos: ['logica'], faixas: [1, 2, 3], quantidade: Math.min(3, nLogica) } }, d) }, 'Começar')));
  if (p && p.vencidas > 0) {
    itens.push(linha(`Só revisões (${p.vencidas} na fila)`,
      'Opcional: faz só revisões da fila, sem questões novas. Sem isso a fila anda sozinha, no máximo metade de cada treino.',
      h('button', { class: 'btn btn-pequeno', type: 'button', disabled: travado, onclick: () => comecar({ modo: 'revisoes' }, d) }, 'Começar')));
  }
  const s = d.sessao;
  if (s && !s.concluida && !travado && s.data === d.data) {
    itens.push(h('p', { class: 'ajuda', style: { margin: '10px 0 0' } }, 'Começar qualquer opção acima descarta o treino em andamento (o app pergunta antes).'));
  }
  return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo' },
    h('h3', { class: 'folha-titulo t-nova' }, 'Outras formas de treinar'),
    travado ? bloqueio(b.msg) : null,
    chipsFontes(d),
    h('div', { style: { marginTop: travado ? '12px' : 0 } }, itens)));
}

// Filtro de fontes da sessão (aparece quando houver mais de uma fonte no catálogo).
let fontesSessao = null;
function chipsFontes(d) {
  const fontes = estado.catalogo.fontes;
  if (fontes.length < 2) return null;
  if (!fontesSessao) fontesSessao = new Set(d.fontes);
  return h('div', { style: { marginBottom: '14px' } },
    h('div', { class: 'rotulo-campo' }, 'Fontes de hoje'),
    h('div', { class: 'chips' }, fontes.map((f) => {
      const b = h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': String(fontesSessao.has(f.id)) }, f.curto || f.nome);
      b.addEventListener('click', () => {
        if (fontesSessao.has(f.id) && fontesSessao.size > 1) fontesSessao.delete(f.id); else fontesSessao.add(f.id);
        b.setAttribute('aria-pressed', String(fontesSessao.has(f.id)));
      });
      return b;
    })));
}

function comFontes(pedido) {
  return fontesSessao ? Object.assign({ fontes: [...fontesSessao] }, pedido) : pedido;
}

function abrirLivre(d) {
  const sel = { assuntos: new Set(), faixas: new Set([1, 2, 3]), quantidade: 3 };
  const chipsAssunto = h('div', { class: 'chips' }, estado.catalogo.assuntos.map((a) => {
    const b = h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': 'false' }, a.nome);
    b.addEventListener('click', () => {
      if (sel.assuntos.has(a.id)) sel.assuntos.delete(a.id); else sel.assuntos.add(a.id);
      b.setAttribute('aria-pressed', String(sel.assuntos.has(a.id)));
    });
    return b;
  }));
  const nomesFaixa = { 1: 'Fácil (1–7)', 2: 'Média (8–14)', 3: 'Difícil (15–20)' };
  const chipsFaixa = h('div', { class: 'chips' }, [1, 2, 3].map((f) => {
    const b = h('button', { class: 'chip chip-borda', type: 'button', 'aria-pressed': 'true' }, nomesFaixa[f]);
    b.addEventListener('click', () => {
      if (sel.faixas.has(f) && sel.faixas.size > 1) sel.faixas.delete(f); else sel.faixas.add(f);
      b.setAttribute('aria-pressed', String(sel.faixas.has(f)));
    });
    return b;
  }));
  const qtd = h('div', { class: 'segmentos' }, [2, 3, 5, 8].map((n) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(n === 3) }, String(n));
    b.addEventListener('click', () => {
      sel.quantidade = n;
      for (const x of qtd.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    });
    return b;
  }));
  modal({
    titulo: 'Treino livre',
    corpo: h('div', { class: 'form' },
      h('p', { class: 'ajuda', style: { margin: 0 } }, 'Sem cronômetro e fora da estatística de tempo. Só questões novas; o que você fizer aqui não volta como nova.'),
      h('div', null, h('div', { class: 'rotulo-campo' }, 'Assuntos', h('span', { class: 'ajuda', style: { fontWeight: 400 } }, 'nenhum marcado = todos')), chipsAssunto),
      h('div', null, h('div', { class: 'rotulo-campo' }, 'Faixa'), chipsFaixa),
      h('div', null, h('div', { class: 'rotulo-campo' }, 'Quantidade'), qtd)),
    acoes: [
      { texto: 'Cancelar', classe: 'btn-sutil' },
      { texto: 'Começar', classe: 'btn-primaria', onClick: () => { comecar({ modo: 'livre', filtros: { assuntos: [...sel.assuntos], faixas: [...sel.faixas], quantidade: sel.quantidade } }, d); } }
    ]
  });
}

function cartaoPendencias(d) {
  const itens = [];
  for (const l of d.lacunasRelembrar) {
    itens.push(h('div', { class: 'pendencia' },
      h('span', { class: 'chip chip-aviso' }, 'Lacuna'),
      h('div', { class: 'txt' }, l.tema, h('small', null, 'Fechada há 21 dias — tente lembrar o resumo.')),
      h('button', { class: 'btn btn-pequeno', type: 'button', onclick: () => relembrar(l) }, 'Relembrar')));
  }
  if (d.aAnalisar) {
    itens.push(h('div', { class: 'pendencia' },
      h('span', { class: 'chip chip-simulado' }, 'Simulado'),
      h('div', { class: 'txt' }, `${plural(d.aAnalisar, 'erro do simulado', 'erros do simulado')} a analisar`, h('small', null, 'Leia a solução e registre onde quebrou; aí entram na agenda.')),
      h('button', { class: 'btn btn-pequeno', type: 'button', onclick: () => ir('caderno', { filtro: 'analisar' }) }, 'Analisar')));
  }
  if (d.incompletos) {
    itens.push(h('div', { class: 'pendencia' },
      h('span', { class: 'chip chip-erro' }, 'Caderno'),
      h('div', { class: 'txt' }, `${plural(d.incompletos, 'registro sem', 'registros sem')} "onde quebrou"`, h('small', null, 'Complete para o erro servir de lição.')),
      h('button', { class: 'btn btn-pequeno', type: 'button', onclick: () => ir('caderno', { filtro: 'incompletos' }) }, 'Completar')));
  }
  if (d.lacunasAbertas) {
    itens.push(h('div', { class: 'pendencia' },
      h('span', { class: 'chip' }, 'Teoria'),
      h('div', { class: 'txt' }, `${plural(d.lacunasAbertas, 'lacuna de teoria aberta', 'lacunas de teoria abertas')}`, h('small', null, 'Estude o tema e feche com um resumo de 3 linhas.')),
      h('button', { class: 'btn btn-pequeno', type: 'button', onclick: () => ir('caderno', { aba: 'lacunas' }) }, 'Ver')));
  }
  if (!itens.length) return null;
  return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo' }, h('h3', { class: 'folha-titulo t-erro' }, 'Pendências'), itens));
}

function relembrar(l) {
  const resumo = h('div', { class: 'reflexo-mao', style: { display: 'none' } }, l.resumo);
  const mostrarBtn = h('button', { class: 'btn', type: 'button' }, 'Mostrar meu resumo');
  mostrarBtn.addEventListener('click', () => { resumo.style.display = 'block'; mostrarBtn.remove(); });
  const enviar = async (lembrou) => {
    try {
      await api.post(`/api/lacunas/${l.id}/relembrar`, { lembrou });
      toast(lembrou ? 'Lacuna consolidada.' : 'Voltou para "estudando". Reescreva o resumo quando fechar de novo.');
      ir('hoje');
    } catch (e) { erroToast(e); }
  };
  modal({
    titulo: `Relembrar: ${l.tema}`,
    corpo: h('div', { class: 'form' }, h('p', { class: 'ajuda', style: { margin: 0 } }, 'Explique o tema em voz alta ou no papel antes de abrir o resumo.'), mostrarBtn, resumo),
    acoes: [
      { texto: 'Esqueci', classe: 'btn-perigo', onClick: () => enviar(false) },
      { texto: 'Lembrei', classe: 'btn-primaria', onClick: () => enviar(true) }
    ]
  });
}

function textoRevisoes(d) {
  const n = d.revisoesVencidas;
  if (!n) return 'Nenhuma revisão na fila hoje.';
  const forte = h('strong', { style: { color: 'var(--revisao)' } }, `${n} na fila`);
  const p = d.previa;
  if (!p || !p.atrasadas) return h('span', null, forte, ' — entram sozinhas no próximo treino.');
  return h('span', null, forte, ` — ${p.revisoes} entra${p.revisoes === 1 ? '' : 'm'} no próximo treino e o resto nos seguintes, no máximo metade de cada bloco. O treino do dia nunca fica maior por causa da fila.`);
}

function cartaoRevisoes(d) {
  const dias = d.proximos.map((x) => h('div', { class: `agenda-dia${x.n ? ' tem' : ''}`, title: `${dataCurta(x.data)}: ${plural(x.n, 'revisão', 'revisões')}` },
    h('div', { class: 'd' }, diaSemanaCurto(x.data)),
    h('div', { class: 'n' }, x.n ? String(x.n) : '·')));
  return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo' },
    h('h3', { class: 'folha-titulo t-revisao' }, 'Revisões'),
    h('p', { style: { margin: '0 0 12px' } }, textoRevisoes(d)),
    h('div', { class: 'agenda-semana' }, dias),
    h('p', { class: 'ajuda', style: { margin: '10px 0 0' } }, 'Próximos 7 dias. Você não precisa marcar nada: as revisões aparecem no treino no dia certo.')));
}

function cartaoSimulado(d) {
  const s = d.simulado;
  const ultimoTxt = s.ultimo ? `Último: ${s.ultimo.acertos}/${s.ultimo.total} em ${dataCurta(s.ultimo.data)}.` : 'Ainda não fez nenhum: o primeiro serve de ponto de partida.';
  const regra = `De ${s.intervalo} em ${s.intervalo} dias, só em ${s.diasNomes}.`;
  let linha;
  let botao = null;
  if (s.emAndamento) {
    linha = h('p', { style: { margin: 0 } }, h('strong', { style: { color: 'var(--simulado)' } }, 'Em andamento.'), ' O relógio não para.');
    botao = h('button', { class: 'btn btn-simulado', type: 'button', onclick: () => ir('simulado') }, 'Voltar para a prova');
  } else if (!s.sugestao) {
    linha = h('p', { style: { margin: 0 } }, 'Não há mais provas reservadas para simulado. Reserve outras em Configurações.');
  } else if (s.podeComecar) {
    linha = h('p', { style: { margin: 0 } }, h('strong', { style: { color: 'var(--simulado)' } }, 'Liberado hoje.'), ` ${ultimoTxt}`);
    botao = h('button', { class: 'btn btn-simulado', type: 'button', onclick: () => ir('simulado') }, 'Ir para o simulado');
  } else {
    const dia = s.proximoDiaProva;
    linha = h('div', null,
      h('div', { class: 'status-grande' }, `Próximo: ${diaSemanaCurto(dia)} ${dataCurta(dia)}`),
      h('p', { style: { margin: '4px 0 0', color: 'var(--grafite-2)' } }, `${s.vencido ? 'Já liberado; espera o próximo dia de prova.' : `Faltam ${plural(s.diasParaProximo, 'dia', 'dias')}.`} ${ultimoTxt}`));
  }
  return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo', style: { display: 'grid', gap: '12px' } },
    h('h3', { class: 'folha-titulo t-simulado', style: { margin: 0 } }, 'Simulado'), linha,
    h('p', { class: 'ajuda', style: { margin: 0 } }, regra),
    botao ? h('div', null, botao) : null));
}

function cartaoBanco(d) {
  const f = d.faixa;
  const cf = (estado.config && estado.config.faixa) || {};
  const nomes = { 1: 'fácil', 2: 'média', 3: 'difícil' };
  return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo' },
    h('h3', { class: 'folha-titulo' }, 'Banco de questões'),
    h('p', { style: { margin: '0 0 6px' } }, `${plural(d.banco.novas, 'questão nova disponível', 'questões novas disponíveis')} para treino.`),
    h('p', { class: 'ajuda', style: { margin: 0 } },
      `${d.banco.porFaixa[1]} fáceis · ${d.banco.porFaixa[2]} médias · ${d.banco.porFaixa[3]} difíceis. As novas saem da faixa ${f.atual} (${nomes[f.atual]})${f.modo === 'auto' ? `, que sobe com mais de ${cf.sobe || 80}% de acerto e desce com menos de ${cf.desce || 70}% (nas últimas ${cf.janela || 20} novas).` : ' (fixa).'}`)));
}

export { quando };
