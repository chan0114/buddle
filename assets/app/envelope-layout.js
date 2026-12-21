// Where things go on an envelope. Works in PDF points (1/72 inch) and has no browser dependencies.
// An envelope is described the way it is read: W is the long side, H the short side.

const UNIT = { in: 72, mm: 72 / 25.4 };

/** Turns a catalog entry or a typed size into points. The long side always becomes the width. */
export function envelopePoints(spec) {
  const u = UNIT[spec.unit];
  if (!u) throw new Error('Unknown unit: ' + spec.unit);
  const a = spec.w * u;
  const b = spec.h * u;
  return { id: spec.id, W: Math.max(a, b), H: Math.min(a, b) };
}

/** Problems with a typed size; an empty list means it can be printed. */
export function checkEnvelope(env) {
  const problems = [];
  if (!(env.W > 0 && env.H > 0)) problems.push('size');
  else {
    if (env.H < 2.5 * 72) problems.push('small'); // smaller than any mailable envelope
    if (env.W > 20 * 72) problems.push('large');
  }
  return problems;
}

const MM = 72 / 25.4;
// Postal rules the addresses are kept inside.
//
// Korea Post, standard envelopes (the diagram in "통상우편물의 규격요건 및 외부기재사항"):
// - sender: top left, starting 10 mm from the left edge, inside the top 40 mm; its postal code goes under it
// - stamp: the top right corner, 74 mm wide and 40 mm high
// - recipient: a block 120 mm wide that ends 20 mm from the right edge, under the top 40 mm;
//   the postal code goes under the address and name with at least 4 mm between them
// - the strip 17 mm high along the bottom stays empty for sorting machines
// - the postal code: under the address and name, inside the width of the recipient's area, outside the strip,
//   and ending 20 mm from the right edge ("우편번호 오른쪽 끝에서 20mm"). Korea Post's recommended print layout
//   ("일반봉투 규격안") shows the same: the postal code flush right just above the strip, and the address lines
//   above it as one block in the lower right.
//
// Universal Postal Union (the rule most countries that use DL and C envelopes follow, and the one the Korean
// diagram is built on): the address at least 40 mm from the top, at least 15 mm from the right and bottom edges,
// and no further than 140 mm from the right edge (Convention Manual 2025, article 17-111, for standardized small
// letters up to 165 x 245 mm; the stamp area is 74 x 40 mm in the top right, and a strip 15 mm high and 140 mm long
// at the bottom right stays empty). The Korean block satisfies all of it, so zone 'upu' uses it. Deutsche Post
// (Lesezone 40 mm from the top and 15 mm from the sides, Codierzone 150 x 15 mm, address on the right) and Royal Mail
// (15 mm from the top and sides, 18 mm from the bottom, return address top left and 75 mm clear of the right edge)
// are satisfied by the same block.
//
// USPS, letter-size mail (DMM 202.2.1, Publication 25): the address belongs in the "OCR read area", between
// 5/8 in and 2-3/4 in from the bottom edge, 1/2 in from the left and (recommended) 3/4 in from the right;
// other printing, such as the return address, stays above it.
export const KR = { left: 10 * MM, top: 40 * MM, stampW: 74 * MM, recFromRight: 140 * MM, right: 20 * MM, strip: 17 * MM, zipGap: 4 * MM, blockMin: 80 * MM, maxW: 240 * MM, maxH: 135 * MM };
const BOTTOM_CLEAR = 20 * MM; // clears the Korean strip (17 mm) and the USPS limit (5/8 in)
const RIGHT_CLEAR = 15 * MM;
const USPS_LETTER_MAX = 6.125 * 72;
const USPS_READ_TOP = 2.75 * 72;
const USPS_RIGHT = 0.75 * 72;

/** True for the envelopes the Korea Post diagram is drawn for (up to 235 x 130 mm, with its tolerance). */
export const isKrStandard = (env) => env.W <= KR.maxW && env.H <= KR.maxH;
/** True for what the UPU calls standardized small letters (up to 165 x 245 mm, 2 mm tolerance): its address rule covers them. */
export const isUpuStandard = (env) => env.W <= 247 * MM && env.H <= 167 * MM;
/** True for the letters the USPS read area applies to. */
export const isUspsLetter = (env) => env.H <= 6.125 * 72;

/**
 * The areas the postal rules name, for showing in the preview. Each is { x, y, w, h } in points, or missing.
 * zone: 'kr' | 'upu' | 'usps'
 */
export function postalAreas(env, zone) {
  const { W, H } = env;
  if ((zone === 'kr' && isKrStandard(env)) || (zone === 'upu' && isUpuStandard(env))) {
    const right = zone === 'kr' ? KR.right : 15 * MM;
    const bottom = zone === 'kr' ? KR.strip : 15 * MM;
    const x = Math.max(0, W - KR.recFromRight);
    return {
      stamp: { x: W - KR.stampW, y: 0, w: KR.stampW, h: KR.top },
      from: { x: 0, y: 0, w: W - KR.stampW, h: KR.top },
      to: { x, y: KR.top, w: W - right - x, h: H - bottom - KR.top },
      strip: zone === 'kr' ? { x: 0, y: H - KR.strip, w: W, h: KR.strip } : undefined,
    };
  }
  if (zone === 'usps' && isUspsLetter(env)) return { read: { x: 36, y: H - 2.75 * 72, w: W - 72, h: 2.75 * 72 - 0.625 * 72 } };
  return {};
}

/**
 * Boxes for the return address (top left) and the recipient.
 * opts: { align: 'left' | 'center', zone: 'kr' | 'upu' | 'usps' | nothing, recLeft: fraction of the width, dx, dy: points }
 */
export function layoutEnvelope(env, opts = {}) {
  const { W, H } = env;
  const kr = opts.zone === 'kr';
  const block = kr || opts.zone === 'upu'; // the recipient goes in the block on the right
  const usps = opts.zone === 'usps' && H <= USPS_LETTER_MAX;
  const standard = kr ? isKrStandard(env) : opts.zone === 'upu' && isUpuStandard(env); // the rule's own envelopes
  const margin = Math.max(0.3 * 72, H * 0.07); // also keeps clear of the part of the paper a printer cannot reach
  const dx = opts.dx || 0;
  const dy = opts.dy || 0;
  const left = kr ? Math.max(margin, KR.left) : margin;
  const ret = { x: left, y: margin, w: W * 0.38 - left, h: H * 0.26 };
  if (block && standard) ret.h = Math.min(ret.h, KR.top - margin); // the sender stays inside the top 40 mm
  if (usps) ret.h = Math.max(Math.min(ret.h, H - USPS_READ_TOP - margin), 36); // and above the read area, where there is room
  const center = opts.align === 'center';

  // top and bottom of the recipient's box
  const low = Math.max(margin, BOTTOM_CLEAR);
  let bottom = H - low;
  let top = usps ? H - USPS_READ_TOP : Math.max(H * 0.38, KR.top);
  top = Math.max(top, margin);
  if (center && !block) top = Math.max(top, ret.y + ret.h + 4); // a centred address must not run into the return address
  if (bottom - top < 0.9 * 72) { top = Math.max(margin, Math.min(H * 0.4, H - low - 0.9 * 72)); bottom = H - Math.min(low, margin); } // a very small envelope
  const h = bottom - top;
  top = Math.min(Math.max(top + dy, margin), H - margin - h);

  const right = Math.max(margin, block ? KR.right : usps ? USPS_RIGHT : RIGHT_CLEAR);
  let rec;
  if (block) {
    // the recipient's block of the diagram; a centred address is centred inside it
    // on envelopes larger than the diagram's the block keeps the same share of the width
    const big = !standard;
    const x = Math.min(Math.max((big ? Math.min(W - KR.recFromRight, W * 0.5) : W - KR.recFromRight) + dx, margin), W - right - 72);
    const xr = Math.min(Math.max(W - right + dx, x + 72), W - margin);
    // The lines are set as one block that ends at the right end of the area, the way printed envelopes look:
    // a short address sits in the lower right, a long one grows to the left. On the envelopes of the Korean
    // diagram the block also sits at the bottom of the area, right above the strip.
    rec = { x, y: top, w: xr - x, h, center, anchor: center ? undefined : 'right', minW: big ? Math.max(KR.blockMin, W * 0.38) : KR.blockMin, low: kr && !big };
  } else if (center) {
    const w = W * 0.7;
    const x = Math.min(Math.max((W - w) / 2 + dx, margin), W - margin - w);
    rec = { x, y: top, w, h, center: true };
  } else {
    const x = Math.min(Math.max(W * (opts.recLeft ?? 0.4) + dx, margin), W - right - 72);
    rec = { x, y: top, w: W - right - x, h, center: false };
  }
  return { margin, ret, rec };
}

/** A sensible largest text size for the recipient on an envelope of this height. */
export const defaultAddressSize = (H) => Math.round(Math.min(Math.max(H * 0.045, 11), 18));
/** The return address is set smaller than the recipient. */
export const returnSizeFor = (addressSize) => Math.round(Math.min(Math.max(addressSize * 0.75, 8), 12));

/** Page size for printing: landscape as read, or turned a quarter for printers that feed envelopes short edge first. */
export function pageSize(env, orient) {
  return orient === 'landscape' ? { w: env.W, h: env.H } : { w: env.H, h: env.W };
}

// ---------- an envelope cut and folded from a sheet of plain paper ----------

export const PAPERS = {
  a4: { id: 'a4', name: 'A4', w: 210 * MM, h: 297 * MM },
  letter: { id: 'letter', name: 'Letter', w: 612, h: 792 },
  b4: { id: 'b4', name: 'B4', w: 257 * MM, h: 364 * MM },
  a3: { id: 'a3', name: 'A3', w: 297 * MM, h: 420 * MM },
  tabloid: { id: 'tabloid', name: 'Tabloid', w: 792, h: 1224 },
};
// edge: kept clear because printers cannot reach the rim of the paper. gap: how far the back stops below the top fold.
const FOLD = { edge: 6 * MM, tab: 12 * MM, tabMin: 9 * MM, gap: 8 * MM, flapMin: 22 * MM, note: 11 * MM };

// The shape laid out on a page pw wide and ph high, or the largest envelope that page can hold.
function netOn(env, pw, ph) {
  const { W, H } = env;
  const availW = pw - 2 * FOLD.edge;
  const availH = ph - 2 * FOLD.edge;
  const maxW = availW - 2 * FOLD.tabMin;
  const maxH = (availH - FOLD.flapMin + FOLD.gap) / 2;
  if (W > maxW + 0.01 || H > maxH + 0.01) return { fits: false, maxW, maxH };
  const tab = Math.min(FOLD.tab, (availW - W) / 2);
  const back = H - FOLD.gap;
  const flap = Math.min(H * 0.4, availH - H - back); // always overlaps the back by 14 mm or more
  const total = flap + H + back;
  const note = availH - total >= FOLD.note ? FOLD.note : 0; // room under the shape for the steps
  const x = (pw - W) / 2;
  const y0 = FOLD.edge + (availH - note - total) / 2;
  const yF = y0 + flap; // top fold
  const yB = yF + H; // bottom fold
  const yE = yB + back;
  const fi = Math.min(W * 0.1, flap * 0.7); // the flap narrows towards its edge
  const c = 2 * MM; // the tabs stop short of the corners
  const ts = tab * 0.6;
  const bi = 3 * MM; // the back narrows a little, so it does not stick out at the sides
  const cut = [
    [x + fi, y0], [x + W - fi, y0], [x + W, yF],
    [x + W, yF + c], [x + W + tab, yF + c + ts], [x + W + tab, yB - c - ts], [x + W, yB - c], [x + W, yB],
    [x + W - bi, yE], [x + bi, yE], [x, yB],
    [x, yB - c], [x - tab, yB - c - ts], [x - tab, yF + c + ts], [x, yF + c], [x, yF],
  ];
  return {
    fits: true, cut, flap, back, tab,
    front: { x, y: yF, w: W, h: H },
    folds: [[x, yF, x + W, yF], [x, yB, x + W, yB], [x, yF + c, x, yB - c], [x + W, yF + c, x + W, yB - c]],
    tabs: [{ x: x - tab, y: yF + c, w: tab, h: H - 2 * c }, { x: x + W, y: yF + c, w: tab, h: H - 2 * c }],
    note: note ? { x: FOLD.edge, y: ph - FOLD.edge - note, w: availW, h: note } : null,
  };
}

/**
 * The sheet for making an envelope out of plain paper: the front of the envelope in the middle, the closing flap
 * above it, the back below it and a glue tab on each side. The print stays on the outside; the tabs fold in first
 * and the back folds up onto them.
 * The shape is laid out on the paper upright, or sideways when only that fits (a long, low envelope): `page` is the
 * paper the way the shape is laid out, and `turned` says it is sideways.
 * Returns { fits: false, maxW, maxH, wide: { maxW, maxH } } when the envelope is too large for the paper either way.
 */
export function foldSheet(env, paper) {
  const upright = netOn(env, paper.w, paper.h);
  if (upright.fits) return { ...upright, paper, turned: false, page: { w: paper.w, h: paper.h } };
  const sideways = netOn(env, paper.h, paper.w);
  if (sideways.fits) return { ...sideways, paper, turned: true, page: { w: paper.h, h: paper.w } };
  return { fits: false, paper, maxW: upright.maxW, maxH: upright.maxH, wide: { maxW: sideways.maxW, maxH: sideways.maxH } };
}
