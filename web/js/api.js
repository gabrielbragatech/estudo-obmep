// Comunicação com o servidor local.
import { estado } from './estado.js';

let semConexaoMostrado = false;

function mostrarSemConexao() {
  if (semConexaoMostrado) return;
  semConexaoMostrado = true;
  const fundo = document.createElement('div');
  fundo.className = 'sem-conexao';
  fundo.innerHTML = `
    <div class="folha">
      <h3 style="margin:0">O app perdeu a conexão</h3>
      <p style="margin:0;color:var(--grafite-2)">O servidor do app foi fechado (ou o computador dormiu por muito tempo). Seus dados estão salvos.</p>
      <p style="margin:0;color:var(--grafite-2)">Feche esta janela e abra de novo pelo atalho <strong>Estudo OBMEP</strong> na área de trabalho.</p>
      <div><button class="btn" type="button">Tentar de novo</button></div>
    </div>`;
  fundo.querySelector('button').addEventListener('click', async () => {
    try {
      await fetch('/api/ping', { cache: 'no-store' });
      location.reload();
    } catch (e) { /* continua sem conexão */ }
  });
  document.body.append(fundo);
}

function marcarSalvando(sim) {
  const el = document.getElementById('indicador-salvo');
  if (!el) return;
  el.classList.toggle('gravando', sim);
  el.textContent = sim ? 'Salvando…' : 'Tudo salvo neste computador';
}

async function pedir(metodo, caminho, corpo) {
  let resp;
  if (metodo === 'POST') marcarSalvando(true);
  try {
    resp = await fetch(caminho, {
      method: metodo,
      headers: metodo === 'POST' ? { 'Content-Type': 'application/json', 'X-App': 'estudo' } : {},
      body: metodo === 'POST' ? JSON.stringify(corpo || {}) : undefined,
      cache: 'no-store'
    });
  } catch (e) {
    marcarSalvando(false);
    mostrarSemConexao();
    throw new Error('Sem conexão com o app.');
  }
  let dados = null;
  try { dados = await resp.json(); } catch (e) { dados = null; }
  if (metodo === 'POST') marcarSalvando(false);
  if (!resp.ok) {
    const erro = new Error((dados && dados.erro) || `Erro ${resp.status}`);
    erro.detalhes = dados && dados.detalhes;
    erro.codigo = dados && dados.codigo;
    erro.status = resp.status;
    throw erro;
  }
  if (dados && typeof dados.agora === 'number') estado.offset = dados.agora - Date.now();
  return dados;
}

export const api = {
  get: (c) => pedir('GET', c),
  post: (c, corpo) => pedir('POST', c, corpo)
};

export function iniciarPing(aoResponder) {
  setInterval(async () => {
    try {
      const r = await fetch('/api/ping', { cache: 'no-store' });
      const d = await r.json();
      if (typeof d.agora === 'number') estado.offset = d.agora - Date.now();
      if (aoResponder) aoResponder(d);
    } catch (e) {
      mostrarSemConexao();
    }
  }, 60 * 1000);
}
