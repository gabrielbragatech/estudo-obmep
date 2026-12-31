// Estado compartilhado entre as telas.
export const estado = {
  offset: 0, // diferença entre o relógio do servidor e o do navegador
  config: null,
  catalogo: null,
  assuntos: new Map(),
  familias: new Map(),
  fontes: new Map(),
  tiposErro: ['Leitura', 'Modelagem', 'Conceito', 'Conta', 'Rigor', 'Tempo', 'Outro'],
  pasta: '',
  versao: '',
  hoje: '',
  avisos: []
};

// O que cada tipo de erro quer dizer (aparece ao passar o mouse e na legenda dos botões).
export const DESC_TIPOS = {
  Leitura: 'A cena saiu diferente do texto.',
  Modelagem: 'Cena e ferramenta certas, e mesmo assim não montei uma na outra.',
  Conceito: 'A ferramenta faltava ou estava distorcida na cabeça.',
  Conta: 'Modelo certo; errei executando.',
  Rigor: 'Faltou justificar, conferir domínio ou fechar caso.',
  Tempo: 'Passou do teto de tempo.',
  Outro: 'Outro motivo: escreva qual.'
};
export const LEGENDA_TIPOS = 'Leitura: cena ≠ texto · Modelagem: cena e ferramenta certas, montagem não sai · Conceito: ferramenta faltando ou distorcida · Conta: errei executando.';

export function agora() { return Date.now() + estado.offset; }

export function carregarEstado(d) {
  estado.config = d.config;
  estado.catalogo = d.catalogo;
  estado.assuntos = new Map(d.catalogo.assuntos.map((a) => [a.id, a]));
  estado.familias = new Map(d.catalogo.familias.map((f) => [f.id, f]));
  estado.fontes = new Map(d.catalogo.fontes.map((f) => [f.id, f]));
  estado.tiposErro = d.tiposErro || estado.tiposErro;
  estado.pasta = d.pasta;
  estado.versao = d.versao;
  estado.hoje = d.hoje || estado.hoje;
  estado.avisos = d.avisos || [];
}

// Preferências só desta janela (zoom, filtros); nada importante fica aqui.
export const pref = {
  ler(chave, padrao) {
    try {
      const v = localStorage.getItem(`estudo.${chave}`);
      return v === null ? padrao : JSON.parse(v);
    } catch (e) { return padrao; }
  },
  gravar(chave, valor) {
    try { localStorage.setItem(`estudo.${chave}`, JSON.stringify(valor)); } catch (e) { /* ignora */ }
  }
};
