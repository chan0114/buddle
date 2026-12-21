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

/**
 * Boxes for the return address (top left) and the recipient.
 * opts: { align: 'left' | 'center', recLeft, recMid: fractions of the width and height, dx, dy: points }
 */
export function layoutEnvelope(env, opts = {}) {
  const { W, H } = env;
  const margin = Math.max(0.3 * 72, H * 0.07); // also keeps clear of the part of the paper a printer cannot reach
  const dx = opts.dx || 0;
  const dy = opts.dy || 0;
  const ret = { x: margin, y: margin, w: W * 0.38 - margin, h: H * 0.26 };
  const recH = H * 0.46;
  const mid = H * (opts.recMid ?? 0.56) + dy;
  const top = Math.min(Math.max(mid - recH / 2, margin), H - margin - recH);
  let rec;
  if (opts.align === 'center') {
    const w = W * 0.7;
    const x = Math.min(Math.max((W - w) / 2 + dx, margin), W - margin - w);
    rec = { x, y: top, w, h: recH, center: true };
  } else {
    const x = Math.min(Math.max(W * (opts.recLeft ?? 0.4) + dx, margin), W - margin - 72);
    rec = { x, y: top, w: W - margin - x, h: recH, center: false };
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
