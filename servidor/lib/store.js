'use strict';
// Armazenamento local em arquivos JSON (pasta dados/), com cópia diária em backups/.
const fs = require('fs');
const path = require('path');
const { gravarJSON, lerJSONBruto, hoje, copiar } = require('./util');

const VERSAO_DADOS = 1;

function configPadrao() {
  return {
    versao: VERSAO_DADOS,
    treino: { tamanho: 5, fontes: ['obmep-n3-f1'], teto: null },
    faixa: { modo: 'auto', atual: 1, mudancas: [], sobe: 80, desce: 70, janela: 20 },
    // dias: dias da semana em que o simulado pode ser feito (0 = domingo, 6 = sábado).
    // provas: lista explícita das provas guardadas para simulado (sem ela, valem as "reservadas" mais recentes).
    simulado: { intervaloDias: 15, reservadas: 10, dias: [6, 0] },
    agenda: { etapa1: 7, etapa2: 21 },
    dataProva: '2027-06-01',
    dataProvaConfirmada: false,
    tema: 'auto',
    criadoEm: hoje()
  };
}

const PADROES = {
  config: configPadrao,
  tentativas: () => [],
  erros: () => [],
  lacunas: () => [],
  favoritas: () => [],
  simulados: () => [],
  sinalizacoes: () => [],
  protocolos: () => [],
  ideias: () => [],
  segunda: () => [], // 2ª fase no placar (regra 21c, 29/12/2026): uma linha por questão de 2ª fase fechada
  sessao: () => null
};

const NOMES = Object.keys(PADROES);

// Completa a configuração com campos novos, sem apagar o que o usuário definiu.
function mesclarConfig(c) {
  const p = configPadrao();
  if (!c || typeof c !== 'object') return p;
  const out = Object.assign({}, p, c);
  out.treino = Object.assign({}, p.treino, c.treino || {});
  out.faixa = Object.assign({}, p.faixa, c.faixa || {});
  out.simulado = Object.assign({}, p.simulado, c.simulado || {});
  out.agenda = Object.assign({}, p.agenda, c.agenda || {});
  if (!Array.isArray(out.treino.fontes)) out.treino.fontes = p.treino.fontes;
  if (!Array.isArray(out.faixa.mudancas)) out.faixa.mudancas = [];
  if (!Array.isArray(out.simulado.dias) || !out.simulado.dias.length) out.simulado.dias = p.simulado.dias.slice();
  return out;
}

class Store {
  constructor(raiz) {
    this.raiz = raiz;
    this.dir = path.join(raiz, 'dados');
    this.dirBackups = path.join(raiz, 'backups');
    this.d = {};
    this.avisos = [];
    this.ultimoBackup = null;
  }

  arquivo(nome) { return path.join(this.dir, `${nome}.json`); }

  primeiraVez() { return !fs.existsSync(this.arquivo('config')); }

  carregar() {
    fs.mkdirSync(this.dir, { recursive: true });
    for (const nome of NOMES) this.d[nome] = this.ler(nome);
    this.d.config = mesclarConfig(this.d.config);
    for (const nome of NOMES) {
      if (nome !== 'sessao' && !Array.isArray(this.d[nome]) && nome !== 'config') {
        this.avisos.push(`O arquivo ${nome}.json tinha um formato inesperado e foi reiniciado (a cópia antiga ficou em backups/).`);
        this.d[nome] = PADROES[nome]();
      }
    }
    if (!fs.existsSync(this.arquivo('config'))) this.salvar('config');
  }

  backupsOrdenados() {
    if (!fs.existsSync(this.dirBackups)) return [];
    return fs.readdirSync(this.dirBackups)
      .filter((n) => /^\d{4}-\d{2}-\d{2}/.test(n) && fs.statSync(path.join(this.dirBackups, n)).isDirectory())
      .sort()
      .reverse();
  }

  ler(nome) {
    const arq = this.arquivo(nome);
    if (!fs.existsSync(arq)) return PADROES[nome]();
    try {
      return lerJSONBruto(arq);
    } catch (e) {
      const quarentena = `${arq}.danificado-${Date.now()}`;
      try { fs.copyFileSync(arq, quarentena); } catch (e2) { /* ignora */ }
      const alternativas = [`${arq}.bak`].concat(
        this.backupsOrdenados().map((b) => path.join(this.dirBackups, b, `${nome}.json`))
      );
      for (const alt of alternativas) {
        try {
          if (!fs.existsSync(alt)) continue;
          const v = lerJSONBruto(alt);
          gravarJSON(arq, v);
          this.avisos.push(`O arquivo ${nome}.json estava danificado. Recuperei a última cópia boa (${path.relative(this.raiz, alt)}).`);
          return v;
        } catch (e3) { /* tenta a próxima */ }
      }
      this.avisos.push(`O arquivo ${nome}.json estava danificado e não havia cópia boa. O original ficou guardado em ${path.basename(quarentena)}.`);
      return PADROES[nome]();
    }
  }

  get(nome) { return this.d[nome]; }

  salvar(...nomes) {
    for (const nome of nomes) gravarJSON(this.arquivo(nome), this.d[nome]);
  }

  // Aplica uma alteração em cópias dos dados; só troca a memória e os arquivos se tudo der certo.
  // Grava primeiro todos os temporários e só depois troca os arquivos, para não ficar pela metade.
  transacao(nomes, fn) {
    const copias = {};
    for (const n of nomes) copias[n] = copiar(this.d[n]);
    const resultado = fn(copias);
    const tmps = [];
    try {
      for (const n of nomes) {
        const tmp = `${this.arquivo(n)}.novo`;
        const fd = fs.openSync(tmp, 'w');
        try {
          fs.writeSync(fd, JSON.stringify(copias[n], null, 2));
          fs.fsyncSync(fd);
        } finally { fs.closeSync(fd); }
        tmps.push([n, tmp]);
      }
    } catch (e) {
      for (const [, tmp] of tmps) { try { fs.unlinkSync(tmp); } catch (e2) { /* ignora */ } }
      throw e;
    }
    for (const [n, tmp] of tmps) {
      const arq = this.arquivo(n);
      if (fs.existsSync(arq)) { try { fs.copyFileSync(arq, `${arq}.bak`); } catch (e) { /* ignora */ } }
      let ok = false;
      for (let i = 0; i < 25 && !ok; i++) {
        try { fs.renameSync(tmp, arq); ok = true; } catch (e) { require('./util').esperar(40 * (i + 1)); }
      }
      if (!ok) throw new Error(`Não consegui gravar ${n}.json (arquivo em uso por outro programa).`);
      this.d[n] = copias[n];
    }
    return resultado;
  }

  // Cópia de segurança do dia (uma pasta por dia, guarda as 30 mais recentes).
  backupDiario() {
    const dia = hoje();
    if (this.ultimoBackup === dia) return null;
    const destino = path.join(this.dirBackups, dia);
    let criado = null;
    if (!fs.existsSync(destino)) {
      fs.mkdirSync(destino, { recursive: true });
      for (const nome of NOMES) {
        const arq = this.arquivo(nome);
        if (fs.existsSync(arq)) fs.copyFileSync(arq, path.join(destino, `${nome}.json`));
      }
      criado = dia;
    }
    this.ultimoBackup = dia;
    const todos = this.backupsOrdenados().filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n));
    for (const velho of todos.slice(30)) {
      try { fs.rmSync(path.join(this.dirBackups, velho), { recursive: true, force: true }); } catch (e) { /* ignora */ }
    }
    return criado;
  }

  listarBackups() {
    return this.backupsOrdenados().map((nome) => {
      const dir = path.join(this.dirBackups, nome);
      let erros = null;
      let tentativas = null;
      try { erros = lerJSONBruto(path.join(dir, 'erros.json')).length; } catch (e) { /* ignora */ }
      try { tentativas = lerJSONBruto(path.join(dir, 'tentativas.json')).length; } catch (e) { /* ignora */ }
      return { nome, erros, tentativas };
    });
  }

  restaurarBackup(nome) {
    if (!/^[\w.-]+$/.test(nome)) throw new Error('Nome de backup inválido.');
    const origem = path.join(this.dirBackups, nome);
    if (!fs.existsSync(origem)) throw new Error('Esse backup não existe mais.');
    const lidos = {};
    for (const n of NOMES) {
      const arq = path.join(origem, `${n}.json`);
      lidos[n] = fs.existsSync(arq) ? lerJSONBruto(arq) : PADROES[n]();
    }
    // Guarda o estado atual antes de trocar.
    const seguranca = path.join(this.dirBackups, `antes-de-restaurar-${hoje()}-${Date.now()}`);
    fs.mkdirSync(seguranca, { recursive: true });
    for (const n of NOMES) {
      const arq = this.arquivo(n);
      if (fs.existsSync(arq)) fs.copyFileSync(arq, path.join(seguranca, `${n}.json`));
    }
    this.transacao(NOMES, (c) => { for (const n of NOMES) c[n] = lidos[n]; });
    this.d.config = mesclarConfig(this.d.config);
    return path.basename(seguranca);
  }

  exportar() {
    const out = { app: 'Estudo OBMEP', versaoDados: VERSAO_DADOS, exportadoEm: new Date().toISOString() };
    for (const n of NOMES) out[n] = this.d[n];
    return out;
  }
}

module.exports = { Store, NOMES, configPadrao, mesclarConfig };
