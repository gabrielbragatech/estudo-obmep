// Peças de interface: criação de elementos, ícones, datas, avisos e janelas.

export function h(tag, props, ...filhos) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  anexar(el, filhos);
  return el;
}

function anexar(el, filhos) {
  for (const f of filhos) {
    if (f === null || f === undefined || f === false) continue;
    if (Array.isArray(f)) anexar(el, f);
    else if (f instanceof Node) el.append(f);
    else el.append(document.createTextNode(String(f)));
  }
}

const SVG = 'http://www.w3.org/2000/svg';
const ICONES = {
  hoje: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><circle cx="12" cy="14.8" r="1.7" fill="currentColor" stroke="none"/>',
  caderno: '<path d="M6.5 3.5h10.5a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6.5z"/><path d="M6.5 3.5v17M10 8.5h5M10 12h5"/><path d="M4.5 7.5h3M4.5 12h3M4.5 16.5h3"/>',
  simulado: '<circle cx="12" cy="13.5" r="7.2"/><path d="M12 13.5V9.6M10 2.8h4M18.2 6.8l1.6-1.6"/>',
  evolucao: '<path d="M4 19.5h16"/><path d="M5.5 16l4.2-5 3.6 3 5.2-7"/>',
  config: '<path d="M4.5 7h9.5M18.5 7h1M4.5 17h3M12 17h7.5"/><circle cx="16.2" cy="7" r="2.1"/><circle cx="9.8" cy="17" r="2.1"/>',
  estrela: '<path d="M12 4.2l2.4 4.8 5.3.8-3.8 3.7.9 5.3L12 16.3l-4.8 2.5.9-5.3-3.8-3.7 5.3-.8z"/>',
  bandeira: '<path d="M6 20.5V4.5M6 5h10.5l-2 3.5 2 3.5H6"/>',
  externo: '<path d="M14 4.5h5.5V10M19.5 4.5L11 13M17 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 4 18.5v-10A1.5 1.5 0 0 1 5.5 7H10"/>',
  certo: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  fechar: '<path d="M6 6l12 12M18 6L6 18"/>',
  seta: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  voltar: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  lixo: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7"/>',
  lapis: '<path d="M4.5 19.5l1-4L16 5l3 3L8.5 18.5z"/>',
  olho: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  copiar: '<rect x="8" y="8" width="11.5" height="11.5" rx="1.8"/><path d="M5.5 15.5H5A1.5 1.5 0 0 1 3.5 14V5A1.5 1.5 0 0 1 5 3.5h9A1.5 1.5 0 0 1 15.5 5v.5"/>',
  baixar: '<path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/>',
  telaCheia: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  cartas: '<rect x="4" y="6.5" width="12.5" height="14" rx="2"/><path d="M8 3.5h9.5A2.5 2.5 0 0 1 20 6v11"/>',
  cadeado: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  alerta: '<path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.5v.3"/>',
  ideia: '<path d="M9 17.5h6M10 20.5h4"/><path d="M12 3.5a5.8 5.8 0 0 0-3.4 10.5c.6.5 1 1.2 1 2V17h4.8v-1c0-.8.4-1.5 1-2A5.8 5.8 0 0 0 12 3.5z"/>',
  protocolo: '<rect x="5.5" y="4.5" width="13" height="16" rx="2"/><path d="M9 4.5V3.5h6v1M9 11l2 2 4-4M9 16.5h6"/>',
  cima: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  baixo: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  livro: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z"/>',
  pausa: '<path d="M9 5.5v13M15 5.5v13"/>',
  play: '<path d="M8 5.5l11 6.5-11 6.5z"/>',
  historico: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v3.2h3.2M12 8v4.3l3 1.8"/>',
  logica: '<path d="M5 6.5h5.5M5 12h3M5 17.5h5.5"/><path d="M14 6.5l5 5.5-5 5.5"/>',
  mapa: '<circle cx="12" cy="5.2" r="2.1"/><circle cx="6" cy="18.3" r="2.1"/><circle cx="18" cy="18.3" r="2.1"/><path d="M12 7.3v4.2M6 16.2v-4.7h12v4.7"/>',
  revisar: '<path d="M19.5 12a7.5 7.5 0 0 1-12.9 5.2M4.5 12a7.5 7.5 0 0 1 12.9-5.2"/><path d="M17.6 3.4v3.6H14M6.4 20.6V17H10"/>',
  grade: '<rect x="4.5" y="4.5" width="6" height="6" rx="1.3"/><rect x="13.5" y="4.5" width="6" height="6" rx="1.3"/><rect x="4.5" y="13.5" width="6" height="6" rx="1.3"/><rect x="13.5" y="13.5" width="6" height="6" rx="1.3"/>'
};

export function icone(nome, extra) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke-width', '1.7');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  if (extra) s.setAttribute('class', extra);
  s.innerHTML = ICONES[nome] || '';
  return s;
}

// ---------- datas e números ----------
const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function hojeLocal() {
  const x = new Date();
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
export function paraData(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d, 12);
}
export function dataCurta(iso) {
  if (!iso) return '';
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}
export function dataCompleta(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}
export function dataLonga(iso) {
  const x = paraData(iso);
  return `${DIAS[x.getDay()]}, ${x.getDate()} de ${MESES[x.getMonth()]}`;
}
export function diaSemanaCurto(iso) { return DIAS_CURTOS[paraData(iso).getDay()]; }
export function diasEntre(a, b) { return Math.round((paraData(b) - paraData(a)) / 86400000); }
export function somarDias(iso, n) {
  const d = paraData(iso);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function quando(iso, hojeIso) {
  const n = diasEntre(hojeIso, iso);
  if (n === 0) return 'hoje';
  if (n === 1) return 'amanhã';
  if (n === -1) return 'ontem';
  if (n > 1 && n < 7) return `${diaSemanaCurto(iso)} (${dataCurta(iso)})`;
  if (n < 0) return `há ${-n} dias`;
  return dataCurta(iso);
}
export function mmss(seg) {
  if (seg === null || seg === undefined || isNaN(seg)) return '—';
  const s = Math.max(0, Math.round(seg));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m >= 60) return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}
export function pct(c, n) { return n ? `${Math.round((100 * c) / n)}%` : '—'; }
export function plural(n, um, varios) { return `${n} ${n === 1 ? um : varios}`; }

// ---------- avisos ----------
export function toast(msg, tipo) {
  const box = document.getElementById('toasts');
  const t = h('div', { class: `toast${tipo === 'erro' ? ' erro' : ''}`, 'data-criado': String(Date.now()) }, msg);
  box.append(t);
  setTimeout(() => t.remove(), tipo === 'erro' ? 6000 : 3200);
}

export function erroToast(e) { toast(e && e.message ? e.message : String(e), 'erro'); }

// ---------- janelas ----------
// Pilha de janelas abertas: só a de cima responde ao Esc.
const pilhaModais = [];

export function modal({ titulo, corpo, acoes, largo, aoFechar, protegido }) {
  const anterior = document.activeElement;
  const eu = {};
  pilhaModais.push(eu);
  let fechado = false;
  const fechar = () => {
    if (fechado) return;
    fechado = true;
    fundo.remove();
    document.removeEventListener('keydown', teclas, true);
    const i = pilhaModais.indexOf(eu);
    if (i >= 0) pilhaModais.splice(i, 1);
    if (aoFechar) aoFechar();
    if (anterior && anterior.focus) anterior.focus();
  };
  // Fechar pelo Esc, pelo X ou clicando fora: se houver algo não salvo, avisa na primeira vez.
  let avisado = false;
  const tentarFechar = () => {
    if (protegido && !avisado && protegido()) {
      avisado = true;
      const aviso = h('div', { class: 'aviso-forte aviso', role: 'alert' }, 'Tem alterações que ainda não foram salvas. Para salvar, use o botão Salvar. Para descartar, feche de novo.');
      caixa.querySelector('.modal-corpo').prepend(aviso);
      aviso.scrollIntoView({ block: 'nearest' });
      return;
    }
    fechar();
  };
  const teclas = (ev) => {
    if (ev.key !== 'Escape' || pilhaModais[pilhaModais.length - 1] !== eu) return;
    ev.stopPropagation();
    tentarFechar();
  };
  const rodape = acoes && acoes.length ? h('div', { class: 'modal-rodape' }, acoes.map((a) => h('button', {
    class: `btn ${a.classe || ''}`,
    type: 'button',
    onclick: async (ev) => {
      if (a.onClick) {
        const r = await a.onClick(ev);
        if (r === false) return;
      }
      fechar();
    }
  }, a.texto))) : null;
  const caixa = h('div', { class: `modal${largo ? ' largo' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo },
    h('div', { class: 'modal-cab' }, h('h3', null, titulo), h('button', { class: 'x', type: 'button', 'aria-label': 'Fechar', onclick: tentarFechar }, icone('fechar'))),
    h('div', { class: 'modal-corpo' }, corpo),
    rodape);
  const fundo = h('div', { class: 'modal-fundo', onmousedown: (ev) => { if (ev.target === fundo) tentarFechar(); } }, caixa);
  document.body.append(fundo);
  document.addEventListener('keydown', teclas, true);
  const foco = caixa.querySelector('textarea, input, .btn-primaria, button:not(.x)');
  if (foco) setTimeout(() => foco.focus(), 30);
  return { fechar, caixa };
}

export function confirmar(titulo, texto, opcoes) {
  const o = opcoes || {};
  return new Promise((resolve) => {
    let ok = false;
    modal({
      titulo,
      corpo: h('p', { style: { margin: 0, color: 'var(--grafite-2)' } }, texto),
      acoes: [
        { texto: o.cancelar || 'Cancelar', classe: 'btn-sutil' },
        { texto: o.confirmar || 'Confirmar', classe: o.perigo ? 'btn-perigo' : 'btn-primaria', onClick: () => { ok = true; } }
      ],
      aoFechar: () => resolve(ok)
    });
  });
}

export async function copiarTexto(txt) {
  try {
    await navigator.clipboard.writeText(txt);
    return true;
  } catch (e) {
    const ta = h('textarea', { style: { position: 'fixed', left: '-9999px' } });
    ta.value = txt;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
    ta.remove();
    return ok;
  }
}

// Bolinha colorida do tipo de questão.
export const NOMES_TIPO = { nova: 'Nova', revisao: 'Revisão', irma: 'Irmã', livre: 'Livre', simulado: 'Simulado' };
export function bolhaTipo(tipo, extra) {
  return h('i', { class: `bolha-tipo t-${tipo}${extra ? ` ${extra}` : ''}`, title: NOMES_TIPO[tipo] || tipo });
}
export function chipTipo(tipo, texto) {
  return h('span', { class: `chip chip-${tipo}` }, texto || NOMES_TIPO[tipo] || tipo);
}

export function limpar(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

// Confirmação que exige digitar uma palavra (para ações que não têm volta).
export function confirmarDigitando(titulo, texto, palavra, rotuloBotao) {
  return new Promise((resolve) => {
    let ok = false;
    const entrada = h('input', { class: 'entrada', type: 'text', autocomplete: 'off', placeholder: palavra });
    const botao = h('button', { class: 'btn btn-perigo', type: 'button', disabled: true }, rotuloBotao || 'Confirmar');
    entrada.addEventListener('input', () => { botao.disabled = entrada.value.trim().toUpperCase() !== palavra; });
    const m = modal({
      titulo,
      corpo: h('div', { class: 'form' },
        h('p', { style: { margin: 0, color: 'var(--grafite-2)', fontSize: '15.5px' } }, texto),
        h('label', { class: 'campo' }, `Para confirmar, digite ${palavra}`, entrada)),
      aoFechar: () => resolve(ok)
    });
    const rodape = h('div', { class: 'modal-rodape' },
      h('button', { class: 'btn btn-sutil', type: 'button', onclick: () => m.fechar() }, 'Cancelar'),
      botao);
    botao.addEventListener('click', () => { ok = true; m.fechar(); });
    m.caixa.append(rodape);
    setTimeout(() => entrada.focus(), 40);
  });
}

// Botão "?" com o passo a passo da tela.
export function botaoAjuda(titulo, passos, observacao) {
  return h('button', {
    class: 'btn-ajuda', type: 'button', title: 'Como usar esta tela', 'aria-label': 'Como usar esta tela',
    onclick: () => modal({
      titulo,
      corpo: h('div', { class: 'form' },
        h('ol', { class: 'passos-ajuda' }, passos.map((p) => h('li', null, p))),
        observacao ? h('p', { class: 'ajuda', style: { margin: 0 } }, observacao) : null),
      acoes: [{ texto: 'Entendi', classe: 'btn-primaria' }]
    })
  }, '?');
}

// Aviso de bloqueio: explica por que uma ação não está disponível agora.
export function bloqueio(texto, ...extras) {
  return h('div', { class: 'bloqueado', role: 'note' }, icone('cadeado'), h('div', null, texto, extras.length ? h('div', { style: { marginTop: '8px' } }, extras) : null));
}
