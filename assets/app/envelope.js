// The envelope tool's screen: reads the form, keeps a preview up to date, prints and makes the PDF.
import { envelopePoints, checkEnvelope, defaultAddressSize, pageSize, foldSheet, PAPERS } from './envelope-layout.js?v=00888b27';
import { letterHere } from './region.js?v=00888b27';
import { drawEnvelope, drawFoldSheet } from './envelope-draw.js?v=00888b27';
import { parseTable, guessHeader, columnNames, autoTemplate, fillTemplate, restoreZipZeros, roleOf } from './data.js?v=00888b27';
import { readXlsx, decodeText } from './xlsx.js?v=00888b27';
import { grayPixels, rgbPixels } from './render.js?v=00888b27';
import { wireLists } from './lists.js?v=00888b27';
import { pictureFromFile, keptLogo, keepLogo, loadKept } from './logo.js?v=00888b27';
import { PdfWriter } from './pdf.js?v=00888b27';
import { parseLink, buildLink } from './link.js?v=00888b27';
import { carryOnLanguageSwitch, takeCarried } from './carry.js?v=00888b27';

const boot = JSON.parse(document.getElementById('boot').textContent);
const T = boot.strings;
const catalog = boot.catalog;
const root = document.getElementById('tool');
const $ = (id) => document.getElementById(id);
const t = (key, vars = {}) => (T[key] || key).replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : `{${k}}`));
const PRINT_DPI = 300;
const MAX_ENVELOPES = 2000;
const STORE_KEY = 'yomokit-envelopes-v1';
const MM = 72 / 25.4;

const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; } })();
// the sender's address is kept per language, because the boxes differ (street, city, state against 주소, 상세 주소)
const savedReturn = (saved.ret || {})[boot.locale] || (saved.returnText ? { text: saved.returnText, free: true } : {});
const transient = new Set(['font', 'align'].filter((key) => root.dataset[key])); // set by the page or a link, not by the visitor
const touched = { font: false, align: false, maxSize: false };

// the English pages start with US sizes; outside North America they start with DL and A4 paper instead
const metricHere = !!boot.place.a4Size && !letterHere();

const state = {
  sizeId: root.dataset.lock ? root.dataset.size : (() => {
    const id = (saved.sizes || {})[boot.locale];
    return id && (id === 'custom' || catalog.some((e) => e.id === id)) ? id : (metricHere && catalog.some((e) => e.id === boot.place.a4Size) ? boot.place.a4Size : root.dataset.size);
  })(),
  custom: saved.custom || (boot.locale === 'en' ? { unit: 'in', w: 9.5, h: 4.125 } : { unit: 'mm', w: 220, h: 105 }),
  orient: ['landscape', 'right', 'left'].includes(saved.orient) ? saved.orient : 'landscape',
  // fold: print on plain paper, as a shape that is cut out and folded into the envelope
  fold: root.dataset.fold ? true : !!saved.fold,
  foldGiven: !!root.dataset.fold, // switched on by the page or a link, not by the visitor
  foldTouched: false,
  paperGiven: false, // the paper came from a link
  paperTouched: false,
  paper: PAPERS[saved.paper] ? saved.paper : (metricHere ? 'a4' : boot.place.paper),
  mode: root.dataset.mode === 'list' ? 'list' : 'one',
  // each address is typed either into separate boxes (name, address, postal code) or as free text
  free: { one: false, return: !!savedReturn.free },
  keepSaved: false, // true while the return address on screen came from a link: the saved one is left alone
  hasHeader: false,
  headerTouched: false,
  headers: [],
  templateTouched: false,
  style: { font: 'sans', maxSize: 13, align: 'left', boldFirst: false, ...(saved.style || {}), ...(root.dataset.font ? { font: root.dataset.font } : {}), ...(root.dataset.align ? { align: root.dataset.align } : {}) },
  sizeTouched: !!saved.sizeTouched,
  nudge: saved.nudge || { x: 0, y: 0 },
  remember: saved.remember !== false,
  logoImg: null, // the picture kept for labels and envelopes
  useLogo: saved.logo === true, // printed beside the sender only when asked for here
  page: 0,
  items: [],
};

function persist() {
  const style = { ...state.style };
  for (const key of transient) {
    if (touched[key]) continue;
    if (saved.style && saved.style[key] != null) style[key] = saved.style[key]; else delete style[key];
  }
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({
      sizes: { ...(saved.sizes || {}), ...(root.dataset.lock ? {} : { [boot.locale]: state.sizeId }) },
      custom: state.custom, orient: state.orient, style, nudge: state.nudge,
      // a page or a link that switches folding on does not switch it on for later visits
      fold: state.foldGiven && !state.foldTouched ? !!saved.fold : state.fold,
      paper: state.paperGiven && !state.paperTouched ? saved.paper : state.paper,
      sizeTouched: state.sizeTouched && !transient.has('maxSize'),
      useReturn: $('use-return').checked,
      logo: state.useLogo,
      remember: state.keepSaved ? saved.remember !== false : state.remember,
      // the sender's own address (ret) is kept on this device only, and only while "remember" is ticked
      ret: !state.keepSaved && !state.remember ? {} : { ...(saved.ret || {}), [boot.locale]: state.keepSaved ? savedReturn : { text: $('return').value, fields: readFields('return'), free: state.free.return } },
    }));
  } catch { /* storage unavailable: settings simply do not carry over */ }
}

// ---------- envelope ----------

const currentSpec = () => (state.sizeId === 'custom' ? { id: 'custom', ...state.custom } : catalog.find((e) => e.id === state.sizeId) || catalog[0]);
const fmt = (v) => String(Math.round(v * 1000) / 1000);
// envelope boxes are labelled short side first, except in Korea and for a typed size
const pair = (spec, long, short) => (spec.region === 'us' || spec.region === 'iso' ? `${short} × ${long}` : `${long} × ${short}`);

function describe(spec) {
  const long = Math.max(spec.w, spec.h);
  const short = Math.min(spec.w, spec.h);
  const inch = (v) => fmt(spec.unit === 'in' ? v : Math.round((v / 25.4) * 100) / 100);
  const milli = (v) => Math.round(spec.unit === 'mm' ? v : v * 25.4);
  const inches = `${pair(spec, inch(long), inch(short))} in`;
  const mm = `${pair(spec, milli(long), milli(short))} mm`;
  return spec.unit === 'in' ? `${inches} (${mm})` : `${mm} (${inches})`;
}

function fillSizeSelect() {
  const sel = $('size');
  const groups = { us: t('envGroupUs'), iso: t('envGroupIso'), kr: t('envGroupKr') };
  sel.textContent = '';
  for (const region of boot.regions) {
    const og = document.createElement('optgroup');
    og.label = groups[region];
    for (const e of catalog.filter((x) => x.region === region)) {
      const o = document.createElement('option');
      o.value = e.id;
      const name = boot.locale === 'ko' || !e.nameEn ? e.name : `${e.nameEn} (${e.name})`;
      o.textContent = `${name} — ${pair(e, fmt(e.w), fmt(e.h))} ${e.unit}`;
      og.append(o);
    }
    if (og.children.length) sel.append(og);
  }
  const o = document.createElement('option');
  o.value = 'custom';
  o.textContent = t('envCustom');
  sel.append(o);
  sel.value = state.sizeId;
  if (sel.value !== state.sizeId) { state.sizeId = catalog[0].id; sel.value = state.sizeId; }
}

function syncCustom() {
  $('custom-fields').hidden = state.sizeId !== 'custom';
  $('c-unit').value = state.custom.unit;
  $('c-w').value = state.custom.w;
  $('c-h').value = state.custom.h;
}

function readCustom() {
  state.custom.unit = $('c-unit').value;
  for (const key of ['w', 'h']) {
    const v = parseFloat($('c-' + key).value.replace(',', '.'));
    state.custom[key] = Number.isFinite(v) ? Math.max(0, v) : 0;
  }
}

// ---------- recipients ----------

function setMode(mode) {
  state.mode = mode;
  for (const b of document.querySelectorAll('[data-mode-tab]')) {
    const on = b.dataset.modeTab === mode;
    b.setAttribute('aria-selected', on);
    b.tabIndex = on ? 0 : -1;
  }
  for (const p of document.querySelectorAll('[data-mode-panel]')) p.hidden = p.dataset.modePanel !== mode;
  $('layout-list').hidden = mode !== 'list';
  refreshData();
}

// ---------- address blocks: a box for each part of the address, or one free text box ----------

const fieldInputs = (block) => [...document.querySelectorAll(`#${block}-fields [data-field]`)];
function readFields(block) {
  const v = {};
  for (const el of fieldInputs(block)) v[el.dataset.field] = el.value.trim();
  return v;
}
function writeFields(block, values) {
  for (const el of fieldInputs(block)) if (typeof values[el.dataset.field] === 'string') el.value = values[el.dataset.field];
}
/** The lines of an address, in the order the country writes them. */
function composeLines(v) {
  const join = (...parts) => parts.filter(Boolean).join(' ');
  if (boot.fields.compose === 'kr') return [v.addr, v.detail, join(v.name, v.name ? v.title : ''), v.zip];
  const tail = join(v.state, v.zip);
  return [v.name, v.company, join(v.street, v.line2), v.city && tail ? `${v.city}, ${tail}` : v.city || tail];
}
const blockText = (block) => (state.free[block] ? $(block).value : composeLines(readFields(block)).filter(Boolean).join('\n'));
function setFree(block, free) {
  if (free && !state.free[block] && !$(block).value.trim()) $(block).value = blockText(block); // carry over what was typed
  state.free[block] = free;
  $(`${block}-fields`).hidden = free;
  $(`${block}-free`).hidden = !free;
  $(`${block}-toggle`).textContent = t(free ? 'envUseFields' : 'envUseFree');
  zipHint(block);
}
function zipHint(block) {
  const zip = state.free[block] ? '' : readFields(block).zip;
  $(`${block}-hint`).hidden = !(zip && boot.fields.zipPattern && !new RegExp(boot.fields.zipPattern).test(zip));
}

const linesOf = (text, boldFirst) => text.split('\n').map((l) => l.trim()).filter(Boolean).map((line, i) => ({ text: line, bold: boldFirst && i === 0 }));

// The starting layout. Where envelopes carry the address first and the name under it (Korea), the name line moves down.
function startTemplate(headers) {
  const lines = autoTemplate(headers).split('\n');
  if (!boot.place.nameLast || lines.length < 2) return lines.join('\n');
  const roleOfLine = (line) => { const m = /^\{([^}]+)\}$/.exec(line); return m ? roleOf(m[1]) : null; };
  const at = lines.findIndex((line) => roleOfLine(line) === 'name');
  if (at < 0) return lines.join('\n');
  const [name] = lines.splice(at, 1);
  const zip = lines.findIndex((line) => roleOfLine(line) === 'zip');
  lines.splice(zip >= 0 ? zip : lines.length, 0, name);
  return lines.join('\n');
}

function refreshData() {
  let status = '';
  const boldFirst = state.style.boldFirst;
  if (state.mode === 'list') {
    const raw = state.rawRows || [];
    const hasHeader = state.kind === 'table' && state.hasHeader;
    const headers = state.kind === 'table' ? columnNames(raw, hasHeader, t('columnWord')) : [t('textWord')];
    const rows = (hasHeader ? raw.slice(1) : raw).map((r) => r.slice());
    const fixed = restoreZipZeros(headers, rows);
    const changed = headers.join('\u0001') !== state.headers.join('\u0001');
    state.headers = headers;
    if (changed || !state.templateTouched) {
      if (changed) state.templateTouched = false;
      $('template').value = startTemplate(headers);
    }
    renderChips();
    if (rows.length) {
      status = t(state.kind === 'table' ? 'statusTable' : 'envStatusLines', { rows: rows.length, cols: headers.length });
      if (fixed) status += ' ' + t('statusZip', { n: fixed });
      if (rows.length > MAX_ENVELOPES) status += ' ' + t('envTooMany', { max: MAX_ENVELOPES });
    }
    const template = $('template').value;
    // Korea: a postal code on the last line stands clear of the address and name above it
    const lastField = /^\{([^}]+)\}$/.exec(template.trim().split('\n').pop().trim());
    const zipCol = boot.place.zone === 'kr' && lastField && roleOf(lastField[1]) === 'zip' ? headers.indexOf(lastField[1]) : -1;
    state.items = rows.slice(0, MAX_ENVELOPES).map((r) => {
      const lines = fillTemplate(template, headers, r).map((text, i) => ({ text, bold: boldFirst && i === 0 }));
      if (zipCol >= 0 && String(r[zipCol] || '').trim()) lines.zipGap = true;
      return lines;
    });
  } else {
    const lines = linesOf(blockText('one'), boldFirst);
    if (boot.place.zone === 'kr' && !state.free.one && readFields('one').zip) lines.zipGap = true;
    state.items = lines.length ? [lines] : [];
  }
  state.items = state.items.filter((it) => it.length);
  $('data-status').textContent = status;
  update();
}

function renderChips() {
  const box = $('chips');
  box.textContent = '';
  for (const h of state.headers) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = h;
    b.title = t('chipTitle', { name: h });
    b.addEventListener('click', () => {
      const ta = $('template');
      const at = ta.selectionStart ?? ta.value.length;
      ta.setRangeText(`{${h}}`, at, ta.selectionEnd ?? at, 'end');
      ta.focus();
      state.templateTouched = true;
      refreshData();
    });
    box.append(b);
  }
}

function onDataInput() {
  const parsed = parseTable($('data').value);
  state.rawRows = parsed.rows;
  state.kind = parsed.kind;
  if (!state.headerTouched) state.hasHeader = parsed.kind === 'table' && guessHeader(parsed.rows);
  $('header').checked = state.hasHeader;
  $('header-row').hidden = parsed.kind !== 'table';
  refreshData();
}

async function loadFile(file) {
  const name = file.name.toLowerCase();
  try {
    if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) {
      const rows = await readXlsx(await file.arrayBuffer());
      $('data').value = rows.map((r) => r.map((c) => (/[\t\n"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join('\t')).join('\n');
    } else if (name.endsWith('.xls')) {
      toast(t('errorXls'));
      return;
    } else {
      $('data').value = decodeText(await file.arrayBuffer(), boot.legacyEncoding);
    }
    state.headerTouched = false;
    setMode('list');
    onDataInput();
    toast(t('fileLoaded', { name: file.name }));
  } catch {
    toast(t('errorFile'));
  }
}

// Which postal rules place the addresses: Korea Post on the Korean pages; elsewhere USPS for US envelopes and for
// sizes typed in inches, and the Universal Postal Union's rule for everything else.
const zoneFor = (spec) => (boot.place.zone === 'kr' ? 'kr' : spec.region === 'us' || (spec.id === 'custom' && spec.unit === 'in') ? 'usps' : 'upu');

// ---------- preview ----------

function scene() {
  const spec = currentSpec();
  const env = envelopePoints(spec);
  const problems = checkEnvelope(env);
  const style = { ...state.style, recLeft: boot.place.recLeft, zone: zoneFor(spec), dx: (state.nudge.x || 0) * MM, dy: (state.nudge.y || 0) * MM };
  const ret = $('use-return').checked ? linesOf(blockText('return'), false) : [];
  const sheet = state.fold && !problems.length ? foldSheet(env, PAPERS[state.paper]) : null;
  const logo = state.useLogo && state.logoImg ? { src: state.logoImg, aspect: state.logoImg.width / state.logoImg.height } : null;
  return { spec, env, problems, style, ret, logo, sheet: sheet && sheet.fits ? sheet : null, tooBig: sheet && !sheet.fits ? sheet : null };
}

const paperName = () => PAPERS[state.paper].name;
const labels = () => ({
  to: t('envGuideTo'), from: t('envGuideFrom'), stamp: t('envGuideStamp'), strip: t('envGuideStrip'), read: t('envGuideRead'),
  glue: t('envFoldGlue'), steps: [t('envFoldSteps1'), t('envFoldSteps2')],
});
// one envelope: on the sheet to fold when that is chosen, otherwise at its own size
function paint(ctx, s, item, scale, opts) {
  const logo = opts.ghost ? null : s.logo;
  if (s.sheet) return drawFoldSheet(ctx, s.env, item, s.style, { scale, sheet: s.sheet, labels: labels(), turn: !!opts.print && s.sheet.turned, logo });
  return drawEnvelope(ctx, s.env, item, s.style, { scale, labels: labels(), logo, ...opts });
}
function largestFold(tooBig) {
  const one = (m) => {
    const mm = `${Math.floor(m.maxW / MM + 0.01)} × ${Math.floor(m.maxH / MM + 0.01)} mm`;
    const inch = (v) => Math.floor((v / 72) * 10 + 0.001) / 10;
    return boot.locale === 'en' ? `${inch(m.maxH)} × ${inch(m.maxW)} in (${mm})` : mm;
  };
  return [tooBig, tooBig.wide].map(one).join(t('envFoldOr'));
}

// buttons for the envelopes that can be made from the chosen paper
let sizesFor = '';
function renderFoldSizes() {
  if (sizesFor === state.paper) return;
  sizesFor = state.paper;
  const paper = PAPERS[state.paper];
  const box = $('fold-sizes');
  box.textContent = '';
  const add = (label, title, pick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', () => { pick(); $('size').value = state.sizeId; syncCustom(); update(); });
    box.append(b);
  };
  for (const region of boot.regions) {
    for (const e of catalog.filter((x) => x.region === region)) {
      if (foldSheet(envelopePoints(e), paper).fits) add(boot.locale === 'ko' || !e.nameEn ? e.name : e.nameEn, describe(e), () => { state.sizeId = e.id; });
    }
  }
  // sizes that are not sold as envelopes but suit this paper
  for (const x of (boot.place.foldExtras || {})[state.paper] || []) {
    add(x.name, describe({ id: 'custom', ...x }), () => { state.sizeId = 'custom'; state.custom = { unit: x.unit, w: x.w, h: x.h }; });
  }
  $('fold-sizes-row').hidden = !box.children.length;
}

// redraws on the next frame; the timer covers browsers that hold frames back (a window that is covered, for example)
let raf = 0;
let timer = 0;
function update() {
  cancelAnimationFrame(raf);
  clearTimeout(timer);
  const run = () => { cancelAnimationFrame(raf); clearTimeout(timer); draw(); };
  raf = requestAnimationFrame(run);
  timer = setTimeout(run, 120);
}

function draw() {
  const s = scene();
  $('spec-line').textContent = s.problems.length ? t('envProblem') : describe(s.spec);
  $('spec-line').classList.toggle('bad', s.problems.length > 0);
  $('wide-note').hidden = !(envelopePoints(s.spec).H > 8.5 * 72 + 0.01) || s.problems.length > 0 || state.fold;
  $('fold-options').hidden = !state.fold;
  if (state.fold) renderFoldSizes();
  $('orient-block').hidden = state.fold;
  $('fold-note').hidden = !s.tooBig;
  if (s.tooBig) {
    const to = catalog.find((e) => e.id === boot.place.foldSize);
    const others = Object.values(PAPERS).filter((p) => foldSheet(s.env, p).fits).map((p) => p.name);
    $('fold-note-text').textContent = t('envFoldTooBig', { paper: paperName(), max: largestFold(s.tooBig) }) + (others.length ? ' ' + t('envFoldOtherPaper', { papers: others.join(', ') }) : '');
    $('fold-switch').textContent = t('envFoldSwitch', { name: boot.locale === 'ko' || !to.nameEn ? to.name : to.nameEn });
    $('fold-empty-text').textContent = t('envFoldTooBigShort', { paper: paperName() });
    $('fold-empty-switch').textContent = $('fold-switch').textContent;
  }
  $('fold-empty').hidden = !s.tooBig;
  $('preview').style.opacity = s.tooBig ? '0.2' : '';
  $('print-tip').textContent = state.fold ? t('envFoldPrintTip', { paper: paperName() }) : t('envPrintTip');
  $('preview-hint').textContent = t(s.sheet ? 'envFoldPreviewHint' : 'envPreviewHint');
  if (!state.sizeTouched) { state.style.maxSize = defaultAddressSize(s.env.H); s.style.maxSize = state.style.maxSize; $('max-size').value = state.style.maxSize; }
  const count = state.items.length;
  state.page = Math.min(state.page, Math.max(count - 1, 0));

  const canvas = $('preview');
  // the preview shows the envelope the way it is read, or the whole sheet when it is to be folded
  const box = s.sheet ? s.sheet.page : { w: s.env.W, h: s.env.H };
  const widest = s.sheet && !s.sheet.turned ? 440 : 640;
  canvas.style.setProperty('--w', `${widest}px`); // the style sheet also keeps it inside the window
  $('zoom-row').hidden = !s.sheet; // only a whole sheet of paper is tall enough to need it
  const cssW = Math.min(canvas.parentElement.clientWidth || 560, widest);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const scale = (cssW * dpr) / box.w;
  canvas.width = Math.round(box.w * scale);
  canvas.height = Math.round(box.h * scale);
  canvas.style.aspectRatio = `${box.w} / ${box.h}`;
  let overflow = false;
  if (!s.problems.length) {
    const rec = count ? state.items[state.page] : linesOf(t('envPlaceholder'), false);
    const ctx = canvas.getContext('2d');
    ctx.globalAlpha = 1;
    overflow = paint(ctx, s, { rec: count ? rec : [], ret: s.ret }, scale, { orient: 'landscape', guide: true });
    if (!count) { // a faint example shows where the address will go
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.globalCompositeOperation = 'multiply';
      const ghost = document.createElement('canvas');
      ghost.width = canvas.width; ghost.height = canvas.height;
      paint(ghost.getContext('2d'), s, { rec, ret: [] }, scale, { orient: 'landscape', ghost: true });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(ghost, 0, 0);
      ctx.restore();
    }
  }
  $('summary').textContent = count ? t('envSummary', { n: count }) : t('envSummaryEmpty');
  root.toggleAttribute('data-filled', count > 0);
  $('pager').hidden = count < 2;
  $('page-label').textContent = t('envPageOf', { page: state.page + 1, pages: count });
  $('prev').disabled = state.page === 0;
  $('next').disabled = state.page >= count - 1;
  // a postal code that does not look right is pointed out beside the preview too, where it is seen before printing
  const zipNote = state.mode === 'one' && !$('one-hint').hidden ? $('one-hint').textContent.trim() : '';
  const notes = [overflow ? t('envOverflow') : '', zipNote ? t('envZipCheck', { hint: zipNote }) : ''].filter(Boolean);
  $('overflow').hidden = !notes.length;
  $('overflow').textContent = notes.join(' ');
  const ready = count > 0 && !s.problems.length && !s.tooBig;
  $('print').disabled = !ready;
  $('pdf').disabled = !ready;
  persist();
}

// ---------- output ----------

function renderPage(index, s) {
  const scale = PRINT_DPI / 72;
  const page = s.sheet ? { w: s.sheet.paper.w, h: s.sheet.paper.h } : pageSize(s.env, state.orient);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(page.w * scale);
  canvas.height = Math.round(page.h * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  paint(ctx, s, { rec: state.items[index], ret: s.ret }, scale, { orient: state.orient, print: true }); // a sideways sheet is turned onto an upright page
  return { canvas, ctx, page };
}

const blobOf = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

async function busy(button, work) {
  const label = button.textContent;
  $('print').disabled = true;
  $('pdf').disabled = true;
  try {
    await work((done, total) => { button.textContent = t('working', { done, total }); });
  } catch (e) {
    console.error(e);
    toast(t('errorOutput'));
  } finally {
    button.textContent = label;
    update();
  }
}

async function printAll() {
  const s = scene();
  await busy($('print'), async (progress) => {
    const holder = $('print-root');
    holder.textContent = '';
    const urls = [];
    const total = state.items.length;
    let page;
    for (let i = 0; i < total; i++) {
      progress(i + 1, total);
      const r = renderPage(i, s);
      page = r.page;
      const url = URL.createObjectURL(await blobOf(r.canvas));
      urls.push(url);
      const div = document.createElement('div');
      div.className = 'sheet';
      const img = new Image();
      img.src = url;
      await img.decode();
      div.append(img);
      holder.append(div);
    }
    const w = `${(page.w / 72).toFixed(4)}in`;
    const h = `${(page.h / 72).toFixed(4)}in`;
    $('print-style').textContent = `@page{size:${w} ${h};margin:0}@media print{#print-root .sheet{width:${w};height:${h}}}`;
    const cleanup = () => { urls.forEach((u) => URL.revokeObjectURL(u)); holder.textContent = ''; window.removeEventListener('afterprint', cleanup); };
    window.addEventListener('afterprint', cleanup);
    window.print();
  });
}

async function downloadPdf() {
  const s = scene();
  await busy($('pdf'), async (progress) => {
    const pdf = new PdfWriter();
    const total = state.items.length;
    for (let i = 0; i < total; i++) {
      progress(i + 1, total);
      const { canvas, ctx, page } = renderPage(i, s);
      await pdf.addPage({ widthPt: page.w, heightPt: page.h, pxW: canvas.width, pxH: canvas.height, ...(s.logo ? { rgb: rgbPixels(ctx) } : { gray: grayPixels(ctx) }) });
      await new Promise((r) => setTimeout(r));
    }
    const url = URL.createObjectURL(new Blob([pdf.finish()], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `envelopes-${state.sizeId}${s.sheet ? '-to-fold' : ''}.pdf`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast(t('envPdfReady'));
  });
}

let toastTimer = 0;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 5000);
}

// ---------- links ----------

function resolveSize(value) {
  const norm = (v) => String(v).toLowerCase().replace(/[\s_.-]+/g, '').replace(/×/g, 'x').replace(/^(no|number|#)/, '');
  const v = norm(value);
  const hit = catalog.find((e) => norm(e.id) === v || e.id === String(value).toLowerCase()) || catalog.find((e) => norm(e.name) === v) || catalog.find((e) => e.aliases.some((a) => norm(a) === v));
  return hit ? hit.id : null;
}

function applyLink() {
  const p = parseLink(location.search, location.hash);
  const later = { used: false, template: null, warn: '' };
  const has = (k) => typeof p[k] === 'string' && p[k] !== '';
  if (has('size')) {
    const id = resolveSize(p.size);
    if (id) { state.sizeId = id; later.used = true; } else later.warn = t('envLinkNoSize', { name: p.size.slice(0, 40) });
  }
  if (has('data')) { $('data').value = p.data; state.mode = 'list'; later.used = true; }
  if (has('to')) { $('one').value = p.to; state.free.one = true; state.mode = 'one'; later.used = true; }
  if (p.header === '1' || p.header === '0') { state.hasHeader = p.header === '1'; state.headerTouched = true; }
  if (has('template')) { later.template = p.template; later.used = true; }
  if (has('return')) { $('return').value = p.return; state.free.return = true; $('use-return').checked = true; later.linkReturn = true; later.used = true; }
  if (['sans', 'serif', 'mono'].includes(p.font)) { state.style.font = p.font; transient.add('font'); later.used = true; }
  if (p.align === 'left' || p.align === 'center') { state.style.align = p.align; transient.add('align'); later.used = true; }
  if (has('textsize') && Number.isFinite(parseFloat(p.textsize))) { state.style.maxSize = Math.min(Math.max(parseFloat(p.textsize), 6), 48); state.sizeTouched = true; transient.add('maxSize'); }
  if (['landscape', 'right', 'left'].includes(p.orient)) state.orient = p.orient;
  if (PAPERS[p.fold]) { state.fold = true; state.foldGiven = true; state.paper = p.fold; state.paperGiven = true; later.used = true; }
  return later;
}

function setupLink() {
  const settings = { size: state.sizeId === 'custom' ? '' : state.sizeId };
  if (state.mode === 'list' && state.templateTouched) settings.template = $('template').value;
  if (state.style.font !== 'sans') settings.font = state.style.font;
  if (state.style.align !== 'left') settings.align = state.style.align;
  if (state.sizeTouched) settings.textsize = state.style.maxSize;
  if (state.fold) settings.fold = state.paper;
  return buildLink(boot.toolUrl, settings);
}

// ---------- wiring ----------

function init() {
  $('return').value = savedReturn.text || '';
  writeFields('return', savedReturn.fields || {});
  $('use-return').checked = saved.useReturn !== false;
  $('remember').checked = state.remember;
  const link = applyLink();
  if (link.linkReturn) state.keepSaved = true; // an address that arrived in a link is not kept, and does not replace the saved one
  setFree('one', state.free.one);
  setFree('return', state.free.return);
  fillSizeSelect();
  syncCustom();
  $('orient').value = state.orient;
  $('fold').checked = state.fold;
  $('paper').value = state.paper;
  $('font').value = state.style.font;
  $('max-size').value = state.style.maxSize;
  $('bold-first').checked = state.style.boldFirst;
  for (const b of document.querySelectorAll('[data-align]')) b.setAttribute('aria-pressed', b.dataset.align === state.style.align);
  $('nudge-x').value = state.nudge.x || 0;
  $('nudge-y').value = state.nudge.y || 0;

  $('size').addEventListener('change', (e) => { state.sizeId = e.target.value; syncCustom(); update(); });
  $('custom-fields').addEventListener('input', () => { readCustom(); update(); });
  $('orient').addEventListener('change', (e) => { state.orient = e.target.value; update(); });
  $('fold').addEventListener('change', (e) => { state.fold = e.target.checked; state.foldTouched = true; update(); });
  $('paper').addEventListener('change', (e) => { state.paper = e.target.value; state.paperTouched = true; update(); });
  $('fold-switch').addEventListener('click', () => { state.sizeId = boot.place.foldSize; $('size').value = state.sizeId; syncCustom(); update(); });

  for (const b of document.querySelectorAll('[data-mode-tab]')) b.addEventListener('click', () => setMode(b.dataset.modeTab));
  $('data').addEventListener('input', onDataInput);
  $('one').addEventListener('input', refreshData);
  for (const type of ['input', 'change']) {
    $('one-fields').addEventListener(type, () => { zipHint('one'); refreshData(); });
    $('return-fields').addEventListener(type, () => { state.keepSaved = false; zipHint('return'); update(); });
  }
  $('one-toggle').addEventListener('click', () => { setFree('one', !state.free.one); refreshData(); });
  $('return-toggle').addEventListener('click', () => { setFree('return', !state.free.return); update(); });
  $('header').addEventListener('change', (e) => { state.hasHeader = e.target.checked; state.headerTouched = true; refreshData(); });
  $('sample').addEventListener('click', () => { $('data').value = boot.sample; state.headerTouched = false; onDataInput(); });
  $('clear').addEventListener('click', () => { $('data').value = ''; state.headerTouched = false; onDataInput(); $('data').focus(); });
  $('file').addEventListener('change', (e) => { if (e.target.files[0]) loadFile(e.target.files[0]); e.target.value = ''; });
  const drop = $('data');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('drag'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
  drop.addEventListener('drop', (e) => {
    drop.classList.remove('drag');
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) { e.preventDefault(); loadFile(f); }
  });

  $('template').addEventListener('input', () => { state.templateTouched = true; refreshData(); });
  $('reset-template').addEventListener('click', () => { state.templateTouched = false; refreshData(); });
  $('return').addEventListener('input', () => { state.keepSaved = false; update(); });
  $('use-return').addEventListener('change', update);
  $('remember').addEventListener('change', (e) => { state.remember = e.target.checked; state.keepSaved = false; update(); });
  // a logo beside the sender: the same picture the label tool keeps
  const syncLogo = () => { $('logo-use-row').hidden = !state.logoImg; $('logo-use').checked = state.useLogo; };
  $('logo-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const p = await pictureFromFile(file);
      const kept = keptLogo() || {};
      state.logoImg = p.canvas;
      state.useLogo = true;
      keepLogo({ place: 'left', size: 80, ...kept, url: p.url });
      syncLogo();
      update();
      toast(t('envLogoAdded'));
    } catch { toast(t('logoBad')); }
  });
  $('logo-use').addEventListener('change', (e) => { state.useLogo = e.target.checked; update(); });
  loadKept().then((p) => { if (!p) return; state.logoImg = p.canvas; syncLogo(); update(); });
  syncLogo();
  wireLists({ $, t, toast, getData: () => $('data').value, setData: (text) => { $('data').value = text; state.headerTouched = false; if (state.mode !== 'list') setMode('list'); onDataInput(); } });

  $('font').addEventListener('change', (e) => { state.style.font = e.target.value; touched.font = true; update(); });
  $('max-size').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) { state.style.maxSize = Math.min(Math.max(v, 6), 48); state.sizeTouched = true; touched.maxSize = true; update(); }
  });
  $('auto-size').addEventListener('click', () => { state.sizeTouched = false; touched.maxSize = true; update(); });
  $('bold-first').addEventListener('change', (e) => { state.style.boldFirst = e.target.checked; refreshData(); });
  for (const b of document.querySelectorAll('[data-align]')) {
    b.addEventListener('click', () => {
      state.style.align = b.dataset.align;
      touched.align = true;
      for (const o of document.querySelectorAll('[data-align]')) o.setAttribute('aria-pressed', o === b);
      update();
    });
  }
  for (const axis of ['x', 'y']) {
    $('nudge-' + axis).addEventListener('input', (e) => {
      const v = parseFloat(e.target.value.replace(',', '.'));
      state.nudge[axis] = Number.isFinite(v) ? Math.min(Math.max(v, -150), 150) : 0;
      update();
    });
  }
  $('prev').addEventListener('click', () => { state.page = Math.max(0, state.page - 1); update(); });
  $('next').addEventListener('click', () => { state.page += 1; update(); });
  $('print').addEventListener('click', printAll);
  $('pdf').addEventListener('click', downloadPdf);
  $('copy-link').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(setupLink()); toast(t('envLinkCopied')); } catch { toast(setupLink()); }
  });
  window.addEventListener('resize', update);

  // Ctrl+V anywhere on the page (outside a text box) drops the copied cells straight into the list
  document.addEventListener('paste', (e) => {
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!text || !text.trim()) return;
    e.preventDefault();
    $('data').value = text;
    state.headerTouched = false;
    setMode('list');
    onDataInput();
    toast(t('pasted'));
  });
  // Ctrl+P (or ⌘P) prints the envelopes, not the web page around them
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'p') return;
    e.preventDefault();
    if ($('print').disabled) toast(t('envSummaryEmpty')); else printAll();
  });

  setMode(state.mode);
  if (new URLSearchParams(location.search).has('sample')) { $('data').value = boot.sample; setMode('list'); }
  $('fold-empty-switch').addEventListener('click', () => $('fold-switch').click());
  // what was typed comes along when the language is switched
  const carried = link.used ? null : takeCarried('envelopes');
  if (carried) {
    const text = (v) => (typeof v === 'string' ? v : '');
    $('data').value = text(carried.data);
    if (carried.compose === boot.fields.compose && !carried.free && carried.fields) { writeFields('one', carried.fields); setFree('one', false); }
    else if (text(carried.text).trim()) { $('one').value = text(carried.text); setFree('one', true); } // the other country writes addresses in other boxes: keep the lines as they are
    if (['one', 'list'].includes(carried.mode)) setMode(carried.mode);
  }
  carryOnLanguageSwitch('envelopes', () => {
    const kept = { mode: state.mode, data: $('data').value, compose: boot.fields.compose, free: state.free.one, fields: readFields('one'), text: blockText('one') };
    return kept.data.trim() || kept.text.trim() ? kept : null;
  });
  onDataInput();
  if (link.template != null) { $('template').value = link.template; state.templateTouched = true; refreshData(); }
  if (link.used || link.warn) {
    toast(link.warn || t('linkLoaded'));
    try { history.replaceState(null, '', location.pathname + (new URLSearchParams(location.search).has('sample') ? '?sample' : '')); } catch { /* not allowed here; harmless */ }
  }
  root.dataset.ready = 'true';
}

init();
