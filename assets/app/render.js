// Draws one sheet of labels on a canvas. The same drawing is used for the on-screen preview,
// for printing and for the PDF, so what you see is what gets printed.
import { labelRect, perSheet } from './layout.js?v=f0a5c8f5';
import { fitText } from './text.js?v=f0a5c8f5';

export const FONTS = {
  sans: 'Arial, "Helvetica Neue", Helvetica, "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans CJK KR", "Noto Sans", sans-serif',
  serif: 'Georgia, "Times New Roman", Times, "Noto Serif", "Batang", serif',
  mono: '"Courier New", Courier, "Noto Sans Mono", monospace',
};

const SAFE = 12; // points (about 4 mm): most printers cannot print closer than this to the paper's edge

function outline(ctx, r, round) {
  ctx.beginPath();
  if (round) ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
  else ctx.rect(r.x, r.y, r.w, r.h);
}

/**
 * @param ctx      2D canvas context
 * @param sheet    sheet description in points (see layout.js)
 * @param slots    for each slot on the sheet, the lines to print ([{text, bold}]) or null for an empty label
 * @param style    { font, maxSize, align, pad }
 * @param opts     { scale: pixels per point, outlines, nudgeX, nudgeY (points), guide: draw faint outlines for the preview only }
 * @returns number of labels whose text had to be cut off
 */
export function drawSheet(ctx, sheet, slots, style, opts) {
  const { scale, outlines = false, guide = false, nudgeX = 0, nudgeY = 0 } = opts;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(scale, 0, 0, scale, nudgeX * scale, nudgeY * scale);

  const family = FONTS[style.font] || FONTS.sans;
  const fontOf = (size, bold) => `${bold ? 700 : 400} ${size}px ${family}`;
  const measure = (text, size, bold) => { ctx.font = fontOf(size, bold); return ctx.measureText(text).width; };
  const lineHeight = 1.22;
  let overflow = 0;

  for (let i = 0; i < perSheet(sheet); i++) {
    const r = labelRect(sheet, i);
    if (outlines || guide) {
      outline(ctx, r, sheet.round);
      ctx.lineWidth = outlines ? 0.5 : 0.6;
      ctx.strokeStyle = outlines ? '#000' : '#c9d1e0';
      if (guide && !outlines) ctx.setLineDash([3, 2]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const lines = slots[i];
    if (!lines || !lines.length) continue;

    const pad = Math.min(style.pad, r.w / 4, r.h / 4);
    const inset = sheet.round ? Math.min(r.w, r.h) * 0.146 : 0; // keeps text inside the circle
    // labels that touch the paper's edge get extra room on that side, so nothing lands where the printer cannot print
    const base = pad + inset;
    const li = Math.max(base, SAFE - r.x);
    const ri = Math.max(base, SAFE - (sheet.pageW - r.x - r.w));
    const ti = Math.max(base, SAFE - r.y);
    const bi = Math.max(base, SAFE - (sheet.pageH - r.y - r.h));
    const boxW = r.w - li - ri;
    const boxH = r.h - ti - bi;
    const fit = fitText({ lines, boxW, boxH, maxSize: style.maxSize, minSize: 4, lineHeight, measure });
    if (fit.overflow) overflow++;

    ctx.save();
    outline(ctx, r, sheet.round);
    ctx.clip();
    ctx.fillStyle = '#000';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = style.align === 'center' ? 'center' : 'left';
    const step = fit.size * lineHeight;
    const blockH = fit.lines.length * step;
    const x = style.align === 'center' ? r.x + li + boxW / 2 : r.x + li;
    let y = r.y + ti + Math.max(0, (boxH - blockH) / 2) + fit.size * 0.92;
    for (const l of fit.lines) {
      ctx.font = fontOf(fit.size, l.bold);
      ctx.fillText(l.text, x, y);
      y += step;
    }
    ctx.restore();
  }
  ctx.restore();
  return overflow;
}

/** One byte per pixel (0 black, 255 white) from a canvas that holds black text on white. */
export function grayPixels(ctx) {
  const { width, height } = ctx.canvas;
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const gray = new Uint8Array(width * height);
  for (let i = 0, j = 0; j < gray.length; i += 4, j++) {
    gray[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  }
  return gray;
}
