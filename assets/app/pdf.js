// Writes a PDF in which each page is one picture of a label sheet (greyscale, or colour when asked), placed at exact page size.
// A picture (rather than PDF text) keeps every language and font working with no font files to embed.

const enc = new TextEncoder();

async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const num = (n) => String(Math.round(n * 1000) / 1000);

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

  /**
   * Adds one page. `gray` holds pxW * pxH bytes, one per pixel, 0 = black and 255 = white;
   * or `rgb` holds three bytes per pixel for a page in colour.
   */
  async addPage({ widthPt, heightPt, pxW, pxH, gray, rgb }) {
    const pixels = rgb || gray;
    if (!pixels || pixels.length !== pxW * pxH * (rgb ? 3 : 1)) throw new Error('pixel count does not match the picture size');
    const base = this.offsets.length;
    const [pageId, contentId, imageId] = [base, base + 1, base + 2];
    this.offsets.length = base + 3;
    this.pageIds.push(pageId);

    this.begin(pageId);
    this.write(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(widthPt)} ${num(heightPt)}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`);

    const content = `q ${num(widthPt)} 0 0 ${num(heightPt)} 0 0 cm /Im0 Do Q`;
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
