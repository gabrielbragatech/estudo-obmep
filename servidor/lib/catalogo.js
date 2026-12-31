'use strict';
// Catálogo de provas oficiais (somente leitura). Cada fonte é um arquivo em catalogo/fontes/.
const fs = require('fs');
const path = require('path');
const { lerJSONBruto } = require('./util');

const LETRAS = ['A', 'B', 'C', 'D', 'E'];

// 1–7 fácil, 8–14 média, 15–20 difícil (proporcional para provas de outro tamanho).
function faixaPorNumero(n, total) {
  const t = total || 20;
  if (n <= Math.round(t * 0.35)) return 1;
  if (n <= Math.round(t * 0.7)) return 2;
  return 3;
}

class Catalogo {
  constructor(raiz) {
    this.raiz = raiz;
    this.avisos = [];
  }

  carregar() {
    this.avisos = [];
    const dirCat = path.join(this.raiz, 'catalogo');
    const fam = lerJSONBruto(path.join(dirCat, 'familias.json'));
    this.assuntos = fam.assuntos;
    this.assuntoPorId = new Map(fam.assuntos.map((a) => [a.id, a]));
    this.familias = new Map(fam.familias.map((f) => [f.id, f]));
    this.fontes = [];
    this.fontePorId = new Map();
    this.provas = new Map();
    this.questoes = new Map();
    const dirFontes = path.join(dirCat, 'fontes');
    const arquivos = fs.existsSync(dirFontes) ? fs.readdirSync(dirFontes).filter((n) => n.endsWith('.json')).sort() : [];
    for (const nomeArq of arquivos) {
      try {
        const f = lerJSONBruto(path.join(dirFontes, nomeArq));
        if (!f.id || !Array.isArray(f.provas)) throw new Error('formato inválido');
        if (this.fontePorId.has(f.id)) throw new Error(`fonte repetida (${f.id})`);
        const fonte = Object.assign({}, f);
        delete fonte.provas;
        fonte.provas = [];
        for (const p of f.provas) {
          const prova = Object.assign({}, p, { fonte: f.id });
          prova.questoes = [];
          prova.disponivel = fs.existsSync(path.join(this.raiz, p.arquivo || ''));
          prova.solucaoDisponivel = !!p.solucao && fs.existsSync(path.join(this.raiz, p.solucao));
          for (const q0 of p.questoes || []) {
            if (!q0.id || this.questoes.has(q0.id)) continue;
            const q = Object.assign({}, q0, { fonte: f.id, prova: p.id, ano: p.ano });
            if (!q.faixa) q.faixa = faixaPorNumero(q.n, (p.questoes || []).length);
            if (q.gabarito && !LETRAS.includes(q.gabarito)) q.gabarito = null;
            this.questoes.set(q.id, q);
            prova.questoes.push(q);
          }
          prova.questoes.sort((a, b) => a.n - b.n);
          this.provas.set(prova.id, prova);
          fonte.provas.push(prova);
        }
        fonte.provas.sort((a, b) => a.ano - b.ano);
        this.fontes.push(fonte);
        this.fontePorId.set(fonte.id, fonte);
      } catch (e) {
        this.avisos.push(`Não consegui ler o catálogo ${nomeArq}: ${e.message}`);
      }
    }
    this.fontes.sort((a, b) => (a.ordem || 99) - (b.ordem || 99));
  }

  fonte(id) { return this.fontePorId.get(id); }
  prova(id) { return this.provas.get(id); }
  questao(id) { return this.questoes.get(id); }
  familia(id) { return id ? this.familias.get(id) : null; }
  assunto(id) { return id ? this.assuntoPorId.get(id) : null; }

  teto(q) {
    const f = q && this.fonte(q.fonte);
    return (f && f.tetoSegundos) || 450;
  }

  // Provas guardadas para simulado: a lista escolhida em Configurações (simulado.provas) ou,
  // sem ela, as K mais recentes de cada fonte marcada como "simulado".
  reservadas(config) {
    const lista = config && config.simulado && config.simulado.provas;
    if (Array.isArray(lista)) return new Set(lista.filter((id) => this.provas.has(id)));
    const k = Math.max(0, Math.min(30, Number(config && config.simulado && config.simulado.reservadas) || 0));
    const s = new Set();
    for (const f of this.fontes) {
      if (!f.simulado) continue;
      const ordenadas = f.provas.slice().sort((a, b) => b.ano - a.ano || String(b.id).localeCompare(String(a.id)));
      for (const p of ordenadas.slice(0, k)) s.add(p.id);
    }
    return s;
  }

  rotulo(q) {
    if (!q) return '';
    const f = this.fonte(q.fonte);
    const banca = (f && f.banca) || 'Prova';
    const fase = f && f.fase ? `${f.fase}ª fase ` : '';
    const nivel = f && f.nivel ? `N${f.nivel}` : '';
    return `${banca} ${q.ano} · ${fase}${nivel} · Q${q.n}`.replace(/\s+/g, ' ').replace(' · · ', ' · ');
  }

  rotuloCompleto(q) {
    return q && q.apelido ? `${this.rotulo(q)} (${q.apelido})` : this.rotulo(q);
  }

  // Dados da questão que o navegador precisa para mostrar o recorte (sem gabarito).
  publica(q) {
    const p = this.prova(q.prova);
    return {
      id: q.id,
      n: q.n,
      fonte: q.fonte,
      ano: q.ano,
      prova: q.prova,
      rotulo: this.rotulo(q),
      arquivo: p ? p.arquivo : null,
      disponivel: p ? p.disponivel : false,
      recorte: q.recorte || null,
      teto: this.teto(q),
      faixa: q.faixa
    };
  }

  // Tudo, inclusive gabarito, solução e classificação (depois de responder).
  revelada(q) {
    const p = this.prova(q.prova);
    const fam = this.familia(q.familia);
    const fam2 = this.familia(q.familia2);
    const ass = this.assunto(q.assunto);
    return Object.assign(this.publica(q), {
      gabarito: q.gabarito,
      apelido: q.apelido || '',
      rotuloCompleto: this.rotuloCompleto(q),
      assunto: q.assunto,
      assuntoNome: ass ? ass.nome : '',
      familia: q.familia || null,
      familiaNome: fam ? fam.nome : '',
      familiaDica: fam ? fam.dica : '',
      familia2: q.familia2 || null,
      familia2Nome: fam2 ? fam2.nome : '',
      solucaoArquivo: p && p.solucaoDisponivel ? p.solucao : null,
      solucaoRecorte: q.solucaoRecorte || null,
      figura: !!q.figura
    });
  }

  resumo(config) {
    const res = this.reservadas(config);
    return {
      assuntos: this.assuntos,
      familias: Array.from(this.familias.values()),
      fontes: this.fontes.map((f) => ({
        id: f.id,
        nome: f.nome,
        curto: f.curto,
        banca: f.banca,
        nivel: f.nivel,
        fase: f.fase,
        tetoSegundos: f.tetoSegundos,
        duracaoMin: f.duracaoMin,
        simulado: !!f.simulado,
        provas: f.provas.map((p) => ({
          id: p.id,
          ano: p.ano,
          rotulo: p.rotulo,
          arquivo: p.arquivo,
          solucao: p.solucaoDisponivel ? p.solucao : null,
          disponivel: p.disponivel,
          questoes: p.questoes.length,
          reservada: res.has(p.id)
        }))
      })),
      totalQuestoes: this.questoes.size
    };
  }
}

module.exports = { Catalogo, LETRAS, faixaPorNumero };
