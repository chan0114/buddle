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
//
// Universal Postal Union (the rule most countries that use DL and C envelopes follow, and the one the Korean
// diagram is built on): the address at least 40 mm from the top, at least 15 mm from the right and bottom edges,
// and no further than 140 mm from the right edge. The Korean block satisfies all of it, so zone 'upu' uses it.
//
// USPS, letter-size mail (DMM 202.2.1, Publication 25): the address belongs in the "OCR read area", between
// 5/8 in and 2-3/4 in from the bottom edge, 1/2 in from the left and (recommended) 3/4 in from the right;
// other printing, such as the return address, stays above it.
export const KR = { left: 10 * MM, top: 40 * MM, stampW: 74 * MM, recFromRight: 140 * MM, right: 20 * MM, strip: 17 * MM, zipGap: 4 * MM, indent: 20 * MM, maxW: 240 * MM, maxH: 135 * MM };
const BOTTOM_CLEAR = 20 * MM; // clears the Korean strip (17 mm) and the USPS limit (5/8 in)
const RIGHT_CLEAR = 15 * MM;
const USPS_LETTER_MAX = 6.125 * 72;
const USPS_READ_TOP = 2.75 * 72;
const USPS_RIGHT = 0.75 * 72;

/** True for the envelopes the Korea Post diagram is drawn for (up to 235 x 130 mm, with its tolerance). */
export const isKrStandard = (env) => env.W <= KR.maxW && env.H <= KR.maxH;
/** True for the letters the USPS read area applies to. */
export const isUspsLetter = (env) => env.H <= 6.125 * 72;

/**
 * The areas the postal rules name, for showing in the preview. Each is { x, y, w, h } in points, or missing.
 * zone: 'kr' | 'upu' | 'usps'
 */
export function postalAreas(env, zone) {
  const { W, H } = env;
  if ((zone === 'kr' || zone === 'upu') && isKrStandard(env)) {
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
  const margin = Math.max(0.3 * 72, H * 0.07); // also keeps clear of the part of the paper a printer cannot reach
  const dx = opts.dx || 0;
  const dy = opts.dy || 0;
  const left = kr ? Math.max(margin, KR.left) : margin;
  const ret = { x: left, y: margin, w: W * 0.38 - left, h: H * 0.26 };
  if (block && isKrStandard(env)) ret.h = Math.min(ret.h, KR.top - margin); // the sender stays inside the top 40 mm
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
    const x = Math.min(Math.max(W - KR.recFromRight + dx, margin), W - right - 72);
    // a short address is set in from the left end of the block, so that it sits to the lower right as people expect;
    // a long one may use the whole block
    rec = { x, y: top, w: W - right - x, h, center, indent: center ? 0 : KR.indent };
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
