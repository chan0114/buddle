// Lays out a paper document (title, paragraphs, tables) on pages and paints it.
// Everything is in points. A layout is a list of plain drawing steps ("ops"), so it can be tested without a canvas:
//   { k: 'text', x, y, text, size, bold, align, color }   y is the middle of the line
//   { k: 'rect', x, y, w, h, fill, stroke, color }        stroke is a line width
//   { k: 'line', x1, y1, x2, y2, w, color, dash }
//   { k: 'img', x, y, w, h, key }                         a picture, cut to fill the box
// `measure(text, size, bold)` returns the width of a text in points.
import { wrapLine } from './text.js?v=ea27baa3';

export const A4 = { w: 595.28, h: 841.89 };
export const LETTER = { w: 612, h: 792 };
export const PAPERS = { a4: A4, letter: LETTER };
export const MM = 72 / 25.4;

export const FACES = {
  gothic: '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans CJK KR", "Noto Sans KR", sans-serif',
  myeongjo: 'Batang, AppleMyungjo, "Noto Serif CJK KR", "Noto Serif KR", "Nanum Myeongjo", serif',
  sans: 'Arial, "Helvetica Neue", Helvetica, "Liberation Sans", sans-serif',
  serif: '"Times New Roman", Times, "Liberation Serif", "Noto Serif", serif',
};

const linesOf = (text, size, bold, maxW, measure) => String(text ?? '').split('\n')
  .flatMap((line) => (line.trim() === '' ? [''] : wrapLine(line, bold, size, Math.max(maxW, size), measure)));

const cellOf = (c) => (c && typeof c === 'object' ? c : { text: c ?? '' });

/** Lines of text set one under another in a box; returns the ops. `valign` is top or middle. */
function textIn(box, lines, { size, bold, align = 'left', lead, pad, valign = 'middle', color }) {
  const lineH = size * lead;
  const total = lines.length * lineH;
  const top = valign === 'top' ? box.y + pad : box.y + (box.h - total) / 2;
  const x = align === 'center' ? box.x + box.w / 2 : align === 'right' ? box.x + box.w - pad : box.x + pad;
  return lines.map((text, i) => ({ k: 'text', x, y: top + lineH * (i + 0.5), text, size, bold: !!bold, align, ...(color ? { color } : {}) })).filter((o) => o.text !== '');
}

/** A table measured: row heights, the cells with their boxes, and where it may be cut between pages. */
function measureTable(block, width, measure) {
  const size = block.size || 10.5;
  const pad = block.pad ?? 6;
  const lead = block.lead || 1.45;
  const minH = block.minH ?? 26;
  const total = block.cols.reduce((a, b) => a + b, 0);
  const xs = [0];
  for (const c of block.cols) xs.push(xs[xs.length - 1] + (c / total) * width);
  const n = block.cols.length;
  const taken = block.rows.map(() => new Array(n).fill(false));
  const cells = [];
  block.rows.forEach((row, r) => {
    let c = 0;
    for (const raw of row) {
      while (c < n && taken[r][c]) c++;
      if (c >= n) break;
      const cell = cellOf(raw);
      const cs = Math.min(cell.cs || 1, n - c);
      const rs = Math.min(cell.rs || 1, block.rows.length - r);
      for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) taken[i][j] = true;
      const w = xs[c + cs] - xs[c];
      const cellSize = cell.size || size;
      const bold = cell.bold ?? !!cell.head;
      const lines = cell.img ? [] : linesOf(cell.text, cellSize, bold, w - pad * 2, measure);
      const need = Math.max(cell.minH || 0, cell.img ? 0 : lines.length * cellSize * lead + pad * 2);
      cells.push({ cell, r, c, cs, rs, x: xs[c], w, lines, need, size: cellSize, bold });
      c += cs;
    }
  });
  const rowH = block.rows.map(() => minH);
  for (const k of cells) if (k.rs === 1) rowH[k.r] = Math.max(rowH[k.r], k.need);
  for (const k of cells) {
    if (k.rs === 1) continue;
    const have = rowH.slice(k.r, k.r + k.rs).reduce((a, b) => a + b, 0);
    if (k.need > have) rowH[k.r + k.rs - 1] += k.need - have;
  }
  // rows joined by a tall cell stay on one page
  const groups = [];
  for (let r = 0; r < rowH.length;) {
    let end = r;
    for (let i = r; i <= end; i++) for (const k of cells) if (k.r === i) end = Math.max(end, k.r + k.rs - 1);
    groups.push([r, end]);
    r = end + 1;
  }
  return { cells, rowH, groups, lead, pad, line: block.line ?? 0.7 };
}

function tableOps(m, block, x0, y0, from, to) {
  const ops = [];
  const top = (r) => y0 + m.rowH.slice(from, r).reduce((a, b) => a + b, 0);
  for (const k of m.cells) {
    if (k.r < from || k.r > to) continue;
    const box = { x: x0 + k.x, y: top(k.r), w: k.w, h: m.rowH.slice(k.r, k.r + k.rs).reduce((a, b) => a + b, 0) };
    if (k.cell.head) ops.push({ k: 'rect', ...box, fill: '#eeeeee' });
    if (k.cell.img) ops.push({ k: 'img', x: box.x + 1, y: box.y + 1, w: box.w - 2, h: box.h - 2, key: k.cell.img });
    if (!k.cell.open) ops.push({ k: 'rect', ...box, stroke: m.line });
    ops.push(...textIn(box, k.lines, { size: k.size, bold: k.bold, align: k.cell.align || (k.cell.head ? 'center' : 'left'), lead: m.lead, pad: m.pad, valign: k.cell.valign, color: k.cell.color }));
  }
  return ops;
}

/** One block that is never cut between pages: its height and a function that returns its ops at a given top. */
function solid(block, x0, width, measure) {
  if (block.t === 'gap') return { h: block.h, ops: () => [] };
  if (block.t === 'rule') return { h: block.h || 10, ops: (y) => [{ k: 'line', x1: x0, y1: y + (block.h || 10) / 2, x2: x0 + width, y2: y + (block.h || 10) / 2, w: block.w || 0.7 }] };
  if (block.t === 'title') {
    const size = block.size || 24;
    const h = size * 1.5 + (block.after ?? 18);
    return { h, ops: (y) => [{ k: 'text', x: x0 + width / 2, y: y + size * 0.75, text: block.text, size, bold: true, align: 'center' }] };
  }
  if (block.t === 'table') {
    const m = measureTable(block, width, measure);
    const h = m.rowH.reduce((a, b) => a + b, 0) + (block.after ?? 0);
    return { h, ops: (y) => tableOps(m, block, x0, y, 0, m.rowH.length - 1) };
  }
  if (block.t === 'group') {
    const parts = block.blocks.map((b) => solid(b, x0, width, measure));
    return { h: parts.reduce((a, p) => a + p.h, 0), ops: (y) => { let at = y; return parts.flatMap((p) => { const o = p.ops(at); at += p.h; return o; }); } };
  }
  // a paragraph (t: 'p') or a heading (t: 'h')
  const head = block.t === 'h';
  const size = block.size || (head ? 12 : 11);
  const bold = block.bold ?? head;
  const lead = block.lead || 1.7;
  const indent = block.indent || 0;
  const before = block.before ?? (head ? 10 : 0);
  const after = block.after ?? (head ? 4 : 6);
  const lines = linesOf(block.text, size, bold, width - indent, measure);
  const h = before + lines.length * size * lead + after;
  return { h, ops: (y) => textIn({ x: x0 + indent, y: y + before, w: width - indent, h: lines.length * size * lead }, lines, { size, bold, align: block.align || 'left', lead, pad: 0, valign: 'top', color: block.color }) };
}

/**
 * Sets the blocks on pages. Returns { pages: [ops], page, margin }.
 * Blocks: { t: 'title' | 'h' | 'p' | 'gap' | 'rule' | 'table' | 'group', ... } — a table is cut between rows when a page is full.
 */
export function layoutDoc(blocks, { page = A4, margin = 48, measure }) {
  const x0 = margin;
  const width = page.w - margin * 2;
  const bottom = page.h - margin;
  const pages = [[]];
  let y = margin;
  const next = () => { pages.push([]); y = margin; };
  const put = (h, ops) => {
    if (y + h > bottom + 0.01 && y > margin) next();
    pages[pages.length - 1].push(...ops(y));
    y += h;
  };
  for (const block of blocks) {
    if (!block) continue;
    if (block.t !== 'table') { const s = solid(block, x0, width, measure); put(s.h, s.ops); continue; }
    const m = measureTable(block, width, measure);
    for (const [from, to] of m.groups) {
      const h = m.rowH.slice(from, to + 1).reduce((a, b) => a + b, 0);
      put(h, (at) => tableOps(m, block, x0, at, from, to));
    }
    y += block.after ?? 0;
  }
  return { pages, page, margin };
}

/** Paints ops on a canvas context; `scale` is pixels per point. `images` maps a key to a picture. */
export function paintOps(ctx, ops, scale, { family = FACES.gothic, images = {}, ink = '#000' } = {}) {
  ctx.textBaseline = 'middle';
  for (const o of ops) {
    const color = o.color || ink;
    if (o.k === 'text') {
      ctx.font = `${o.bold ? 700 : 400} ${o.size * scale}px ${o.family || family}`;
      ctx.textAlign = o.align || 'left';
      ctx.fillStyle = color;
      ctx.fillText(o.text, o.x * scale, o.y * scale);
    } else if (o.k === 'rect') {
      if (o.fill) { ctx.fillStyle = o.fill; ctx.fillRect(o.x * scale, o.y * scale, o.w * scale, o.h * scale); }
      if (o.stroke) { ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, o.stroke * scale); ctx.setLineDash([]); ctx.strokeRect(o.x * scale, o.y * scale, o.w * scale, o.h * scale); }
    } else if (o.k === 'line') {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, (o.w || 0.7) * scale);
      ctx.setLineDash((o.dash || []).map((d) => d * scale));
      ctx.beginPath();
      ctx.moveTo(o.x1 * scale, o.y1 * scale);
      ctx.lineTo(o.x2 * scale, o.y2 * scale);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (o.k === 'poly') {
      ctx.beginPath();
      o.points.forEach(([px, py], i) => (i ? ctx.lineTo(px * scale, py * scale) : ctx.moveTo(px * scale, py * scale)));
      ctx.closePath();
      if (o.fill) { ctx.fillStyle = o.fill; ctx.fill(); }
      if (o.stroke) { ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, o.stroke * scale); ctx.setLineDash((o.dash || []).map((d) => d * scale)); ctx.stroke(); ctx.setLineDash([]); }
    } else if (o.k === 'img' && images[o.key]) {
      const img = images[o.key];
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      const fit = o.fit === 'inside' ? Math.min(o.w / iw, o.h / ih) : Math.max(o.w / iw, o.h / ih);
      const sw = Math.min(iw, o.w / fit);
      const sh = Math.min(ih, o.h / fit);
      const dw = sw * fit;
      const dh = sh * fit;
      ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, (o.x + (o.w - dw) / 2) * scale, (o.y + (o.h - dh) / 2) * scale, dw * scale, dh * scale);
    }
  }
}

/** Characters of a text set one under another (top to bottom), centred on x. Returns ops and the height used. */
export function verticalText(text, { x, y, size, gap = 0.12, bold = true, color, family }) {
  const step = size * (1 + gap);
  const ops = [];
  let at = y;
  for (const ch of String(text)) {
    if (ch === ' ') { at += step * 0.5; continue; }
    ops.push({ k: 'text', x, y: at + size / 2, text: ch, size, bold, align: 'center', ...(color ? { color } : {}), ...(family ? { family } : {}) });
    at += step;
  }
  return { ops, h: at - y - size * gap };
}

/** Height that verticalText will use for a text. */
export const verticalHeight = (text, size, gap = 0.12) => {
  let n = 0;
  for (const ch of String(text)) n += ch === ' ' ? 0.5 : 1;
  return Math.max(0, n * size * (1 + gap) - size * gap);
};
