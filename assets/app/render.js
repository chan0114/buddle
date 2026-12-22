// Draws one sheet of labels on a canvas. The same drawing is used for the on-screen preview,
// for printing and for the PDF, so what you see is what gets printed.
import { labelRect, perSheet } from './layout.js?v=00888b27';
import { fitText } from './text.js?v=00888b27';
import { encode } from './barcode.js?v=00888b27';
import { drawBadge, badgeFits, badgeParts } from './badge.js?v=00888b27';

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
 * @param slots    for each slot on the sheet, the lines to print ([{text, bold}]) or null for an empty label;
 *                 the list of lines may carry `code`: { type, value, place, show } for a barcode or QR code
 * @param style    { font, maxSize, align, pad, badge: { design, color, title } for a name badge design }
 *                 a list of lines may also carry `foot` (text for the bottom of a badge) and `footColor`
 * @param opts     { scale: pixels per point, outlines, nudgeX, nudgeY (points), guide: draw faint outlines for the preview only }
 * @returns { overflow: labels whose text had to be cut off, badCodes: values that cannot be made into the code,
 *            smallCodes: codes too small to scan reliably }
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
  // `track` is extra space between letters, as a share of the text size
  const measure = (text, size, bold, track = 0) => { ctx.font = fontOf(size, bold); return ctx.measureText(text).width + (track ? track * size * ([...text].length - 1) : 0); };
  const lineHeight = 1.22;
  let overflow = 0;
  let badCodes = 0;
  let smallCodes = 0;
  const safe = sheet.safe ?? SAFE;
  const logo = opts.logo && opts.logo.src ? opts.logo : null;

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
    const code = lines && lines.code && String(lines.code.value ?? '').trim() ? lines.code : null;
    if (!lines || (!lines.length && !code && !logo)) continue;

    const pad = Math.min(style.pad, r.w / 4, r.h / 4);
    const inset = sheet.round ? Math.min(r.w, r.h) * 0.146 : 0; // keeps text inside the circle
    // labels that touch the paper's edge get extra room on that side, so nothing lands where the printer cannot print
    const base = pad + inset;
    const li = Math.max(base, safe - r.x);
    const ri = Math.max(base, safe - (sheet.pageW - r.x - r.w));
    const ti = Math.max(base, safe - r.y);
    const bi = Math.max(base, safe - (sheet.pageH - r.y - r.h));
    let box = { x: r.x + li, y: r.y + ti, w: r.w - li - ri, h: r.h - ti - bi };

    ctx.save();
    outline(ctx, r, sheet.round);
    ctx.clip();
    let align = style.align;
    if (style.badge && style.badge.design && badgeFits(r, sheet.round)) {
      const b = drawBadge(ctx, r, style.badge, lines.foot || '', lines.footColor, fontOf);
      box = b.box;
      if (b.align) align = b.align;
    }
    if (logo) { // a logo or picture, the same on every label
      const p = placeLogo(box, logo.aspect, { place: logo.place, size: logo.size, align, alone: !lines.length && !code });
      if (p.w > 1 && p.h > 1) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(logo.src, p.x, p.y, p.w, p.h);
        box = p.text;
      }
    }
    ctx.fillStyle = '#000';
    if (code) {
      const sym = symbolOf(code);
      if (!sym) {
        badCodes++;
        if (guide) { // the preview marks a label whose value cannot be turned into this kind of code
          ctx.strokeStyle = '#d93025';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 2]);
          ctx.strokeRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
          ctx.setLineDash([]);
        }
      } else {
        const p = placeCode(sym, box, lines.length > 0, { place: code.place, show: code.show, align });
        drawCode(ctx, sym, p, family);
        if (p.small) smallCodes++;
        box = p.text;
      }
    }
    if (lines.length && box.w > 1 && box.h > 1) {
      const fit = fitText({ lines, boxW: box.w, boxH: box.h, maxSize: style.maxSize, minSize: 4, lineHeight, measure });
      if (fit.overflow) overflow++;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = align === 'center' ? 'center' : 'left';
      const sizeOf = (l) => fit.size * (l.scale || 1);
      const blockH = fit.lines.reduce((h, l) => h + sizeOf(l) * lineHeight, 0);
      const x = align === 'center' ? box.x + box.w / 2 : box.x;
      let y = box.y + Math.max(0, (box.h - blockH) / 2);
      for (const l of fit.lines) {
        const size = sizeOf(l);
        ctx.font = fontOf(size, l.bold);
        if (l.track) { // letter by letter, with the extra space between
          let at = align === 'center' ? x - measure(l.text, size, l.bold, l.track) / 2 : x;
          ctx.textAlign = 'left';
          for (const ch of l.text) { ctx.fillText(ch, at, y + size * 0.92); at += ctx.measureText(ch).width + l.track * size; }
          ctx.textAlign = align === 'center' ? 'center' : 'left';
        } else ctx.fillText(l.text, x, y + size * 0.92);
        y += size * lineHeight;
      }
    }
    ctx.restore();
  }
  if (outlines && style.badge && style.badge.design) {
    // where the colour of one badge meets the colour of the next, the cutting line is drawn again: white with black inside
    for (const [width, colour] of [[1.3, '#fff'], [0.45, '#000']]) {
      ctx.lineWidth = width;
      ctx.strokeStyle = colour;
      for (let i = 0; i < perSheet(sheet); i++) {
        const r = labelRect(sheet, i);
        if (!badgeFits(r, sheet.round)) continue;
        outline(ctx, r, false);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
  return { overflow, badCodes, smallCodes };
}

/**
 * Where a picture goes in the text box of a label, and the box that is left for the text.
 * `aspect` is the picture's width divided by its height; `size` is a percentage of the room it may take.
 * Beside the text it takes at most 45% of the width; above the text at most half the height.
 * With `alone` (nothing else on the label) it sits in the middle.
 */
export function placeLogo(box, aspect, { place = 'left', size = 80, align = 'left', alone = false } = {}) {
  const k = Math.min(Math.max(Number(size) || 0, 10), 100) / 100;
  const a = aspect > 0 ? aspect : 1;
  const gap = Math.min(6, box.w * 0.04);
  const within = (maxW, maxH) => { let h = maxH; let w = h * a; if (w > maxW) { w = maxW; h = w / a; } return { w, h }; };
  if (alone) {
    const { w, h } = within(box.w * k, box.h * k);
    return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h, text: { x: box.x, y: box.y, w: 0, h: 0 } };
  }
  if (place === 'top') {
    const { w, h } = within(box.w, box.h * 0.5 * k);
    return { x: align === 'center' ? box.x + (box.w - w) / 2 : box.x, y: box.y, w, h, text: { x: box.x, y: box.y + h + gap, w: box.w, h: Math.max(0, box.h - h - gap) } };
  }
  const { w, h } = within(box.w * 0.45, box.h * k);
  const right = place === 'right';
  return { x: right ? box.x + box.w - w : box.x, y: box.y + (box.h - h) / 2, w, h, text: { x: right ? box.x : box.x + w + gap, y: box.y, w: Math.max(0, box.w - w - gap), h: box.h } };
}

/**
 * One text size for a whole batch of badges, so that a short name does not print larger than its neighbours.
 * It is the size most badges can take: a few very long names still shrink further on their own badge.
 * Returns style.maxSize when there is nothing to even out.
 */
export function batchSize(ctx, sheet, items, style) {
  const family = FONTS[style.font] || FONTS.sans;
  const measure = (text, size, bold, track = 0) => { ctx.font = `${bold ? 700 : 400} ${size}px ${family}`; return ctx.measureText(text).width + (track ? track * size * ([...text].length - 1) : 0); };
  const r = labelRect(sheet, 0);
  const design = style.badge && style.badge.design && badgeFits(r, sheet.round) ? style.badge : null;
  const pad = Math.min(style.pad, r.w / 4, r.h / 4) + (sheet.round ? Math.min(r.w, r.h) * 0.146 : 0);
  const seen = new Map();
  const sizes = [];
  const step = Math.max(1, Math.floor(items.length / 400)); // a sample is enough for a very long list
  for (let i = 0; i < items.length; i += step) {
    const lines = items[i];
    if (!lines || !lines.length) continue;
    if (lines.code) return style.maxSize; // a code takes its own share of the label
    const box = design ? badgeParts(r, design, lines.foot || '').box : { w: r.w - pad * 2, h: r.h - pad * 2 };
    const key = lines.map((l) => l.text).join('\n') + '\n' + box.h;
    if (!seen.has(key)) seen.set(key, fitText({ lines, boxW: box.w, boxH: box.h, maxSize: style.maxSize, minSize: 4, lineHeight: 1.22, measure }).size);
    sizes.push(seen.get(key));
  }
  if (sizes.length < 2) return style.maxSize;
  sizes.sort((a, b) => a - b);
  const median = sizes[Math.floor(sizes.length / 2)];
  return Math.max(sizes[0], Math.round(median * 0.8 * 2) / 2);
}

// ---------- barcodes and QR codes on a label ----------

const symbols = new Map(); // working a code out once is enough: the same value is drawn again on every redraw
export function symbolOf(code) {
  const key = `${code.type}\u0001${code.value}`;
  if (!symbols.has(key)) {
    if (symbols.size > 5000) symbols.clear();
    symbols.set(key, encode(code.type, code.value));
  }
  return symbols.get(key);
}

const PRINT_DOTS = 300 / 72; // printed dots per point

/**
 * Where a code goes inside `box` (points), and the room that is left for the text.
 * A QR code keeps two clear modules around it and a barcode its quiet zones, inside the size returned here.
 * @param sym      from encode()
 * @param hasText  whether text is printed on the label as well
 * @param opts     { place: 'left' | 'top', show: print the value under a barcode, align: 'left' | 'center' }
 * @returns { x, y, w, h, module (points), barH, label (size of the value under the bars), text: box for the text, small }
 */
export function placeCode(sym, box, hasText, opts = {}) {
  const place = opts.place === 'top' ? 'top' : 'left';
  let w; let h; let module; let barH = 0; let label = 0;
  if (sym.kind === 'qr') {
    const side = Math.max(0, place === 'top' ? Math.min(box.w, hasText ? box.h * 0.6 : box.h) : Math.min(box.h, hasText ? box.w * 0.45 : box.w));
    w = side; h = side; module = side / (sym.size + 4);
  } else {
    const total = sym.bits.length + 2 * sym.quiet;
    const room = place === 'left' && hasText ? box.w * 0.58 : box.w;
    module = Math.min(room / total, 1.2); // no wider than 0.42 mm a module: larger adds nothing
    w = module * total;
    label = opts.show === false ? 0 : Math.min(Math.min(Math.max(module * 11, 7.5), 10), Math.max(5, box.h * 0.2));
    const tall = place === 'top' && hasText ? box.h * 0.58 : box.h;
    barH = Math.max(Math.min(tall - label * 1.25, Math.max(w * 0.4, 24)), 2);
    h = barH + label * 1.25;
  }
  // with the two clear modules inside a QR code, the text stays four modules away, as the standard asks
  const gap = hasText ? Math.max(3, Math.min(w, h) * 0.06, sym.kind === 'qr' ? module * 2 : 0) : 0;
  let x; let y; let text;
  if (place === 'top') {
    x = opts.align === 'center' || !hasText ? box.x + (box.w - w) / 2 : box.x;
    y = hasText ? box.y : box.y + (box.h - h) / 2;
    text = { x: box.x, y: box.y + h + gap, w: box.w, h: Math.max(0, box.h - h - gap) };
  } else {
    x = hasText ? box.x : box.x + (box.w - w) / 2;
    y = box.y + (box.h - h) / 2;
    text = { x: box.x + w + gap, y: box.y, w: Math.max(0, box.w - w - gap), h: box.h };
  }
  // thinner than three printed dots (a quarter of a millimetre) is where scanners start to fail
  return { x, y, w, h, module, barH, label, text, small: Math.floor(module * PRINT_DOTS + 1e-6) < 3 };
}

/** Draws the code with every module a whole number of pixels wide, so bars print with sharp, even edges. */
function drawCode(ctx, sym, p, family) {
  const t = ctx.getTransform();
  const k = t.a;
  let mod = p.module * k;
  if (mod >= 3) mod = Math.floor(mod); // on paper; the coarser preview keeps the true size instead
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  if (sym.kind === 'qr') {
    const side = mod * (sym.size + 4);
    const x0 = Math.round(p.x * k + t.e + (p.w * k - side) / 2 + 2 * mod);
    const y0 = Math.round(p.y * k + t.f + (p.h * k - side) / 2 + 2 * mod);
    const edge = (o, i) => Math.round(o + i * mod);
    for (let y = 0; y < sym.size; y++) {
      for (let x = 0; x < sym.size; x++) {
        if (!sym.modules[y][x]) continue;
        let end = x;
        while (end + 1 < sym.size && sym.modules[y][end + 1]) end++;
        ctx.fillRect(edge(x0, x), edge(y0, y), edge(x0, end + 1) - edge(x0, x), edge(y0, y + 1) - edge(y0, y));
        x = end;
      }
    }
  } else {
    const total = sym.bits.length + 2 * sym.quiet;
    const x0 = Math.round(p.x * k + t.e + (p.w * k - mod * total) / 2 + sym.quiet * mod);
    const top = Math.round(p.y * k + t.f);
    const bottom = Math.round((p.y + p.barH) * k + t.f);
    const edge = (i) => Math.round(x0 + i * mod);
    for (let i = 0; i < sym.bits.length; i++) {
      if (!sym.bits[i]) continue;
      let end = i;
      while (end + 1 < sym.bits.length && sym.bits[end + 1]) end++;
      ctx.fillRect(edge(i), top, edge(end + 1) - edge(i), bottom - top);
      i = end;
    }
  }
  ctx.restore();
  if (sym.kind === 'bars' && p.label) {
    ctx.fillStyle = '#000';
    ctx.font = `400 ${p.label}px ${family}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(sym.text, p.x + p.w / 2, p.y + p.barH + p.label, p.w);
  }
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

/** The picture as three bytes a pixel (red, green, blue), for a PDF page in colour. */
export function rgbPixels(ctx) {
  const { width, height } = ctx.canvas;
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; j < rgb.length; i += 4, j += 3) { rgb[j] = rgba[i]; rgb[j + 1] = rgba[i + 1]; rgb[j + 2] = rgba[i + 2]; }
  return rgb;
}
