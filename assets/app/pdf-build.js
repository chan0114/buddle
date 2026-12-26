// Writes a new PDF from pages of other PDFs and from pictures: the pages are copied object by object (so text
// stays text and nothing is redrawn), each picture becomes one page. Only what the chosen pages use is copied,
// which by itself drops thumbnails, old revisions and other dead weight.
import { PdfName, PdfRef, PdfStr, PdfDict, PdfStream } from './pdf-read.js?v=ea27baa3';

const enc = new TextEncoder();
const nameOf = (v) => (v instanceof PdfName ? v.v : null);
export const N = (v) => new PdfName(v);
const dictOf = (entries) => { const d = new PdfDict(); for (const [k, v] of Object.entries(entries)) if (v !== undefined) d.set(k, v); return d; };

/** Paper sizes in points, upright. */
export const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] };

// ---------- writing values ----------
const REGULAR = (c) => c > 0x20 && c < 0x7f && !'()<>[]{}/%#'.includes(String.fromCharCode(c));
function numText(v) {
  if (Number.isInteger(v)) return String(v);
  if (!Number.isFinite(v)) return '0';
  const s = v.toFixed(5).replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}
function nameText(s) {
  let out = '/';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i) & 255;
    out += REGULAR(c) ? s[i] : `#${c.toString(16).padStart(2, '0')}`;
  }
  return out;
}
function strText(str) {
  const b = str.bytes;
  if (str.hex) { let h = '<'; for (const x of b) h += x.toString(16).padStart(2, '0'); return `${h}>`; }
  let s = '(';
  for (const x of b) {
    if (x === 40 || x === 41 || x === 92) s += `\\${String.fromCharCode(x)}`;
    else if (x === 10) s += '\\n';
    else if (x === 13) s += '\\r';
    else if (x < 32 || x > 126) s += `\\${x.toString(8).padStart(3, '0')}`;
    else s += String.fromCharCode(x);
  }
  return `${s})`;
}
/** A value as PDF text (streams are written by the writer, not here). */
export function valueText(v) {
  if (v === null || v === undefined) return 'null';
  if (v === true) return 'true';
  if (v === false) return 'false';
  if (typeof v === 'number') return numText(v);
  if (v instanceof PdfName) return nameText(v.v);
  if (v instanceof PdfRef) return `${v.n} ${v.g} R`;
  if (v instanceof PdfStr) return strText(v);
  if (Array.isArray(v)) return `[${v.map(valueText).join(' ')}]`;
  if (v instanceof PdfDict) { let s = '<<'; for (const [k, x] of v) s += `${nameText(k)} ${valueText(x)}`; return `${s}>>`; }
  if (v instanceof PdfStream) return valueText(v.dict);
  return 'null';
}
const bytesOf = (s) => { const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255; return out; };

/** The objects of the file being made. Object numbers start at 1. */
export class PdfOut {
  constructor() { this.objs = [null]; }
  reserve() { this.objs.push(null); return this.objs.length - 1; }
  set(n, v) { this.objs[n] = v; }
  add(v) { const n = this.reserve(); this.objs[n] = v; return n; }
  get(n) { return this.objs[n]; }
  resolve(v) { return v instanceof PdfRef ? this.objs[v.n] : v; }

  /** Writes the file. `root` is the catalog's object number. */
  write(root, info) {
    const parts = [];
    let length = 0;
    const put = (b) => { parts.push(b); length += b.length; };
    put(bytesOf('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n'));
    const offsets = [0];
    for (let n = 1; n < this.objs.length; n++) {
      offsets[n] = length;
      const v = this.objs[n];
      if (v instanceof PdfStream) {
        v.dict.set('Length', v.data.length);
        put(bytesOf(`${n} 0 obj\n${valueText(v.dict)}\nstream\n`));
        put(v.data);
        put(bytesOf('\nendstream\nendobj\n'));
      } else {
        put(bytesOf(`${n} 0 obj\n${valueText(v)}\nendobj\n`));
      }
    }
    const xref = length;
    let table = `xref\n0 ${this.objs.length}\n0000000000 65535 f \n`;
    for (let n = 1; n < this.objs.length; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
    put(bytesOf(table));
    put(bytesOf(`trailer\n<</Size ${this.objs.length} /Root ${root} 0 R${info ? ` /Info ${info} 0 R` : ''}>>\nstartxref\n${xref}\n%%EOF\n`));
    const out = new Uint8Array(length);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
}

// ---------- copying pages ----------
const DROP_FROM_PAGE = new Set(['Parent', 'Annots', 'Thumb', 'B', 'PieceInfo', 'Metadata', 'StructParents', 'Tabs', 'AA']);

/**
 * Copies objects of one source document into `out`. Page objects that are copied map to their new numbers;
 * any other page or page-tree node of the source maps to null, so a link can never pull in pages left out.
 */
class Copier {
  constructor(doc, out, pageMap, skip) {
    this.doc = doc;
    this.out = out;
    this.pageMap = pageMap; // source object number -> new number
    this.skip = skip; // source object numbers that become null
    this.memo = new Map();
    this.queue = [];
  }

  ref(r) {
    if (this.pageMap.has(r.n)) return new PdfRef(this.pageMap.get(r.n));
    if (this.skip.has(r.n)) return null;
    if (!this.memo.has(r.n)) { const n = this.out.reserve(); this.memo.set(r.n, n); this.queue.push([r.n, n]); }
    return new PdfRef(this.memo.get(r.n));
  }

  value(v) {
    if (v instanceof PdfRef) return this.ref(v);
    if (Array.isArray(v)) return v.map((x) => this.value(x));
    if (v instanceof PdfStream) return new PdfStream(this.value(v.dict), v.data);
    if (v instanceof PdfDict) { const d = new PdfDict(); for (const [k, x] of v) d.set(k, this.value(x)); return d; }
    return v;
  }

  drain() {
    while (this.queue.length) {
      const [src, n] = this.queue.pop();
      const v = this.doc.get(src);
      this.out.set(n, v === null || v === undefined ? null : this.value(v));
    }
  }

  /** An annotation, without its links back to a page or a form-field parent. */
  annotation(a) {
    const d = this.doc.resolve(a);
    if (!(d instanceof PdfDict)) return null;
    const copy = new PdfDict();
    for (const [k, x] of d) if (k !== 'P' && k !== 'Parent' && k !== 'Popup') copy.set(k, this.value(x));
    return new PdfRef(this.out.add(copy));
  }
}

/**
 * Builds a PDF. `items` in order, each one of:
 *   { kind: 'pdf', doc, pages: [{ index, rotate }] }   pages of a read PDF (rotate adds to the page's own turn, in degrees)
 *   { kind: 'image', jpeg, w, h, page: [widthPt, heightPt] }   a JPEG picture filling its page (w, h in pixels)
 * Returns a PdfOut and the catalog number, so a later step can still change images before writing.
 */
export function assemble(items, { title } = {}) {
  const out = new PdfOut();
  const pagesNum = out.reserve();
  const kids = [];
  const pageInfo = []; // per new page: { num, size: [w, h] }
  for (const item of items) {
    if (item.kind === 'image') {
      const [pw, ph] = item.page;
      const stream = new PdfStream(dictOf({ Type: N('XObject'), Subtype: N('Image'), Width: item.w, Height: item.h, ColorSpace: N('DeviceRGB'), BitsPerComponent: 8, Filter: N('DCTDecode') }), item.jpeg);
      stream.fresh = true; // made just now at the size wanted: not to be compressed again
      const img = out.add(stream);
      // the picture fills the page, keeping its shape, centred
      const k = Math.min(pw / item.w, ph / item.h);
      const dw = item.w * k;
      const dh = item.h * k;
      const content = `q ${numText(dw)} 0 0 ${numText(dh)} ${numText((pw - dw) / 2)} ${numText((ph - dh) / 2)} cm /Im0 Do Q`;
      const contents = out.add(new PdfStream(new PdfDict(), bytesOf(content)));
      const page = out.add(dictOf({ Type: N('Page'), Parent: new PdfRef(pagesNum), MediaBox: [0, 0, pw, ph], Resources: dictOf({ XObject: dictOf({ Im0: new PdfRef(img) }) }), Contents: new PdfRef(contents) }));
      kids.push(new PdfRef(page));
      pageInfo.push({ num: page, size: [pw, ph] });
      continue;
    }
    const { doc } = item;
    const { pages, nodes } = doc.pageList();
    const chosen = item.pages.filter((p) => pages[p.index]);
    const pageMap = new Map();
    const newNums = chosen.map((p) => {
      const n = out.reserve();
      const src = pages[p.index].ref;
      if (src && !pageMap.has(src.n)) pageMap.set(src.n, n);
      return n;
    });
    const skip = new Set(nodes);
    for (const p of pages) if (p.ref && !pageMap.has(p.ref.n)) skip.add(p.ref.n);
    const c = new Copier(doc, out, pageMap, skip);
    chosen.forEach((p, i) => {
      const src = pages[p.index];
      const d = new PdfDict();
      for (const [k, x] of src.dict) if (!DROP_FROM_PAGE.has(k)) d.set(k, c.value(x));
      for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) if (!src.dict.has(k) && src.inherited[k] !== undefined) d.set(k, c.value(src.inherited[k]));
      if (!d.has('MediaBox')) d.set('MediaBox', [0, 0, 612, 792]);
      if (!d.has('Resources')) d.set('Resources', new PdfDict());
      const own = Number(doc.resolve(d.get('Rotate'))) || 0;
      const turn = ((((own + (p.rotate || 0)) % 360) + 360) % 360);
      if (turn) d.set('Rotate', turn); else d.delete('Rotate');
      d.set('Parent', new PdfRef(pagesNum));
      const annots = doc.resolve(src.dict.get('Annots'));
      if (Array.isArray(annots)) {
        const list = annots.map((a) => c.annotation(a)).filter(Boolean);
        if (list.length) d.set('Annots', list);
      }
      out.set(newNums[i], d);
      kids.push(new PdfRef(newNums[i]));
      const box = (out.resolve(d.get('CropBox')) || out.resolve(d.get('MediaBox')) || [0, 0, 612, 792]).map((x) => Number(out.resolve(x)) || 0);
      const size = [Math.abs(box[2] - box[0]), Math.abs(box[3] - box[1])];
      pageInfo.push({ num: newNums[i], size: turn % 180 ? [size[1], size[0]] : size });
      c.drain();
    });
    c.drain();
  }
  out.set(pagesNum, dictOf({ Type: N('Pages'), Kids: kids, Count: kids.length }));
  const root = out.add(dictOf({ Type: N('Catalog'), Pages: new PdfRef(pagesNum) }));
  const info = out.add(dictOf({ Producer: new PdfStr(enc.encode('Yomokit (yomokit.com)')), ...(title ? { Title: new PdfStr(utf16(title), true) } : {}) }));
  return { out, root, info, pages: pageInfo };
}

/** A text string in UTF-16 with its byte-order mark, so any language shows in a reader's title bar. */
function utf16(s) {
  const out = [0xfe, 0xff];
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); out.push(c >> 8, c & 255); }
  return Uint8Array.from(out);
}

// ---------- making it smaller without changing what is drawn ----------
async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Compresses streams that were stored without compression (page drawings, fonts written plainly). */
export async function compressPlainStreams(out) {
  for (let n = 1; n < out.objs.length; n++) {
    const v = out.objs[n];
    if (!(v instanceof PdfStream) || v.dict.has('Filter') || v.data.length < 200) continue;
    const z = await deflate(v.data);
    if (z.length < v.data.length * 0.9) { v.dict.set('Filter', N('FlateDecode')); v.dict.delete('DecodeParms'); v.data = z; }
  }
}

/**
 * The pictures inside the new file that can be stored again at a smaller size: 8-bit RGB or grey, stored as JPEG
 * or Flate. Masks, odd colour spaces and pictures that other pictures use as masks are left as they are.
 * Each entry: { num, width, height, filter, colors, longSidePt } where longSidePt is the long side of the page it is on.
 */
export function findImages(out, pages) {
  const masks = new Set();
  for (const v of out.objs) {
    if (v instanceof PdfStream && nameOf(v.dict.get('Subtype')) === 'Image') {
      for (const k of ['SMask', 'Mask']) { const m = v.dict.get(k); if (m instanceof PdfRef) masks.add(m.n); }
    }
  }
  const pageOf = new Map(); // image number -> long side of the largest page that draws it
  const visit = (res, long, seen) => {
    const r = out.resolve(res);
    if (!(r instanceof PdfDict)) return;
    const xo = out.resolve(r.get('XObject'));
    if (!(xo instanceof PdfDict)) return;
    for (const x of xo.values()) {
      if (!(x instanceof PdfRef) || seen.has(x.n)) continue;
      seen.add(x.n);
      const s = out.get(x.n);
      if (!(s instanceof PdfStream)) continue;
      const sub = nameOf(s.dict.get('Subtype'));
      if (sub === 'Image') pageOf.set(x.n, Math.max(pageOf.get(x.n) || 0, long));
      else if (sub === 'Form') visit(s.dict.get('Resources'), long, seen);
    }
  };
  for (const p of pages) visit(out.get(p.num).get('Resources'), Math.max(...p.size), new Set());
  const list = [];
  for (const [num, longSidePt] of pageOf) {
    if (masks.has(num)) continue;
    const s = out.get(num);
    if (s.fresh) continue;
    const d = s.dict;
    if (d.get('ImageMask') === true || Array.isArray(out.resolve(d.get('Mask'))) || d.has('Decode')) continue;
    if (Number(out.resolve(d.get('BitsPerComponent'))) !== 8) continue;
    const filters = [out.resolve(d.get('Filter'))].flat().filter((f) => f != null).map((f) => nameOf(out.resolve(f)));
    if (filters.length > 1 || (filters.length === 1 && !['DCTDecode', 'FlateDecode'].includes(filters[0]))) continue;
    let cs = out.resolve(d.get('ColorSpace'));
    let colors = 0;
    if (nameOf(cs) === 'DeviceRGB' || nameOf(cs) === 'CalRGB') colors = 3;
    else if (nameOf(cs) === 'DeviceGray' || nameOf(cs) === 'CalGray') colors = 1;
    else if (Array.isArray(cs)) {
      const kind = nameOf(out.resolve(cs[0]));
      if (kind === 'ICCBased') { const icc = out.resolve(cs[1]); const nn = icc instanceof PdfStream ? Number(out.resolve(icc.dict.get('N'))) : 0; colors = nn === 3 || nn === 1 ? nn : 0; }
      else if (kind === 'CalRGB') colors = 3;
      else if (kind === 'CalGray') colors = 1;
    }
    if (!colors) continue;
    const width = Number(out.resolve(d.get('Width')));
    const height = Number(out.resolve(d.get('Height')));
    if (!(width > 0 && height > 0)) continue;
    list.push({ num, width, height, filter: filters[0] || null, colors, longSidePt });
  }
  return list;
}

/** Puts a new JPEG in place of picture `num`. */
export function replaceImage(out, num, { jpeg, w, h }) {
  const s = out.get(num);
  const d = s.dict;
  for (const k of ['Filter', 'DecodeParms', 'DP', 'ColorSpace', 'Width', 'Height', 'BitsPerComponent', 'Length']) d.delete(k);
  d.set('Width', w);
  d.set('Height', h);
  d.set('ColorSpace', N('DeviceRGB'));
  d.set('BitsPerComponent', 8);
  d.set('Filter', N('DCTDecode'));
  s.data = jpeg;
}
