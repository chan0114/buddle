// The upload helper: choose where the files are going, add PDFs and photos, and get one file (or a few) that meets
// that place's rules: PDF or JPG, under its size limit, named the way it accepts. Everything is done in this browser;
// no file is ever sent anywhere.
import { readPdf, inflate, unpredict, PdfDict } from './pdf-read.js?v=ea27baa3';
import { assemble, compressPlainStreams, findImages, replaceImage, PAGE_SIZES } from './pdf-build.js?v=ea27baa3';
import { LEVELS, parseSize, sizeText, ruleOf, defaultLimit, planOf, checksOf, safeName, fitPixels, pageFor, searchLevels, documentize, greyscale } from './submit-core.js?v=ea27baa3';
import { fitBytes } from './photo-layout.js?v=ea27baa3';
import { parseLink, buildLink } from './link.js?v=ea27baa3';
import { letterHere } from './region.js?v=ea27baa3';

const $ = (id) => document.getElementById(id);
const root = $('tool');
const boot = JSON.parse($('boot').textContent);
const T = boot.strings;
const loc = boot.locale;
const fill = (text, values) => String(text).replace(/\{(\w+)\}/g, (_, k) => (k in values ? values[k] : `{${k}}`));
const nameOf = (d) => (loc === 'ko' || !d.nameEn ? d.name : d.nameEn);
const size = (b) => sizeText(b, loc);
const STORE_KEY = 'yomokit-submit-v1';
const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; } })();

const state = {
  destId: root.dataset.dest || 'merge',
  own: { out: 'pdf', single: true }, // the visitor's own rule; maxBytes appears once a limit is typed
  items: [], // { id, kind: 'pdf'|'image', name, bytes, status: 'loading'|'ready'|'error', error, doc, pages, bitmap, rotate }
  paper: saved.paper || (loc === 'en' && letterHere() ? 'letter' : 'a4'),
  mode: 'color',
  name: '',
  nameTouched: false,
  result: null,
};
let nextId = 1;
const persist = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify({ paper: state.paper })); } catch { /* settings simply do not carry over */ } };

const dests = boot.dests;
const destNow = () => dests.find((d) => d.id === state.destId) || dests[0];
const photoNow = () => boot.photos.find((p) => `photo:${p.id}` === state.destId) || null;
const ruleNow = () => ruleOf(destNow(), state.own);

// ---------- the destination ----------
const select = $('dest');
for (const [key, title] of boot.groups) {
  const group = document.createElement('optgroup');
  group.label = title;
  if (key === 'photo') for (const p of boot.photos) group.append(new Option(nameOf(p), `photo:${p.id}`));
  else for (const d of dests.filter((x) => x.group === key)) group.append(new Option(nameOf(d), d.id));
  if (group.children.length) select.append(group);
}

function limitParts(bytes) {
  if (!bytes) return { num: '', unit: 'MB' };
  if (bytes >= 1e6 && bytes % 1e5 === 0) return { num: String(bytes / 1e6), unit: 'MB' };
  return { num: String(Math.round(bytes / 1e3)), unit: 'KB' };
}

function choose(id, { keepLimit = false } = {}) {
  state.destId = dests.some((d) => d.id === id) || boot.photos.some((p) => `photo:${p.id}` === id) ? id : 'merge';
  select.value = state.destId;
  if (!keepLimit) delete state.own.maxBytes;
  const d = destNow();
  const { num, unit } = limitParts(state.own.maxBytes ?? defaultLimit(photoNow() ? null : d));
  $('size-num').value = num;
  $('size-unit').value = unit;
  if (!state.nameTouched && state.items.length) autoName();
  describe();
  schedule();
}

function describe() {
  const photo = photoNow();
  $('photo-card').hidden = !photo;
  for (const el of root.querySelectorAll('.work')) el.hidden = !!photo;
  root.toggleAttribute('data-photo', !!photo);
  if (photo) {
    $('rule-line').textContent = fill(T.photoLine, { w: photo.file.w, h: photo.file.h, size: size(photo.file.maxKb * 1000) });
    $('rule-note').textContent = T.photoWhy;
    $('rule-note').hidden = false;
    $('photo-open').href = `${boot.photoUrl}#for=${encodeURIComponent(photo.id)}`;
    setSource(photo);
    return;
  }
  const d = destNow();
  const rule = ruleNow();
  const parts = [];
  parts.push(rule.out === 'jpg' ? T.fmtJpg : (rule.accept && !rule.accept.includes('jpg') && !rule.accept.includes('png') ? T.fmtPdfOnly : T.fmtPdf));
  if (rule.maxBytes) parts.push(fill(rule.single ? T.limitOne : T.limitEach, { size: size(rule.maxBytes) }));
  else if (rule.small) parts.push(T.limitSmall);
  else parts.push(T.limitNone);
  if (rule.out === 'pdf') parts.push(rule.single ? T.singleYes : T.singleNo);
  if (rule.nameRule) parts.push(T.nameRules[rule.nameRule.chars] || '');
  $('rule-line').textContent = parts.filter(Boolean).join(' · ');
  $('rule-note').textContent = d.note ? (d.note[loc] || d.note.en || '') : '';
  $('rule-note').hidden = !d.note;
  setSource(d);
  $('size-block').hidden = !rule.askSize;
  $('size-hint').textContent = d.id === 'compress' ? T.sizeHintCompress : d.id === 'custom' ? T.sizeHintOwn : T.sizeHintAsk;
  $('own-block').hidden = d.id !== 'custom';
  $('out-pdf').checked = state.own.out !== 'jpg';
  $('out-jpg').checked = state.own.out === 'jpg';
  $('own-single').checked = state.own.single !== false;
  $('own-single-row').hidden = state.own.out === 'jpg';
}

function setSource(d) {
  const src = $('rule-source');
  src.hidden = !d.source;
  if (d.source) {
    const a = src.querySelector('a');
    a.href = d.source;
    a.textContent = d.sourceName || T.source;
    src.querySelector('span').textContent = d.checked ? fill(T.checked, { date: d.checked }) : '';
  }
}

select.addEventListener('change', () => choose(select.value));
function readLimit() {
  const n = $('size-num').value.trim();
  state.own.maxBytes = n ? parseSize(`${n}${$('size-unit').value}`) : 0;
  describe();
  schedule();
}
$('size-num').addEventListener('input', readLimit);
$('size-unit').addEventListener('change', readLimit);
for (const chip of root.querySelectorAll('[data-size]')) {
  chip.addEventListener('click', () => {
    const { num, unit } = limitParts(parseSize(chip.dataset.size));
    $('size-num').value = num;
    $('size-unit').value = unit;
    readLimit();
  });
}
for (const id of ['out-pdf', 'out-jpg']) $(id).addEventListener('change', () => { state.own.out = $('out-jpg').checked ? 'jpg' : 'pdf'; describe(); schedule(); });
$('own-single').addEventListener('change', (e) => { state.own.single = e.target.checked; describe(); schedule(); });

// ---------- the files ----------
const isPdf = (f) => /pdf/i.test(f.type) || /\.pdf$/i.test(f.name);
const isImage = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name);
const isHeic = (f) => /hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name);

async function addFiles(list) {
  const files = [...list];
  if (!files.length) return;
  for (const file of files) {
    const item = { id: nextId++, name: file.name, bytes: file.size, rotate: 0, status: 'loading', kind: isPdf(file) ? 'pdf' : 'image' };
    state.items.push(item);
    renderItems();
    loadItem(item, file).then(() => { renderItems(); schedule(); });
  }
  if (!state.nameTouched) autoName();
}

async function loadItem(item, file) {
  try {
    if (isPdf(file)) {
      const doc = await readPdf(new Uint8Array(await file.arrayBuffer()));
      const pages = doc.pageList().pages.length;
      if (!pages) throw Object.assign(new Error('no pages'), { code: 'damaged' });
      Object.assign(item, { doc, pages, status: 'ready' });
    } else if (isImage(file)) {
      let bitmap;
      try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {
        throw Object.assign(new Error('image'), { code: isHeic(file) ? 'heic' : 'image' });
      }
      Object.assign(item, { bitmap, pages: 1, status: 'ready', kind: 'image' });
    } else {
      throw Object.assign(new Error('type'), { code: 'type' });
    }
  } catch (err) {
    item.status = 'error';
    item.error = T.errors[err.code] || T.errors.damaged;
  }
}

/** A name from the files (or a plain one), fitting the destination's naming rule when it has one. */
function autoName() {
  const ready = state.items.filter((i) => i.status !== 'error');
  const base = ready.length === 1 ? ready[0].name : T.defaultName;
  const rule = photoNow() ? null : ruleNow().nameRule;
  state.name = safeName(base, 'x', rule).replace(/\.x$/, '');
  $('name').value = state.name;
}

const listEl = $('items');
function renderItems() {
  listEl.textContent = '';
  state.items.forEach((item, i) => {
    const li = document.createElement('li');
    li.className = `item${item.status === 'error' ? ' bad' : ''}`;
    const thumb = document.createElement('span');
    thumb.className = `thumb ${item.kind}`;
    if (item.bitmap) {
      const c = document.createElement('canvas');
      const k = 40 / Math.max(item.bitmap.width, item.bitmap.height);
      c.width = Math.max(1, Math.round(item.bitmap.width * k));
      c.height = Math.max(1, Math.round(item.bitmap.height * k));
      c.getContext('2d').drawImage(item.bitmap, 0, 0, c.width, c.height);
      c.style.transform = `rotate(${item.rotate}deg)`;
      thumb.append(c);
    } else thumb.textContent = item.kind === 'pdf' ? 'PDF' : '';
    const what = document.createElement('span');
    what.className = 'what';
    const strong = document.createElement('strong');
    strong.textContent = item.name;
    const small = document.createElement('small');
    small.textContent = item.status === 'loading' ? T.loading : item.status === 'error' ? item.error
      : `${item.kind === 'pdf' ? fill(T.itemPages, { n: item.pages }) : T.itemPhoto} · ${size(item.bytes)}${item.rotate ? ` · ${item.rotate}°` : ''}`;
    what.append(strong, small);
    li.append(thumb, what);
    const btn = (label, cls, on, disabled) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `mini ${cls}`;
      b.title = label;
      b.setAttribute('aria-label', `${label}: ${item.name}`);
      b.disabled = !!disabled;
      b.addEventListener('click', on);
      li.append(b);
    };
    btn(T.up, 'up', () => move(i, -1), i === 0);
    btn(T.down, 'down', () => move(i, 1), i === state.items.length - 1);
    btn(T.rotate, 'turn', () => { item.rotate = (item.rotate + 90) % 360; renderItems(); schedule(); }, item.status !== 'ready');
    btn(T.remove, 'drop', () => { state.items.splice(i, 1); if (item.bitmap && item.bitmap.close) item.bitmap.close(); renderItems(); if (!state.nameTouched) autoName(); schedule(); });
    listEl.append(li);
  });
  root.toggleAttribute('data-filled', state.items.some((i) => i.status === 'ready'));
  $('empty').hidden = state.items.length > 0;
}
function move(i, by) {
  const j = i + by;
  if (j < 0 || j >= state.items.length) return;
  [state.items[i], state.items[j]] = [state.items[j], state.items[i]];
  renderItems();
  schedule();
}

$('files').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
$('empty-open').addEventListener('click', () => $('files').click());
// a file dropped anywhere on the page is taken (and never opened by the browser in place of the page)
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); root.classList.add('drag'); } });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) root.classList.remove('drag'); });
window.addEventListener('drop', (e) => { root.classList.remove('drag'); if (hasFiles(e)) { e.preventDefault(); if (!photoNow()) addFiles(e.dataTransfer.files); } });
window.addEventListener('paste', (e) => { const files = [...((e.clipboardData && e.clipboardData.files) || [])]; if (files.length) addFiles(files); });

// ---------- shaping the pictures ----------
const rotated = (bmp, turn) => (turn % 180 ? [bmp.height, bmp.width] : [bmp.width, bmp.height]);
async function encode(src, turn, { w, h }, q, mode) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, w, h);
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  x.save();
  x.translate(w / 2, h / 2);
  x.rotate((turn * Math.PI) / 180);
  const [sw, sh] = turn % 180 ? [h, w] : [w, h];
  x.drawImage(src, -sw / 2, -sh / 2, sw, sh);
  x.restore();
  if (mode !== 'color') {
    const d = x.getImageData(0, 0, w, h);
    (mode === 'doc' ? documentize : greyscale)(d.data, w, h);
    x.putImageData(d, 0, 0);
  }
  return c;
}
const jpegOf = async (c, q) => new Uint8Array(await (await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', q))).arrayBuffer());

// pictures made for a level are kept, so trying several levels or splitting does not redo them
const photoCache = new Map();
const pdfImageCache = new WeakMap(); // original image bytes -> Map(key -> result)

async function photoPage(item, level) {
  const L = LEVELS[level];
  const key = `${item.id}|${level}|${item.rotate}|${state.mode}|${state.paper}`;
  if (photoCache.has(key)) return photoCache.get(key);
  const [w0, h0] = rotated(item.bitmap, item.rotate);
  const page = pageFor(state.paper, w0, h0, PAGE_SIZES);
  const px = fitPixels(w0, h0, Math.max(...page), L.dpi);
  const jpeg = await jpegOf(await encode(item.bitmap, item.rotate, px, L.q, state.mode), L.q);
  const part = { kind: 'image', jpeg, w: px.w, h: px.h, page };
  photoCache.set(key, part);
  return part;
}

async function decodePdfImage(out, img) {
  const s = out.get(img.num);
  try {
    if (img.filter === 'DCTDecode') return await createImageBitmap(new Blob([s.data], { type: 'image/jpeg' }));
    let raw = s.data;
    if (img.filter === 'FlateDecode') {
      const p = out.resolve(s.dict.get('DecodeParms'));
      const parms = p instanceof PdfDict ? new PdfDict([...p].map(([k, v]) => [k, out.resolve(v)])) : null;
      raw = unpredict(await inflate(raw), parms);
    }
    const n = img.width * img.height;
    if (raw.length < n * img.colors) return null;
    const rgba = new Uint8ClampedArray(n * 4);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      if (img.colors === 3) { rgba[j] = raw[i * 3]; rgba[j + 1] = raw[i * 3 + 1]; rgba[j + 2] = raw[i * 3 + 2]; } else { rgba[j] = rgba[j + 1] = rgba[j + 2] = raw[i]; }
      rgba[j + 3] = 255;
    }
    return await createImageBitmap(new ImageData(rgba, img.width, img.height));
  } catch { return null; }
}

async function shrinkPdfImages(out, pages, level) {
  const L = LEVELS[level];
  for (const img of findImages(out, pages)) {
    const s = out.get(img.num);
    const original = s.data;
    const key = `${level}|${state.mode}|${Math.round(img.longSidePt)}`;
    let memo = pdfImageCache.get(original);
    if (!memo) { memo = new Map(); pdfImageCache.set(original, memo); }
    if (!memo.has(key)) {
      const bmp = await decodePdfImage(out, img);
      let made = null;
      if (bmp) {
        const px = fitPixels(img.width, img.height, img.longSidePt, L.dpi);
        const jpeg = await jpegOf(await encode(bmp, 0, px, L.q, state.mode), L.q);
        if (bmp.close) bmp.close();
        const better = jpeg.length < original.length * 0.95 || (state.mode !== 'color' && jpeg.length <= original.length * 1.1);
        made = better ? { jpeg, w: px.w, h: px.h } : null;
      }
      memo.set(key, made);
    }
    const made = memo.get(key);
    if (made) replaceImage(out, img.num, made);
  }
}

// ---------- making the file ----------
/** Every page in order: [{ item, index }], index counting pages inside a PDF. */
const unitsOf = (items) => items.flatMap((item) => (item.kind === 'pdf' ? Array.from({ length: item.pages }, (_, index) => ({ item, index })) : [{ item, index: 0 }]));

async function makePdf(units, level) {
  const parts = [];
  for (const u of units) {
    if (u.item.kind === 'image') { parts.push(await photoPage(u.item, level)); continue; }
    const last = parts[parts.length - 1];
    if (last && last.kind === 'pdf' && last.src === u.item) last.pages.push({ index: u.index, rotate: u.item.rotate });
    else parts.push({ kind: 'pdf', src: u.item, doc: u.item.doc, pages: [{ index: u.index, rotate: u.item.rotate }] });
  }
  const { out, root: cat, info, pages } = assemble(parts, { title: state.name || undefined });
  await compressPlainStreams(out);
  if (level > 0 || state.mode !== 'color') await shrinkPdfImages(out, pages, level);
  let imageBytes = 0;
  for (const v of out.objs) if (v && v.dict && v.dict.get && v.dict.get('Subtype') && v.dict.get('Subtype').v === 'Image') imageBytes += v.data.length;
  const bytes = out.write(cat, info);
  return { bytes, pages: pages.length, imageShare: imageBytes / bytes.length };
}

async function makeJpg(rule, item) {
  const [w0, h0] = rotated(item.bitmap, item.rotate);
  const cap = Math.min(1, 4000 / Math.max(w0, h0));
  let last = null;
  for (const scale of [1, 0.8, 0.64, 0.5, 0.4, 0.3, 0.22, 0.16]) {
    const px = { w: Math.max(1, Math.round(w0 * cap * scale)), h: Math.max(1, Math.round(h0 * cap * scale)) };
    const c = await encode(item.bitmap, item.rotate, px, 0.92, state.mode);
    const res = await fitBytes((q) => new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', q)), { maxBytes: rule.maxBytes || Infinity, top: 0.92, bottom: 0.4 });
    last = { out: 'jpg', bytes: new Uint8Array(await res.file.arrayBuffer()), pages: 1, fits: !res.over, w: px.w, h: px.h, level: 0 };
    if (!res.over) break;
  }
  return last;
}

async function makeBest(rule, items) {
  const units = unitsOf(items);
  const cache = new Map();
  const make = async (level) => { if (!cache.has(level)) cache.set(level, await makePdf(units, level)); return cache.get(level).bytes.length; };
  let found;
  if (rule.small) { await make(5); found = { level: 5, fits: true }; } else found = await searchLevels(LEVELS.length, rule.maxBytes, make);
  const r = cache.get(found.level);
  return { out: 'pdf', bytes: r.bytes, pages: r.pages, level: found.level, fits: found.fits, imageShare: r.imageShare, units };
}

/** Cuts the pages into as few files as possible, each under the limit, at a quality that stays clear (150 dpi). */
async function splitParts(units, max) {
  const parts = [];
  const base = 2;
  let start = 0;
  while (start < units.length) {
    let lo = start + 1;
    let hi = units.length;
    let best = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const r = await makePdf(units.slice(start, mid), base);
      if (r.bytes.length <= max) { best = { end: mid, ...r }; lo = mid + 1; } else hi = mid - 1;
    }
    if (!best) {
      let r = null;
      for (let level = base + 1; level < LEVELS.length; level++) { r = await makePdf(units.slice(start, start + 1), level); if (r.bytes.length <= max) break; }
      best = { end: start + 1, ...r, over: r.bytes.length > max };
    }
    parts.push(best);
    start = best.end;
  }
  return parts;
}

// ---------- running and showing the result ----------
let stamp = 0;
let timer;
function schedule() { clearTimeout(timer); timer = setTimeout(run, 250); }

async function run() {
  const mine = ++stamp;
  state.result = null;
  if (photoNow()) return;
  const ready = state.items.filter((i) => i.status === 'ready');
  const loading = state.items.some((i) => i.status === 'loading');
  if (!ready.length) { show({ state: loading ? 'working' : 'empty' }); return; }
  const rule = ruleNow();
  const plan = planOf(rule, ready);
  if (!plan.ok) { show({ state: 'problem', why: plan.why }); return; }
  show({ state: 'working' });
  try {
    const result = plan.out === 'jpg' ? await makeJpg(rule, ready[0]) : await makeBest(rule, ready);
    if (mine !== stamp) return;
    state.result = result;
    show({ state: 'done', rule, result });
  } catch (err) {
    console.error(err);
    if (mine === stamp) show({ state: 'problem', why: 'failed' });
  }
}

const verdict = $('verdict');
function show(v) {
  const checks = $('checks');
  const notes = $('notes');
  const parts = $('parts');
  checks.textContent = '';
  notes.textContent = '';
  parts.textContent = '';
  parts.hidden = true;
  $('save').disabled = v.state !== 'done';
  $('split').hidden = true;
  verdict.className = 'verdict';
  if (v.state === 'empty') { verdict.textContent = T.vEmpty; $('summary').textContent = ''; drawPages([]); return; }
  if (v.state === 'working') { verdict.className = 'verdict busy'; verdict.textContent = T.working; return; }
  if (v.state === 'problem') { verdict.className = 'verdict bad'; verdict.textContent = T.problems[v.why] || T.problems.failed; return; }
  const { rule, result } = v;
  const name = fileName(result.out);
  const list = checksOf(rule, { out: result.out, bytes: result.bytes.length, pages: result.pages }, name);
  const ok = list.every((c) => c.ok);
  verdict.className = `verdict ${ok ? 'good' : 'bad'}`;
  verdict.textContent = ok ? T.vPass : T.vFail;
  for (const c of list) {
    const li = document.createElement('li');
    li.className = c.ok ? 'ok' : 'no';
    const vals = { ...c.values };
    if ('size' in vals) vals.size = size(vals.size);
    if ('max' in vals) vals.max = size(vals.max);
    if ('min' in vals) vals.min = size(vals.min);
    li.textContent = fill((c.ok ? T.checks[c.key] : T.checksBad[c.key]) || T.checks[c.key], vals);
    checks.append(li);
  }
  $('summary').textContent = `${result.out.toUpperCase()} · ${size(result.bytes.length)}${result.out === 'pdf' ? ` · ${fill(T.itemPages, { n: result.pages })}` : ` · ${result.w} × ${result.h} px`}`;
  const note = (text) => { const p = document.createElement('p'); p.textContent = text; notes.append(p); };
  const before = state.items.filter((i) => i.status === 'ready').reduce((s, i) => s + i.bytes, 0);
  if (before) note(fill(T.noteBefore, { from: size(before), to: size(result.bytes.length) }));
  if (result.out === 'pdf' && result.level > 0) note(fill(T.noteLevel, { dpi: LEVELS[result.level].dpi }));
  if (rule.small) note(T.noteSmall);
  if (!ok && result.out === 'pdf' && rule.maxBytes && result.bytes.length > rule.maxBytes) {
    if (result.imageShare < 0.35) note(T.adviceText);
    if (!rule.single && result.pages > 1) { $('split').hidden = false; $('split').textContent = fill(T.splitBtn, { size: size(rule.maxBytes) }); }
    else if (rule.single && result.pages > 1) note(T.adviceSingle);
  }
  if (!ok && list.some((c) => c.key === 'name' && !c.ok)) note(fill(T.adviceName, { name: safeName(state.name, result.out, rule.nameRule) }));
  drawPages(result.units || []);
}

/** The name typed (or made from the files), cleaned of characters no system accepts; a destination's own naming rule is checked, not forced. */
const fileName = (ext) => safeName((state.name || '').trim() || T.defaultName, ext, null);

/** Small pictures of the pages in order: photos as themselves, PDF pages as numbered cards. */
function drawPages(units) {
  const strip = $('pages');
  strip.textContent = '';
  const shown = units.slice(0, 48);
  shown.forEach((u, i) => {
    const fig = document.createElement('figure');
    fig.className = `pg ${u.item.kind}`;
    if (u.item.kind === 'image') {
      const c = document.createElement('canvas');
      const [w0, h0] = rotated(u.item.bitmap, u.item.rotate);
      const k = 240 / Math.max(w0, h0); // shown about 112 pixels high: sharp on high-density screens too
      c.width = Math.max(1, Math.round(w0 * k));
      c.height = Math.max(1, Math.round(h0 * k));
      const x = c.getContext('2d');
      x.translate(c.width / 2, c.height / 2);
      x.rotate((u.item.rotate * Math.PI) / 180);
      const [sw, sh] = u.item.rotate % 180 ? [c.height, c.width] : [c.width, c.height];
      x.drawImage(u.item.bitmap, -sw / 2, -sh / 2, sw, sh);
      if (state.mode !== 'color') { const d = x.getImageData(0, 0, c.width, c.height); (state.mode === 'doc' ? documentize : greyscale)(d.data, c.width, c.height); x.putImageData(d, 0, 0); }
      fig.append(c);
    } else {
      const card = document.createElement('span');
      card.className = 'card';
      card.textContent = 'PDF';
      if (u.item.rotate) card.style.transform = `rotate(${u.item.rotate}deg)`;
      const small = document.createElement('small');
      small.textContent = `${u.index + 1}/${u.item.pages}`;
      card.append(small);
      fig.append(card);
    }
    const cap = document.createElement('figcaption');
    cap.textContent = String(i + 1);
    fig.append(cap);
    strip.append(fig);
  });
  if (units.length > shown.length) { const more = document.createElement('p'); more.className = 'hint'; more.textContent = fill(T.morePages, { n: units.length - shown.length }); strip.append(more); }
}

// ---------- saving ----------
function download(bytes, name, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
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
$('save').addEventListener('click', () => {
  const r = state.result;
  if (!r) { toast(T.needFiles); return; }
  const name = fileName(r.out);
  download(r.bytes, name, r.out === 'pdf' ? 'application/pdf' : 'image/jpeg');
  toast(fill(T.saved, { name, size: size(r.bytes.length) }));
});
$('split').addEventListener('click', async () => {
  const r = state.result;
  const rule = ruleNow();
  if (!r || !r.units || !rule.maxBytes) return;
  const btn = $('split');
  btn.disabled = true;
  btn.textContent = T.working;
  try {
    const parts = await splitParts(r.units, rule.maxBytes);
    const box = $('parts');
    box.textContent = '';
    box.hidden = false;
    const base = fileName('pdf').replace(/\.pdf$/i, '');
    const head = document.createElement('p');
    head.textContent = fill(T.splitDone, { n: parts.length });
    box.append(head);
    parts.forEach((p, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn${p.over ? '' : ' primary'}`;
      const name = `${base}_${i + 1}.pdf`;
      b.textContent = fill(T.savePart, { n: i + 1, size: size(p.bytes.length), pages: p.pages });
      b.addEventListener('click', () => { download(p.bytes, name, 'application/pdf'); toast(fill(T.saved, { name, size: size(p.bytes.length) })); });
      box.append(b);
      if (p.over) { const w = document.createElement('p'); w.className = 'hint bad'; w.textContent = fill(T.partOver, { n: i + 1 }); box.append(w); }
    });
    btn.hidden = true;
  } catch (err) {
    console.error(err);
    toast(T.problems.failed);
  } finally {
    btn.disabled = false;
  }
});

// ---------- settings ----------
const paper = $('paper');
paper.value = state.paper;
paper.addEventListener('change', () => { state.paper = paper.value; persist(); schedule(); });
const mode = $('mode');
mode.addEventListener('change', () => { state.mode = mode.value; schedule(); });
$('name').addEventListener('input', (e) => { state.name = e.target.value; state.nameTouched = true; schedule(); });

// a drawn document, so the tool can be tried without a real one
function sampleImage(n) {
  const c = document.createElement('canvas');
  c.width = 1500;
  c.height = 2000;
  const x = c.getContext('2d');
  x.fillStyle = '#7d8590';
  x.fillRect(0, 0, c.width, c.height);
  x.save();
  x.translate(750, 1000);
  x.rotate(n ? 0.02 : -0.015);
  x.fillStyle = '#f3efe6';
  x.fillRect(-640, -900, 1280, 1800);
  x.fillStyle = '#2b2b2b';
  x.font = 'bold 64px sans-serif';
  x.textAlign = 'center';
  x.fillText(n ? T.sampleTitle2 : T.sampleTitle1, 0, -740);
  x.textAlign = 'left';
  x.font = '36px sans-serif';
  for (let i = 0; i < 22; i++) {
    const w = 900 + ((i * 137) % 260);
    x.fillStyle = `rgba(40,40,40,${0.75 + ((i * 7) % 3) * 0.08})`;
    x.fillRect(-560, -620 + i * 62, i % 6 === 5 ? w * 0.55 : w, 16);
  }
  x.strokeStyle = '#c0392b';
  x.lineWidth = 8;
  x.beginPath();
  x.arc(420, 700, 80, 0, Math.PI * 2);
  x.stroke();
  x.restore();
  // a soft shadow across the page, like a photo taken indoors
  const g = x.createLinearGradient(0, 0, c.width, c.height);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,.22)');
  x.fillStyle = g;
  x.fillRect(0, 0, c.width, c.height);
  return c;
}
async function addSample() {
  for (const n of [0, 1]) {
    const c = sampleImage(n);
    const bitmap = await createImageBitmap(c);
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.9));
    state.items.push({ id: nextId++, name: `${n ? T.sampleTitle2 : T.sampleTitle1}.jpg`, bytes: blob.size, rotate: 0, status: 'ready', kind: 'image', bitmap, pages: 1 });
  }
  if (!state.nameTouched) autoName();
  renderItems();
  schedule();
}
for (const id of ['sample', 'empty-sample']) $(id).addEventListener('click', addSample);

$('copy-link').addEventListener('click', async () => {
  const rule = ruleNow();
  const link = buildLink(boot.toolUrl, { for: state.destId, limit: rule.askSize && rule.maxBytes ? size(rule.maxBytes).replace(/\s/g, '') : '', out: state.destId === 'custom' && state.own.out === 'jpg' ? 'jpg' : '' });
  try { await navigator.clipboard.writeText(link); toast(T.linkCopied); } catch { window.prompt(T.copyLink, link); }
});

// ---------- start ----------
{
  const link = parseLink(location.search, location.hash);
  const wanted = link.for || link.dest || link.to;
  if (link.out === 'jpg') state.own.out = 'jpg';
  if (link.limit || link.mb || link.kb) state.own.maxBytes = parseSize(link.limit || (link.mb ? `${link.mb}MB` : `${link.kb}KB`));
  choose(wanted && (dests.some((d) => d.id === wanted) || boot.photos.some((p) => `photo:${p.id}` === wanted || p.id === wanted)) ? (dests.some((d) => d.id === wanted) ? wanted : `photo:${wanted.replace(/^photo:/, '')}`) : state.destId, { keepLimit: 'maxBytes' in state.own });
  if ('sample' in link) addSample();
  if (wanted) toast(T.linkApplied);
  renderItems();
  show({ state: 'empty' });
}
