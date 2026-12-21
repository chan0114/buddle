// Fits lines of text into a box: picks a font size and wraps where needed.
// `measure(text, size, bold)` returns the width of the text in points, so this can be tested without a canvas.
// A line may carry `track` (extra space between letters, as a share of its size) and `keep` (a name: break it only at spaces).
// A line may carry `scale`: its size as a share of the size chosen for the block (a name badge has a large name and smaller lines under it).

const sizeOf = (line, size) => size * (line.scale || 1);

const isCjk = (ch) => /[\u1100-\u11FF\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch);

/**
 * Breaks one line into pieces no wider than maxW. Breaks at spaces, between CJK characters, or mid-word as a last resort;
 * `note.broke` is set when a word had to be cut.
 */
export function wrapLine(text, bold, size, maxW, measure, note = {}) {
  if (measure(text, size, bold) <= maxW) return [text];
  const tokens = [];
  let cur = '';
  for (const ch of text) {
    if (ch === ' ') { if (cur) tokens.push(cur); tokens.push(' '); cur = ''; }
    else if (isCjk(ch) && !note.keep) { if (cur) tokens.push(cur); tokens.push(ch); cur = ''; } // a name (note.keep) is not split between its letters
    else cur += ch;
  }
  if (cur) tokens.push(cur);

  const out = [];
  let line = '';
  const push = () => { if (line.trim()) out.push(line.trim()); line = ''; };
  for (const tok of tokens) {
    if (measure((line + tok).trim(), size, bold) <= maxW) { line += tok; continue; }
    push();
    if (tok === ' ') continue;
    if (measure(tok, size, bold) <= maxW) { line = tok; continue; }
    note.broke = true;
    for (const ch of tok) {
      if (line && measure(line + ch, size, bold) > maxW) push();
      line += ch;
    }
  }
  push();
  return out.length ? out : [text];
}

function layoutAt(lines, size, boxW, measure, allowWrap) {
  const out = [];
  let wrapped = false;
  const note = {};
  for (const l of lines) {
    const m = l.track ? (text, sz, bold) => measure(text, sz, bold, l.track) : measure; // a spaced-out name is wider
    note.keep = !!l.keep;
    if (allowWrap) {
      const pieces = wrapLine(l.text, l.bold, sizeOf(l, size), boxW, m, note);
      if (pieces.length > 1) wrapped = true;
      for (const p of pieces) out.push({ text: p, bold: l.bold, ...(l.scale ? { scale: l.scale } : {}), ...(l.track ? { track: l.track } : {}), ...(l.keep ? { keep: true } : {}) });
    } else {
      if (m(l.text, sizeOf(l, size), l.bold) > boxW) return null;
      out.push(l);
    }
  }
  return { lines: out, wrapped, broke: !!note.broke };
}

/**
 * Largest size (down to minSize, in half-point steps) at which the text fits the box.
 * A layout without wrapped lines is preferred unless wrapping allows clearly larger text.
 */
export function fitText({ lines, boxW, boxH, maxSize, minSize = 4, lineHeight = 1.2, measure }) {
  // a word is cut in two only when no size keeps every word whole
  const fits = (size, allowWrap, whole) => {
    const res = layoutAt(lines, size, boxW, measure, allowWrap);
    return res && !(whole && res.broke) && res.lines.reduce((h, l) => h + sizeOf(l, size) * lineHeight, 0) <= boxH + 1e-9 ? res : null;
  };
  let wrap = null;
  let plain = null;
  for (const whole of [true, false]) {
    for (let size = maxSize; size >= minSize - 1e-9; size -= 0.5) {
      if (!wrap) { const r = fits(size, true, whole); if (r) wrap = { size, ...r }; }
      if (!plain) { const r = fits(size, false, whole); if (r) plain = { size, ...r }; }
      if (wrap && plain) break;
      if (wrap && !wrap.wrapped) { plain = wrap; break; }
    }
    if (wrap || plain) break;
  }
  if (plain && (!wrap || plain.size >= wrap.size * 0.8)) return { size: plain.size, lines: plain.lines, overflow: false };
  if (wrap) return { size: wrap.size, lines: wrap.lines, overflow: false };
  const last = layoutAt(lines, minSize, boxW, measure, true);
  return { size: minSize, lines: last.lines, overflow: true };
}

/** A starting text size that suits the label: small address labels get about 11 pt, shipping labels more. */
export function defaultMaxSize(labelHeightPt) {
  return Math.round(Math.min(28, Math.max(7, labelHeightPt * 0.16)));
}
