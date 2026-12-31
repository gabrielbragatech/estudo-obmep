// Revisar: o que revisar hoje pela regra 3b (3 vagas: caderno vencido e antigas numa fila só, a mais antiga primeiro — 19/12/2026),
// depois o resto da fila. Só mostra: fazer a revisão é no chat (ou em Mais → Hoje, pelo app).
import { api } from '../api.js';
import { h, plural, dataCurta, diasEntre, diaSemanaCurto, botaoAjuda } from '../ui.js';

const MOSTRAR = 8; // linhas visíveis antes do "ver todas"

function atraso(hoje, data) {
  const n = diasEntre(data, hoje);
  if (n <= 0) return 'vence hoje';
  if (n === 1) return 'venceu ontem';
  return `venceu há ${n} dias`;
}

function linha(x, hoje, destaque) {
  const quando = x.tipo === 'antiga'
    ? `feita pela última vez em ${dataCurta(x.ultima)}`
    : `${atraso(hoje, x.venceu)} (${dataCurta(x.venceu)})`;
  return h('div', { class: `rv-linha${destaque ? ' rv-destaque' : ''}` },
    h('div', { class: 'rv-corpo' },
      h('div', { class: 'rv-rotulo' }, x.rotulo),
      h('div', { class: 'rv-quando' }, quando)),
    h('div', { class: 'chips' },
      x.assunto ? h('span', { class: 'chip chip-livre' }, x.assunto) : null,
      x.tipo === 'antiga' ? h('span', { class: 'chip chip-nova' }, 'antiga')
        : h('span', { class: 'chip chip-revisao' }, x.etapa >= 2 ? '2ª revisão' : '1ª revisão')));
}

// Lista comprida: mostra as primeiras e um botão para abrir o resto.
function lista(itens, hoje) {
  const caixa = h('div', { class: 'rv-lista' });
  const desenhar = (todas) => {
    const vis = todas ? itens : itens.slice(0, MOSTRAR);
    caixa.replaceChildren(...vis.map((x) => linha(x, hoje, false)));
    if (!todas && itens.length > MOSTRAR) {
      caixa.append(h('button', { class: 'btn btn-sutil btn-pequeno rv-vertodas', type: 'button', onclick: () => desenhar(true) },
        `Ver todas (${itens.length})`));
    }
  };
  desenhar(false);
  return caixa;
}

function folha(titulo, cls, ...conteudo) {
  return h('section', { class: 'folha' }, h('div', { class: 'folha-corpo' },
    h('h2', { class: `folha-titulo ${cls || ''}` }, titulo), conteudo));
}

export async function mostrar(principal) {
  const d = await api.get('/api/revisar');
  const feitas = Math.min(d.feitasHoje, d.vagas);

  // As 3 vagas de hoje: as já feitas e as que faltam.
  const vagas = [];
  for (const f of (d.feitas || []).slice(0, d.vagas)) {
    vagas.push(h('div', { class: 'rv-linha rv-feita' },
      h('div', { class: 'rv-corpo' },
        h('div', { class: 'rv-rotulo' }, f.rotulo),
        h('div', { class: 'rv-quando' }, 'revisão feita hoje')),
      h('div', { class: 'chips' },
        f.assunto ? h('span', { class: 'chip chip-livre' }, f.assunto) : null,
        h('span', { class: `chip ${f.certo ? 'chip-certo' : 'chip-erro'}` }, f.certo ? 'feita · certa' : 'feita · errada'))));
  }
  for (const x of d.doDia) vagas.push(linha(x, d.hoje, true));
  const fraseHoje = d.doDia.length
    ? `${plural(d.doDia.length, 'revisão', 'revisões')} para hoje${feitas ? ` (${feitas} já ${feitas === 1 ? 'feita' : 'feitas'})` : ''}. É piso, não dívida.`
    : (feitas ? `As ${d.vagas} revisões de hoje estão feitas.` : 'Nada para revisar hoje.');

  const semana = h('div', { class: 'rv-semana' }, d.proximos.map((p) => h('div', { class: `rv-dia${p.n ? '' : ' vazio'}` },
    h('span', { class: 'rv-dia-nome' }, diaSemanaCurto(p.data)),
    h('span', { class: 'rv-dia-n' }, p.n ? String(p.n) : '·'),
    h('span', { class: 'rv-dia-data' }, dataCurta(p.data)))));

  principal.replaceChildren(h('div', { class: 'principal-estreita rv-tela' },
    h('div', { class: 'topo' },
      h('div', null, h('h1', null, 'Revisar'), h('div', { class: 'sub' }, fraseHoje)),
      botaoAjuda('Como funciona o Revisar', [
        `Por dia são ${d.vagas} revisões da 1ª fase (regra 3b), além das 3 questões inéditas.`,
        `Entram numa fila só as vencidas do caderno da 1ª fase e as revisões antigas (questão feita há ${d.minDiasAntiga} dias ou mais).`,
        'Desde 19/12: a prioridade é a mais antiga, pela última vez que a questão foi feita, sem sorteio. Empate: caderno primeiro.',
        'Caderno da 2ª fase e da OBM fica fora das vagas: vai no horário da 2ª fase ou do extra.',
        'Os intervalos não mudam: errou (ou acertou com dúvida, chute, dica ou demorando) → volta em 7 dias; revisão limpa → 21 dias → resolvido.',
        'Esta tela só mostra a fila. A revisão é feita no chat com o Claude ou em Mais → Hoje, pelo treino do app.'
      ], 'A fila nunca é cobrança: dia parado não acumula dívida.')),
    folha(`Hoje · ${d.vagas} vagas`, 't-revisao',
      vagas.length ? h('div', { class: 'rv-lista' }, vagas) : h('p', { class: 'vazio-leve', style: { margin: 0 } }, 'Nenhuma revisão vencida e nenhuma antiga na fila.')),
    d.outras.length ? folha(`Depois · 1ª fase (${d.outras.length})`, '',
      h('p', { class: 'ajuda rv-nota' }, 'Vencidas do caderno que entram nos próximos dias, nesta ordem.'),
      lista(d.outras, d.hoje)) : null,
    d.fora.length ? folha(`2ª fase e OBM (${d.fora.length})`, 't-irma',
      h('p', { class: 'ajuda rv-nota' }, 'Fora das 3 vagas: vão no horário da 2ª fase ou do extra.'),
      lista(d.fora, d.hoje)) : null,
    folha('Próximos 7 dias', '',
      semana,
      h('p', { class: 'ajuda rv-nota', style: { marginTop: '10px', marginBottom: 0 } },
        `Quantas revisões do caderno vencem em cada dia. Na fila do caderno: ${d.totalNaFila}. Antigas disponíveis: ${d.antigasNaFila}.`))));
  return null;
}
