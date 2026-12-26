// The rules of the upload helper, kept apart from the page so they can be tested: what a destination accepts,
// how a result is checked against it, file sizes as people write them, and the steps tried to make a file smaller.

/**
 * Steps tried, best first, when a file is too heavy. `dpi` caps the resolution of pictures (pixels per inch of the
 * page they are on), `q` is the JPEG quality. A document photographed or scanned stays readable down to about 100 dpi.
 */
export const LEVELS = [
  { dpi: 200, q: 0.85 }, { dpi: 170, q: 0.8 }, { dpi: 150, q: 0.75 }, { dpi: 130, q: 0.7 }, { dpi: 115, q: 0.65 },
  { dpi: 100, q: 0.6 }, { dpi: 90, q: 0.55 }, { dpi: 80, q: 0.5 }, { dpi: 72, q: 0.45 }, { dpi: 60, q: 0.4 },
];

/** Bytes from a limit as written: "3MB", "500 KB", "2.5 mb", "300k". A kilobyte is 1,000 bytes, the stricter reading. */
export function parseSize(text) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(kb|k|mb|m|gb|g|b)?\s*$/i.exec(String(text || ''));
  if (!m) return 0;
  const v = Number(m[1].replace(',', '.'));
  const unit = (m[2] || 'mb').toLowerCase()[0];
  return Math.floor(v * (unit === 'g' ? 1e9 : unit === 'm' ? 1e6 : unit === 'k' ? 1e3 : 1));
}

const trim = (v, d = 1) => String(Math.round(v * 10 ** d) / 10 ** d);
/** "1.2 MB", "350 KB", "820 bytes". */
export function sizeText(bytes, loc = 'en') {
  if (bytes >= 1e6) return `${trim(bytes / 1e6, bytes >= 1e7 ? 0 : 1)} MB`;
  if (bytes >= 1e3) return `${trim(bytes / 1e3, bytes >= 1e4 ? 0 : 1)} KB`;
  return loc === 'ko' ? `${bytes}바이트` : `${bytes} bytes`;
}

/** The limit a destination starts with, in bytes (0 = none). */
export function defaultLimit(dest) {
  if (!dest) return 0;
  if (dest.maxMb) return Math.floor(dest.maxMb * 1e6);
  if (dest.defaultMb) return Math.floor(dest.defaultMb * 1e6);
  return 0;
}

/**
 * The rule in force: a destination from the list, or the visitor's own choice.
 * `own` is what the visitor set: { out, maxBytes, single }. `maxBytes` counts only where the page asks for a limit
 * (the "own rule" choice, or a destination with `askSize`); a fixed published limit cannot be changed.
 */
export function ruleOf(dest, own = {}) {
  const asked = typeof own.maxBytes === 'number' ? own.maxBytes : defaultLimit(dest);
  if (!dest || dest.id === 'custom') {
    const out = own.out === 'jpg' ? 'jpg' : 'pdf';
    return { id: 'custom', out, maxBytes: asked, single: out === 'jpg' ? true : own.single !== false, accept: ['pdf', 'jpg', 'png'], askSize: true };
  }
  return {
    id: dest.id,
    out: dest.out || 'pdf',
    maxBytes: dest.askSize ? asked : defaultLimit(dest),
    single: dest.single !== false,
    accept: dest.accept || ['pdf', 'jpg', 'png'],
    nameRule: dest.nameRule || null,
    askSize: !!dest.askSize,
    // "make it smaller" with no figure: as small as stays readable
    small: dest.id === 'compress' && !(dest.askSize ? asked : 0),
  };
}

/**
 * What can be made from the files given: 'pdf', 'jpg', or a reason it cannot.
 * `items` are { kind: 'pdf'|'image' }. A JPG can only come from one picture: a PDF page cannot be turned into a
 * picture here (that would need a PDF renderer), so a destination that wants JPG needs a picture.
 */
export function planOf(rule, items) {
  if (!items.length) return { ok: false, why: 'empty' };
  if (rule.out === 'jpg') {
    if (items.some((i) => i.kind === 'pdf')) return { ok: false, why: 'jpgFromPdf' };
    if (items.length > 1) return { ok: false, why: 'jpgOne' };
    return { ok: true, out: 'jpg' };
  }
  return { ok: true, out: 'pdf' };
}

/**
 * The checks shown with a result: each { key, ok, values }. `result` is { out, bytes, pages, files }.
 */
export function checksOf(rule, result, name) {
  const list = [];
  list.push({ key: 'format', ok: rule.accept.includes(result.out) || (result.out === 'jpg' && rule.accept.includes('jpeg')), values: { format: result.out.toUpperCase() } });
  if (rule.maxBytes) list.push({ key: 'size', ok: result.bytes <= rule.maxBytes, values: { size: result.bytes, max: rule.maxBytes } });
  else list.push({ key: 'sizeFree', ok: true, values: { size: result.bytes } });
  if (rule.minBytes) list.push({ key: 'minSize', ok: result.bytes >= rule.minBytes, values: { size: result.bytes, min: rule.minBytes } });
  if (result.out === 'pdf') list.push({ key: rule.single ? 'single' : 'pages', ok: true, values: { pages: result.pages } });
  if (rule.nameRule) { const bad = nameProblem(name, rule.nameRule); list.push({ key: 'name', ok: !bad, values: { why: bad || '' } }); }
  list.push({ key: 'noPassword', ok: true, values: {} });
  return list;
}

// what each file-name rule allows in the name before the extension
const NAME_OK = { plain: /^[A-Za-z0-9가-힣]+$/, alnum: /^[A-Za-z0-9]+$/, ascii: /^[A-Za-z0-9._ -]+$/ };
const NAME_DROP = { plain: /[^A-Za-z0-9가-힣]+/g, alnum: /[^A-Za-z0-9]+/g, ascii: /[^A-Za-z0-9._ -]+/g };
const baseOf = (name) => String(name || '').replace(/\.[A-Za-z0-9]{2,5}$/, '');

/** Why a file name breaks a destination's rule ('chars' or 'length'), or ''. */
export function nameProblem(name, rule) {
  const base = baseOf(name);
  if (rule.chars && NAME_OK[rule.chars] && !NAME_OK[rule.chars].test(base.normalize('NFC'))) return 'chars';
  if (rule.maxLength && name.length > rule.maxLength) return 'length';
  return '';
}

/** A file name that works everywhere: no characters that systems refuse, and the right extension. */
export function safeName(base, ext, rule) {
  let s = baseOf(base).normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (rule && rule.chars && NAME_DROP[rule.chars]) {
    if (rule.chars !== 'plain') s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    s = s.replace(NAME_DROP[rule.chars], '').trim();
  }
  if (!s) s = rule && rule.chars === 'plain' ? '제출서류' : 'document';
  const max = rule && rule.maxLength ? Math.max(1, rule.maxLength - ext.length - 1) : 120;
  return `${s.slice(0, max)}.${ext}`;
}

/** Pixel size of a picture placed on a page whose long side is `longSidePt` points, at `dpi`, never larger than it is. */
export function fitPixels(w, h, longSidePt, dpi) {
  const cap = Math.max(64, Math.round((longSidePt / 72) * dpi));
  const k = Math.min(1, cap / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** The page a picture goes on: A4 or Letter, turned to the picture's shape; or the picture's own shape at the paper's width. */
export function pageFor(paper, w, h, sizes) {
  const [pw, ph] = sizes[paper === 'letter' ? 'letter' : 'a4'];
  const wide = w > h;
  if (paper === 'fit') { const width = wide ? ph : pw; return [width, (width * h) / w]; }
  return wide ? [ph, pw] : [pw, ph];
}

/**
 * Finds the first level whose file fits, trying as few levels as it can: levels are ordered from best to smallest,
 * so a binary search over them works. `make(i)` resolves to a size in bytes. Returns { level, size } of the best
 * level that fits, or of the smallest one tried when none fits (with `fits: false`).
 */
export async function searchLevels(count, max, make) {
  const first = await make(0);
  if (!max || first <= max) return { level: 0, size: first, fits: true };
  let lo = 1;
  let hi = count - 1;
  let best = null;
  const last = await make(hi);
  if (last > max) return { level: hi, size: last, fits: false };
  best = { level: hi, size: last };
  hi -= 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = await make(mid);
    if (s <= max) { best = { level: mid, size: s }; hi = mid - 1; } else lo = mid + 1;
  }
  return { ...best, fits: true };
}

/**
 * Makes a photographed or scanned page into a clean grey document: paper white, ink black, also where a shadow
 * falls across the page. The brightness of the paper is measured block by block (the brightest pixels of each block
 * are paper), smoothed, and every pixel is compared with the paper around it. Works on RGBA bytes in place;
 * `w` and `h` are the picture's size (without them the whole picture counts as one block).
 */
export function documentize(px, w = px.length / 4, h = 1) {
  const n = px.length / 4;
  const lum = new Uint8Array(n);
  for (let i = 0, j = 0; j < n; i += 4, j++) lum[j] = (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;
  const B = h > 1 ? Math.max(16, Math.round(Math.max(w, h) / 40)) : Math.max(1, w);
  const gw = Math.ceil(w / B);
  const gh = Math.ceil(h / B);
  // the paper's level in each block: near its brightest, ignoring a few stray bright pixels
  const grid = new Float32Array(gw * gh);
  const hist = new Uint32Array(256);
  for (let by = 0; by < gh; by++) {
    for (let bx = 0; bx < gw; bx++) {
      hist.fill(0);
      let count = 0;
      for (let y = by * B; y < Math.min(h, (by + 1) * B); y++) for (let x = bx * B; x < Math.min(w, (bx + 1) * B); x++) { hist[lum[y * w + x]]++; count++; }
      let acc = 0;
      let v = 255;
      for (; v > 0; v--) { acc += hist[v]; if (acc >= count * 0.05) break; }
      grid[by * gw + bx] = v;
    }
  }
  // a block that is mostly ink takes the paper of its neighbours, then the levels are smoothed
  const near = (src, pick) => {
    const out = new Float32Array(src.length);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const vals = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy; const xx = x + dx; if (yy >= 0 && yy < gh && xx >= 0 && xx < gw) vals.push(src[yy * gw + xx]); }
      out[y * gw + x] = pick(vals);
    }
    return out;
  };
  const paper = near(near(grid, (v) => Math.max(...v)), (v) => v.reduce((s, x) => s + x, 0) / v.length);
  const at = (gx, gy) => paper[Math.min(gh - 1, Math.max(0, gy)) * gw + Math.min(gw - 1, Math.max(0, gx))];
  for (let y = 0, j = 0; y < h; y++) {
    const fy = y / B - 0.5;
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    for (let x = 0; x < w; x++, j++) {
      const fx = x / B - 0.5;
      const x0 = Math.floor(fx);
      const tx = fx - x0;
      const bg = (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
      // share of the paper's brightness: paper is about 1, ink well below; 0.88 and up is paper, 0.35 and down is ink
      const r = lum[j] / Math.max(24, bg);
      let v = ((r - 0.35) / (0.88 - 0.35)) * 255;
      v = v < 0 ? 0 : v > 255 ? 255 : v;
      const i = j * 4;
      px[i] = px[i + 1] = px[i + 2] = v;
    }
  }
}

/** Plain grey, keeping the light and dark as they are. */
export function greyscale(px) {
  for (let i = 0; i < px.length; i += 4) {
    const y = (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;
    px[i] = px[i + 1] = px[i + 2] = y;
  }
}
