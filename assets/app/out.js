// What the newer tools share: finding elements, a short message, printing pages and saving them as a PDF.
import { PdfWriter } from './pdf.js?v=ea27baa3';
import { grayPixels, rgbPixels } from './render.js?v=ea27baa3';

export const $ = (id) => document.getElementById(id);
export const PRINT_DPI = 300;

let toastTimer = 0;
export function toast(message) {
  const el = $('toast');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 5000);
}

/** Runs slow work with the button disabled and a progress text on it. */
export async function busy(button, working, work, failed) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = working;
  await new Promise((r) => setTimeout(r, 30));
  try {
    await work((i, n) => { button.textContent = n > 1 ? `${working} ${i}/${n}` : working; });
  } catch (err) {
    console.error(err);
    toast(failed);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

const blobOf = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/png'));

/** A canvas for one page at print quality. `draw(ctx, scale)` paints it; scale is pixels per point. */
export function pageCanvas(page, draw, dpi = PRINT_DPI) {
  const scale = dpi / 72;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(page.w * scale);
  canvas.height = Math.round(page.h * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  draw(ctx, canvas.width / page.w);
  return { canvas, ctx };
}

/** Prints `count` pages of one size. `render(i)` returns { canvas } for page i. */
export async function printPages(count, page, render, progress = () => {}) {
  const holder = $('print-root');
  holder.textContent = '';
  const urls = [];
  for (let i = 0; i < count; i++) {
    progress(i + 1, count);
    const { canvas } = render(i);
    const url = URL.createObjectURL(await blobOf(canvas));
    urls.push(url);
    const div = document.createElement('div');
    div.className = 'sheet';
    const img = new Image();
    img.src = url;
    await img.decode();
    div.append(img);
    holder.append(div);
  }
  const w = `${(page.w / 72).toFixed(4)}in`;
  const h = `${(page.h / 72).toFixed(4)}in`;
  $('print-style').textContent = `@page{size:${w} ${h};margin:0}@media print{#print-root .sheet{width:${w};height:${h}}}`;
  const cleanup = () => { urls.forEach((u) => URL.revokeObjectURL(u)); holder.textContent = ''; window.removeEventListener('afterprint', cleanup); };
  window.addEventListener('afterprint', cleanup);
  window.print();
}

/** Saves `count` pages as one PDF file. `render(i)` returns { canvas, ctx }; `texts(i)` (optional) the words of page i for the hidden text layer. */
export async function savePdf(count, page, render, filename, { colour = false, progress = () => {}, texts = null } = {}) {
  const pdf = new PdfWriter();
  for (let i = 0; i < count; i++) {
    progress(i + 1, count);
    const { canvas, ctx } = render(i);
    await pdf.addPage({ widthPt: page.w, heightPt: page.h, pxW: canvas.width, pxH: canvas.height, ...(colour ? { rgb: rgbPixels(ctx) } : { gray: grayPixels(ctx) }), texts: texts ? texts(i) : null });
    await new Promise((r) => setTimeout(r));
  }
  saveBlob(new Blob([pdf.finish()], { type: 'application/pdf' }), filename);
}

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Fits the preview canvas to its box and returns the scale (pixels per point). */
export function fitPreview(canvas, page, maxCssW = 760) {
  const box = canvas.parentElement.clientWidth - 28;
  const cssW = Math.max(160, Math.min(maxCssW, box));
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  // the style sheet scales the picture to the window (and keeps its shape); --w is the widest it may be shown
  canvas.style.setProperty('--w', `${cssW}px`);
  const zoom = document.getElementById('zoom');
  if (zoom) zoom.parentElement.hidden = page.h <= page.w * 1.1; // only a tall page is cut short by the window
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round((cssW * dpr * page.h) / page.w);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return { ctx, scale: canvas.width / page.w };
}

/** A measuring function for layouts, backed by a hidden canvas. */
export function measurer(family) {
  const ctx = document.createElement('canvas').getContext('2d');
  return (text, size, bold) => { ctx.font = `${bold ? 700 : 400} ${size}px ${family}`; return ctx.measureText(text).width; };
}

/** Reads a picture file into an <img>; rejects when the browser cannot open it. */
export function pictureFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('cannot open')); };
    img.src = url;
  });
}

export function debounced(fn) {
  let frame = 0;
  return () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fn); };
}
