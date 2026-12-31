'use strict';
// Resumo da semana: texto pronto para colar no chat com o Claude.
const treino = require('./treino');
const evolucao = require('./evolucao');
const agenda = require('./agenda');

function mmss(s) {
  if (s === null || s === undefined) return '—';
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.round(s % 60)).padStart(2, '0')}`;
}

function br(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

function pct(c, n) { return n ? `${Math.round((100 * c) / n)}%` : '—'; }

const NOME_CONF = { certeza: 'certeza', duvida: 'dúvida', chute: 'chute' };
const NOME_ORIGEM = { app: 'app', chat: 'chat', simulado: 'simulado' };
const NOME_TIPO = { nova: 'novas', revisao: 'revisões', irma: 'irmãs', livre: 'treino livre', simulado: 'simulado', chat: 'no chat' };

function gerar(ctx, dias) {
  const n = Math.max(1, Math.min(60, Number(dias) || 7));
  const h = ctx.hoje();
  const desde = ctx.somarDias(h, -(n - 1));
  const cat = ctx.catalogo;
  const ts = ctx.store.get('tentativas').filter((t) => !t.abandonada && t.data >= desde && t.certo !== null && t.certo !== undefined);
  const est = evolucao.calcular(ctx, { desde });
  const linhas = [];
  linhas.push(`RESUMO DO ESTUDO — ${br(desde)} a ${br(h)} (${n} dias)`);
  const diasSet = new Set(ts.map((t) => t.data));
  const porTipo = {};
  for (const t of ts) porTipo[t.tipo] = (porTipo[t.tipo] || 0) + 1;
  const partes = Object.entries(porTipo).map(([k, v]) => `${v} ${NOME_TIPO[k] || k}`);
  linhas.push(`Dias estudados: ${diasSet.size}/${n} · Questões: ${ts.length}${partes.length ? ` (${partes.join(', ')})` : ''} · Acerto: ${pct(ts.filter((t) => t.certo).length, ts.length)}`);
  const origens = est.porOrigem.filter((o) => o.n > 0).map((o) => `${NOME_ORIGEM[o.origem]} ${o.certos}/${o.n}`);
  if (origens.length > 1) linhas.push(`Por origem: ${origens.join(' · ')}`);
  if (est.limpo.n) linhas.push(`Acerto limpo no app (certa, com certeza e no tempo): ${est.limpo.limpas}/${est.limpo.n} (${pct(est.limpo.limpas, est.limpo.n)})`);
  if (est.placar && est.placar.n) linhas.push(`Placar de confiança: ${est.placar.pontos} de ${est.placar.maximo} (${pct(Math.max(0, est.placar.pontos), est.placar.maximo)}) · certeza certa ${est.placar.por.certezaCerta.n} · certeza errada ${est.placar.por.certezaErrada.n} · dúvida certa ${est.placar.por.duvidaCerta.n} · dúvida errada/chute ${est.placar.por.insegura.n} · revisões certas com certeza ${est.placar.por.revisaoCerta.n}`);
  if (est.placar && est.placar.segundaFase && est.placar.segundaFase.n) linhas.push(`2ª fase no placar (regra 21c): ${est.placar.segundaFase.n} ${est.placar.segundaFase.n === 1 ? 'questão' : 'questões'} · ${est.placar.segundaFase.pontos} de ${est.placar.segundaFase.maximo} · completas: ${est.placar.segundaFase.completas}`);
  if (est.tempo.n) linhas.push(`Tempo médio: ${mmss(est.tempo.medio)} (teto ${mmss(est.tempo.teto)}) · Fora do tempo: ${est.tempo.foraDoTempo} de ${est.tempo.n}`);
  const assuntos = est.porAssunto.filter((a) => a.n > 0).map((a) => `${a.curto} ${a.certos}/${a.n}`);
  if (assuntos.length) linhas.push(`Por assunto: ${assuntos.join(' · ')}`);
  const cal = est.calibracao.filter((c) => c.n > 0).map((c) => `${NOME_CONF[c.confianca]} ${c.n} (${pct(c.certos, c.n)} certas)`);
  if (cal.length) linhas.push(`Calibração: ${cal.join(' · ')}${est.errosComCerteza ? ` · erros com certeza: ${est.errosComCerteza}` : ''}`);
  const r = est.retencao;
  if (r.n) linhas.push(`Revisões: ${r.n} (${r.ok} ${r.ok === 1 ? 'limpa' : 'limpas'}, ${r.duvida} com dúvida ou fora do tempo, ${r.erro} ${r.erro === 1 ? 'errada' : 'erradas'})`);
  const resolvidos = ctx.store.get('erros').filter((e) => e.resolvidoEm && e.resolvidoEm >= desde).length;
  if (resolvidos) linhas.push(`Saíram do caderno (resolvidos): ${resolvidos}`);
  const f = ctx.store.get('config').faixa;
  const mud = (f.mudancas || []).filter((m) => m.data >= desde);
  linhas.push(`Faixa atual das novas: ${f.atual} (${f.modo === 'auto' ? 'automática' : 'fixa'})${mud.length ? ` · mudou: ${mud.map((m) => `${m.de}→${m.para} em ${br(m.data)}`).join(', ')}` : ''}`);

  const novos = ctx.store.get('erros').filter((e) => e.data >= desde && e.motivo !== 'duvida' && e.motivo !== 'chute' && e.motivo !== 'tempo' && e.motivo !== 'rigor' && e.motivo !== 'dica' && e.motivo !== 'branco');
  linhas.push('');
  linhas.push(`ERROS NOVOS (${novos.length})`);
  if (!novos.length) linhas.push('- nenhum');
  for (const e of novos) {
    const p = treino.registroPublico(ctx, e);
    const tipos = (e.tipos || []).map((tp) => (tp === 'Outro' && e.tipoOutro ? `Outro: ${e.tipoOutro}` : tp)).join(', ') || 'sem tipo';
    let l = `- ${p.rotuloExibicao}${p.assuntoNome ? ` · ${p.assuntoNome}` : ''}${p.familiaNome ? ` / ${p.familiaNome}` : ''} · ${tipos}`;
    if (e.status === 'analisar') l += ' · (a analisar, do simulado)';
    else if (e.incompleto) l += ' · (registro pendente: falta "onde quebrou")';
    linhas.push(l);
    if (e.quebrou) linhas.push(`  Onde quebrou: ${e.quebrou.replace(/\s+/g, ' ')}`);
    if (e.reflexo) linhas.push(`  Reflexo: ${e.reflexo.replace(/\s+/g, ' ')}`);
  }
  const duv = ctx.store.get('erros').filter((e) => e.data >= desde && (e.motivo === 'duvida' || e.motivo === 'chute' || e.motivo === 'tempo' || e.motivo === 'rigor' || e.motivo === 'dica' || e.motivo === 'branco'));
  if (duv.length) {
    linhas.push('');
    linhas.push(`CERTAS MAS INSEGURAS (${duv.length}) — voltam em ${agenda.intervalos(ctx.store.get('config'))[1]} dias`);
    for (const e of duv) {
      const p = treino.registroPublico(ctx, e);
      const mot = e.motivo === 'tempo' ? 'fora do tempo' : e.motivo === 'duvida' ? 'com dúvida' : e.motivo === 'rigor' ? 'sem rigor na escrita' : e.motivo === 'dica' ? 'com dica' : e.motivo === 'branco' ? 'pulada (em branco)' : 'no chute';
      linhas.push(`- ${p.rotuloExibicao} · ${mot}${p.assuntoNome ? ` · ${p.assuntoNome}` : ''}`);
    }
  }
  const lac = ctx.store.get('lacunas').filter((l) => l.status !== 'fechada');
  linhas.push('');
  linhas.push(`LACUNAS DE TEORIA EM ABERTO (${lac.length})`);
  if (!lac.length) linhas.push('- nenhuma');
  for (const l of lac) linhas.push(`- ${l.tema} (${l.status})`);
  const sims = est.simulados.filter((s) => s.data >= desde);
  if (sims.length) {
    linhas.push('');
    linhas.push('SIMULADOS');
    for (const s of sims) linhas.push(`- OBMEP ${s.ano}: ${s.acertos}/${s.total} em ${mmss(s.segundos)} (${br(s.data)})`);
  }
  const vencidas = treino.revisoesVencidas(ctx).length;
  const prox7 = ctx.store.get('erros').filter((e) => e.status === 'ativo' && e.proxima && e.proxima > h && e.proxima <= ctx.somarDias(h, 7)).length;
  linhas.push('');
  linhas.push(`Agenda: ${vencidas} revisão(ões) na fila · ${prox7} nos próximos 7 dias · caderno ativo: ${est.caderno.ativos}, a analisar: ${est.caderno.analisar}`);
  const prots = require('./protocolos').listar(ctx);
  if (prots.length) {
    linhas.push('');
    linhas.push(`PROTOCOLOS GUARDADOS (${prots.length})`);
    for (const p of prots) {
      const novo = p.criado && p.criado >= desde ? ' · novo' : '';
      linhas.push(`- ${p.areaNome}${p.familiaNome ? ` / ${p.familiaNome}` : ''}: ${p.titulo} (${p.passos.length} ${p.passos.length === 1 ? 'passo' : 'passos'})${novo}`);
    }
  }
  const ids = require('./ideias').listar(ctx);
  if (ids.length) {
    linhas.push('');
    linhas.push(`IDEIAS GUARDADAS (${ids.length})`);
    for (const x of ids.slice(0, 40)) {
      linhas.push(`- ${x.areaNome} / ${x.tema}: ${x.texto.replace(/\s+/g, ' ')}${x.criado && x.criado >= desde ? ' · nova' : ''}`);
    }
    if (ids.length > 40) linhas.push(`- … e mais ${ids.length - 40}`);
  }
  const sin = ctx.store.get('sinalizacoes');
  if (sin.length) {
    linhas.push('');
    linhas.push('GABARITOS SINALIZADOS');
    for (const s of sin) {
      const q = cat.questao(s.questao);
      linhas.push(`- ${q ? cat.rotuloCompleto(q) : s.questao}: ${s.texto}`);
    }
  }
  return { texto: linhas.join('\n'), desde, ate: h };
}

module.exports = { gerar };
