// The printed design of a name badge: colour bands, a colour bar or thin rules around the text, with the
// name of the event (or company) on top and the kind of visitor (attendee, staff, speaker) at the bottom.

export const BADGE_DESIGNS = ['band', 'side', 'line'];
export const BADGE_COLORS = ['#1f3a8a', '#2563eb', '#0f766e', '#15803d', '#b91c1c', '#c2410c', '#6d28d9', '#111827'];
// kinds of visitor after the first get their own colour, so staff and speakers can be told apart from across a room
const KIND_COLORS = ['#b91c1c', '#15803d', '#c2410c', '#6d28d9', '#0f766e', '#111827'];

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/** '#1f3a8a' for '1F3A8A' or '#1f3a8a'; '' for anything that is not a six-digit colour. */
export const validColor = (c) => (/^#?[0-9a-f]{6}$/i.test(String(c || '')) ? '#' + String(c).replace('#', '').toLowerCase() : '');

/** A design needs room: small address labels and round labels keep their plain text. Sizes in points. */
export const badgeFits = (r, round) => !round && r.w >= 110 && r.h >= 70;

/** The colour of the bottom band for the n-th kind of visitor (0 = the badge's own colour). */
export function kindColor(n, main) {
  if (n <= 0) return '';
  const others = KIND_COLORS.filter((c) => c !== validColor(main));
  return others[(n - 1) % others.length];
}

/** Letter spacing for a short Korean name, as a share of the text size: 홍 길 동 rather than 홍길동. */
export function nameTrack(text) {
  const m = /^[가-힣]{2,4}$/.exec(String(text).trim());
  return m ? { 2: 0.5, 3: 0.28, 4: 0.12 }[m[0].length] : 0;
}

function pill(ctx, x, y, w, h) {
  const k = Math.min(h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.lineTo(x + w - k, y);
  ctx.arc(x + w - k, y + k, k, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + k, y + h);
  ctx.arc(x + k, y + k, k, Math.PI / 2, Math.PI * 1.5);
  ctx.closePath();
}

// one bold line, made smaller until it fits
function oneLine(ctx, text, { x, y, maxW, size, font, color, align = 'center' }) {
  let s = size;
  ctx.font = font(s, true);
  const w = ctx.measureText(text).width;
  if (w > maxW) { s = Math.max(4.5, s * maxW / w); ctx.font = font(s, true); }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y, maxW);
}

/**
 * The parts of a design, in points, without drawing: used by drawBadge and by the tests.
 * Returns { box: where the person's text goes, align: alignment the design needs (or null), top, bottom: band heights }.
 */
export function badgeParts(r, badge, foot) {
  const title = String(badge.title || '').trim();
  const pad = clamp(Math.min(r.w, r.h) * 0.06, 5, 12);
  if (badge.design === 'band') {
    const top = title ? clamp(r.h * 0.22, 18, 58) : clamp(r.h * 0.1, 7, 24);
    const bottom = foot ? clamp(r.h * 0.17, 14, 46) : clamp(r.h * 0.045, 3, 10);
    const gap = clamp(r.h * 0.035, 3, 10);
    return { pad, top, bottom, align: null, box: { x: r.x + pad, y: r.y + top + gap, w: r.w - pad * 2, h: r.h - top - bottom - gap * 2 } };
  }
  if (badge.design === 'side') {
    const bar = clamp(r.w * 0.065, 8, 24);
    const left = r.x + bar + pad * 1.3;
    const titleSize = title ? clamp(r.h * 0.085, 6, 14) : 0;
    const footSize = foot ? clamp(r.h * 0.075, 6, 13) : 0;
    const y = r.y + pad + titleSize * 1.5;
    const end = r.y + r.h - pad - (foot ? footSize * 2.3 : 0);
    return { pad, bar, left, titleSize, footSize, align: 'left', box: { x: left, y, w: r.x + r.w - pad - left, h: end - y } };
  }
  const inset = r.w * 0.08;
  const weight = clamp(r.h * 0.012, 0.8, 2.2);
  const titleSize = title ? clamp(r.h * 0.09, 6, 15) : 0;
  const footSize = foot ? clamp(r.h * 0.08, 6, 13) : 0;
  const ruleTop = r.y + pad + titleSize * 1.45;
  const ruleBottom = r.y + r.h - pad - footSize * 1.45;
  const y = ruleTop + weight + pad * 0.5;
  return { pad, inset, weight, titleSize, footSize, ruleTop, ruleBottom, align: 'center', box: { x: r.x + inset, y, w: r.w - inset * 2, h: ruleBottom - weight - pad * 0.5 - y } };
}

/**
 * Draws the design inside label `r` and returns { box, align } for the person's text.
 * @param badge { design, color, title }   @param foot text for the bottom   @param footColor its own colour, if any
 * @param font  (size, bold) => CSS font
 */
export function drawBadge(ctx, r, badge, foot, footColor, font) {
  const color = validColor(badge.color) || BADGE_COLORS[0];
  const accent = validColor(footColor) || color;
  const title = String(badge.title || '').trim();
  const p = badgeParts(r, badge, foot);
  const cx = r.x + r.w / 2;
  ctx.save();
  if (badge.design === 'band') {
    ctx.fillStyle = color;
    ctx.fillRect(r.x, r.y, r.w, p.top);
    ctx.fillStyle = accent;
    ctx.fillRect(r.x, r.y + r.h - p.bottom, r.w, p.bottom);
    if (title) oneLine(ctx, title, { x: cx, y: r.y + p.top / 2, maxW: r.w - p.pad * 2, size: p.top * 0.44, font, color: '#fff' });
    if (foot) oneLine(ctx, foot, { x: cx, y: r.y + r.h - p.bottom / 2, maxW: r.w - p.pad * 2, size: p.bottom * 0.5, font, color: '#fff' });
  } else if (badge.design === 'side') {
    ctx.fillStyle = color;
    ctx.fillRect(r.x, r.y, p.bar, r.h);
    if (title) oneLine(ctx, title, { x: p.left, y: r.y + p.pad + p.titleSize * 0.6, maxW: p.box.w, size: p.titleSize, font, color, align: 'left' });
    if (foot) {
      ctx.font = font(p.footSize, true);
      const textW = Math.min(ctx.measureText(foot).width, p.box.w - p.footSize * 1.6);
      const h = p.footSize * 1.8;
      const w = textW + p.footSize * 1.6;
      const y = r.y + r.h - p.pad - h;
      pill(ctx, p.left, y, w, h);
      ctx.fillStyle = accent;
      ctx.fill();
      oneLine(ctx, foot, { x: p.left + w / 2, y: y + h / 2, maxW: textW, size: p.footSize, font, color: '#fff' });
    }
  } else {
    const rule = (y, weight) => { ctx.fillStyle = color; ctx.fillRect(r.x + p.inset, y - weight / 2, r.w - p.inset * 2, weight); };
    if (title) oneLine(ctx, title, { x: cx, y: r.y + p.pad + p.titleSize * 0.6, maxW: r.w - p.inset * 2, size: p.titleSize, font, color });
    if (foot) oneLine(ctx, foot, { x: cx, y: r.y + r.h - p.pad - p.footSize * 0.6, maxW: r.w - p.inset * 2, size: p.footSize, font, color: accent });
    rule(p.ruleTop, p.weight * (title ? 1 : 2));
    rule(p.ruleBottom, p.weight * (foot ? 1 : 2));
  }
  ctx.restore();
  return { box: p.box, align: p.align };
}
