// Reads a PDF file into its objects, so its pages can be copied into a new file. Plain JavaScript, no library:
// the file is read in this browser and never sent anywhere. Handles the cross-reference table and stream forms,
// compressed object streams, files updated in place (several cross-reference sections) and damaged tables,
// which are rebuilt by scanning the file. Protected (encrypted) files are refused.

export class PdfName { constructor(v) { this.v = v; } }
export class PdfRef { constructor(n, g = 0) { this.n = n; this.g = g; } }
/** A string's bytes; `hex` says it was written <...> in the file. */
export class PdfStr { constructor(bytes, hex = false) { this.bytes = bytes; this.hex = hex; } }
export class PdfDict extends Map {}
/** A stream: its dictionary and its bytes as stored in the file (still compressed). */
export class PdfStream { constructor(dict, data) { this.dict = dict; this.data = data; } }
class Kw { constructor(v) { this.v = v; } }

export class PdfError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

const WS = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1;
const DELIM = new Uint8Array(256);
for (const c of '()<>[]{}/%') DELIM[c.charCodeAt(0)] = 1;
const isDigit = (c) => c >= 48 && c <= 57;
const latin1 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return s; };

/** Reads PDF values from bytes, starting at `pos`. */
class Lexer {
  constructor(bytes, pos = 0) { this.b = bytes; this.pos = pos; }

  skip() {
    const b = this.b;
    for (;;) {
      while (this.pos < b.length && WS[b[this.pos]]) this.pos++;
      if (b[this.pos] !== 37) return; // %
      while (this.pos < b.length && b[this.pos] !== 10 && b[this.pos] !== 13) this.pos++;
    }
  }

  word() {
    const b = this.b;
    const start = this.pos;
    while (this.pos < b.length && !WS[b[this.pos]] && !DELIM[b[this.pos]]) this.pos++;
    return latin1(b.subarray(start, this.pos));
  }

  int() {
    this.skip();
    const b = this.b;
    if (!isDigit(b[this.pos])) return null;
    let n = 0;
    while (isDigit(b[this.pos])) n = n * 10 + (b[this.pos++] - 48);
    return n;
  }

  value(depth = 0) {
    if (depth > 200) throw new PdfError('damaged', 'nesting too deep');
    this.skip();
    const b = this.b;
    if (this.pos >= b.length) throw new PdfError('damaged', 'unexpected end of file');
    const c = b[this.pos];
    if (c === 47) return this.name();
    if (c === 40) return this.literal();
    if (c === 60) {
      if (b[this.pos + 1] === 60) { this.pos += 2; return this.dict(depth); }
      return this.hex();
    }
    if (c === 91) {
      this.pos++;
      const arr = [];
      for (;;) {
        this.skip();
        if (this.pos >= b.length) throw new PdfError('damaged', 'unclosed array');
        if (b[this.pos] === 93) { this.pos++; return arr; }
        const v = this.value(depth + 1);
        if (v instanceof Kw) { if (v.v === '') this.pos++; continue; }
        arr.push(v);
      }
    }
    if (isDigit(c) || c === 43 || c === 45 || c === 46) {
      const start = this.pos;
      const num = this.number();
      // "12 0 R" is a reference to object 12
      if (Number.isInteger(num) && num >= 0 && /^\d+$/.test(latin1(b.subarray(start, this.pos)))) {
        const save = this.pos;
        const g = this.int();
        if (g !== null) {
          this.skip();
          if (b[this.pos] === 82 && (this.pos + 1 >= b.length || WS[b[this.pos + 1]] || DELIM[b[this.pos + 1]])) { this.pos++; return new PdfRef(num, g); }
        }
        this.pos = save;
      }
      return num;
    }
    if (c === 41 || c === 62 || c === 93 || c === 123 || c === 125) { this.pos++; return new Kw(''); } // stray delimiter
    const w = this.word();
    if (w === 'true') return true;
    if (w === 'false') return false;
    if (w === 'null') return null;
    return new Kw(w);
  }

  number() {
    const b = this.b;
    const start = this.pos;
    while (this.pos < b.length && (isDigit(b[this.pos]) || b[this.pos] === 43 || b[this.pos] === 45 || b[this.pos] === 46)) this.pos++;
    const text = latin1(b.subarray(start, this.pos)).replace(/(?!^)[+-]/g, '');
    const v = Number.parseFloat(text);
    return Number.isFinite(v) ? v : 0;
  }

  name() {
    const b = this.b;
    this.pos++;
    let s = '';
    while (this.pos < b.length && !WS[b[this.pos]] && !DELIM[b[this.pos]]) {
      const c = b[this.pos];
      if (c === 35 && this.pos + 2 < b.length) { // #xx
        const h = Number.parseInt(String.fromCharCode(b[this.pos + 1], b[this.pos + 2]), 16);
        if (Number.isFinite(h)) { s += String.fromCharCode(h); this.pos += 3; continue; }
      }
      s += String.fromCharCode(c);
      this.pos++;
    }
    return new PdfName(s);
  }

  literal() {
    const b = this.b;
    this.pos++;
    const out = [];
    let depth = 1;
    while (this.pos < b.length) {
      let c = b[this.pos++];
      if (c === 40) depth++;
      else if (c === 41) { if (--depth === 0) break; }
      else if (c === 92) {
        c = b[this.pos++];
        const esc = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 }[c];
        if (esc !== undefined) { out.push(esc); continue; }
        if (c === 13) { if (b[this.pos] === 10) this.pos++; continue; } // line continuation
        if (c === 10) continue;
        if (c >= 48 && c <= 55) {
          let v = c - 48;
          for (let k = 0; k < 2 && b[this.pos] >= 48 && b[this.pos] <= 55; k++) v = v * 8 + (b[this.pos++] - 48);
          out.push(v & 255);
          continue;
        }
      }
      out.push(c);
    }
    return new PdfStr(Uint8Array.from(out));
  }

  hex() {
    const b = this.b;
    this.pos++;
    const digits = [];
    while (this.pos < b.length && b[this.pos] !== 62) {
      const c = b[this.pos++];
      const v = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;
      if (v >= 0) digits.push(v);
    }
    this.pos++;
    if (digits.length % 2) digits.push(0);
    const out = new Uint8Array(digits.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = digits[2 * i] * 16 + digits[2 * i + 1];
    return new PdfStr(out, true);
  }

  dict(depth) {
    const b = this.b;
    const d = new PdfDict();
    for (;;) {
      this.skip();
      if (this.pos >= b.length) throw new PdfError('damaged', 'unclosed dictionary');
      if (b[this.pos] === 62 && b[this.pos + 1] === 62) { this.pos += 2; return d; }
      const key = this.value(depth + 1);
      if (!(key instanceof PdfName)) { if (key instanceof Kw && key.v === '') continue; if (key instanceof Kw && /^(endobj|stream|endstream)$/.test(key.v)) throw new PdfError('damaged', 'unclosed dictionary'); continue; }
      this.skip();
      if (b[this.pos] === 62 && b[this.pos + 1] === 62) { this.pos += 2; return d; } // a key with no value
      const v = this.value(depth + 1);
      if (v instanceof Kw) continue;
      d.set(key.v, v);
    }
  }
}

// ---------- decoding the streams the reader itself needs ----------

async function drain(stream) {
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
  } catch (err) {
    if (!size) throw err; // a stream with junk after its end still gives what came before
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** Undoes Flate compression (zlib); tolerant of junk after the end, and of raw deflate without the zlib header. */
export async function inflate(bytes) {
  try {
    return await drain(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')));
  } catch {
    return drain(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')));
  }
}

/** Undoes a PNG or TIFF predictor (DecodeParms /Predictor). */
export function unpredict(data, parms) {
  const get = (k, d) => (parms && typeof parms.get(k) === 'number' ? parms.get(k) : d);
  const predictor = get('Predictor', 1);
  if (predictor < 2) return data;
  const colors = get('Colors', 1);
  const bpc = get('BitsPerComponent', 8);
  const columns = get('Columns', 1);
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  const rowLen = Math.ceil((columns * colors * bpc) / 8);
  if (predictor === 2) { // TIFF, 8 bits per component only
    if (bpc !== 8) return data;
    const out = data.slice();
    for (let r = 0; r + rowLen <= out.length; r += rowLen) for (let i = bpp; i < rowLen; i++) out[r + i] = (out[r + i] + out[r + i - bpp]) & 255;
    return out;
  }
  const rows = Math.floor(data.length / (rowLen + 1));
  const out = new Uint8Array(rows * rowLen);
  const prev = new Uint8Array(rowLen);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowLen + 1)];
    const line = data.subarray(r * (rowLen + 1) + 1, (r + 1) * (rowLen + 1));
    const cur = out.subarray(r * rowLen, (r + 1) * rowLen);
    for (let i = 0; i < rowLen; i++) {
      const left = i >= bpp ? cur[i - bpp] : 0;
      const up = prev[i];
      const ul = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (type === 1) v += left;
      else if (type === 2) v += up;
      else if (type === 3) v += (left + up) >> 1;
      else if (type === 4) {
        const p = left + up - ul;
        const pa = Math.abs(p - left); const pb = Math.abs(p - up); const pc = Math.abs(p - ul);
        v += pa <= pb && pa <= pc ? left : pb <= pc ? up : ul;
      }
      cur[i] = v & 255;
    }
    prev.set(cur);
  }
  return out;
}

const nameOf = (v) => (v instanceof PdfName ? v.v : null);
const asList = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

/** Decodes a stream whose filters the reader understands (Flate, with or without a predictor). */
export async function decodeStream(stream, resolve = (v) => v) {
  const filters = asList(resolve(stream.dict.get('Filter'))).map((f) => nameOf(resolve(f)));
  const parms = asList(resolve(stream.dict.get('DecodeParms') ?? stream.dict.get('DP'))).map((p) => resolve(p));
  let data = stream.data;
  for (let i = 0; i < filters.length; i++) {
    if (filters[i] === 'FlateDecode' || filters[i] === 'Fl') data = unpredict(await inflate(data), parms[i] instanceof PdfDict ? parms[i] : null);
    else throw new PdfError('filter', `cannot decode ${filters[i]}`);
  }
  return data;
}

// ---------- the document ----------

const find = (bytes, text, from = 0, back = false) => {
  const t = Uint8Array.from(text, (c) => c.charCodeAt(0));
  if (back) {
    for (let i = Math.min(from, bytes.length - t.length); i >= 0; i--) {
      let ok = true;
      for (let k = 0; k < t.length; k++) if (bytes[i + k] !== t[k]) { ok = false; break; }
      if (ok) return i;
    }
    return -1;
  }
  outer: for (let i = from; i <= bytes.length - t.length; i++) {
    for (let k = 0; k < t.length; k++) if (bytes[i + k] !== t[k]) continue outer;
    return i;
  }
  return -1;
};

export class PdfDoc {
  constructor(bytes) {
    this.bytes = bytes;
    this.xref = new Map(); // object number -> { type: 1, offset } | { type: 2, stm, idx }
    this.cache = new Map();
    this.stms = new Map(); // object stream number -> Map(object number -> value)
    this.trailer = new PdfDict();
    this.rebuilt = false;
    const head = latin1(bytes.subarray(0, 1024));
    const m = /%PDF-(\d\.\d)/.exec(head);
    this.version = m ? m[1] : '1.4';
  }

  resolve(v) { return v instanceof PdfRef ? this.get(v.n) : v; }

  get(n) {
    if (this.cache.has(n)) return this.cache.get(n);
    const e = this.xref.get(n);
    let v;
    if (!e) v = null;
    else if (e.type === 2) { const s = this.stms.get(e.stm); v = s && s.has(n) ? s.get(n) : null; }
    else v = this.objectAt(e.offset, n);
    if (v === undefined) v = null;
    this.cache.set(n, v);
    return v;
  }

  /** Reads "n g obj ... endobj" at an offset; null when the offset does not hold object `n`. */
  objectAt(offset, n) {
    const L = new Lexer(this.bytes, offset);
    const num = L.int();
    const gen = L.int();
    L.skip();
    if (num === null || gen === null || L.word() !== 'obj' || (n != null && num !== n)) {
      if (n != null && !this.rebuilt && this.rebuild()) return this.get(n);
      return null;
    }
    let value;
    try { value = L.value(); } catch { return null; }
    if (value instanceof PdfDict) {
      L.skip();
      const save = L.pos;
      if (L.word() === 'stream') return this.streamAt(L, value);
      L.pos = save;
    }
    return value instanceof Kw ? null : value;
  }

  streamAt(L, dict) {
    const b = this.bytes;
    if (b[L.pos] === 13) L.pos++;
    if (b[L.pos] === 10) L.pos++;
    const start = L.pos;
    let len = dict.get('Length');
    if (len instanceof PdfRef) {
      const e = this.xref.get(len.n);
      len = e && e.type === 1 && e.offset !== start ? this.get(len.n) : null;
    }
    let end = typeof len === 'number' && len >= 0 ? start + len : -1;
    const fits = () => {
      if (end < start || end > b.length) return false;
      const T = new Lexer(b, end);
      T.skip();
      return T.word() === 'endstream';
    };
    if (!fits()) {
      const at = find(b, 'endstream', start);
      if (at < 0) throw new PdfError('damaged', 'stream without end');
      end = at;
      if (b[end - 1] === 10) end--;
      if (b[end - 1] === 13) end--;
    }
    return new PdfStream(dict, b.subarray(start, end));
  }

  /** Builds the cross-reference by scanning for "n g obj"; used when the file's own table is wrong. */
  rebuild() {
    this.rebuilt = true;
    const text = latin1(this.bytes);
    const re = /(?:^|[\s>\]])(\d+)\s+(\d+)\s+obj\b/g;
    let m;
    let found = 0;
    const fresh = new Map();
    while ((m = re.exec(text))) {
      const at = m.index + (m[0].length - m[0].trimStart().length) + (/^[>\]]/.test(m[0]) ? 1 : 0);
      fresh.set(Number(m[1]), { type: 1, offset: text.indexOf(m[1], at) });
      found++;
    }
    if (!found) return false;
    for (const [n, e] of this.xref) if (e.type === 2 && !fresh.has(n)) fresh.set(n, e);
    this.xref = fresh;
    this.cache.clear();
    return true;
  }

  pageList() {
    const root = this.resolve(this.trailer.get('Root'));
    if (!(root instanceof PdfDict)) throw new PdfError('damaged', 'no document catalog');
    const pages = [];
    const nodes = new Set();
    const seen = new Set();
    const INHERIT = ['Resources', 'MediaBox', 'CropBox', 'Rotate'];
    const walk = (ref, inherited, depth) => {
      if (depth > 64) return;
      const node = this.resolve(ref);
      if (!(node instanceof PdfDict)) return;
      if (ref instanceof PdfRef) { if (seen.has(ref.n)) return; seen.add(ref.n); }
      const type = nameOf(node.get('Type'));
      const kids = this.resolve(node.get('Kids'));
      if (type === 'Pages' || (type !== 'Page' && Array.isArray(kids))) {
        if (ref instanceof PdfRef) nodes.add(ref.n);
        const next = { ...inherited };
        for (const k of INHERIT) if (node.has(k)) next[k] = node.get(k);
        for (const kid of asList(kids)) walk(kid, next, depth + 1);
      } else {
        pages.push({ ref: ref instanceof PdfRef ? ref : null, dict: node, inherited });
      }
    };
    walk(root.get('Pages'), {}, 0);
    return { pages, nodes };
  }
}

async function readXrefAt(doc, offset, seenOffsets) {
  const b = doc.bytes;
  if (seenOffsets.has(offset) || offset < 0 || offset >= b.length) return false;
  seenOffsets.add(offset);
  const L = new Lexer(b, offset);
  L.skip();
  const save = L.pos;
  if (L.word() === 'xref') {
    for (;;) {
      L.skip();
      const s2 = L.pos;
      const start = L.int();
      if (start === null) { L.pos = s2; break; }
      const count = L.int();
      if (count === null) break;
      for (let i = 0; i < count; i++) {
        const off = L.int();
        const gen = L.int();
        L.skip();
        const kind = L.word();
        const n = start + i;
        if (off === null || gen === null) return false;
        if (!doc.xref.has(n) && kind === 'n' && off > 0) doc.xref.set(n, { type: 1, offset: off });
        else if (!doc.xref.has(n) && kind === 'f') doc.xref.set(n, { type: 0 });
      }
    }
    L.skip();
    if (L.word() !== 'trailer') return false;
    const trailer = L.value();
    if (!(trailer instanceof PdfDict)) return false;
    for (const [k, v] of trailer) if (!doc.trailer.has(k)) doc.trailer.set(k, v);
    if (typeof trailer.get('XRefStm') === 'number') await readXrefAt(doc, trailer.get('XRefStm'), seenOffsets);
    if (typeof trailer.get('Prev') === 'number') await readXrefAt(doc, trailer.get('Prev'), seenOffsets);
    return true;
  }
  L.pos = save;
  // a cross-reference stream
  const obj = doc.objectAt(offset, null);
  if (!(obj instanceof PdfStream) || nameOf(obj.dict.get('Type')) !== 'XRef') return false;
  const d = obj.dict;
  const W = asList(d.get('W'));
  const size = typeof d.get('Size') === 'number' ? d.get('Size') : 0;
  const index = Array.isArray(d.get('Index')) ? d.get('Index') : [0, size];
  const data = await decodeStream(obj);
  const width = W.reduce((a, x) => a + x, 0);
  const field = (at, w) => { let v = 0; for (let k = 0; k < w; k++) v = v * 256 + data[at + k]; return v; };
  let at = 0;
  for (let s = 0; s + 1 < index.length; s += 2) {
    for (let i = 0; i < index[s + 1] && at + width <= data.length; i++, at += width) {
      const n = index[s] + i;
      const type = W[0] ? field(at, W[0]) : 1;
      const f2 = field(at + W[0], W[1]);
      const f3 = field(at + W[0] + W[1], W[2]);
      if (doc.xref.has(n)) continue;
      if (type === 1) doc.xref.set(n, { type: 1, offset: f2 });
      else if (type === 2) doc.xref.set(n, { type: 2, stm: f2, idx: f3 });
      else doc.xref.set(n, { type: 0 });
    }
  }
  for (const [k, v] of d) if (!doc.trailer.has(k) && !['W', 'Index', 'Length', 'Filter', 'DecodeParms', 'Type', 'Prev'].includes(k)) doc.trailer.set(k, v);
  if (typeof d.get('Prev') === 'number') await readXrefAt(doc, d.get('Prev'), seenOffsets);
  return true;
}

async function loadObjectStreams(doc) {
  const wanted = new Set();
  for (const e of doc.xref.values()) if (e.type === 2) wanted.add(e.stm);
  for (const n of wanted) {
    const e = doc.xref.get(n);
    const s = e && e.type === 1 ? doc.objectAt(e.offset, n) : null;
    if (!(s instanceof PdfStream)) continue;
    let data;
    try { data = await decodeStream(s, (v) => doc.resolve(v)); } catch { continue; }
    const count = doc.resolve(s.dict.get('N'));
    const first = doc.resolve(s.dict.get('First'));
    const L = new Lexer(data, 0);
    const heads = [];
    for (let i = 0; i < count; i++) {
      const num = L.int();
      const off = L.int();
      if (num === null || off === null) break;
      heads.push([num, off]);
    }
    const map = new Map();
    for (const [num, off] of heads) {
      try { const V = new Lexer(data, first + off); const v = V.value(); if (!(v instanceof Kw)) map.set(num, v); } catch { /* one bad object does not spoil the rest */ }
    }
    doc.stms.set(n, map);
  }
}

/** Reads a PDF. Throws PdfError with code 'notpdf', 'encrypted' or 'damaged'. */
export async function readPdf(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  if (find(bytes.subarray(0, 1024), '%PDF-') < 0) throw new PdfError('notpdf', 'not a PDF file');
  const doc = new PdfDoc(bytes);
  const tail = Math.max(0, bytes.length - 4096);
  const sx = find(bytes, 'startxref', bytes.length, true);
  let ok = false;
  if (sx >= 0) {
    const L = new Lexer(bytes, sx + 9);
    const off = L.int();
    try { ok = off !== null && (await readXrefAt(doc, off, new Set())); } catch { ok = false; }
  }
  if (!ok || !doc.trailer.get('Root')) {
    doc.xref.clear();
    doc.trailer = new PdfDict();
    if (!doc.rebuild()) throw new PdfError('damaged', 'no objects found');
    // the trailer: the last "trailer" dictionary, or the dictionary of a cross-reference stream
    const at = find(bytes, 'trailer', bytes.length, true);
    if (at >= 0) { try { const t = new Lexer(bytes, at + 7).value(); if (t instanceof PdfDict) doc.trailer = t; } catch { /* look elsewhere */ } }
    if (!doc.trailer.get('Root')) {
      for (const n of [...doc.xref.keys()].sort((a, b) => b - a)) {
        const v = doc.get(n);
        const d = v instanceof PdfStream ? v.dict : v;
        if (d instanceof PdfDict && nameOf(d.get('Type')) === 'XRef' && d.get('Root')) { doc.trailer = d; break; }
      }
    }
    // object streams listed in a damaged file are found by scanning too
    for (const n of doc.xref.keys()) {
      const v = doc.get(n);
      if (v instanceof PdfStream && nameOf(v.dict.get('Type')) === 'XRef') {
        const fake = new PdfDoc(bytes);
        try { await readXrefAt(fake, doc.xref.get(n).offset, new Set()); } catch { continue; }
        for (const [k, e] of fake.xref) if (e.type === 2 && !doc.xref.has(k)) doc.xref.set(k, e);
      }
    }
    doc.cache.clear();
    if (!doc.trailer.get('Root')) {
      for (const n of doc.xref.keys()) {
        const v = doc.get(n);
        if (v instanceof PdfDict && nameOf(v.get('Type')) === 'Catalog') { doc.trailer.set('Root', new PdfRef(n)); break; }
      }
    }
  }
  if (doc.trailer.get('Encrypt')) throw new PdfError('encrypted', 'the file is protected');
  await loadObjectStreams(doc);
  doc.cache.clear();
  if (!tail && !doc.trailer.get('Root')) throw new PdfError('damaged', 'no document catalog');
  return doc;
}
