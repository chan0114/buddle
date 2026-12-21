// Barcodes and QR codes, worked out as rows of dark and light modules. Nothing here touches the browser,
// so the patterns can be tested on their own.

// ---------- Code 128 ----------

// widths of bar, space, bar, space, bar, space for each of the 106 values; the last entry is the stop pattern
export const CODE128_PATTERNS = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 '
  + '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 '
  + '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '
  + '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '
  + '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 '
  + '114131 311141 411131 211412 211214 211232 2331112').split(' ');
const C128 = CODE128_PATTERNS;
const START_B = 104, START_C = 105, TO_C = 99, TO_B = 100, STOP = 106;

/** The values of a Code 128 symbol (start, data, check, stop) for printable ASCII text, or null if it cannot be encoded. */
export function code128Values(text) {
  if (!text || /[^\x20-\x7e]/.test(text)) return null;
  const digitsAt = (k) => { let n = 0; while (k + n < text.length && text[k + n] >= '0' && text[k + n] <= '9') n++; return n; };
  const out = [];
  let set = '';
  let i = 0;
  while (i < text.length) {
    const d = digitsAt(i);
    if (set === 'C') {
      if (d >= 2) { out.push(Number(text.substr(i, 2))); i += 2; } else { out.push(TO_B); set = 'B'; }
      continue;
    }
    // pairs of digits take half the room; worth the switch for four digits at either end, six in the middle
    const atStart = i === 0;
    const toEnd = i + d === text.length;
    const worth = d >= 2 && d % 2 === 0 && ((atStart && toEnd) || ((atStart || toEnd) && d >= 4) || d >= 6);
    if (worth) { out.push(set ? TO_C : START_C); set = 'C'; continue; }
    if (!set) { out.push(START_B); set = 'B'; }
    out.push(text.charCodeAt(i) - 32);
    i++;
  }
  let sum = out[0];
  for (let k = 1; k < out.length; k++) sum += k * out[k];
  out.push(sum % 103, STOP);
  return out;
}

const bitsOfWidths = (patterns) => {
  const bits = [];
  for (const p of patterns) for (let k = 0; k < p.length; k++) for (let n = 0; n < Number(p[k]); n++) bits.push(k % 2 === 0 ? 1 : 0);
  return bits;
};

/** { bits: 1 for a bar, 0 for a space; quiet: clear modules needed on each side; text } or null. */
export function code128(text) {
  const values = code128Values(String(text));
  return values ? { bits: bitsOfWidths(values.map((v) => C128[v])), quiet: 10, text: String(text) } : null;
}

// ---------- EAN-13 and UPC-A ----------

const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_R = EAN_L.map((p) => [...p].map((b) => (b === '1' ? '0' : '1')).join(''));
const EAN_G = EAN_R.map((p) => [...p].reverse().join(''));
const EAN_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** The check digit for the first twelve digits of an EAN-13 number. */
export function eanCheckDigit(twelve) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(twelve[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}

/** EAN-13 from 12 digits (the check digit is added) or 13 digits (the check digit must be right). */
export function ean13(text) {
  const d = String(text).replace(/[\s-]/g, '');
  if (!/^\d{12,13}$/.test(d)) return null;
  const check = eanCheckDigit(d);
  if (d.length === 13 && Number(d[12]) !== check) return null;
  const full = d.slice(0, 12) + check;
  const parity = EAN_PARITY[Number(full[0])];
  let s = '101';
  for (let i = 1; i <= 6; i++) s += (parity[i - 1] === 'L' ? EAN_L : EAN_G)[Number(full[i])];
  s += '01010';
  for (let i = 7; i <= 12; i++) s += EAN_R[Number(full[i])];
  s += '101';
  return { bits: [...s].map(Number), quiet: 11, text: full };
}

/** UPC-A from 11 or 12 digits: the same bars as an EAN-13 number that starts with 0. */
export function upcA(text) {
  const d = String(text).replace(/[\s-]/g, '');
  if (!/^\d{11,12}$/.test(d)) return null;
  const code = ean13('0' + d);
  return code ? { ...code, text: code.text.slice(1) } : null;
}

// ---------- QR code (bytes, error correction level M, versions 1 to 10) ----------

const QR_MAX = 10;
const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function rsDivisor(degree) {
  const out = new Array(degree).fill(0);
  out[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      out[j] = mul(out[j], root);
      if (j + 1 < degree) out[j] ^= out[j + 1];
    }
    root = mul(root, 2);
  }
  return out;
}

/** Error correction bytes for one block of data. */
export function rsRemainder(data, degree) {
  const divisor = rsDivisor(degree);
  const out = new Array(degree).fill(0);
  for (const b of data) {
    const factor = b ^ out.shift();
    out.push(0);
    for (let i = 0; i < degree; i++) out[i] ^= mul(divisor[i], factor);
  }
  return out;
}

function rawModules(ver) {
  let n = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const a = Math.floor(ver / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (ver >= 7) n -= 36;
  }
  return n;
}
const dataCodewords = (ver) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ver] * BLOCKS[ver];

function alignmentPositions(ver) {
  if (ver === 1) return [];
  const size = ver * 4 + 17;
  const count = Math.floor(ver / 7) + 2;
  const step = Math.ceil((size - 13) / (count * 2 - 2)) * 2;
  const out = [6];
  for (let pos = size - 7; out.length < count; pos -= step) out.splice(1, 0, pos);
  return out;
}

/** The 15 format bits for level M and the given mask. */
export function qrFormatBits(mask) {
  const data = mask; // level M is 00
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function penalty(m) {
  const size = m.length;
  let score = 0;
  const lines = [];
  for (let y = 0; y < size; y++) lines.push(m[y].join(''));
  for (let x = 0; x < size; x++) { let s = ''; for (let y = 0; y < size; y++) s += m[y][x]; lines.push(s); }
  for (const s of lines) {
    for (const run of s.match(/0{5,}|1{5,}/g) || []) score += run.length - 2;
    for (const pat of ['10111010000', '00001011101']) for (let at = s.indexOf(pat); at >= 0; at = s.indexOf(pat, at + 1)) score += 40;
  }
  let dark = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      dark += m[y][x];
      if (x + 1 < size && y + 1 < size && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
    }
  }
  const total = size * size;
  score += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return score;
}

/**
 * A QR code for the text (stored as UTF-8).
 * Returns { size, modules: rows of 0 and 1 (1 is dark), version, mask } or null when the text is empty or too long.
 * `forceMask` picks the mask pattern instead of the one that scores best; it is there for tests.
 */
export function qr(text, forceMask = -1) {
  const bytes = [...new TextEncoder().encode(String(text))];
  if (!bytes.length) return null;
  let ver = 1;
  for (; ver <= QR_MAX; ver++) if (4 + (ver < 10 ? 8 : 16) + bytes.length * 8 <= dataCodewords(ver) * 8) break;
  if (ver > QR_MAX) return null;

  // the message: mode, length, bytes, then padding up to the room this version has
  const bits = [];
  const put = (value, n) => { for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  put(4, 4);
  put(bytes.length, ver < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const room = dataCodewords(ver) * 8;
  put(0, Math.min(4, room - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((v, b) => (v << 1) | b, 0));

  // split into blocks, add error correction to each, then deal the bytes out in turn
  const blocks = BLOCKS[ver];
  const ecc = ECC_PER_BLOCK[ver];
  const raw = Math.floor(rawModules(ver) / 8);
  const shortBlocks = blocks - (raw % blocks);
  const shortLen = Math.floor(raw / blocks);
  const parts = [];
  for (let i = 0, k = 0; i < blocks; i++) {
    const dat = data.slice(k, k + shortLen - ecc + (i < shortBlocks ? 0 : 1));
    k += dat.length;
    const rem = rsRemainder(dat, ecc);
    if (i < shortBlocks) dat.push(0);
    parts.push(dat.concat(rem));
  }
  const stream = [];
  for (let i = 0; i < parts[0].length; i++) {
    for (let j = 0; j < parts.length; j++) if (i !== shortLen - ecc || j >= shortBlocks) stream.push(parts[j][i]);
  }

  // the fixed patterns
  const size = ver * 4 + 17;
  const m = Array.from({ length: size }, () => new Array(size).fill(0));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { m[y][x] = dark ? 1 : 0; fixed[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx; const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, dist !== 2 && dist !== 4);
      }
    }
  }
  const align = alignmentPositions(ver);
  const last = align.length - 1;
  for (let i = 0; i <= last; i++) {
    for (let j = 0; j <= last; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(align[i] + dx, align[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
  const drawFormat = (mask) => {
    const f = qrFormatBits(mask);
    const bit = (i) => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  drawFormat(0); // reserves the places; the real bits go in once the mask is chosen
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const v = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((v >>> i) & 1) === 1;
      const a = size - 11 + (i % 3); const b = Math.floor(i / 3);
      set(a, b, dark); set(b, a, dark);
    }
  }

  // the message goes in two-module columns, from the bottom right, snaking up and down
  let at = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (fixed[y][x] || at >= stream.length * 8) continue;
        m[y][x] = (stream[at >>> 3] >>> (7 - (at & 7))) & 1;
        at++;
      }
    }
  }

  const flip = (mask) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[mask](x, y)) m[y][x] ^= 1; };
  let best = forceMask;
  if (best < 0) {
    let low = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      flip(mask); drawFormat(mask);
      const score = penalty(m);
      if (score < low) { low = score; best = mask; }
      flip(mask);
    }
  }
  flip(best);
  drawFormat(best);
  return { size, modules: m, version: ver, mask: best };
}

// ---------- one entry point ----------

export const CODE_TYPES = ['qr', 'code128', 'ean13', 'upca'];

/** Encodes `value` as the given kind of code. Returns { kind: 'qr' | 'bars', ... } or null if the value does not suit it. */
export function encode(type, value) {
  const v = String(value ?? '').trim();
  if (!v) return null;
  if (type === 'qr') { const q = qr(v); return q ? { kind: 'qr', ...q } : null; }
  const bars = type === 'code128' ? code128(v) : type === 'ean13' ? ean13(v) : type === 'upca' ? upcA(v) : null;
  return bars ? { kind: 'bars', ...bars } : null;
}
