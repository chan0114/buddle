// Sheet geometry. Everything here works in PDF points (1/72 inch) and has no browser dependencies.

export const PAPER = {
  letter: { w: 612, h: 792, css: '8.5in 11in' },
  a4: { w: 595.2756, h: 841.8898, css: '210mm 297mm' },
};

const UNIT = { in: 72, mm: 72 / 25.4 };

/** Turns a catalog entry (inches or millimetres) into a sheet description in points. */
export function toPoints(spec) {
  const u = UNIT[spec.unit];
  // a roll label printer has no A4 or Letter: the paper is whatever the label is
  const paper = spec.paper === 'custom' ? { w: (Number(spec.pageW) || 0) * (u || 0), h: (Number(spec.pageH) || 0) * (u || 0) } : PAPER[spec.paper];
  if (!u || !paper) throw new Error('Unknown unit or paper: ' + spec.unit + ' / ' + spec.paper);
  return {
    id: spec.id,
    paper: spec.paper,
    pageW: paper.w,
    pageH: paper.h,
    cols: spec.cols,
    rows: spec.rows,
    w: spec.w * u,
    h: spec.h * u,
    left: spec.left * u,
    top: spec.top * u,
    hPitch: (spec.hPitch ?? spec.w) * u,
    vPitch: (spec.vPitch ?? spec.h) * u,
    round: spec.shape === 'round',
    cut: !!spec.cut, // not a label sheet: cards printed on plain paper and cut out along the printed lines
    // how close to the paper's edge text may go: an office printer leaves about 4 mm, a roll label printer hardly anything
    safe: spec.paper === 'custom' && Math.min(paper.w, paper.h) < 340 ? 4 : 12,
  };
}

/** Builds a catalog-style entry from the numbers a person types for a sheet that is not listed. */
export function customSpec({ paper, unit, cols, rows, w, h, top, left, gapX = 0, gapY = 0, pw = 0, ph = 0 }) {
  return { id: 'custom', paper, unit, cols, rows, w, h, top, left, hPitch: w + gapX, vPitch: h + gapY, ...(paper === 'custom' ? { pageW: pw, pageH: ph } : {}) };
}

/** The paper size the way CSS writes it, for @page and for the printed image. */
export function pageCss(spec) {
  if (spec.paper === 'custom') {
    const unit = spec.unit === 'in' ? 'in' : 'mm';
    const n = (v) => String(Math.round((Number(v) || 0) * 1000) / 1000) + unit;
    return { size: `${n(spec.pageW)} ${n(spec.pageH)}`, w: n(spec.pageW), h: n(spec.pageH) };
  }
  const [w, h] = PAPER[spec.paper].css.split(' ');
  return { size: PAPER[spec.paper].css, w, h };
}

export const perSheet = (s) => s.cols * s.rows;

/** Position of the label in slot `index`, counting left to right, then top to bottom. */
export function labelRect(s, index) {
  const col = index % s.cols;
  const row = Math.floor(index / s.cols);
  return { x: s.left + col * s.hPitch, y: s.top + row * s.vPitch, w: s.w, h: s.h };
}

/** How many sheets `total` labels need when the first sheet starts at label number `startAt`. */
export function paginate(total, per, startAt = 1) {
  const skip = Math.min(Math.max(Math.floor(startAt) - 1 || 0, 0), per - 1);
  return { skip, pages: Math.max(1, Math.ceil((total + skip) / per)) };
}

/** The item index printed in each slot of a page, or -1 for a slot that stays empty. */
export function slotsForPage(page, total, per, skip) {
  const out = [];
  for (let slot = 0; slot < per; slot++) {
    const item = page * per + slot - skip;
    out.push(item >= 0 && item < total ? item : -1);
  }
  return out;
}

/** Problems with a sheet description; an empty list means the grid fits the page. */
export function checkSpec(s) {
  const problems = [];
  const eps = 0.05;
  // from 10 mm to about 450 mm a side: smaller is no paper, larger no browser can draw at print quality
  if (!(s.pageW >= 28 && s.pageH >= 28 && s.pageW <= 1280 && s.pageH <= 1280)) problems.push('page');
  if (!(s.cols >= 1 && s.rows >= 1 && Number.isInteger(s.cols) && Number.isInteger(s.rows))) problems.push('grid');
  if (!(s.w > 0 && s.h > 0)) problems.push('size');
  if (s.left < -eps || s.top < -eps) problems.push('margin');
  if (s.hPitch < s.w - eps || s.vPitch < s.h - eps) problems.push('overlap');
  const right = s.left + (s.cols - 1) * s.hPitch + s.w;
  const bottom = s.top + (s.rows - 1) * s.vPitch + s.h;
  if (right > s.pageW + eps) problems.push('wide');
  if (bottom > s.pageH + eps) problems.push('tall');
  return problems;
}

/** Right and bottom margins, used to check that a catalog entry is centred the way real sheets are. */
export function farMargins(s) {
  return {
    right: s.pageW - (s.left + (s.cols - 1) * s.hPitch + s.w),
    bottom: s.pageH - (s.top + (s.rows - 1) * s.vPitch + s.h),
  };
}

/**
 * For cards that are cut out of plain paper: as many as fit, centred on the page, with at least `margin` left around them.
 * All lengths in the same unit. Returns { cols, rows, left, top }, or null when not even one fits.
 */
export function fitCards({ pageW, pageH, w, h, gapX = 0, gapY = 0, margin = 0 }) {
  if (!(w > 0) || !(h > 0)) return null;
  const count = (page, size, gap) => Math.floor((page - 2 * margin + gap + 1e-9) / (size + gap));
  const cols = count(pageW, w, gapX);
  const rows = count(pageH, h, gapY);
  if (cols < 1 || rows < 1) return null;
  return { cols, rows, left: (pageW - cols * w - (cols - 1) * gapX) / 2, top: (pageH - rows * h - (rows - 1) * gapY) / 2 };
}
