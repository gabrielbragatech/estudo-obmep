// Mostra recortes das provas oficiais (PDF) com o PDF.js embutido.
import * as pdfjsLib from '../vendor/pdfjs/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

const documentos = new Map();

export function carregarPdf(arquivo) {
  const url = `/${arquivo}`;
  if (!documentos.has(url)) {
    const p = pdfjsLib.getDocument({
      url,
      cMapUrl: '/vendor/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
      disableRange: true,
      isEvalSupported: false
    }).promise.catch((e) => {
      documentos.delete(url);
      throw e;
    });
    documentos.set(url, p);
  }
  return documentos.get(url);
}

// pecas: [[pagina, x0, y0, x1, y1], ...] em frações da página.
// escala: pixels de tela por ponto do PDF; limitada pela largura disponível.
export async function desenharRecorte(alvo, arquivo, pecas, opcoes) {
  const o = opcoes || {};
  const doc = await carregarPdf(arquivo);
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const telas = [];
  let larguraMax = 0;
  const medidas = [];
  for (const [p, x0, y0, x1, y1] of pecas) {
    const pagina = await doc.getPage(p);
    const vp1 = pagina.getViewport({ scale: 1 });
    const wPt = (x1 - x0) * vp1.width;
    const hPt = (y1 - y0) * vp1.height;
    medidas.push({ pagina, vp1, x0, y0, wPt, hPt });
    larguraMax = Math.max(larguraMax, wPt);
  }
  let escala = o.escala || 1.8;
  if (o.ajustar !== false && o.larguraDisponivel && larguraMax * escala > o.larguraDisponivel) escala = o.larguraDisponivel / larguraMax;
  for (const m of medidas) {
    const e = escala * dpr;
    const vp = m.pagina.getViewport({ scale: e });
    const tela = document.createElement('canvas');
    tela.className = 'pdf';
    tela.width = Math.ceil(m.wPt * e);
    tela.height = Math.ceil(m.hPt * e);
    tela.style.width = `${Math.round(m.wPt * escala)}px`;
    tela.style.height = `${Math.round(m.hPt * escala)}px`;
    const ctx = tela.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, tela.width, tela.height);
    await m.pagina.render({
      canvasContext: ctx,
      viewport: vp,
      transform: [1, 0, 0, 1, -m.x0 * vp.width, -m.y0 * vp.height]
    }).promise;
    telas.push(tela);
  }
  alvo.replaceChildren(...telas);
  return { escala };
}

// Páginas inteiras (modo prova do simulado e "ver página inteira").
export async function desenharPaginas(alvo, arquivo, opcoes) {
  const o = opcoes || {};
  const doc = await carregarPdf(arquivo);
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const lista = o.paginas || Array.from({ length: doc.numPages }, (_, i) => i + 1);
  alvo.replaceChildren();
  for (const n of lista) {
    const pagina = await doc.getPage(n);
    const vp1 = pagina.getViewport({ scale: 1 });
    const escala = o.largura ? o.largura / vp1.width : (o.escala || 1.3);
    const vp = pagina.getViewport({ scale: escala * dpr });
    const tela = document.createElement('canvas');
    tela.className = 'pdf pagina';
    tela.width = Math.ceil(vp.width);
    tela.height = Math.ceil(vp.height);
    tela.style.width = `${Math.round(vp1.width * escala)}px`;
    tela.style.height = `${Math.round(vp1.height * escala)}px`;
    tela.dataset.pagina = String(n);
    alvo.append(tela);
    const ctx = tela.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, tela.width, tela.height);
    await pagina.render({ canvasContext: ctx, viewport: vp }).promise;
  }
}
