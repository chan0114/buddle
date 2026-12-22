// Writes a PDF in which each page is one picture of a label sheet (greyscale, or colour when asked), placed at exact page size.
// A picture (rather than PDF text) keeps every language and font working with no font files to embed.

const enc = new TextEncoder();

async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const num = (n) => String(Math.round(n * 1000) / 1000);

// Characters the standard PDF encoding (WinAnsi) places outside Latin-1.
const WIN = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
// Widths of Helvetica, in thousandths of the text size, for the characters from space to ~.
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];

/** A text as a PDF string in WinAnsi, with its width in Helvetica; characters the encoding lacks are left out. */
export function pdfString(text) {
  let out = '';
  let width = 0;
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    const byte = WIN[ch] ?? (code >= 32 && code <= 126 ? code : code >= 0xa0 && code <= 0xff ? code : 0);
    if (!byte) continue;
    width += byte <= 126 ? HELV[byte - 32] : 556;
    out += byte === 40 || byte === 41 || byte === 92 ? `\\${String.fromCharCode(byte)}` : byte <= 126 ? String.fromCharCode(byte) : `\\${byte.toString(8)}`;
  }
  return { str: out, width };
}

export class PdfWriter {
  constructor() {
    this.parts = [];
    this.length = 0;
    this.offsets = [0, 0, 0]; // object 1 = catalog, 2 = page tree, written at the end
    this.pageIds = [];
    this.write('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', true);
  }

  write(chunk, latin1 = false) {
    const bytes = typeof chunk === 'string'
      ? (latin1 ? Uint8Array.from(chunk, (c) => c.charCodeAt(0)) : enc.encode(chunk))
      : chunk;
    this.parts.push(bytes);
    this.length += bytes.length;
  }

  begin(id) {
    this.offsets[id] = this.length;
    this.write(`${id} 0 obj\n`);
  }

  /** The one font the hidden text layer uses; it is built into every PDF reader, so no font file is needed. */
  font() {
    if (!this.fontId) {
      this.fontId = this.offsets.length;
      this.offsets.length += 1;
      this.begin(this.fontId);
      this.write('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n');
    }
    return this.fontId;
  }

  /**
   * Adds one page. `gray` holds pxW * pxH bytes, one per pixel, 0 = black and 255 = white;
   * or `rgb` holds three bytes per pixel for a page in colour.
   * `texts` (optional) are the words on the page, written invisibly over the picture so they can be selected and searched:
   * [{ x, y, size, text, w }] in points, x at the left end and y at the baseline counted from the top, w the width as drawn.
   */
  async addPage({ widthPt, heightPt, pxW, pxH, gray, rgb, texts }) {
    const pixels = rgb || gray;
    if (!pixels || pixels.length !== pxW * pxH * (rgb ? 3 : 1)) throw new Error('pixel count does not match the picture size');
    const layer = (texts || []).map((t) => ({ ...t, ...pdfString(t.text) })).filter((t) => t.str.trim() && t.size > 0);
    const fontId = layer.length ? this.font() : 0;
    const base = this.offsets.length;
    const [pageId, contentId, imageId] = [base, base + 1, base + 2];
    this.offsets.length = base + 3;
    this.pageIds.push(pageId);

    this.begin(pageId);
    this.write(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(widthPt)} ${num(heightPt)}] /Resources << /XObject << /Im0 ${imageId} 0 R >>${fontId ? ` /Font << /F1 ${fontId} 0 R >>` : ''} >> /Contents ${contentId} 0 R >>\nendobj\n`);

    // text render mode 3 draws nothing; the horizontal scale stretches each line to the width it has in the picture
    const hidden = layer.map((t) => {
      const natural = (t.width * t.size) / 1000;
      const scale = t.w > 0 && natural > 0 ? Math.min(300, Math.max(30, (t.w / natural) * 100)) : 100;
      return `/F1 ${num(t.size)} Tf ${num(scale)} Tz 1 0 0 1 ${num(t.x)} ${num(heightPt - t.y)} Tm (${t.str}) Tj`;
    }).join('\n');
    const content = `q ${num(widthPt)} 0 0 ${num(heightPt)} 0 0 cm /Im0 Do Q${hidden ? `\nBT 3 Tr\n${hidden}\nET` : ''}`;
    this.begin(contentId);
    this.write(`<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);

    const data = await deflate(pixels);
    this.begin(imageId);
    this.write(`<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace ${rgb ? '/DeviceRGB' : '/DeviceGray'} /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>\nstream\n`);
    this.write(data);
    this.write('\nendstream\nendobj\n');
  }

  /** Finishes the file and returns its bytes. */
  finish() {
    this.begin(1);
    this.write('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    this.begin(2);
    this.write(`<< /Type /Pages /Count ${this.pageIds.length} /Kids [${this.pageIds.map((id) => `${id} 0 R`).join(' ')}] >>\nendobj\n`);

    const xref = this.length;
    const total = this.offsets.length;
    let table = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let id = 1; id < total; id++) table += `${String(this.offsets[id]).padStart(10, '0')} 00000 n \n`;
    this.write(table);
    this.write(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

    const out = new Uint8Array(this.length);
    let at = 0;
    for (const p of this.parts) { out.set(p, at); at += p.length; }
    return out;
  }
}
