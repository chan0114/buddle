// The ID photo tool: open a picture, place the face inside the frame of the chosen document, then save a file of the
// exact pixel size and weight, or a sheet of copies to print. The picture is read and drawn in this browser only.
import { PAPERS, PRINT_DPI, MM_PER_IN, MAX_ZOOM, pxOf, baseScale, minZoom, clampView, startView, panView, sourceAcross, drawPlan, guideOf, sheetLayout, filePixels, parsePixels, kbToBytes, fitBytes, setJpegDpi, resolvePurpose, customPhoto } from './photo-layout.js?v=bce65ec4';
import { parseLink, buildLink } from './link.js?v=bce65ec4';

const $ = (id) => document.getElementById(id);
const root = $('tool');
const boot = JSON.parse($('boot').textContent);
const T = boot.strings;
const STORE_KEY = 'yomokit-photo-v1';
const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; } })();
const fill = (text, values) => String(text).replace(/\{(\w+)\}/g, (_, k) => (k in values ? values[k] : `{${k}}`));
const nameOf = (p) => (boot.locale === 'ko' || !p.nameEn ? p.name : p.nameEn);
const trim = (v) => String(Math.round(v * 100) / 100);

const state = {
  purposeId: root.dataset.purpose,
  custom: { w: 35, h: 45, ...(saved.custom || {}) },
  img: null, // { source, w, h, name }
  view: { zoom: 1, angle: 0, ox: 0, oy: 0 },
  guides: saved.guides !== false,
  paper: PAPERS[saved.paper] ? saved.paper : boot.paper,
  copies: 0, // 0 = as many as fit
  file: { w: 0, h: 0, kb: 0, touched: false, wTouched: false },
};
if (!root.dataset.lock && saved.purposes && saved.purposes[boot.locale]) state.purposeId = saved.purposes[boot.locale];

const persist = () => {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({
      purposes: { ...(saved.purposes || {}), ...(root.dataset.lock ? {} : { [boot.locale]: state.purposeId }) }, custom: state.custom, guides: state.guides, paper: state.paper,
    }));
  } catch { /* storage unavailable: settings simply do not carry over */ }
};

/** The size being made. "original" keeps the shape of the opened picture and only changes its pixels and weight. */
function specNow() {
  if (state.purposeId === 'custom') return customPhoto(state.custom) || { id: 'custom', w: 35, h: 45 };
  if (state.purposeId === 'original') {
    const img = state.img || { w: 3, h: 4 };
    return { id: 'original', w: 100, h: (100 * img.h) / img.w, free: true };
  }
  return boot.catalog.find((p) => p.id === state.purposeId) || boot.catalog[0];
}

// ---------- drawing ----------
const reduced = new Map(); // smaller copies of the picture, so a large photo shrinks smoothly
function sourceFor(scale) {
  let level = 0;
  while (scale * 2 ** level < 0.5 && level < 4) level++;
  let source = state.img.source;
  for (let n = 1; n <= level; n++) {
    if (!reduced.has(n)) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(state.img.w / 2 ** n));
      c.height = Math.max(1, Math.round(state.img.h / 2 ** n));
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(source, 0, 0, c.width, c.height);
      reduced.set(n, c);
    }
    source = reduced.get(n);
  }
  return { source, factor: level ? source.width / state.img.w : 1 };
}

/** Draws the crop into a canvas context, `W` pixels wide and `H` high, on white. */
function drawCrop(ctx, W, H) {
  const spec = specNow();
  ctx.save();
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  if (state.img) {
    const p = drawPlan(spec, state.img, state.view, W);
    const src = sourceFor(p.scale);
    ctx.translate(W / 2, H / 2);
    ctx.rotate(p.rotate);
    ctx.scale(p.scale / src.factor, p.scale / src.factor);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src.source, -p.cx * src.factor, -p.cy * src.factor);
  }
  ctx.restore();
}

function label(ctx, text, x, y, colour, alignRight) {
  ctx.font = '600 12px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 12;
  const left = alignRight ? x - w : x;
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.roundRect(left, y - 10, w, 20, 6);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + 6, y + 0.5);
}

function drawGuides(ctx, W, H, spec) {
  const g = guideOf(spec);
  const k = W / spec.w;
  const line = (draw) => { for (const [width, colour] of [[4, 'rgba(255,255,255,.85)'], [1.6, '#2a62f0']]) { ctx.lineWidth = width; ctx.strokeStyle = colour; ctx.beginPath(); draw(); ctx.stroke(); } };
  ctx.save();
  ctx.setLineDash([6, 6]);
  line(() => { ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); });
  if (g) {
    const mid = (g.chinMin + g.chinMax) / 2;
    line(() => ctx.ellipse(W / 2, ((g.crown + mid) / 2) * k, (g.faceW / 2) * k, ((mid - g.crown) / 2) * k, 0, 0, Math.PI * 2));
    ctx.setLineDash([]);
    if (g.eyesMin != null) {
      ctx.fillStyle = 'rgba(42,98,240,.22)';
      ctx.fillRect(0, g.eyesMin * k, W, (g.eyesMax - g.eyesMin) * k);
      label(ctx, T.phEyes, W - 6, ((g.eyesMin + g.eyesMax) / 2) * k, 'rgba(42,98,240,.92)', true);
    }
    ctx.fillStyle = 'rgba(22,163,74,.3)';
    ctx.fillRect(0, g.chinMin * k, W, (g.chinMax - g.chinMin) * k);
    line(() => { ctx.moveTo(0, g.crown * k); ctx.lineTo(W, g.crown * k); });
    label(ctx, T.phCrown, 6, g.crown * k + 13, 'rgba(42,98,240,.92)');
    label(ctx, T.phChin, 6, ((g.chinMin + g.chinMax) / 2) * k, 'rgba(21,128,61,.94)');
  }
  ctx.restore();
}

const canvas = $('preview');
function drawPreview() {
  const spec = specNow();
  const cssW = Math.min(canvas.parentElement.clientWidth - 28, 440, (Math.min(window.innerHeight * 0.62, 560) * spec.w) / spec.h);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = Math.max(120, Math.round(cssW));
  const H = Math.round((W * spec.h) / spec.w);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (!state.img) { ctx.fillStyle = '#e5e9f0'; ctx.fillRect(0, 0, canvas.width, canvas.height); } else drawCrop(ctx, canvas.width, canvas.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (state.guides && (state.img || guideOf(spec))) drawGuides(ctx, W, H, spec);
}

// ---------- the saved file and the sheet ----------
const blobOf = (c, quality) => new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', quality));
function cropCanvas(W, H) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  drawCrop(c.getContext('2d'), W, H);
  return c;
}

let stamp = 0; // moves with every change, so an estimate made for an older state is thrown away
let lastFile = null;
async function makeFile() {
  const spec = specNow();
  let { w, h } = state.file;
  const kb = state.file.kb;
  const minKb = !state.file.touched && spec.file && spec.file.minKb ? spec.file.minKb : 0;
  let res;
  for (let round = 0; ; round++) {
    const c = cropCanvas(w, h);
    res = await fitBytes((q) => blobOf(c, q), { maxBytes: kb > 0 ? kbToBytes(kb) : Infinity, minBytes: minKb * 1024 });
    // when only the weight matters, the picture is made smaller until it fits, unless the width was typed by hand
    if (!(res.over && spec.free && !state.file.wTouched && round < 6 && w > 160)) break;
    w = Math.max(160, Math.floor(w * Math.sqrt(kbToBytes(kb) / res.file.size) * 0.95));
    h = Math.max(1, Math.round((w * spec.h) / spec.w));
  }
  const dpi = spec.free ? 0 : Math.round(w / (spec.w / MM_PER_IN));
  const bytes = new Uint8Array(await res.file.arrayBuffer());
  const out = dpi ? setJpegDpi(bytes, dpi) : bytes;
  return { blob: new Blob([out], { type: 'image/jpeg' }), over: res.over, under: res.under, w, h, shrunk: w !== state.file.w };
}

function sheetCanvas(pxPerMm) {
  const spec = specNow();
  const lay = sheetLayout(PAPERS[state.paper], spec, { limit: state.copies });
  const c = document.createElement('canvas');
  c.width = Math.round(lay.pageW * pxPerMm);
  c.height = Math.round(lay.pageH * pxPerMm);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  if (!lay.count) return { canvas: c, lay };
  const pw = Math.round(spec.w * pxPerMm);
  const ph = Math.round(spec.h * pxPerMm);
  const one = cropCanvas(pw, ph);
  ctx.strokeStyle = '#9aa3af';
  ctx.lineWidth = Math.max(1, pxPerMm * 0.12);
  for (const s of lay.spots) {
    const x = Math.round(s.x * pxPerMm);
    const y = Math.round(s.y * pxPerMm);
    ctx.drawImage(one, x, y);
    ctx.strokeRect(x - ctx.lineWidth / 2, y - ctx.lineWidth / 2, pw + ctx.lineWidth, ph + ctx.lineWidth); // the cutting line, just outside the photo
  }
  return { canvas: c, lay };
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

let toastTimer;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 5000);
}

async function busy(button, work) {
  if (button.disabled) return;
  const text = button.textContent;
  button.disabled = true;
  button.textContent = T.phWorking;
  try { await work(); } catch (err) { console.error(err); toast(T.phFailed); } finally { button.disabled = false; button.textContent = text; }
}

const kbText = (bytes) => (bytes < 10000 ? trim(bytes / 1000) : String(Math.round(bytes / 1000)));
const baseName = () => (state.purposeId === 'original' || state.purposeId === 'custom' ? 'photo' : `photo-${state.purposeId}`);

async function saveFile() {
  if (!needPhoto()) return;
  await busy($('save-file'), async () => {
    const mine = stamp;
    const f = lastFile && lastFile.stamp === mine ? lastFile : { ...(await makeFile()), stamp: mine };
    lastFile = f;
    download(f.blob, `${baseName()}-${f.w}x${f.h}.jpg`);
    toast(f.over ? fill(T.phOver, { kb: state.file.kb }) : fill(T.phSaved, { w: f.w, h: f.h, kb: kbText(f.blob.size) }));
  });
}

async function saveSheet() {
  if (!needPhoto() || !needSheet()) return;
  await busy($('save-sheet'), async () => {
    const { canvas: c, lay } = sheetCanvas(PRINT_DPI / MM_PER_IN);
    const bytes = setJpegDpi(new Uint8Array(await (await blobOf(c, 0.95)).arrayBuffer()), PRINT_DPI);
    download(new Blob([bytes], { type: 'image/jpeg' }), `${baseName()}-sheet-${state.paper === 'photo4x6' ? '4x6' : state.paper}.jpg`);
    toast(fill(T.phSheetSaved, { n: lay.count }));
  });
}

async function printSheet() {
  if (!needPhoto() || !needSheet()) return;
  await busy($('print'), async () => {
    const { canvas: c, lay } = sheetCanvas(PRINT_DPI / MM_PER_IN);
    const url = URL.createObjectURL(await blobOf(c, 0.95));
    const holder = $('print-root');
    holder.textContent = '';
    const div = document.createElement('div');
    div.className = 'sheet';
    const img = new Image();
    img.src = url;
    await img.decode();
    div.append(img);
    holder.append(div);
    $('print-style').textContent = `@page{size:${trim(lay.pageW)}mm ${trim(lay.pageH)}mm;margin:0}@media print{#print-root .sheet{width:${trim(lay.pageW)}mm;height:${trim(lay.pageH)}mm}}`;
    const cleanup = () => { URL.revokeObjectURL(url); holder.textContent = ''; window.removeEventListener('afterprint', cleanup); };
    window.addEventListener('afterprint', cleanup);
    window.print();
  });
}

function needPhoto() {
  if (state.img) return true;
  toast(T.phNeedPhoto);
  return false;
}
function needSheet() {
  if (!specNow().free && sheetLayout(PAPERS[state.paper], specNow()).most) return true;
  toast(T.phNoSheet);
  return false;
}

// ---------- what the page says about the result ----------
let estimateTimer;
function refresh({ keepFile = false } = {}) {
  stamp++;
  const spec = specNow();
  if (state.img) state.view = clampView(spec, state.img, state.view);
  if (!state.file.touched) state.file.wTouched = false;
  if (!keepFile && !state.file.touched) {
    const px = spec.free && state.img ? { w: Math.min(state.img.w, 1600), h: Math.round((Math.min(state.img.w, 1600) * state.img.h) / state.img.w) } : filePixels(spec);
    state.file.w = px.w;
    state.file.h = px.h;
    state.file.kb = spec.file && spec.file.maxKb ? spec.file.maxKb : 0;
  }
  state.file.h = Math.max(1, Math.round((state.file.w * spec.h) / spec.w));
  $('file-w').value = state.file.w;
  $('file-h').value = state.file.h;
  $('file-kb').value = state.file.kb || '';
  root.toggleAttribute('data-filled', !!state.img);
  $('empty').hidden = !!state.img;
  $('adjust-block').classList.toggle('off', !state.img);
  syncSliders();
  drawPreview();
  describe();
  clearTimeout(estimateTimer);
  estimateTimer = setTimeout(estimate, 350);
}

function describe() {
  const spec = specNow();
  const parts = [];
  if (spec.free) parts.push(T.phSpecFree);
  else parts.push(fill(T.phSpecSize, { w: trim(spec.w), h: trim(spec.h) }));
  if (spec.head) parts.push(fill(T.phSpecHead, { a: trim(spec.head[0]), b: trim(spec.head[1]) }));
  if (spec.file && spec.file.w) parts.push(fill(T.phSpecPixels, { w: spec.file.w, h: spec.file.h }));
  if (spec.file && spec.file.maxKb) parts.push(fill(T.phSpecKb, { size: spec.file.maxKb >= 1000 ? `${trim(spec.file.maxKb / 1000)} MB` : `${spec.file.maxKb} KB` }));
  if (spec.bg && T.phBg[spec.bg]) parts.push(T.phBg[spec.bg]);
  if (spec.months) parts.push(spec.months === 1 ? T.phSpecMonth1 : fill(T.phSpecMonths, { n: spec.months }));
  $('spec-line').textContent = parts.join(' · ');
  const src = $('spec-source');
  src.hidden = !spec.source;
  if (spec.source) {
    src.querySelector('a').href = spec.source;
    src.querySelector('span').textContent = spec.checked ? fill(T.phChecked, { date: spec.checked }) : '';
  }
  $('custom-fields').hidden = state.purposeId !== 'custom';
  $('guides-row').hidden = !guideOf(spec);
  $('guide-hint').hidden = !guideOf(spec);
  const lay = spec.free ? { most: 0, count: 0 } : sheetLayout(PAPERS[state.paper], spec, { limit: state.copies });
  $('sheet-block').classList.toggle('off', spec.free);
  $('sheet-note').textContent = spec.free ? T.phNoSheet : lay.most ? fill(T.phSheetFits, { n: lay.count, most: lay.most }) : T.phNoSheet;
  $('copies').max = Math.max(1, lay.most);
  $('summary').textContent = state.img ? fill(T.phSummary, { w: state.file.w, h: state.file.h }) : T.phSummaryEmpty;
}

async function estimate() {
  const mine = stamp;
  const note = $('file-note');
  const warn = $('warn');
  drawSheetPreview();
  if (!state.img) { note.textContent = ''; warn.hidden = true; return; }
  const f = await makeFile();
  if (mine !== stamp) return;
  lastFile = { ...f, stamp: mine };
  note.textContent = fill(T.phFileNote, { w: f.w, h: f.h, kb: kbText(f.blob.size) }) + (f.shrunk ? ` ${T.phShrunk}` : '');
  const problems = [];
  if (f.over) problems.push(fill(T.phOver, { kb: state.file.kb }));
  if (f.under) problems.push(fill(T.phUnder, { kb: specNow().file.minKb }));
  const across = sourceAcross(specNow(), state.img, state.view);
  if (across < state.file.w * 0.8) problems.push(fill(T.phSmall, { have: Math.round(across), need: state.file.w }));
  warn.hidden = !problems.length;
  warn.textContent = problems.join(' ');
}

function drawSheetPreview() {
  const c = $('sheet-preview');
  const spec = specNow();
  const wrap = $('sheet-wrap');
  if (!state.img || spec.free || !sheetLayout(PAPERS[state.paper], spec).most) { wrap.hidden = true; return; }
  wrap.hidden = false;
  const { canvas: made, lay } = sheetCanvas(3);
  c.width = made.width;
  c.height = made.height;
  c.getContext('2d').drawImage(made, 0, 0);
  c.style.aspectRatio = `${lay.pageW} / ${lay.pageH}`;
  $('sheet-caption').textContent = fill(T.phSheetCaption, { paper: T.phPapers[state.paper], n: lay.count });
}

// ---------- opening a picture ----------
async function openFile(file) {
  if (!file) return;
  if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name)) { toast(T.phNotImage); return; }
  try {
    let source;
    try { source = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {
      source = await new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = reject; im.src = URL.createObjectURL(file); });
    }
    setImage({ source, w: source.width || source.naturalWidth, h: source.height || source.naturalHeight, name: file.name });
    $('photo-status').textContent = fill(T.phOpened, { name: file.name, w: state.img.w, h: state.img.h });
  } catch {
    toast(/\.hei[cf]$/i.test(file.name) || /hei[cf]/.test(file.type) ? T.phHeic : T.phCannotOpen);
  }
}

function setImage(img) {
  reduced.clear();
  state.img = img;
  state.view = startView(specNow(), img);
  state.file.touched = false;
  refresh();
}

/** A drawn figure, so the tool can be tried without a photo of anyone. */
function sampleImage() {
  const c = document.createElement('canvas');
  c.width = 1200;
  c.height = 1600;
  const x = c.getContext('2d');
  x.fillStyle = '#f4f6f9';
  x.fillRect(0, 0, 1200, 1600);
  x.fillStyle = '#3b4a63';
  x.beginPath();
  x.moveTo(130, 1600); x.bezierCurveTo(150, 1220, 380, 1130, 600, 1130); x.bezierCurveTo(820, 1130, 1050, 1220, 1070, 1600);
  x.fill();
  x.fillStyle = '#e3b594';
  x.fillRect(505, 960, 190, 220);
  x.beginPath(); x.ellipse(600, 690, 250, 330, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#2b2622';
  x.beginPath(); x.ellipse(600, 520, 268, 190, 0, Math.PI, 0); x.fill();
  x.fillRect(332, 510, 40, 150); x.fillRect(828, 510, 40, 150);
  x.fillStyle = '#2b2622';
  x.beginPath(); x.ellipse(500, 700, 24, 15, 0, 0, Math.PI * 2); x.ellipse(700, 700, 24, 15, 0, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#a8765a'; x.lineWidth = 9; x.lineCap = 'round';
  x.beginPath(); x.moveTo(540, 870); x.quadraticCurveTo(600, 892, 660, 870); x.stroke();
  return { source: c, w: 1200, h: 1600, name: 'sample' };
}
function openSample() {
  setImage(sampleImage());
  // the drawn head is placed on the guide lines, to show what a finished photo looks like
  const spec = specNow();
  const g = guideOf(spec);
  if (g) {
    const headPx = 1020 - 330; // chin and top of the hair in the drawing
    const zoom = ((g.chinMin + g.chinMax) / 2 - g.crown) / headPx / baseScale(spec, state.img);
    const scale = baseScale(spec, state.img) * zoom;
    state.view = clampView(spec, state.img, { zoom, angle: 0, ox: 0, oy: 330 + (spec.h / 2 - g.crown) / scale - 800 });
  }
  $('photo-status').textContent = T.phSampleNote;
  refresh();
}

// ---------- moving and zooming ----------
const ZOOM_SPAN = 4; // the slider runs from the smallest zoom to four times it
function syncSliders() {
  if (!state.img) return;
  const low = minZoom(specNow(), state.img, state.view.angle);
  $('zoom-range').value = Math.round(Math.max(0, Math.min(1, Math.log(state.view.zoom / low) / Math.log(ZOOM_SPAN))) * 1000);
  $('angle-range').value = state.view.angle;
  $('angle-value').textContent = `${state.view.angle > 0 ? '+' : ''}${trim(state.view.angle)}°`;
}
function zoomBy(factor) {
  if (!state.img) return;
  state.view = clampView(specNow(), state.img, { ...state.view, zoom: Math.min(MAX_ZOOM, state.view.zoom * factor) });
  refresh({ keepFile: true });
}
const mmPerCssPx = () => specNow().w / canvas.getBoundingClientRect().width;
const pointers = new Map();
let pinch = 0;
canvas.addEventListener('pointerdown', (e) => {
  if (!state.img) return;
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
});
canvas.addEventListener('pointermove', (e) => {
  const was = pointers.get(e.pointerId);
  if (!was || !state.img) return;
  const now = { x: e.clientX, y: e.clientY };
  pointers.set(e.pointerId, now);
  const k = mmPerCssPx();
  if (pointers.size === 1) {
    state.view = panView(specNow(), state.img, state.view, (now.x - was.x) * k, (now.y - was.y) * k);
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch > 0 && d > 0) state.view = clampView(specNow(), state.img, { ...state.view, zoom: Math.min(MAX_ZOOM, state.view.zoom * (d / pinch)) });
    pinch = d;
    state.view = panView(specNow(), state.img, state.view, ((now.x - was.x) * k) / 2, ((now.y - was.y) * k) / 2);
  }
  refresh({ keepFile: true });
});
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (e) => { pointers.delete(e.pointerId); pinch = 0; });
canvas.addEventListener('wheel', (e) => {
  if (!state.img || !(e.ctrlKey || e.metaKey)) return; // a plain wheel still scrolls the page
  e.preventDefault();
  zoomBy(Math.exp(-e.deltaY * 0.01));
}, { passive: false });
canvas.addEventListener('keydown', (e) => {
  if (!state.img) return;
  const step = e.shiftKey ? 0.2 : 1;
  const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (move) { state.view = panView(specNow(), state.img, state.view, move[0], move[1]); refresh({ keepFile: true }); e.preventDefault(); }
  else if (e.key === '+' || e.key === '=') { zoomBy(1.05); e.preventDefault(); }
  else if (e.key === '-') { zoomBy(1 / 1.05); e.preventDefault(); }
});

$('zoom-range').addEventListener('input', (e) => {
  if (!state.img) return;
  const low = minZoom(specNow(), state.img, state.view.angle);
  state.view = clampView(specNow(), state.img, { ...state.view, zoom: low * ZOOM_SPAN ** (Number(e.target.value) / 1000) });
  refresh({ keepFile: true });
});
$('angle-range').addEventListener('input', (e) => {
  if (!state.img) return;
  const spec = specNow();
  const before = state.view.zoom / minZoom(spec, state.img, state.view.angle);
  const angle = Number(e.target.value);
  state.view = clampView(spec, state.img, { ...state.view, angle, zoom: before * minZoom(spec, state.img, angle) });
  refresh({ keepFile: true });
});
$('reset-view').addEventListener('click', () => { if (state.img) { state.view = startView(specNow(), state.img); refresh({ keepFile: true }); } });
$('guides').checked = state.guides;
$('guides').addEventListener('change', (e) => { state.guides = e.target.checked; persist(); drawPreview(); });

// ---------- choices ----------
const select = $('purpose');
for (const [key, title] of boot.groups) {
  const items = boot.catalog.filter((p) => p.group === key);
  if (!items.length) continue;
  const group = document.createElement('optgroup');
  group.label = title;
  for (const p of items) group.append(new Option(`${nameOf(p)} (${trim(p.w)} × ${trim(p.h)} mm)`, p.id));
  select.append(group);
}
{
  const group = document.createElement('optgroup');
  group.label = T.phGroupOther;
  group.append(new Option(T.phOriginal, 'original'), new Option(T.phCustom, 'custom'));
  select.append(group);
}
function choose(id, { keep = false } = {}) {
  state.purposeId = id === 'custom' || id === 'original' || boot.catalog.some((p) => p.id === id) ? id : boot.catalog[0].id;
  select.value = state.purposeId;
  state.file.touched = false;
  state.copies = 0;
  $('copies').value = '';
  if (state.img && !keep) state.view = startView(specNow(), state.img);
  persist();
  refresh();
}
select.addEventListener('change', () => choose(select.value));
for (const key of ['w', 'h']) {
  $(`c-${key}`).value = state.custom[key];
  $(`c-${key}`).addEventListener('input', (e) => {
    const next = { ...state.custom, [key]: Number(e.target.value) };
    if (!customPhoto(next)) return;
    state.custom = next;
    state.file.touched = false;
    if (state.img) state.view = startView(specNow(), state.img);
    persist();
    refresh();
  });
}
$('file-w').addEventListener('input', (e) => {
  const w = Math.round(Number(e.target.value));
  if (!(w >= 20 && w <= 6000)) return;
  state.file.w = w;
  state.file.touched = true;
  state.file.wTouched = true;
  refresh({ keepFile: true });
});
$('file-kb').addEventListener('input', (e) => {
  const kb = Number(e.target.value);
  state.file.kb = kb > 0 ? kb : 0;
  state.file.touched = true;
  refresh({ keepFile: true });
});
$('file-reset').addEventListener('click', () => { state.file.touched = false; refresh(); });
const paper = $('paper');
for (const id of boot.papers) paper.append(new Option(T.phPapers[id], id));
paper.value = state.paper;
paper.addEventListener('change', () => { state.paper = paper.value; state.copies = 0; $('copies').value = ''; persist(); refresh({ keepFile: true }); });
$('copies').addEventListener('input', (e) => { const n = Math.floor(Number(e.target.value)); state.copies = n > 0 ? n : 0; refresh({ keepFile: true }); });

$('photo-file').addEventListener('change', (e) => { openFile(e.target.files[0]); e.target.value = ''; });
for (const id of ['photo-sample', 'empty-sample']) $(id).addEventListener('click', openSample);
$('empty-open').addEventListener('click', () => $('photo-file').click());
root.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
root.addEventListener('drop', (e) => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) { e.preventDefault(); openFile(f); } });
window.addEventListener('paste', (e) => {
  const f = [...((e.clipboardData && e.clipboardData.files) || [])].find((x) => /^image\//.test(x.type));
  if (f) openFile(f);
});
$('save-file').addEventListener('click', saveFile);
$('save-sheet').addEventListener('click', saveSheet);
$('print').addEventListener('click', printSheet);
$('copy-link').addEventListener('click', async () => {
  const spec = specNow();
  const link = buildLink(boot.toolUrl, {
    for: state.purposeId === 'custom' ? '' : state.purposeId, w: state.purposeId === 'custom' ? state.custom.w : '', h: state.purposeId === 'custom' ? state.custom.h : '',
    px: state.file.touched ? `${state.file.w}x${state.file.h}` : '', kb: state.file.touched && state.file.kb ? state.file.kb : '', paper: state.paper !== boot.paper && !spec.free ? state.paper : '',
  });
  try { await navigator.clipboard.writeText(link); toast(T.phLinkCopied); } catch { window.prompt(T.phCopyLink, link); }
});
let resizeTimer;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(drawPreview, 120); });

// ---------- start ----------
{
  const link = parseLink(location.search, location.hash);
  const wanted = resolvePurpose(link.for || link.purpose || link.size, boot.catalog) || (/^(original|custom)$/.test(link.for || '') ? link.for : null);
  if (wanted) state.purposeId = wanted;
  if (link.w && link.h && customPhoto({ w: link.w, h: link.h })) { state.custom = { w: Number(link.w), h: Number(link.h) }; state.purposeId = 'custom'; $('c-w').value = state.custom.w; $('c-h').value = state.custom.h; }
  if (PAPERS[link.paper]) { state.paper = link.paper; paper.value = link.paper; }
  choose(state.purposeId);
  const px = parsePixels(link.px);
  if (px || Number(link.kb) > 0) {
    if (px) { state.file.w = px.w; state.file.wTouched = true; }
    if (Number(link.kb) > 0) state.file.kb = Number(link.kb);
    state.file.touched = true;
    refresh({ keepFile: true });
  }
  if ('sample' in link) openSample();
  if (wanted || px || link.w) toast(T.phLinkApplied);
}
