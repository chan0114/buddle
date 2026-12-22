// Drawing steps for two Korean paper customs: the money envelope for a wedding or a funeral, and the 지방 (paper tablet) for a memorial rite.
// Pure: sizes in points, results are ops for paper.js. Text runs from top to bottom.
import { MM, verticalHeight, verticalText } from './paper.js?v=41c4e230';

const move = (ops, dx, dy) => ops.map((o) => (o.k === 'line' ? { ...o, x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy } : o.k === 'poly' ? { ...o, points: o.points.map(([x, y]) => [x + dx, y + dy]) } : { ...o, x: o.x + dx, y: o.y + dy }));
export const shifted = move;

/**
 * The two faces of a money envelope held upright. Returns { front, back } as ops inside a box of w × h.
 * phrase: the words on the front (a space makes a small gap). name / org: the giver, written small.
 * nameAt: 'back' or 'front' — the face that carries the name, at its lower left.
 */
export function giftFaces({ w, h, phrase, name = '', org = '', nameAt = 'back', family }) {
  const front = [];
  const back = [];
  const gap = 0.3;
  const size = Math.min(w * 0.27, (h * 0.5) / Math.max(1, verticalHeight(phrase, 1, gap)));
  const ph = verticalHeight(phrase, size, gap);
  front.push(...verticalText(phrase, { x: w / 2, y: h * 0.47 - ph / 2, size, gap, family }).ops);

  const target = nameAt === 'front' ? front : back;
  const bottom = h * 0.9;
  const nsize = name ? Math.min(w * 0.135, (h * 0.34) / Math.max(1, verticalHeight(name, 1, 0.14))) : w * 0.135;
  const nx = w * 0.2;
  if (name) target.push(...verticalText(name, { x: nx, y: bottom - verticalHeight(name, nsize, 0.14), size: nsize, gap: 0.14, bold: false, family }).ops);
  if (org) {
    const osize = Math.min(nsize * 0.74, (h * 0.42) / Math.max(1, verticalHeight(org, 1, 0.12)));
    const oy = bottom - verticalHeight(name || ' ', nsize, 0.14) - osize * 0.2 - verticalHeight(org, osize, 0.12) * 0.55;
    target.push(...verticalText(org, { x: nx + nsize * 1.25, y: Math.max(h * 0.3, oy), size: osize, gap: 0.12, bold: false, family }).ops);
  }
  return { front, back };
}

/** Outline of an envelope face, with the flap line on the back. */
export function faceOutline(w, h, { flap = false } = {}) {
  const ops = [{ k: 'rect', x: 0, y: 0, w, h, stroke: 0.8, color: '#9aa1ab' }];
  if (flap) ops.push({ k: 'line', x1: 0, y1: h * 0.12, x2: w, y2: h * 0.12, w: 0.6, color: '#c2c7cf' });
  return ops;
}

export const JIBANG = { w: 60 * MM, h: 220 * MM };

/**
 * One 지방: an upright slip with its two top corners cut off. columns: one text, or two for a couple (the first is drawn on the left).
 * Returns ops inside a box of w × h; `outline` draws the cutting line.
 */
export function jibangOps({ columns, w = JIBANG.w, h = JIBANG.h, outline = true, family }) {
  const ops = [];
  const c = w * 0.17;
  if (outline) ops.push({ k: 'poly', points: [[c, 0], [w - c, 0], [w, c], [w, h], [0, h], [0, c]], stroke: 0.6, color: '#9aa1ab', dash: [3, 2.5] });
  const cols = columns.filter(Boolean);
  const gap = 0.16;
  const top = h * 0.085;
  const room = h * 0.86;
  const longest = Math.max(1, ...cols.map((t) => verticalHeight(t, 1, gap)));
  const size = Math.min(cols.length > 1 ? w * 0.27 : w * 0.34, room / longest);
  const xs = cols.length > 1 ? [w * 0.29, w * 0.71] : [w / 2];
  cols.forEach((text, i) => ops.push(...verticalText(text, { x: xs[i], y: top, size, gap, family }).ops));
  return ops;
}

/** Places slips of one size on A4 pages, `across` to a row, with room between them. Returns pages of ops. */
export function tileSlips(slips, page, { w, h, across = 3, gap = 5 * MM }) {
  const perRow = Math.max(1, Math.min(across, Math.floor((page.w - 10 * MM + gap) / (w + gap))));
  const rows = Math.max(1, Math.floor((page.h - 10 * MM + gap) / (h + gap)));
  const perPage = perRow * rows;
  const pages = [];
  for (let i = 0; i < slips.length; i += perPage) {
    const chunk = slips.slice(i, i + perPage);
    const ops = [];
    chunk.forEach((slip, j) => {
      const inRow = Math.min(perRow, chunk.length - Math.floor(j / perRow) * perRow);
      const rowW = inRow * w + (inRow - 1) * gap;
      const usedRows = Math.ceil(chunk.length / perRow);
      const x = (page.w - rowW) / 2 + (j % perRow) * (w + gap);
      const y = (page.h - (usedRows * h + (usedRows - 1) * gap)) / 2 + Math.floor(j / perRow) * (h + gap);
      ops.push(...move(slip, x, y));
    });
    pages.push(ops);
  }
  return pages.length ? pages : [[]];
}

/** Fills a wording pattern: {title} is the rank or office, {clan} the family seat and surname, {name} a given name. */
export function fillPattern(pattern, parts) {
  return pattern.replace(/\{(title|clan|name)\}/g, (_, k) => parts[k] ?? '');
}

/** "김해 김씨", "김해김", "김해 김" → "김해김" (the key of the clan table). */
export const clanKey = (text) => String(text || '').replace(/\s+/g, '').replace(/씨$/, '');
