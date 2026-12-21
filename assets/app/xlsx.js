// Reads the first worksheet of an .xlsx file into rows of text, without any library.
// An .xlsx file is a zip of XML files; the platform's DecompressionStream does the inflating.

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Lists the files in a zip archive and returns a function that reads one of them as text. */
export function openZip(buffer) {
  const b = new Uint8Array(buffer);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) {
    if (u32(b, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not-zip');
  const count = u16(b, eocd + 10);
  let p = u32(b, eocd + 16);
  const entries = new Map();
  const dec = new TextDecoder();
  for (let n = 0; n < count && u32(b, p) === 0x02014b50; n++) {
    const method = u16(b, p + 10);
    const size = u32(b, p + 20);
    const nameLen = u16(b, p + 28);
    const extraLen = u16(b, p + 30);
    const commentLen = u16(b, p + 32);
    const local = u32(b, p + 42);
    entries.set(dec.decode(b.subarray(p + 46, p + 46 + nameLen)), { method, size, local });
    p += 46 + nameLen + extraLen + commentLen;
  }
  const read = async (name) => {
    const e = entries.get(name);
    if (!e) return null;
    const start = e.local + 30 + u16(b, e.local + 26) + u16(b, e.local + 28);
    const raw = b.subarray(start, start + e.size);
    if (e.method === 0) return dec.decode(raw);
    if (e.method === 8) return dec.decode(await inflateRaw(raw));
    throw new Error('zip-method');
  };
  return { names: [...entries.keys()], read };
}

const unescapeXml = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&amp;/g, '&');

const textOf = (xml) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1])).join('');

const colIndex = (ref) => {
  let n = 0;
  for (const ch of ref) { const c = ch.charCodeAt(0); if (c < 65 || c > 90) break; n = n * 26 + (c - 64); }
  return n - 1;
};

const plainNumber = (v) => (/[eE]/.test(v) && Number.isFinite(Number(v)) ? String(Number(v)) : v);

/** Rows of the first worksheet. Every cell is text; numbers keep the digits the file stores. */
export async function readXlsx(buffer) {
  const zip = openZip(buffer);
  const sheetName = zip.names.includes('xl/worksheets/sheet1.xml')
    ? 'xl/worksheets/sheet1.xml'
    : zip.names.filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort()[0];
  if (!sheetName) throw new Error('no-sheet');
  const sharedXml = (await zip.read('xl/sharedStrings.xml')) || '';
  const shared = [...sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const sheet = await zip.read(sheetName);

  const rows = [];
  for (const rm of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1];
      const body = cm[2] || '';
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs);
      const type = /\bt="(\w+)"/.exec(attrs);
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
      let value = '';
      if (type && type[1] === 's') value = v ? shared[+v[1]] ?? '' : '';
      else if (type && type[1] === 'inlineStr') value = textOf(body);
      else if (v) value = type && type[1] === 'str' ? unescapeXml(v[1]) : plainNumber(unescapeXml(v[1]));
      const i = ref ? colIndex(ref[1]) : row.length;
      while (row.length < i) row.push('');
      row[i] = value;
    }
    if (row.some((c) => String(c).trim() !== '')) rows.push(row);
  }
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
  return rows.map((r) => r.concat(Array(width - r.length).fill('')).map((c) => String(c).trim()));
}

/** Decodes a CSV or text file: UTF-8 when valid, otherwise the legacy encoding spreadsheets use in that language. */
export function decodeText(buffer, fallback = 'windows-1252') {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder(fallback).decode(buffer);
  }
}
