'use strict';
// Importação do bloco "CADERNO-IMPORT v1" gerado no chat com o Claude.
// Valida tudo antes; se houver qualquer problema, explica e não grava nada.
const { novoId, texto, dataValida, somarDias } = require('./util');
const agenda = require('./agenda');
const protocolosLib = require('./protocolos');
const ideiasLib = require('./ideias');
const historico = require('./historico');

const CABECALHO = /CADERNO-IMPORT\s+v(\d+)/i;

function semAcento(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function extrairJSON(textoBruto) {
  const t = String(textoBruto || '');
  const m = CABECALHO.exec(t);
  if (!m) return { erro: 'Não encontrei a linha "CADERNO-IMPORT v1". Cole o bloco inteiro, começando por ela.' };
  if (m[1] !== '1') return { erro: `Este app entende a versão 1 do bloco; o texto colado é da versão ${m[1]}.` };
  let resto = t.slice(m.index + m[0].length).replace(/```[a-z]*/gi, '');
  const i = resto.indexOf('{');
  const j = resto.lastIndexOf('}');
  if (i < 0 || j < i) return { erro: 'Depois de "CADERNO-IMPORT v1" precisa vir um objeto JSON entre { e }.' };
  resto = resto.slice(i, j + 1)
    .replace(/[“”]/g, '"')
    .replace(/ /g, ' ');
  try {
    return { dados: JSON.parse(resto) };
  } catch (e) {
    const pos = /position (\d+)/.exec(e.message);
    const trecho = pos ? resto.slice(Math.max(0, Number(pos[1]) - 30), Number(pos[1]) + 30).replace(/\s+/g, ' ') : '';
    return { erro: `O JSON do bloco está com erro de formatação${trecho ? ` perto de: "${trecho}"` : ''}. Peça ao Claude para gerar o bloco de novo.` };
  }
}

function assuntoPorNome(ctx, v) {
  if (!v) return null;
  const alvo = semAcento(v);
  for (const a of ctx.catalogo.assuntos) {
    if (semAcento(a.id) === alvo || semAcento(a.nome) === alvo || semAcento(a.curto) === alvo) return a.id;
  }
  if (alvo.startsWith('aritm') || alvo.includes('teoria dos numeros')) return 'aritmetica';
  if (alvo.startsWith('alg') || alvo.includes('funcoes')) return 'algebra';
  if (alvo.startsWith('combin') || alvo.includes('contagem')) return 'combinatoria';
  if (alvo.startsWith('probab')) return 'probabilidade';
  if (alvo.startsWith('geom')) return 'geometria';
  if (alvo.startsWith('logic')) return 'logica';
  return null;
}

// Liga ao catálogo pelo campo "catalogo" ou reconhecendo o rótulo/id (ex.: "OBMEP 2011 · 1ª fase N3 · Q11").
function ligarCatalogo(ctx, item) {
  if (item.catalogo) return ctx.catalogo.questao(String(item.catalogo)) ? String(item.catalogo) : undefined;
  const cands = [String(item.questao || ''), String(item.id || '')];
  for (const s of cands) {
    let m = /OBMEP\s*(\d{4}).*?1\s*[ªa°º]?\s*fase.*?N(?:[íi]vel)?\s*3.*?Q(?:uest[ãa]o)?\s*0?(\d{1,2})\b/i.exec(s);
    if (!m) m = /obmep[-_\s]?(\d{4})[-_\s]?1f[-_\s]?n3[-_\s]?q0?(\d{1,2})\b/i.exec(s);
    if (!m) m = /obmep-n3-f1-(\d{4})-q0?(\d{1,2})\b/i.exec(s);
    if (m) {
      const id = `obmep-n3-f1-${m[1]}-q${String(Number(m[2])).padStart(2, '0')}`;
      if (ctx.catalogo.questao(id)) return id;
    }
  }
  return null;
}

function validar(ctx, textoBruto) {
  const ex = extrairJSON(textoBruto);
  if (ex.erro) return { ok: false, problemas: [ex.erro] };
  const d = ex.dados;
  const problemas = [];
  const avisos = [];
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, problemas: ['O bloco precisa ser um objeto com as listas "erros", "feitas", "lacunas", "protocolos" e/ou "ideias".'] };
  const desconhecidas = Object.keys(d).filter((k) => !['erros', 'feitas', 'lacunas', 'protocolos', 'ideias', 'segunda', 'versao', 'gerado', 'observacao'].includes(k));
  if (desconhecidas.length) avisos.push(`Campos ignorados: ${desconhecidas.join(', ')}.`);
  const erros = d.erros === undefined ? [] : d.erros;
  const feitas = d.feitas === undefined ? [] : d.feitas;
  const lacunas = d.lacunas === undefined ? [] : d.lacunas;
  const protocolos = d.protocolos === undefined ? [] : d.protocolos;
  const ideias = d.ideias === undefined ? [] : d.ideias;
  const segunda = d.segunda === undefined ? [] : d.segunda; // 2ª fase no placar (regra 21c, 29/12/2026)
  for (const [nome, v] of [['erros', erros], ['feitas', feitas], ['lacunas', lacunas], ['protocolos', protocolos], ['ideias', ideias], ['segunda', segunda]]) {
    if (!Array.isArray(v)) problemas.push(`"${nome}" precisa ser uma lista.`);
  }
  if (problemas.length) return { ok: false, problemas };
  if (!erros.length && !feitas.length && !lacunas.length && !protocolos.length && !ideias.length && !segunda.length) return { ok: false, problemas: ['O bloco não tem nenhum item.'] };

  const existentes = new Set();
  for (const e of ctx.store.get('erros')) if (e.origemId) existentes.add(e.origemId);
  for (const t of ctx.store.get('tentativas')) if (t.origemId) existentes.add(t.origemId);
  for (const l of ctx.store.get('lacunas')) if (l.origemId) existentes.add(l.origemId);
  for (const p of ctx.store.get('protocolos')) if (p.origemId) existentes.add(p.origemId);
  for (const x of ctx.store.get('ideias')) if (x.origemId) existentes.add(x.origemId);
  for (const x of ctx.store.get('segunda') || []) if (x.origemId) existentes.add(x.origemId);
  const abertosPorQuestao = new Set(ctx.store.get('erros').filter((e) => e.questao && e.status !== 'resolvido').map((e) => e.questao));
  const idsNoBloco = new Set();
  const itens = [];

  // "data" opcional em protocolos e ideias: o dia em que a ideia nasceu (ou foi editada), para o Diário.
  const dataOpcional = (it, onde) => {
    if (it.data === undefined || it.data === null || it.data === '') return null;
    if (!dataValida(it.data)) { problemas.push(`${onde}: "data" precisa estar no formato AAAA-MM-DD.`); return null; }
    if (it.data > ctx.hoje()) { problemas.push(`${onde}: a data ${it.data} está no futuro.`); return null; }
    return it.data;
  };

  // "confianca" (certeza, dúvida ou chute) e "resposta" (a letra marcada, A–E) são opcionais em feitas e erros.
  const CONFIANCAS = { certeza: 'certeza', duvida: 'duvida', chute: 'chute' };
  const confiancaOpcional = (it, onde) => {
    if (it.confianca === undefined || it.confianca === null || it.confianca === '') return null;
    const c = CONFIANCAS[semAcento(it.confianca)];
    if (!c) { problemas.push(`${onde}: "confianca" precisa ser certeza, dúvida ou chute.`); return null; }
    return c;
  };
  const respostaOpcional = (it, onde) => {
    if (it.resposta === undefined || it.resposta === null || it.resposta === '') return null;
    const r = String(it.resposta).trim().toUpperCase();
    if (!['A', 'B', 'C', 'D', 'E'].includes(r)) { problemas.push(`${onde}: "resposta" precisa ser uma letra de A a E.`); return null; }
    return r;
  };

  const checarId = (it, onde) => {
    const id = texto(it.id, 120);
    if (!id) { problemas.push(`${onde}: falta o campo "id".`); return null; }
    if (idsNoBloco.has(id)) { problemas.push(`${onde}: o id "${id}" aparece duas vezes no bloco.`); return null; }
    idsNoBloco.add(id);
    return id;
  };

  erros.forEach((it, i) => {
    const onde = `erros[${i + 1}]`;
    if (!it || typeof it !== 'object') { problemas.push(`${onde}: item inválido.`); return; }
    const id = checarId(it, onde);
    const rotulo = texto(it.questao, 200);
    if (!rotulo) problemas.push(`${onde}: falta "questao" (prova, ano e número).`);
    const tipos = Array.isArray(it.tipos) ? it.tipos : [];
    const tiposOk = agenda.limparTipos(tipos);
    if (!tiposOk.length) problemas.push(`${onde}: "tipos" precisa ter pelo menos um de ${agenda.TIPOS_ERRO.join(', ')}.`);
    const invalidos = tipos.filter((t) => !agenda.TIPOS_ERRO.includes(t));
    if (invalidos.length) problemas.push(`${onde}: tipo(s) desconhecido(s): ${invalidos.join(', ')}.`);
    const quebrou = texto(it.quebrou, 4000);
    if (!quebrou) problemas.push(`${onde}: falta "quebrou" (onde o raciocínio quebrou).`);
    if (!dataValida(it.data)) problemas.push(`${onde}: "data" precisa estar no formato AAAA-MM-DD.`);
    else if (it.data > ctx.hoje()) problemas.push(`${onde}: a data ${it.data} está no futuro.`);
    else if (it.data < ctx.somarDias(ctx.hoje(), -365)) avisos.push(`${onde}: a data ${it.data} tem mais de um ano.`);
    if (it.refazer !== undefined && it.refazer !== null && !dataValida(it.refazer)) problemas.push(`${onde}: "refazer" precisa estar no formato AAAA-MM-DD.`);
    else if (it.refazer && dataValida(it.data) && it.refazer < it.data) problemas.push(`${onde}: "refazer" (${it.refazer}) é antes da data do erro.`);
    if (it.catalogo && !ctx.catalogo.questao(String(it.catalogo))) problemas.push(`${onde}: a questão "${it.catalogo}" não existe no catálogo do app.`);
    if (it.familia && !ctx.catalogo.familia(it.familia)) avisos.push(`${onde}: família "${it.familia}" desconhecida; ficará sem família.`);
    const assunto = assuntoPorNome(ctx, it.materia || it.assunto);
    if ((it.materia || it.assunto) && !assunto) avisos.push(`${onde}: matéria "${it.materia || it.assunto}" não reconhecida.`);
    const cat = ligarCatalogo(ctx, it);
    const confianca = confiancaOpcional(it, onde);
    const resposta = respostaOpcional(it, onde);
    const qCat = cat ? ctx.catalogo.questao(cat) : null;
    if (resposta && qCat && qCat.gabarito && resposta === qCat.gabarito) problemas.push(`${onde}: marcou ${resposta}, que é o gabarito; registre em "feitas" como acerto.`);
    // "motivo" opcional: 'erro' (padrão), 'rigor' (raciocínio certo, escrita incompleta) ou 'branco' (pulada: volta para revisão, sem contar tentativa).
    let motivo = 'erro';
    if (it.motivo !== undefined && it.motivo !== null && it.motivo !== '') {
      const m = semAcento(it.motivo);
      if (m === 'erro' || m === 'rigor' || m === 'branco') motivo = m;
      else problemas.push(`${onde}: "motivo" precisa ser "erro", "rigor" ou "branco".`);
    }
    const dup = (id && existentes.has(id)) || (cat && abertosPorQuestao.has(cat));
    const etapa1 = agenda.intervalos(ctx.store.get('config'))[1];
    itens.push({
      tipo: 'erro', id, rotulo, catalogo: cat || null, data: it.data, refazer: it.refazer || (dataValida(it.data) ? somarDias(it.data, etapa1) : null),
      tipos: tiposOk, tipoOutro: tiposOk.includes('Outro') ? texto(it.tipoOutro || it.outro, 80) : '', quebrou, reflexo: texto(it.reflexo, 2000), link: texto(it.link, 500), assunto,
      familia: it.familia && ctx.catalogo.familia(it.familia) ? it.familia : null, lacuna: texto(it.lacuna, 200), duplicado: !!dup,
      confianca, resposta, motivo, dica: it.dica === true, refeita: it.refeita === true
    });
  });

  feitas.forEach((it, i) => {
    const onde = `feitas[${i + 1}]`;
    if (!it || typeof it !== 'object') { problemas.push(`${onde}: item inválido.`); return; }
    const id = checarId(it, onde);
    const rotulo = texto(it.questao, 200);
    if (!rotulo) problemas.push(`${onde}: falta "questao".`);
    if (!dataValida(it.data)) problemas.push(`${onde}: "data" precisa estar no formato AAAA-MM-DD.`);
    else if (it.data > ctx.hoje()) problemas.push(`${onde}: a data ${it.data} está no futuro.`);
    if (!['acerto', 'erro'].includes(it.resultado)) problemas.push(`${onde}: "resultado" precisa ser "acerto" ou "erro".`);
    if (it.catalogo && !ctx.catalogo.questao(String(it.catalogo))) problemas.push(`${onde}: a questão "${it.catalogo}" não existe no catálogo do app.`);
    const cat = ligarCatalogo(ctx, it);
    const confianca = confiancaOpcional(it, onde);
    const resposta = respostaOpcional(it, onde);
    const qCat = cat ? ctx.catalogo.questao(cat) : null;
    if (resposta && qCat && qCat.gabarito && ['acerto', 'erro'].includes(it.resultado) && (resposta === qCat.gabarito) !== (it.resultado === 'acerto')) {
      problemas.push(`${onde}: marcou ${resposta} e o gabarito é ${qCat.gabarito}, mas "resultado" diz ${it.resultado}.`);
    }
    itens.push({ tipo: 'feita', id, rotulo, catalogo: cat || null, data: it.data, resultado: it.resultado, duplicado: !!(id && existentes.has(id)), confianca, resposta, dica: it.dica === true, demorou: it.demorou === true, refeita: it.refeita === true });
  });

  // 2ª fase no placar (regra 21c, 29/12/2026): uma questão de 2ª fase fechada, com quantos itens tem e quantos ficaram certos.
  segunda.forEach((it, i) => {
    const onde = `segunda[${i + 1}]`;
    if (!it || typeof it !== 'object') { problemas.push(`${onde}: item inválido.`); return; }
    const id = checarId(it, onde);
    const rotulo = texto(it.questao, 200);
    if (!rotulo) problemas.push(`${onde}: falta "questao".`);
    if (!dataValida(it.data)) problemas.push(`${onde}: "data" precisa estar no formato AAAA-MM-DD.`);
    else if (it.data > ctx.hoje()) problemas.push(`${onde}: a data ${it.data} está no futuro.`);
    const nItens = Number(it.itens);
    const nCertos = Number(it.certos);
    if (!Number.isInteger(nItens) || nItens < 1 || nItens > 10) problemas.push(`${onde}: "itens" precisa ser um inteiro de 1 a 10.`);
    else if (!Number.isInteger(nCertos) || nCertos < 0 || nCertos > nItens) problemas.push(`${onde}: "certos" precisa ser um inteiro de 0 até "itens".`);
    itens.push({ tipo: 'segunda', id, rotulo, catalogo: null, data: it.data, itensQ: nItens, certosQ: nCertos, revisao: it.revisao === true, obs: texto(it.obs, 600), duplicado: !!(id && existentes.has(id)) });
  });

  lacunas.forEach((it, i) => {
    const onde = `lacunas[${i + 1}]`;
    if (!it || typeof it !== 'object') { problemas.push(`${onde}: item inválido.`); return; }
    const id = checarId(it, onde);
    const tema = texto(it.tema, 200);
    if (!tema) problemas.push(`${onde}: falta "tema".`);
    if (it.data !== undefined && !dataValida(it.data)) problemas.push(`${onde}: "data" precisa estar no formato AAAA-MM-DD.`);
    itens.push({ tipo: 'lacuna', id, tema, resumo: texto(it.resumo, 600), data: it.data || ctx.hoje(), duplicado: !!(id && existentes.has(id)) });
  });

  // Protocolos: "acao" = "criar" (padrão), "atualizar" ou "remover". Para atualizar/remover, o protocolo
  // é achado por "alvo" (id ou título atual) ou, sem alvo, pelo "id" do bloco ou pelo título.
  const listaProt = ctx.store.get('protocolos');
  const alvosNoBloco = new Set();
  protocolos.forEach((it, i) => {
    const onde = `protocolos[${i + 1}]`;
    if (!it || typeof it !== 'object') { problemas.push(`${onde}: item inválido.`); return; }
    const acao = it.acao === undefined || it.acao === null || it.acao === '' ? 'criar' : String(it.acao).toLowerCase();
    if (!['criar', 'atualizar', 'remover'].includes(acao)) { problemas.push(`${onde}: "acao" precisa ser "criar", "atualizar" ou "remover".`); return; }
    const id = checarId(it, onde);
    let area;
    if (it.area !== undefined && it.area !== null && it.area !== '') {
      area = semAcento(it.area) === 'geral' ? 'geral' : assuntoPorNome(ctx, it.area);
      if (!area) { problemas.push(`${onde}: área "${it.area}" não reconhecida (use "geral" ou um assunto, como "algebra").`); return; }
    }
    if (acao === 'criar') {
      area = area || 'geral';
      const dados = { area, familia: it.familia || null, titulo: it.titulo, quando: it.quando, passos: it.passos, origem: it.origem, treino: it.treino };
      if (it.familia) {
        const f = ctx.catalogo.familia(String(it.familia));
        if (!f || f.assunto !== area) { avisos.push(`${onde}: família "${it.familia}" não combina com a área; o protocolo fica sem família.`); dados.familia = null; }
      }
      let n;
      try { n = protocolosLib.normalizar(ctx, dados); } catch (e) { problemas.push(`${onde}: ${e.message}`); return; }
      const repetido = protocolosLib.tituloRepetido(listaProt, n.area, n.titulo);
      itens.push(Object.assign({ tipo: 'protocolo', acao, id }, n, { data: dataOpcional(it, onde), duplicado: !!((id && existentes.has(id)) || repetido) }));
      return;
    }
    const ref = it.alvo || id || it.titulo;
    const atual = protocolosLib.encontrar(listaProt, ref, area) || (it.alvo && id ? protocolosLib.encontrar(listaProt, id, area) : null);
    if (!atual) { problemas.push(`${onde}: não achei o protocolo "${ref}" para ${acao === 'remover' ? 'remover' : 'atualizar'}.`); return; }
    if (alvosNoBloco.has(atual.id)) { problemas.push(`${onde}: o protocolo "${atual.titulo}" aparece duas vezes no bloco.`); return; }
    alvosNoBloco.add(atual.id);
    if (acao === 'remover') {
      itens.push({ tipo: 'protocolo', acao, id, alvoId: atual.id, titulo: atual.titulo, area: atual.area, passos: atual.passos, treino: !!atual.treino, duplicado: false });
      return;
    }
    const mudancas = {};
    for (const k of ['titulo', 'quando', 'passos', 'origem', 'treino', 'familia']) if (it[k] !== undefined) mudancas[k] = it[k];
    if (area) mudancas.area = area;
    let n;
    try { n = protocolosLib.normalizar(ctx, mudancas, atual); } catch (e) { problemas.push(`${onde}: ${e.message}`); return; }
    const rep = protocolosLib.tituloRepetido(listaProt, n.area, n.titulo, atual.id);
    if (rep) { problemas.push(`${onde}: já existe outro protocolo "${rep.titulo}" nessa área.`); return; }
    itens.push(Object.assign({ tipo: 'protocolo', acao, id, alvoId: atual.id, tituloAntes: atual.titulo }, n, { data: dataOpcional(it, onde), duplicado: false }));
  });

  // Ideias: "acao" = "criar" (padrão), "atualizar" ou "remover". "protocolos" liga a ideia a protocolos
  // já gravados ou criados neste mesmo bloco (pelo id do bloco ou pelo título).
  const listaIdeias = ctx.store.get('ideias');
  const protNoBloco = itens.filter((x) => x.tipo === 'protocolo' && x.acao !== 'remover');
  const alvosIdeias = new Set();
  ideias.forEach((it, i) => {
    const onde = `ideias[${i + 1}]`;
    if (!it || typeof it !== 'object') { problemas.push(`${onde}: item inválido.`); return; }
    const acao = it.acao === undefined || it.acao === null || it.acao === '' ? 'criar' : String(it.acao).toLowerCase();
    if (!['criar', 'atualizar', 'remover'].includes(acao)) { problemas.push(`${onde}: "acao" precisa ser "criar", "atualizar" ou "remover".`); return; }
    const id = checarId(it, onde);
    let area;
    if (it.area !== undefined && it.area !== null && it.area !== '') {
      area = semAcento(it.area) === 'geral' ? 'geral' : assuntoPorNome(ctx, it.area);
      if (!area) { problemas.push(`${onde}: área "${it.area}" não reconhecida (use "geral" ou um assunto).`); return; }
    }
    const refs = it.protocolos === undefined || it.protocolos === null ? [] : (Array.isArray(it.protocolos) ? it.protocolos : [it.protocolos]).map(String);
    const ligacoes = [];
    for (const r of refs) {
      const existente = protocolosLib.encontrar(listaProt, r);
      if (existente) { ligacoes.push({ existente: existente.id, titulo: existente.titulo }); continue; }
      const doBloco = protNoBloco.find((p) => p.id === r || protocolosLib.semAcento(p.titulo) === protocolosLib.semAcento(r));
      if (doBloco) { ligacoes.push({ doBloco: doBloco.id, titulo: doBloco.titulo }); continue; }
      avisos.push(`${onde}: protocolo "${r}" não encontrado; a ideia fica sem essa ligação.`);
    }
    // "pai": a ideia da qual esta é ramo. Pode ser uma ideia já gravada (id, id do bloco antigo ou texto)
    // ou outra ideia deste mesmo bloco (pelo id do bloco).
    let paiRef;
    if (it.pai !== undefined) {
      if (it.pai === null || it.pai === '') paiRef = null;
      else {
        const r = String(it.pai);
        const existente = ideiasLib.encontrar(listaIdeias, r);
        if (existente) paiRef = { existente: existente.id, nome: ideiasLib.nomeCurto(existente.texto) };
        else if (ideias.some((o) => o && o !== it && String(o.id) === r && (o.acao === undefined || o.acao === null || o.acao === '' || String(o.acao).toLowerCase() === 'criar'))) paiRef = { doBloco: r };
        else if (r === String(it.id)) { problemas.push(`${onde}: a ideia não pode ser ramo dela mesma.`); return; }
        else { problemas.push(`${onde}: não achei a ideia-pai "${r}".`); return; }
      }
    }
    const longos = [['texto', 400], ['pratica', 300], ['origem', 200]].filter(([k, max]) => it[k] !== undefined && String(it[k]).trim().length > max);
    if (longos.length) { problemas.push(`${onde}: texto longo demais em ${longos.map(([k, max]) => `"${k}" (máx. ${max})`).join(', ')}.`); return; }
    if (acao === 'criar') {
      let n;
      try { n = ideiasLib.normalizar(ctx, { area: area || 'geral', tema: it.tema, texto: it.texto, pratica: it.pratica, origem: it.origem, protocolos: [] }, null, listaIdeias); } catch (e) { problemas.push(`${onde}: ${e.message}`); return; }
      const rep = ideiasLib.textoRepetido(listaIdeias, n.area, n.texto);
      itens.push(Object.assign({ tipo: 'ideia', acao, id, ligacoes }, n, { paiRef: paiRef === undefined ? null : paiRef, data: dataOpcional(it, onde), duplicado: !!((id && existentes.has(id)) || rep) }));
      return;
    }
    const ref = it.alvo || id;
    const atual = ideiasLib.encontrar(listaIdeias, ref) || (it.alvo && id ? ideiasLib.encontrar(listaIdeias, id) : null);
    if (!atual) { problemas.push(`${onde}: não achei a ideia "${ref}" para ${acao === 'remover' ? 'remover' : 'atualizar'}.`); return; }
    if (alvosIdeias.has(atual.id)) { problemas.push(`${onde}: a mesma ideia aparece duas vezes no bloco.`); return; }
    alvosIdeias.add(atual.id);
    if (acao === 'remover') {
      itens.push({ tipo: 'ideia', acao, id, alvoId: atual.id, area: atual.area, tema: atual.tema, texto: atual.texto, duplicado: false });
      return;
    }
    const mud = {};
    for (const k of ['tema', 'texto', 'pratica', 'origem']) if (it[k] !== undefined) mud[k] = it[k];
    if (area) mud.area = area;
    let n;
    try { n = ideiasLib.normalizar(ctx, mud, atual, listaIdeias); } catch (e) { problemas.push(`${onde}: ${e.message}`); return; }
    if (ideiasLib.textoRepetido(listaIdeias, n.area, n.texto, atual.id)) { problemas.push(`${onde}: já existe outra ideia com esse texto nessa área.`); return; }
    if (paiRef && paiRef.existente && (paiRef.existente === atual.id || ideiasLib.descendentes(listaIdeias, atual.id).has(paiRef.existente))) { problemas.push(`${onde}: a ideia não pode ser ramo dela mesma nem de um ramo seu.`); return; }
    itens.push(Object.assign({ tipo: 'ideia', acao, id, alvoId: atual.id, ligacoes: it.protocolos !== undefined ? ligacoes : null }, n, { paiRef, data: dataOpcional(it, onde), duplicado: false }));
  });

  // Ciclo dentro do bloco (A ramo de B e B ramo de A) não pode.
  const paiNoBloco = new Map(itens.filter((x) => x.tipo === 'ideia' && x.paiRef && x.paiRef.doBloco).map((x) => [String(x.id), x.paiRef.doBloco]));
  for (const inicio of paiNoBloco.keys()) {
    const vistos = new Set([inicio]);
    let p = paiNoBloco.get(inicio);
    while (p !== undefined) {
      if (vistos.has(p)) { problemas.push(`ideias: há um ciclo de ramos no bloco (passa por "${p}").`); break; }
      vistos.add(p);
      p = paiNoBloco.get(p);
    }
    if (problemas.length) break;
  }

  // Protocolos: texto longo demais seria cortado sem aviso; melhor recusar e reescrever.
  protocolos.forEach((it, i) => {
    if (!it || typeof it !== 'object') return;
    const longos = [['titulo', 120], ['quando', 300], ['origem', 200]].filter(([k, max]) => it[k] !== undefined && String(it[k]).trim().length > max).map(([k, max]) => `"${k}" (máx. ${max})`);
    if (Array.isArray(it.passos) && it.passos.some((p) => String(p).trim().length > 400)) longos.push('um dos "passos" (máx. 400)');
    if (longos.length) problemas.push(`protocolos[${i + 1}]: texto longo demais em ${longos.join(', ')}.`);
  });

  if (problemas.length) return { ok: false, problemas, avisos };
  const novos = itens.filter((x) => !x.duplicado);
  const cat = ctx.catalogo;
  const previa = itens.map((x) => Object.assign({}, x, { catalogoRotulo: x.catalogo ? cat.rotuloCompleto(cat.questao(x.catalogo)) : null }));
  return {
    ok: true,
    avisos,
    itens: previa,
    contagem: {
      erros: novos.filter((x) => x.tipo === 'erro').length,
      feitas: novos.filter((x) => x.tipo === 'feita').length,
      lacunas: novos.filter((x) => x.tipo === 'lacuna').length,
      protocolos: novos.filter((x) => x.tipo === 'protocolo').length,
      ideias: novos.filter((x) => x.tipo === 'ideia').length,
      segunda: novos.filter((x) => x.tipo === 'segunda').length,
      duplicados: itens.length - novos.length
    }
  };
}

function aplicar(ctx, textoBruto) {
  const v = validar(ctx, textoBruto);
  if (!v.ok) {
    const e = new Error(v.problemas.join(' '));
    e.status = 400;
    e.detalhes = v;
    throw e;
  }
  const novos = v.itens.filter((x) => !x.duplicado);
  if (!novos.length) return { importados: 0, duplicados: v.contagem.duplicados, avisos: v.avisos };
  ctx.store.transacao(['erros', 'tentativas', 'lacunas', 'protocolos', 'ideias', 'segunda'], (d) => {
    // Edição com "data": marca o meio-dia daquele dia, para cair no dia certo do Diário.
    const quandoEditado = (x) => (x.data ? new Date(Number(x.data.slice(0, 4)), Number(x.data.slice(5, 7)) - 1, Number(x.data.slice(8, 10)), 12).getTime() : ctx.agora());
    const resolverLigacoes = (ligs) => [...new Set((ligs || []).map((l) => l.existente || ((d.protocolos.find((p) => p.origemId === l.doBloco) || {}).id)).filter(Boolean))];
    // Ramos ("pai") são ligados no fim, depois que todas as ideias do bloco já existem.
    const ligarPais = [];
    for (const x of novos) {
      if (x.tipo === 'ideia') {
        if (x.acao === 'remover') {
          d.ideias = d.ideias.filter((y) => y.id !== x.alvoId);
        } else if (x.acao === 'atualizar') {
          const y = d.ideias.find((z) => z.id === x.alvoId);
          if (y) {
            const mudouGrupo = y.area !== x.area || protocolosLib.semAcento(y.tema) !== protocolosLib.semAcento(x.tema);
            Object.assign(y, { area: x.area, tema: x.tema, texto: x.texto, pratica: x.pratica, origem: x.origem, atualizado: quandoEditado(x) });
            if (x.ligacoes) y.protocolos = resolverLigacoes(x.ligacoes);
            if (mudouGrupo) y.ordem = ideiasLib.proximaOrdem(d.ideias.filter((z) => z.id !== y.id), y.area, y.tema);
            if (!y.origemId && x.id) y.origemId = x.id;
            if (x.paiRef !== undefined) ligarPais.push([y, x.paiRef]);
          }
        } else {
          d.ideias.push({
            id: novoId('i'),
            area: x.area,
            tema: x.tema,
            texto: x.texto,
            pratica: x.pratica,
            origem: x.origem,
            protocolos: resolverLigacoes(x.ligacoes),
            ordem: ideiasLib.proximaOrdem(d.ideias, x.area, x.tema),
            criado: x.data || ctx.hoje(),
            atualizado: quandoEditado(x),
            origemId: x.id,
            pai: null
          });
          if (x.paiRef) ligarPais.push([d.ideias[d.ideias.length - 1], x.paiRef]);
        }
        continue;
      }
      if (x.tipo === 'protocolo' && x.acao === 'remover') {
        d.protocolos = d.protocolos.filter((p) => p.id !== x.alvoId);
      } else if (x.tipo === 'protocolo' && x.acao === 'atualizar') {
        const p = d.protocolos.find((y) => y.id === x.alvoId);
        if (p) {
          const mudouGrupo = p.area !== x.area || (p.familia || null) !== (x.familia || null);
          Object.assign(p, { area: x.area, familia: x.familia, titulo: x.titulo, quando: x.quando, passos: x.passos, origem: x.origem, treino: x.treino, atualizado: quandoEditado(x) });
          if (mudouGrupo) {
            const doGrupo = d.protocolos.filter((y) => y.id !== p.id && y.area === p.area && (y.familia || null) === (p.familia || null));
            p.ordem = doGrupo.length ? Math.max(...doGrupo.map((y) => Number(y.ordem) || 0)) + 1 : 1;
          }
          if (!p.origemId && x.id) p.origemId = x.id;
        }
      } else if (x.tipo === 'protocolo') {
        const doGrupo = d.protocolos.filter((p) => p.area === x.area && (p.familia || null) === (x.familia || null));
        d.protocolos.push({
          id: novoId('p'),
          area: x.area,
          familia: x.familia,
          titulo: x.titulo,
          quando: x.quando,
          passos: x.passos,
          origem: x.origem,
          treino: x.treino,
          ordem: doGrupo.length ? Math.max(...doGrupo.map((p) => Number(p.ordem) || 0)) + 1 : 1,
          criado: x.data || ctx.hoje(),
          atualizado: quandoEditado(x),
          origemId: x.id
        });
      } else if (x.tipo === 'erro') {
        const q = x.catalogo ? ctx.catalogo.questao(x.catalogo) : null;
        const e = agenda.novoErro({
          questao: q ? q.id : null,
          rotulo: x.rotulo,
          link: x.link,
          assunto: x.assunto || (q ? q.assunto : null),
          familia: x.familia || (q ? q.familia : null),
          motivo: x.motivo || 'erro',
          tipos: x.tipos,
          tipoOutro: x.tipoOutro,
          quebrou: x.quebrou,
          reflexo: x.reflexo,
          data: x.data,
          proxima: x.refazer,
          origemId: x.id
        });
        e.importado = true;
        // A questão errada no chat também conta como questão feita (errada) nas estatísticas.
        // Se ela já veio antes como "feita" errada, aproveita essa tentativa (não conta duas vezes).
        const jaFeita = e.motivo === 'branco' ? null : e.questao && e.motivo !== 'rigor' ? d.tentativas.find((t0) => t0.tipo === 'chat' && t0.questao === e.questao && t0.certo === false && !t0.erroImportado) : null;
        if (jaFeita) {
          jaFeita.erroImportado = e.id;
          if (x.confianca && !jaFeita.confianca) jaFeita.confianca = x.confianca;
          if (x.dica) jaFeita.dica = true;
          if (x.refeita) jaFeita.refeita = true;
          if (x.resposta && !jaFeita.resposta) { jaFeita.resposta = x.resposta; jaFeita.gabarito = q ? q.gabarito || null : null; }
          e.tentativaImportada = jaFeita.id;
        } else if (e.motivo !== 'branco') { // pulada não vira tentativa: não conta como feita nem como errada
          const t = historico.tentativaDeErroImportado(e);
          if (e.motivo === 'rigor') t.certo = true; // raciocínio certo: conta como acerto nas estatísticas
          t.confianca = x.confianca || null;
          if (x.dica) t.dica = true;
          if (x.refeita) t.refeita = true; // regra 3b (03/12/2026): revisão antiga refeita conta como revisão no placar
          if (x.resposta) { t.resposta = x.resposta; t.gabarito = q ? q.gabarito || null : null; }
          e.tentativaImportada = t.id;
          d.tentativas.push(t);
        }
        d.erros.push(e);
        if (x.tipos.includes('Conceito')) {
          const fam = ctx.catalogo.familia(e.familia);
          d.lacunas.push({
            id: novoId('l'),
            tema: x.lacuna || (fam ? fam.nome : x.rotulo),
            origem: e.id,
            criada: x.data,
            status: 'aberta',
            resumo: '',
            fechadaEm: null,
            revisar: null,
            revisoes: []
          });
        }
      } else if (x.tipo === 'segunda') {
        // Regra 21c (29/12/2026): pontos e máximo saem de servidor/lib/placar.js (pontuar2f / somar2f).
        d.segunda.push({ id: novoId('s'), origemId: x.id, questao: x.rotulo, data: x.data, itens: x.itensQ, certos: x.certosQ, revisao: x.revisao, obs: x.obs || '', criadoEm: ctx.agora() });
      } else if (x.tipo === 'feita') {
        // "Feita errada" de uma questão que já entrou como erro do chat: usa a tentativa que já existe.
        const doErro = x.resultado !== 'acerto' && x.catalogo
          ? d.tentativas.find((t0) => t0.tipo === 'chat' && t0.questao === x.catalogo && t0.erroImportado && !t0.origemId)
          : null;
        if (doErro) {
          doErro.origemId = x.id;
          if (x.confianca && !doErro.confianca) doErro.confianca = x.confianca;
          if (x.dica) doErro.dica = true;
          if (x.resposta && !doErro.resposta) { doErro.resposta = x.resposta; doErro.gabarito = (ctx.catalogo.questao(x.catalogo) || {}).gabarito || null; }
          continue;
        }
        d.tentativas.push({
          id: novoId('t'),
          sessao: null,
          modo: 'chat',
          tipo: 'chat',
          questao: x.catalogo || null,
          rotulo: x.rotulo,
          erro: null,
          data: x.data,
          inicio: null,
          fim: null,
          segundos: null,
          resposta: x.resposta || null,
          gabarito: x.resposta && x.catalogo ? (ctx.catalogo.questao(x.catalogo) || {}).gabarito || null : null,
          certo: x.resultado === 'acerto',
          confianca: x.confianca || null,
          noTempo: null,
          contaTempo: false,
          origemId: x.id,
          ...(x.dica ? { dica: true } : {}),
          ...(x.refeita ? { refeita: true } : {}) // regra 3b (03/12/2026): revisão antiga refeita
        });
        // Acerto com dúvida, chute ou dica (combinado em 20/11/2026): não pontua no placar e volta para revisão em 7 dias.
        // Regra 21b (02/12/2026): acerto com certeza que demorou → pontua normal, mas volta para revisão em 7 dias (motivo 'tempo').
        const inseguro = x.resultado === 'acerto' && x.catalogo && (x.dica || x.confianca === 'duvida' || x.confianca === 'chute' || x.demorou);
        const qIns = inseguro ? ctx.catalogo.questao(x.catalogo) : null;
        if (qIns && !d.erros.some((e0) => e0.questao === qIns.id && e0.status !== 'resolvido')) {
          const tUlt = d.tentativas[d.tentativas.length - 1];
          d.erros.push(agenda.novoErro({
            questao: qIns.id, assunto: qIns.assunto, familia: qIns.familia,
            motivo: x.dica ? 'dica' : (x.confianca === 'duvida' || x.confianca === 'chute') ? x.confianca : 'tempo', data: x.data, origemId: tUlt.id,
            intervalos: agenda.intervalos(ctx.store.get('config'))
          }));
        }
      } else {
        d.lacunas.push({
          id: novoId('l'),
          tema: x.tema,
          origem: null,
          origemId: x.id,
          criada: x.data,
          status: x.resumo ? 'fechada' : 'aberta',
          resumo: x.resumo,
          fechadaEm: x.resumo ? ctx.hoje() : null,
          revisar: x.resumo ? ctx.somarDias(ctx.hoje(), 21) : null,
          revisoes: []
        });
      }
    }
    for (const [y, ref] of ligarPais) {
      if (!ref) { y.pai = null; continue; }
      const alvo = ref.existente ? d.ideias.find((z) => z.id === ref.existente) : d.ideias.find((z) => z.origemId === ref.doBloco);
      y.pai = alvo && alvo.id !== y.id ? alvo.id : null;
    }
    // Segurança: nenhuma ideia pode acabar sendo ancestral dela mesma.
    for (const y of d.ideias) {
      if (y.pai && ideiasLib.descendentes(d.ideias, y.id).has(y.pai)) {
        const e = new Error(`A ideia "${ideiasLib.nomeCurto(y.texto)}" ficaria em ciclo de ramos.`);
        e.status = 400;
        throw e;
      }
    }
  });
  return { importados: novos.length, duplicados: v.contagem.duplicados, avisos: v.avisos, contagem: v.contagem };
}

module.exports = { extrairJSON, validar, aplicar, ligarCatalogo };
