// The arithmetic of the ID photo tool: where the crop frame sits on the picture, the guide lines for the head,
// how many photos fit on a sheet, and the bytes of the saved file. Nothing here touches the page, so it can be tested.
// Lengths are in millimetres unless a name says otherwise; `img` is { w, h } in pixels of the opened picture.

export const MM_PER_IN = 25.4;
export const PRINT_DPI = 300;
/** Papers a sheet of photos can be laid out on. `photo4x6` is the common photo print (10 × 15 cm). */
export const PAPERS = {
  photo4x6: { w: 101.6, h: 152.4, css: '4in 6in' },
  a4: { w: 210, h: 297, css: '210mm 297mm' },
  letter: { w: 215.9, h: 279.4, css: '8.5in 11in' },
};
export const MAX_ZOOM = 8;
export const MAX_ANGLE = 15; // degrees either way: this straightens a tilted head, it does not turn the picture

const rad = (deg) => (deg * Math.PI) / 180;
export const pxOf = (mm, dpi = PRINT_DPI) => Math.round((mm / MM_PER_IN) * dpi);

/** Millimetres of frame per picture pixel when the picture just covers the frame (zoom 1, no tilt). */
export const baseScale = (spec, img) => Math.max(spec.w / img.w, spec.h / img.h);

// half the width and height, in mm, of the upright box around the tilted frame
function halfBox(spec, angle) {
  const c = Math.abs(Math.cos(rad(angle)));
  const s = Math.abs(Math.sin(rad(angle)));
  return { x: (c * spec.w + s * spec.h) / 2, y: (s * spec.w + c * spec.h) / 2 };
}

/** The smallest zoom at which the frame, tilted by `angle`, still lies wholly on the picture. */
export function minZoom(spec, img, angle = 0) {
  const half = halfBox(spec, angle);
  return Math.max((2 * half.x) / img.w, (2 * half.y) / img.h) / baseScale(spec, img);
}

/**
 * Keeps a view inside what is possible. A view is { zoom, angle, ox, oy }: ox and oy say how far, in picture pixels,
 * the middle of the frame is from the middle of the picture. The frame never leaves the picture, so a saved photo
 * has no blank corner.
 */
export function clampView(spec, img, view) {
  const angle = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, Number(view.angle) || 0));
  const low = minZoom(spec, img, angle);
  const zoom = Math.max(low, Math.min(Math.max(MAX_ZOOM, low), Number(view.zoom) || low));
  const scale = baseScale(spec, img) * zoom;
  const half = halfBox(spec, angle);
  const roomX = Math.max(0, img.w / 2 - half.x / scale);
  const roomY = Math.max(0, img.h / 2 - half.y / scale);
  const ox = Math.max(-roomX, Math.min(roomX, Number(view.ox) || 0));
  const oy = Math.max(-roomY, Math.min(roomY, Number(view.oy) || 0));
  return { zoom, angle, ox, oy };
}

/** The view a picture opens with: the whole width or height in the frame, the upper part kept (faces sit high). */
export function startView(spec, img) {
  const v = clampView(spec, img, { zoom: 1, angle: 0, ox: 0, oy: 0 });
  const spare = img.h / 2 - spec.h / 2 / baseScale(spec, img);
  return clampView(spec, img, { ...v, oy: -spare * 0.5 });
}

/** Moves the picture under the frame by (dx, dy) millimetres of the frame. */
export function panView(spec, img, view, dx, dy) {
  const scale = baseScale(spec, img) * view.zoom;
  const a = rad(-view.angle);
  const ix = (Math.cos(a) * dx - Math.sin(a) * dy) / scale;
  const iy = (Math.sin(a) * dx + Math.cos(a) * dy) / scale;
  return clampView(spec, img, { ...view, ox: view.ox - ix, oy: view.oy - iy });
}

/** How many pixels of the opened picture lie across the width of the frame: fewer than the saved file has means it is being enlarged. */
export const sourceAcross = (spec, img, view) => spec.w / (baseScale(spec, img) * view.zoom);

/**
 * The numbers a canvas needs to draw the crop `outW` pixels wide: translate to the middle, rotate, scale, then draw the
 * picture with its top-left corner at (-cx, -cy).
 */
export function drawPlan(spec, img, view, outW) {
  const k = outW / spec.w;
  return { rotate: rad(view.angle), scale: baseScale(spec, img) * view.zoom * k, cx: img.w / 2 + view.ox, cy: img.h / 2 + view.oy };
}

/**
 * Guide lines for the head, in mm from the top of the photo: where the top of the head goes, and the band the chin must
 * fall in. `spec.head` is [shortest, longest] head, chin to crown. Where the issuing office says how much room to leave
 * above the head, `spec.top` is [least, most]; otherwise the head is placed a little above the middle of the photo.
 * A rule about eye height (`spec.eyes`, mm from the bottom edge) becomes its own band. Returns null without a head rule.
 */
export function guideOf(spec) {
  if (!spec.head) return null;
  const [low, high] = spec.head;
  const crown = spec.top ? (spec.top[0] + spec.top[1]) / 2 : Math.max(1.5, (spec.h - high) * 0.45);
  const g = { crown, chinMin: crown + low, chinMax: Math.min(spec.h - 0.5, crown + high), faceW: ((low + high) / 2) * 0.74 };
  if (spec.eyes) { g.eyesMin = spec.h - spec.eyes[1]; g.eyesMax = spec.h - spec.eyes[0]; }
  return g;
}

/**
 * Lays as many photos as fit on a sheet, trying the paper both ways round. `margin` keeps clear of the edge a photo
 * printer trims; `gap` leaves room for the cut. Positions are the top-left corners in mm.
 */
export function sheetLayout(paper, spec, { margin = 5, gap = 2, limit = 0 } = {}) {
  const fit = (pageW, pageH) => {
    const cols = Math.max(0, Math.floor((pageW - 2 * margin + gap) / (spec.w + gap)));
    const rows = Math.max(0, Math.floor((pageH - 2 * margin + gap) / (spec.h + gap)));
    return { pageW, pageH, cols, rows };
  };
  const upright = fit(paper.w, paper.h);
  const sideways = fit(paper.h, paper.w);
  const best = sideways.cols * sideways.rows > upright.cols * upright.rows ? sideways : upright;
  const most = best.cols * best.rows;
  const count = limit > 0 ? Math.min(limit, most) : most;
  const usedW = best.cols * spec.w + (best.cols - 1) * gap;
  const usedH = best.rows * spec.h + (best.rows - 1) * gap;
  const x0 = (best.pageW - usedW) / 2;
  const y0 = (best.pageH - usedH) / 2;
  const spots = [];
  for (let i = 0; i < count; i++) spots.push({ x: x0 + (i % best.cols) * (spec.w + gap), y: y0 + Math.floor(i / best.cols) * (spec.h + gap) });
  return { ...best, most, count, spots, sideways: best === sideways && best.pageW !== paper.w };
}

/** The pixel size of the saved file: what the office asks for, or the print size at 300 dots per inch. */
export function filePixels(spec) {
  if (spec.file && spec.file.w && spec.file.h) return { w: spec.file.w, h: spec.file.h };
  return { w: pxOf(spec.w), h: pxOf(spec.h) };
}

/** Reads "413x531", "413 × 531" or "413*531". Returns { w, h } or null. */
export function parsePixels(text) {
  const m = /^\s*(\d{2,5})\s*[x×*]\s*(\d{2,5})\s*$/i.exec(String(text || ''));
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
}

/** A file-size limit in bytes. A kilobyte is counted as 1,000 bytes, the stricter of the two readings, so the file passes either way. */
export const kbToBytes = (kb) => Math.floor(Number(kb) * 1000);

/**
 * Finds the best JPEG quality whose file is no larger than `maxBytes` (and, when asked, no smaller than `minBytes`).
 * `encode(quality)` resolves to something with a `size` in bytes. Returns { file, quality, over, under }:
 * `over` when even the lowest quality is too large (the picture has too many pixels for the limit).
 */
export async function fitBytes(encode, { maxBytes = Infinity, minBytes = 0, top = 0.92, bottom = 0.3 } = {}) {
  let file = await encode(top);
  if (file.size <= maxBytes) {
    if (file.size < minBytes && top < 1) {
      const full = await encode(1);
      if (full.size <= maxBytes) return { file: full, quality: 1, over: false, under: full.size < minBytes };
    }
    return { file, quality: top, over: false, under: file.size < minBytes };
  }
  let lo = bottom;
  let hi = top;
  let best = null;
  for (let i = 0; i < 7; i++) {
    const q = (lo + hi) / 2;
    file = await encode(q);
    if (file.size <= maxBytes) { best = { file, quality: q }; lo = q; } else hi = q;
  }
  if (best) return { ...best, over: false, under: best.file.size < minBytes };
  file = await encode(bottom);
  return { file, quality: bottom, over: file.size > maxBytes, under: false };
}

/**
 * Writes the print resolution into a JPEG, so a program that opens the file shows the photo at its real size
 * (a 413-pixel-wide passport photo at 300 dpi is 35 mm wide). Browsers save JPEGs without it.
 */
export function setJpegDpi(bytes, dpi) {
  const d = Math.max(1, Math.min(65535, Math.round(dpi)));
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const jfif = bytes[2] === 0xff && bytes[3] === 0xe0 && bytes[6] === 0x4a && bytes[7] === 0x46 && bytes[8] === 0x49 && bytes[9] === 0x46 && bytes[10] === 0;
  if (jfif) {
    const out = bytes.slice();
    out[13] = 1; // units: dots per inch
    out[14] = d >> 8; out[15] = d & 255;
    out[16] = d >> 8; out[17] = d & 255;
    return out;
  }
  const app0 = [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, d >> 8, d & 255, d >> 8, d & 255, 0, 0];
  const out = new Uint8Array(bytes.length + app0.length);
  out.set(bytes.subarray(0, 2), 0);
  out.set(app0, 2);
  out.set(bytes.subarray(2), 2 + app0.length);
  return out;
}

const norm = (s) => String(s).toLowerCase().replace(/[\s_-]+/g, '');
/** Finds a purpose by its id or one of its other names. Returns the id or null. */
export function resolvePurpose(value, catalog) {
  if (!value) return null;
  const v = norm(value);
  const hit = catalog.find((p) => norm(p.id) === v) || catalog.find((p) => [p.name, p.nameEn, ...(p.aliases || [])].filter(Boolean).some((a) => norm(a) === v));
  return hit ? hit.id : null;
}

/** Checks a size typed by hand. Returns the spec or null. */
export function customPhoto({ w, h }) {
  const [W, H] = [Number(w), Number(h)];
  if (!(W >= 10 && W <= 200 && H >= 10 && H <= 200)) return null;
  return { id: 'custom', w: W, h: H };
}
