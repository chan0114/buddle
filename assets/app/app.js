// The label tool's screen: reads the form, keeps a preview up to date, prints and makes the PDF.
import { toPoints, customSpec, perSheet, paginate, slotsForPage, checkSpec, labelRect, fitCards, pageCss } from './layout.js?v=00888b27';
import { parseTable, guessHeader, columnNames, autoTemplate, fillTemplate, restoreZipZeros, sequenceRows, codeColumn, roleOf, nameLine, orgFirstTemplate, qtyColumn, qtyOf } from './data.js?v=00888b27';
import { wireLists } from './lists.js?v=00888b27';
import { pictureFromFile, keptLogo, keepLogo, loadKept } from './logo.js?v=00888b27';
import { BADGE_DESIGNS, BADGE_COLORS, validColor, kindColor, nameTrack } from './badge.js?v=00888b27';
import { CODE_TYPES } from './barcode.js?v=00888b27';
import { letterHere } from './region.js?v=00888b27';
import { defaultMaxSize } from './text.js?v=00888b27';
import { readXlsx, decodeText } from './xlsx.js?v=00888b27';
import { drawSheet, grayPixels, rgbPixels, symbolOf, FONTS, batchSize } from './render.js?v=00888b27';
import { drawCalibration } from './calibrate.js?v=00888b27';
import { carryOnLanguageSwitch, takeCarried } from './carry.js?v=00888b27';
import { PdfWriter } from './pdf.js?v=00888b27';
import { resolveSheet, parseLink, buildLink } from './link.js?v=00888b27';

const boot = JSON.parse(document.getElementById('boot').textContent);
const T = boot.strings;
const catalog = boot.catalog;
const root = document.getElementById('tool');
const $ = (id) => document.getElementById(id);
const t = (key, vars = {}) => (T[key] || key).replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : `{${k}}`));
const PRINT_DPI = 300;
const STORE_KEY = 'yomokit-labels-v1';
const MAX_LABELS = 20000; // more than this in one go is a slip of the finger, and no browser prints it

const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; } })();
const persist = () => {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({
      products: { ...(saved.products || {}), ...(root.dataset.lock ? {} : { [boot.locale]: state.productId }) }, custom: state.custom, style: styleToSave(), badges: root.dataset.badge ? { ...(saved.badges || {}), [boot.locale]: state.style.badge } : saved.badges, nudge: state.nudge, sizeTouched: state.sizeTouched && !transient.has('maxSize'),
    }));
  } catch { /* storage unavailable: settings simply do not carry over */ }
};

// the English pages name US Letter sheets; a visitor outside North America starts with the A4 sheet of the same kind
// outside North America a general page starts on the A4 sheet of the same kind; the page of one sheet always opens that sheet
const a4Twin = boot.a4Twins && !root.dataset.own && !letterHere() ? boot.a4Twins[root.dataset.product] : '';
const firstProduct = a4Twin && catalog.some((l) => l.id === a4Twin) ? a4Twin : root.dataset.product;

const state = {
  productId: root.dataset.lock ? firstProduct : (() => {
    const id = (saved.products || {})[boot.locale]; // each language remembers its own sheet
    return id && (id === 'custom' || catalog.some((l) => l.id === id)) ? id : firstProduct;
  })(),
  custom: saved.custom || { paper: boot.locale === 'en' && !a4Twin ? 'letter' : 'a4', unit: boot.locale === 'en' ? 'in' : 'mm', cols: 3, rows: 10, w: 2.625, h: 1, top: 0.5, left: 0.1875, gapX: 0.125, gapY: 0 },
  mode: root.dataset.mode || 'list',
  hasHeader: false,
  headerTouched: false,
  rows: [],
  headers: [],
  templateTouched: false,
  // a page made for one job (wedding labels, badges) may ask for its own font and alignment
  style: { font: 'sans', maxSize: 11, align: 'left', pad: 6, boldFirst: true, bigFirst: false, ...(saved.style || {}), ...(root.dataset.font ? { font: root.dataset.font } : {}), ...(root.dataset.align ? { align: root.dataset.align } : {}), ...(root.dataset.big ? { bigFirst: true } : {}),
    // the design of a name badge belongs to the badge page: it is remembered there and does not follow the visitor to address labels
    badge: { design: BADGE_DESIGNS.includes(root.dataset.badge) ? root.dataset.badge : '', color: BADGE_COLORS[0], title: '', foot: '', ...(root.dataset.badge ? (saved.badges || {})[boot.locale] || {} : {}) } },
  footTouched: !!(root.dataset.badge && ((saved.badges || {})[boot.locale] || {}).foot),
  sizeTouched: !!saved.sizeTouched,
  nudge: saved.nudge || {},
  page: 0,
  items: [],
  // a barcode or QR code on each label: off unless the page or a link asks for one, and never carried to other pages
  code: { type: CODE_TYPES.includes(root.dataset.code) ? root.dataset.code : '', col: '', place: '', show: true },
  // the column that says how many labels each row gets; `touched` once the visitor has chosen it (or "none") themselves
  qty: { col: '', touched: false },
  off: new Set(), // rows the visitor took out of this print run, remembered by what they say
  dedupe: false,
  picked: [],
  logoImg: null, // a logo or picture printed on every label
  logoUrl: '',
  logoOpt: { place: 'left', size: 80 },
};
if (state.custom.pw == null) Object.assign(state.custom, state.custom.unit === 'in' ? { pw: 4, ph: 6 } : { pw: 100, ph: 150 });

// A page's own font or alignment (wedding labels, badges) must not follow the visitor to other pages,
// unless they picked it themselves on that page.
const presetTouched = { font: false, align: false, maxSize: false, bigFirst: false };
const transient = new Set([...['font', 'align'].filter((key) => root.dataset[key]), ...(root.dataset.big ? ['bigFirst'] : [])]); // a link can add to this
const SMALL = 0.6; // lines under a large first line, as a share of its size
// `main` marks the line with the person's name: bold, and on a badge large, with a short Korean name spaced out
const lineOf = (text, main) => ({ text, bold: state.style.boldFirst && main, ...(state.style.bigFirst && !main ? { scale: SMALL } : {}), ...(state.style.bigFirst && main ? { keep: true, ...(nameTrack(text) ? { track: nameTrack(text) } : {}) } : {}) });
// Badges of one batch share a text size. Working it out means fitting every badge, so it is kept until something changes.
let batch = { key: '', items: null, size: 0 };
function styleNow(s, ctx) {
  if (!state.style.bigFirst || state.items.length < 2) return state.style;
  const b = state.style.badge;
  const key = [s.sheet.w, s.sheet.h, s.sheet.round, state.style.font, state.style.maxSize, state.style.pad, state.style.boldFirst, b.design, b.title].join('|');
  if (batch.key !== key || batch.items !== state.items) batch = { key, items: state.items, size: batchSize(ctx, s.sheet, state.items, state.style) };
  return { ...state.style, maxSize: batch.size };
}
function styleToSave() {
  const out = { ...state.style };
  delete out.badge;
  for (const key of transient) {
    if (presetTouched[key]) continue;
    if (saved.style && saved.style[key] != null) out[key] = saved.style[key]; else delete out[key];
  }
  return out;
}
if (boot.locale !== 'en' && !saved.custom) Object.assign(state.custom, { cols: 2, rows: 7, w: 99.1, h: 38.1, top: 15.15, left: 4.65, gapX: 2.5, gapY: 0 });

// ---------- sheet ----------

function currentSpec() {
  if (state.productId === 'custom') return customSpec(state.custom);
  return catalog.find((l) => l.id === state.productId) || catalog[0];
}

function describe(spec) {
  const unit = spec.unit === 'in' ? '″' : ' mm';
  const n = (v) => String(Math.round(v * 1000) / 1000);
  return t('specLine', { w: n(spec.w) + unit, h: n(spec.h) + unit, count: spec.cols * spec.rows, cols: spec.cols, rows: spec.rows, paper: spec.paper === 'custom' ? `${n(spec.pageW)} × ${n(spec.pageH)}${unit}` : spec.paper === 'letter' ? 'US Letter' : 'A4' });
}

const flat = (v) => String(v).toLowerCase().replace(/[\s"″-]+/g, '').replace(/×/g, 'x');
const round3 = (v) => Math.round(v * 1000) / 1000;
function matchesSearch(l, q) {
  if (!q) return true;
  const hay = [l.brand, (T.brandNames && T.brandNames[l.brand]) || '', (T.brandAliases && T.brandAliases[l.brand]) || '', ...(l.search || []), l.code, ...l.aliases, `${round3(l.w)}x${round3(l.h)}`, `${l.cols * l.rows}${t('perSheetShort')}`, l.id].map(flat).join(' ');
  return hay.includes(q) || flat(`${l.brand}${l.code}`).includes(q);
}

function fillProductSelect(query = '') {
  const sel = $('product');
  const groups = [['us', t('groupUs')], ['a4', t('groupA4')], ['a4g', t('groupGeneric')], ['kr', t('groupKr')], ['cut', t('groupCut')]];
  const order = boot.locale === 'ko' ? ['kr', 'cut', 'a4g', 'a4', 'us'] : ['us', 'a4', 'a4g', 'cut', 'kr'];
  const q = flat(query);
  const found = q ? catalog.filter((l) => matchesSearch(l, q)) : catalog;
  // roll label printers: one label is one sheet, so these set up a paper of the label's own size
  const rolls = (T.rollSizes || []).filter(([name]) => !q || flat(`${name} ${t('rollWords')}`).includes(q));
  const onlyRolls = !!q && !found.length && rolls.length > 0;
  const shown = found.length ? found : onlyRolls ? [] : catalog; // nothing matches: keep the full list rather than an empty one
  sel.textContent = '';
  for (const region of order) {
    const items = shown.filter((l) => l.region === region);
    if (!items.length) continue;
    const og = document.createElement('optgroup');
    og.label = groups.find((g) => g[0] === region)[1];
    for (const l of items) {
      const o = document.createElement('option');
      o.value = l.id;
      const also = l.aliases.length ? ` / ${l.aliases.slice(0, 3).join(' / ')}` : '';
      const unit = l.unit === 'in' ? '″' : ' mm';
      o.textContent = l.generic
        ? `${l.code}, ${l.cols * l.rows}${t('perSheetShort')}${also}`
        : `${(T.brandNames && T.brandNames[l.brand]) || l.brand} ${l.code}${also} — ${round3(l.w)} × ${round3(l.h)}${unit}, ${l.cols * l.rows}${t('perSheetShort')}`;
      og.append(o);
    }
    sel.append(og);
  }
  if (rolls.length) {
    const og = document.createElement('optgroup');
    og.label = t('groupRoll');
    for (const [name, value] of rolls) { const o = document.createElement('option'); o.value = 'roll:' + value; o.textContent = name; og.append(o); }
    sel.append(og);
  }
  $('search-none').hidden = !(q && !found.length && !rolls.length);
  const o = document.createElement('option');
  o.value = 'custom';
  o.textContent = t('customOption');
  sel.append(o);
  if (onlyRolls) { // only roll sizes match: the visitor picks one, nothing changes before that
    const p = document.createElement('option');
    p.value = '';
    p.textContent = t('cRollPick');
    p.disabled = true;
    sel.prepend(p);
    sel.value = '';
    return;
  }
  if (q && found.length && !found.some((l) => l.id === state.productId)) state.productId = found[0].id; // jump to the best match
  sel.value = state.productId;
  if (sel.value !== state.productId) { state.productId = (shown[0] || catalog[0]).id; sel.value = state.productId; }
}

function onProductChange() {
  const nn = state.nudge[state.productId] || { x: 0, y: 0 };
  $('nudge-x').value = nn.x || 0;
  $('nudge-y').value = nn.y || 0;
  syncCustomFields();
  refreshData();
}

/** A roll label printer: one label is one sheet of paper. */
function oneLabelPerPage(w, h, unit) {
  Object.assign(state.custom, { paper: 'custom', unit, pw: w, ph: h, cols: 1, rows: 1, w, h, top: 0, left: 0, gapX: 0, gapY: 0 });
  $('start').value = 1;
  syncCustomFields();
  refreshData();
  const show = (v) => `${v}${unit === 'in' ? '″' : ' mm'}`;
  toast(t('cRollDone', { w: show(w), h: show(h) }));
}

// ---------- links ----------

/** Applies settings found in the page address. Returns what still has to be set once the list is read. */
function applyLink() {
  const p = parseLink(location.search, location.hash);
  const later = { used: false, template: null, warn: '' };
  const has = (k) => typeof p[k] === 'string' && p[k] !== '';
  const int = (k, min, max) => (has(k) && Number.isFinite(parseInt(p[k], 10)) ? String(Math.min(Math.max(parseInt(p[k], 10), min), max)) : null);
  if (has('sheet')) {
    const id = resolveSheet(p.sheet, catalog);
    if (id) { state.productId = id; later.used = true; } else later.warn = t('linkNoSheet', { name: p.sheet.slice(0, 40) });
  }
  if (has('data')) { $('data').value = p.data; state.mode = 'list'; later.used = true; }
  if (has('text')) { $('same-text').value = p.text; state.mode = 'same'; later.used = true; }
  if (int('sheets', 1, 200)) $('same-sheets').value = int('sheets', 1, 200);
  if (has('from') || has('to')) {
    if (int('from', -1e9, 1e9)) $('seq-from').value = int('from', -1e9, 1e9);
    if (int('to', -1e9, 1e9)) $('seq-to').value = int('to', -1e9, 1e9);
    state.mode = 'seq';
    later.used = true;
  }
  if (has('prefix')) $('seq-prefix').value = p.prefix;
  if (has('suffix')) $('seq-suffix').value = p.suffix;
  if (int('digits', 0, 12)) $('seq-digits').value = int('digits', 0, 12);
  const mode = { list: 'list', same: 'same', numbers: 'seq', seq: 'seq' }[p.mode];
  if (mode) { state.mode = mode; later.used = true; }
  if (p.header === '1' || p.header === '0') { state.hasHeader = p.header === '1'; state.headerTouched = true; }
  if (has('template')) { later.template = p.template; later.used = true; }
  if (int('start', 1, 500)) $('start').value = int('start', 1, 500);
  if (int('copies', 1, 100)) $('copies').value = int('copies', 1, 100);
  if (['sans', 'serif', 'mono'].includes(p.font)) { state.style.font = p.font; transient.add('font'); later.used = true; }
  if (p.align === 'left' || p.align === 'center') { state.style.align = p.align; transient.add('align'); later.used = true; }
  if (has('size') && Number.isFinite(parseFloat(p.size))) { state.style.maxSize = Math.min(Math.max(parseFloat(p.size), 4), 96); state.sizeTouched = true; transient.add('maxSize'); }
  if (p.outlines === '1') $('outlines').checked = true;
  if (p.big === '1') { state.style.bigFirst = true; transient.add('bigFirst'); later.used = true; }
  if (BADGE_DESIGNS.includes(p.design)) {
    Object.assign(state.style.badge, { design: p.design, title: has('title') ? p.title : state.style.badge.title, ...(validColor(p.color) ? { color: validColor(p.color) } : {}) });
    if (has('foot')) { state.style.badge.foot = p.foot; state.footTouched = true; }
    state.style.bigFirst = true;
    transient.add('bigFirst');
    later.used = true;
  }
  if (p.adjust === '1') later.adjust = true; // open the alignment options, where the ruler test sheet is
  if (CODE_TYPES.includes(p.code)) { state.code.type = p.code; later.used = true; }
  if (has('codefrom')) state.code.col = p.codefrom;
  if (p.codeplace === 'left' || p.codeplace === 'top') state.code.place = p.codeplace;
  if (has('codetext')) $('code-text').value = p.codetext;
  return later;
}

/** A link that reopens the tool with the current sheet and layout. The list itself is never put in it. */
function setupLink() {
  const settings = { sheet: state.productId === 'custom' ? '' : state.productId, mode: { list: '', same: 'same', seq: 'numbers' }[state.mode] };
  if (state.mode === 'list' && state.templateTouched) settings.template = $('template').value;
  if (state.mode === 'seq') Object.assign(settings, { from: $('seq-from').value, to: $('seq-to').value, prefix: $('seq-prefix').value, suffix: $('seq-suffix').value, digits: $('seq-digits').value === '0' ? '' : $('seq-digits').value });
  if (state.style.font !== 'sans') settings.font = state.style.font;
  if (state.style.align !== 'left') settings.align = state.style.align;
  if (state.sizeTouched) settings.size = state.style.maxSize;
  if (state.style.bigFirst) settings.big = 1;
  if (state.style.badge.design) Object.assign(settings, { design: state.style.badge.design, color: state.style.badge.color.replace('#', ''), title: state.style.badge.title, foot: state.footTouched ? state.style.badge.foot : '' });
  if (state.code.type) Object.assign(settings, { code: state.code.type, codefrom: state.mode === 'list' ? state.code.col : '', codeplace: state.code.place });
  return buildLink(boot.toolUrl, settings);
}

function syncBadge() {
  const b = state.style.badge;
  $('badge-design').value = b.design;
  $('badge-options').hidden = !b.design;
  $('badge-title').value = b.title;
  $('badge-foot').value = b.foot;
  $('badge-color').value = b.color;
  for (const s of document.querySelectorAll('[data-color]')) s.setAttribute('aria-pressed', s.dataset.color === b.color);
}

// the example list of a badge page comes with an example event name
const sampleTitle = () => { if (root.dataset.badge && !state.style.badge.title && T.badgeSampleTitle) { state.style.badge.title = T.badgeSampleTitle; $('badge-title').value = T.badgeSampleTitle; } };

function syncCustomFields() {
  $('custom-fields').hidden = state.productId !== 'custom';
  for (const key of ['paper', 'unit', 'cols', 'rows', 'w', 'h', 'top', 'left', 'gapX', 'gapY', 'pw', 'ph']) $('c-' + key).value = state.custom[key];
  $('c-page').hidden = state.custom.paper !== 'custom';
}

function readCustomFields() {
  for (const key of ['cols', 'rows', 'w', 'h', 'top', 'left', 'gapX', 'gapY', 'pw', 'ph']) {
    const v = parseFloat($('c-' + key).value.replace(',', '.'));
    state.custom[key] = Number.isFinite(v) ? (key === 'cols' || key === 'rows' ? Math.max(1, Math.round(v)) : Math.max(0, v)) : 0;
  }
  state.custom.paper = $('c-paper').value;
  state.custom.unit = $('c-unit').value;
  $('c-page').hidden = state.custom.paper !== 'custom';
}

// ---------- data ----------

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

function setRows(rows, kind) {
  state.rawRows = rows;
  state.kind = kind;
  if (!state.headerTouched) state.hasHeader = kind === 'table' && guessHeader(rows);
  $('header').checked = state.hasHeader;
  $('header-row').hidden = kind !== 'table';
}

const codePlace = () => state.code.place || (state.code.type === 'qr' ? 'left' : 'top');
// the value under a barcode already says what the text line would say
const codeSaysIt = () => state.code.type && state.code.type !== 'qr' && state.code.show;
const withCode = (lines, value) => { if (state.code.type) lines.code = { type: state.code.type, value, place: codePlace(), show: state.code.show }; return lines; };

function syncCode() {
  const type = state.code.type;
  $('code-type').value = type;
  $('code-options').hidden = !type;
  if (!type) return;
  $('code-col-wrap').hidden = state.mode !== 'list';
  $('code-text-wrap').hidden = state.mode !== 'same';
  $('code-show-row').hidden = type === 'qr';
  $('code-show').checked = state.code.show;
  $('code-place').value = codePlace();
  $('code-hint').textContent = t('codeHint_' + type);
  const sel = $('code-col');
  if ([...sel.options].map((o) => o.value).join('\u0001') !== state.headers.join('\u0001')) {
    sel.textContent = '';
    for (const h of state.headers) { const o = document.createElement('option'); o.value = h; o.textContent = h; sel.append(o); }
  }
  sel.value = state.code.col;
}

function refreshData() {
  let status = '';
  if (state.mode === 'list') {
    const raw = state.rawRows || [];
    const hasHeader = state.kind === 'table' && state.hasHeader;
    const headers = state.kind === 'table' ? columnNames(raw, hasHeader, t('columnWord')) : [t('textWord')];
    const rows = (hasHeader ? raw.slice(1) : raw).map((r) => r.slice());
    const fixed = restoreZipZeros(headers, rows);
    // the column that becomes the code is left out of the text, unless it is the only column
    let ci = -1;
    if (state.code.type) {
      ci = headers.indexOf(state.code.col);
      if (ci < 0) ci = codeColumn(headers, state.code.type);
      state.code.col = headers[ci] ?? '';
    }
    // a column such as "수량" or "Qty" says how many labels its row gets, and stays out of the text
    const heads = headers.join('\u0001');
    if (heads !== state.headsKey) { state.headsKey = heads; state.qty.touched = false; }
    let qi = -1;
    if (state.kind === 'table' && headers.length > 1) qi = state.qty.touched ? headers.indexOf(state.qty.col) : qtyColumn(headers);
    if (qi === ci) qi = -1;
    state.qty.col = qi >= 0 ? headers[qi] : '';
    const key = heads + '\u0002' + ci + '\u0002' + qi;
    const changed = key !== state.headersKey;
    state.headersKey = key;
    state.headers = headers;
    state.rows = rows;
    if (changed || !state.templateTouched) {
      if (changed) state.templateTouched = false;
      $('template').value = (boot.orgFirst && root.dataset.badge ? orgFirstTemplate : autoTemplate)(headers.length > 1 ? headers.filter((_, i) => i !== ci && i !== qi) : headers);
    }
    renderChips();
    if (rows.length) {
      status = t(state.kind === 'table' ? 'statusTable' : 'statusLines', { rows: rows.length, cols: headers.length });
      if (fixed) status += ' ' + t('statusZip', { n: fixed });
    }
    const template = $('template').value;
    const textToo = !(headers.length === 1 && codeSaysIt());
    const badge = state.style.badge;
    // a foot that names a column this list does not have (kept from an earlier list) gives way to this list's own
    const lost = [...badge.foot.matchAll(/\{([^{}]+)\}/g)].some((m) => !headers.some((h) => h.toLowerCase() === m[1].trim().toLowerCase()));
    if (lost) state.footTouched = false;
    if (badge.design && !state.footTouched) { // a column such as "구분" or "Type" goes to the bottom of the badge by itself
      const kind = headers.find((h) => roleOf(h) === 'kind');
      badge.foot = kind ? `{${kind}}` : '';
      $('badge-foot').value = badge.foot;
    }
    const main = state.style.bigFirst ? nameLine(template, headers) : 0;
    const parts = template.split('\n');
    const textOf = (r) => {
      const got = parts.flatMap((line, at) => fillTemplate(line, headers, r).map((text) => [text, at]));
      const mainAt = got.some(([, at]) => at === main) ? main : (got[0] || [])[1];
      return got.map(([text, at]) => lineOf(text, at === mainAt));
    };
    const feet = rows.map((r) => (badge.design && badge.foot ? fillTemplate(badge.foot, headers, r).join(' ').replace(/\{[^{}]*\}/g, '').trim() : ''));
    // the most common kind (usually the attendees) keeps the colour of the badge; the others get their own
    const tally = new Map();
    for (const f of feet) if (f) tally.set(f, (tally.get(f) || 0) + 1);
    const kinds = [...tally.keys()].sort((x, y) => tally.get(y) - tally.get(x));
    const ownColours = /\{/.test(badge.foot) && kinds.length > 1 && kinds.length <= 6;
    // rows taken out by hand, and (when asked) rows that say exactly the same as an earlier one, are not printed
    const seen = new Set();
    state.picked = rows.map((r) => {
      const k = r.join('\u0001');
      if (state.off.has(k) || (state.dedupe && seen.has(k))) return false;
      seen.add(k);
      return true;
    });
    state.rowLabel = (n) => (textToo ? textOf(rows[n]).map((l) => l.text).join(' · ') : '') || rows[n].filter(Boolean).join(' · ');
    state.items = [];
    rows.forEach((r, n) => {
      if (!state.picked[n]) return;
      const it = withCode(textToo ? textOf(r) : [], ci >= 0 ? (r[ci] ?? '') : '');
      it.foot = feet[n];
      it.footColor = ownColours ? kindColor(kinds.indexOf(feet[n]), badge.color) : '';
      for (let k = qi >= 0 ? qtyOf(r[qi]) : 1; k > 0 && state.items.length < MAX_LABELS; k--) state.items.push(it);
    });
    const on = state.picked.filter(Boolean).length;
    if (rows.length && on < rows.length) status += ' ' + t('statusPicked', { on, rows: rows.length });
    if (rows.length && qi >= 0) status += ' ' + t('statusQty', { name: headers[qi] });
  } else if (state.mode === 'same') {
    const lines = $('same-text').value.split('\n').map((l) => l.trim()).filter(Boolean).map((l, i) => lineOf(l, i === 0));
    if (state.style.badge.design) lines.foot = state.style.badge.foot.replace(/[{}]/g, '');
    const sheetCount = Math.min(Math.max(parseInt($('same-sheets').value, 10) || 1, 1), 200);
    const per = perSheet(toPoints(currentSpec()));
    const skip = paginate(0, per, parseInt($('start').value, 10) || 1).skip;
    withCode(lines, $('code-text').value.trim());
    state.items = lines.length || (lines.code && lines.code.value) || state.logoImg ? Array.from({ length: sheetCount * per - skip }, () => lines) : [];
  } else {
    const rows = sequenceRows({ from: $('seq-from').value, to: $('seq-to').value, prefix: $('seq-prefix').value, suffix: $('seq-suffix').value, digits: parseInt($('seq-digits').value, 10) || 0 });
    state.items = rows.map((r) => withCode(codeSaysIt() ? [] : [{ text: r[0], bold: state.style.boldFirst }], r[0]));
  }
  const copies = Math.min(Math.max(parseInt($('copies').value, 10) || 1, 1), 100);
  if (copies > 1 && state.mode !== 'same') state.items = state.items.flatMap((it) => Array(copies).fill(it));
  state.items = state.items.filter((it) => it.length || (it.code && String(it.code.value).trim()) || state.logoImg);
  state.capped = state.items.length >= MAX_LABELS;
  if (state.capped) state.items.length = MAX_LABELS;
  const coded = state.items.filter((it) => it.code && String(it.code.value).trim());
  state.codeBad = coded.filter((it) => !symbolOf(it.code)).length;
  state.codeAllBad = coded.length > 0 && state.codeBad === coded.length; // nothing worth printing
  $('data-status').textContent = status;
  syncCode();
  syncQty();
  rowsSummary();
  if (!keepRowList) renderRows();
  update();
}

function syncQty() {
  const show = state.mode === 'list' && state.kind === 'table' && state.headers.length > 1;
  $('qty-wrap').hidden = !show;
  if (!show) return;
  const sel = $('qty-col');
  const want = ['', ...state.headers];
  if ([...sel.options].map((o) => o.value).join('\u0001') !== want.join('\u0001')) {
    sel.textContent = '';
    for (const h of want) { const o = document.createElement('option'); o.value = h; o.textContent = h || t('qtyNone'); sel.append(o); }
  }
  sel.value = state.qty.col;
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
    onDataInput();
    toast(t('fileLoaded', { name: file.name }));
  } catch {
    toast(t('errorFile'));
  }
}

function onDataInput() {
  const parsed = parseTable($('data').value);
  setRows(parsed.rows, parsed.kind);
  refreshData();
}

// ---------- which rows to print ----------

const rowKey = (r) => r.join('\u0001');
const rowsFound = () => {
  const q = $('rows-find').value.trim().toLowerCase();
  return state.rows.map((r, n) => [r, n]).filter(([r]) => !q || r.join(' ').toLowerCase().includes(q));
};
let keepRowList = false; // ticking one row must not rebuild the list under the visitor's finger

function rowsSummary() {
  const rows = state.mode === 'list' ? state.rows : [];
  $('rows-box').hidden = rows.length < 2;
  const on = state.picked.filter(Boolean).length;
  $('rows-count').textContent = rows.length > 1 && on < rows.length ? t('rowsCount', { on, rows: rows.length }) : '';
}

function renderRows() {
  const box = $('rows-box');
  const ul = $('rows-list');
  if (box.hidden || !box.open) return;
  ul.textContent = '';
  const found = rowsFound();
  for (const [r, n] of found.slice(0, 300)) {
    const li = document.createElement('li');
    const label = document.createElement('label');
    label.className = 'check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = !state.off.has(rowKey(r));
    input.addEventListener('change', () => {
      if (input.checked) state.off.delete(rowKey(r)); else state.off.add(rowKey(r));
      keepRowList = true;
      try { refreshData(); } finally { keepRowList = false; }
    });
    const text = document.createElement('span');
    text.textContent = state.rowLabel ? state.rowLabel(n) : r.join(' · ');
    label.append(input, text);
    li.append(label);
    ul.append(li);
  }
  $('rows-more').hidden = found.length <= 300;
  $('rows-more').textContent = found.length > 300 ? t('rowsMore', { n: found.length - 300 }) : '';
}

// ---------- a logo or picture on every label ----------

const logoNow = () => (state.logoImg ? { src: state.logoImg, aspect: state.logoImg.width / state.logoImg.height, ...state.logoOpt } : null);

function syncLogo() {
  $('logo-options').hidden = !state.logoImg;
  $('logo-remove').hidden = !state.logoImg;
  $('logo-place').value = state.logoOpt.place;
  $('logo-size').value = state.logoOpt.size;
}

const storeLogo = () => keepLogo(state.logoImg ? { url: state.logoUrl, ...state.logoOpt } : null);

async function loadLogo(file) {
  try {
    const p = await pictureFromFile(file);
    state.logoImg = p.canvas;
    state.logoUrl = p.url;
    storeLogo();
    syncLogo();
    refreshData();
    toast(t('logoAdded'));
  } catch {
    toast(t('logoBad'));
  }
}

function restoreLogo() {
  const kept = keptLogo();
  if (!kept) return;
  if (['left', 'right', 'top'].includes(kept.place)) state.logoOpt.place = kept.place;
  if (Number.isFinite(kept.size)) state.logoOpt.size = Math.min(Math.max(kept.size, 20), 100);
  loadKept().then((p) => { if (!p) return; state.logoImg = p.canvas; state.logoUrl = p.url; syncLogo(); refreshData(); });
}

// ---------- preview ----------

function sheetState() {
  const spec = currentSpec();
  const sheet = toPoints(spec);
  const problems = checkSpec(sheet);
  const per = perSheet(sheet);
  const { skip, pages } = paginate(state.items.length, per, parseInt($('start').value, 10) || 1);
  return { spec, sheet, problems, per, skip, pages };
}

function slotsOf(page, s) {
  return slotsForPage(page, state.items.length, s.per, s.skip).map((i) => (i < 0 ? null : state.items[i]));
}

function nudgeOf() {
  const n = state.nudge[state.productId] || { x: 0, y: 0 };
  const mm = 72 / 25.4;
  return { nudgeX: (n.x || 0) * mm, nudgeY: (n.y || 0) * mm };
}

let raf = 0;
function update() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(draw);
}

function draw() {
  const s = sheetState();
  $('spec-line').textContent = s.problems.length ? t('specProblem') : describe(s.spec);
  $('spec-line').classList.toggle('bad', s.problems.length > 0);
  // a badge is read from a distance: with a large name line the automatic size grows with the badge, up to 72 pt
  if (!state.sizeTouched) { state.style.maxSize = state.style.bigFirst ? Math.min(72, Math.max(12, Math.round(s.sheet.h * 0.26))) : defaultMaxSize(s.sheet.h); $('max-size').value = state.style.maxSize; }
  $('start').max = s.per;
  state.page = Math.min(state.page, s.pages - 1);

  const canvas = $('preview');
  const wrap = canvas.parentElement;
  const cssW = Math.min(wrap.clientWidth || 560, 640);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const scale = (cssW * dpr) / s.sheet.pageW;
  canvas.width = Math.round(s.sheet.pageW * scale);
  canvas.height = Math.round(s.sheet.pageH * scale);
  canvas.style.aspectRatio = `${s.sheet.pageW} / ${s.sheet.pageH}`;
  let drawn = { overflow: 0, badCodes: 0, smallCodes: 0 };
  if (!s.problems.length) {
    drawn = drawSheet(canvas.getContext('2d'), s.sheet, slotsOf(state.page, s), styleNow(s, canvas.getContext('2d')), { scale, guide: true, outlines: $('outlines').checked || s.sheet.cut, ...nudgeOf(), logo: logoNow() });
  }
  const notes = [
    drawn.overflow ? t('overflow', { n: drawn.overflow }) : '',
    state.codeAllBad ? `${t('codeAllBad')} ${t('codeHint_' + state.code.type)}` : state.codeBad ? `${t('codeBad', { n: state.codeBad })} ${t('codeHint_' + state.code.type)}` : '',
    drawn.smallCodes ? t('codeSmall', { n: drawn.smallCodes }) : '',
    state.capped ? t('tooMany', { n: MAX_LABELS.toLocaleString() }) : '',
  ].filter(Boolean);
  const sheets = state.items.length ? s.pages : 0;
  const waiting = !state.items.length && state.mode === 'list'; // nothing to show yet: the preview itself says so and offers the example
  $('summary').textContent = state.items.length ? t('summary', { labels: state.items.length, sheets, per: s.per }) : waiting ? '' : t('summaryEmpty');
  $('empty').hidden = !waiting;
  root.toggleAttribute('data-filled', state.items.length > 0);
  $('pager').hidden = s.pages < 2;
  $('page-label').textContent = t('pageOf', { page: state.page + 1, pages: s.pages });
  $('prev').disabled = state.page === 0;
  $('next').disabled = state.page >= s.pages - 1;
  $('outlines-row').hidden = s.sheet.cut;
  $('cut-note').hidden = !s.sheet.cut;
  $('overflow').hidden = !notes.length;
  $('overflow').textContent = notes.join(' ');
  const ready = state.items.length > 0 && !s.problems.length && !state.codeAllBad;
  $('print').disabled = !ready && !$('outlines').checked;
  $('pdf').disabled = $('print').disabled;
  persist();
}

// ---------- output ----------

function renderPage(page, s) {
  const scale = PRINT_DPI / 72;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(s.sheet.pageW * scale);
  canvas.height = Math.round(s.sheet.pageH * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  drawSheet(ctx, s.sheet, slotsOf(page, s), styleNow(s, ctx), { scale, outlines: $('outlines').checked || s.sheet.cut, ...nudgeOf(), logo: logoNow() });
  return { canvas, ctx };
}

const blobOf = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

async function busy(button, work) {
  const label = button.textContent;
  button.disabled = true;
  $('print').disabled = true;
  $('pdf').disabled = true;
  try {
    await work((done, total) => { button.textContent = t('working', { done, total }); });
  } catch (e) {
    console.error(e);
    toast(t('errorOutput'));
  } finally {
    button.textContent = label;
    button.disabled = false; // update() then decides about Print and PDF
    update();
  }
}

/** Sends `count` pages to the printer; `render(page)` gives the canvas of each. */
async function printPages(spec, count, render, progress) {
  const holder = $('print-root');
  holder.textContent = '';
  const urls = [];
  for (let p = 0; p < count; p++) {
    progress(p + 1, count);
    const url = URL.createObjectURL(await blobOf(render(p)));
    urls.push(url);
    const div = document.createElement('div');
    div.className = 'sheet';
    const img = new Image();
    img.src = url;
    await img.decode();
    div.append(img);
    holder.append(div);
  }
  const paper = pageCss(spec);
  $('print-style').textContent = `@page{size:${paper.size};margin:0}@media print{#print-root .sheet{width:${paper.w};height:${paper.h}}}`;
  const cleanup = () => { urls.forEach((u) => URL.revokeObjectURL(u)); holder.textContent = ''; window.removeEventListener('afterprint', cleanup); };
  window.addEventListener('afterprint', cleanup);
  window.print();
}

async function printSheets() {
  const s = sheetState();
  await busy($('print'), (progress) => printPages(s.spec, s.pages, (p) => renderPage(p, s).canvas, progress));
}

/** The ruler test sheet for the chosen label sheet, printed with the present adjustment. */
function calibrationCanvas(s) {
  const scale = PRINT_DPI / 72;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(s.sheet.pageW * scale);
  canvas.height = Math.round(s.sheet.pageH * scale);
  const n = state.nudge[state.productId] || { x: 0, y: 0 };
  const chosen = $('product').selectedOptions[0];
  drawCalibration(canvas.getContext('2d'), s.sheet, {
    scale, nudgeX: n.x || 0, nudgeY: n.y || 0, family: FONTS.sans,
    text: {
      title: t('calTitle'), name: state.productId === 'custom' || !chosen ? describe(s.spec) : chosen.textContent,
      steps: [1, 2, 3, 4, 5].map((i) => `${i}. ${t('calStep' + i)}`), line100: t('calLine'), across: t('calAcross'), down: t('calDown'),
    },
  });
  return canvas;
}

async function printCalibration() {
  const s = sheetState();
  if (s.problems.length) { toast(t('calNoSheet')); return; }
  if (s.sheet.pageW < 420 || s.sheet.pageH < 420) { toast(t('calSmall')); return; } // the rulers need about an A5 sheet
  await busy($('calibrate'), (progress) => printPages(s.spec, 1, () => calibrationCanvas(s), progress));
}

async function downloadPdf() {
  const s = sheetState();
  await busy($('pdf'), async (progress) => {
    const pdf = new PdfWriter();
    for (let p = 0; p < s.pages; p++) {
      progress(p + 1, s.pages);
      const { canvas, ctx } = renderPage(p, s);
      await pdf.addPage({ widthPt: s.sheet.pageW, heightPt: s.sheet.pageH, pxW: canvas.width, pxH: canvas.height, ...(state.style.badge.design || state.logoImg ? { rgb: rgbPixels(ctx) } : { gray: grayPixels(ctx) }) });
      await new Promise((r) => setTimeout(r));
    }
    const url = URL.createObjectURL(new Blob([pdf.finish()], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `labels-${state.productId}.pdf`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast(t('pdfReady'));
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

// ---------- wiring ----------

function init() {
  const link = applyLink();
  fillProductSelect();
  syncCustomFields();
  $('font').value = state.style.font;
  $('max-size').value = state.style.maxSize;
  $('bold-first').checked = state.style.boldFirst;
  $('big-first').checked = state.style.bigFirst;
  for (const b of document.querySelectorAll('[data-align]')) b.setAttribute('aria-pressed', b.dataset.align === state.style.align);
  syncBadge();
  $('badge-design').addEventListener('change', (e) => {
    const b = state.style.badge;
    const was = b.design;
    b.design = BADGE_DESIGNS.includes(e.target.value) ? e.target.value : '';
    if (b.design && !was) { // a design is a badge: the name goes large and the text to the middle, on this page only
      if (!state.style.bigFirst) { state.style.bigFirst = true; transient.add('bigFirst'); $('big-first').checked = true; }
      if (state.style.align !== 'center') { state.style.align = 'center'; transient.add('align'); for (const a of document.querySelectorAll('[data-align]')) a.setAttribute('aria-pressed', a.dataset.align === 'center'); }
    }
    syncBadge();
    refreshData();
  });
  $('badge-title').addEventListener('input', (e) => { state.style.badge.title = e.target.value; update(); persist(); });
  $('badge-foot').addEventListener('input', (e) => { state.style.badge.foot = e.target.value; state.footTouched = true; refreshData(); });
  const pickColor = (c) => { if (!validColor(c)) return; state.style.badge.color = validColor(c); syncBadge(); refreshData(); };
  for (const b of document.querySelectorAll('[data-color]')) b.addEventListener('click', () => pickColor(b.dataset.color));
  $('badge-color').addEventListener('input', (e) => pickColor(e.target.value));
  const n = state.nudge[state.productId] || { x: 0, y: 0 };
  $('nudge-x').value = n.x || 0;
  $('nudge-y').value = n.y || 0;

  $('product').addEventListener('change', (e) => {
    const roll = e.target.value.startsWith('roll:') ? e.target.value.slice(5).split(',') : null;
    state.productId = roll ? 'custom' : e.target.value;
    if (roll) e.target.value = 'custom';
    onProductChange();
    if (roll) oneLabelPerPage(Number(roll[0]), Number(roll[1]), roll[2]);
  });
  $('product-search').addEventListener('input', (e) => {
    const before = state.productId;
    fillProductSelect(e.target.value);
    if (state.productId !== before) onProductChange();
  });
  $('custom-fields').addEventListener('input', () => { readCustomFields(); refreshData(); });
  // cards cut out of plain paper: the label size is enough, the rest is worked out
  $('c-auto').addEventListener('click', () => {
    readCustomFields();
    const c = state.custom;
    const page = c.paper === 'custom' ? { w: c.pw, h: c.ph, unit: c.unit } : c.paper === 'letter' ? { w: 8.5, h: 11, unit: 'in' } : { w: 210, h: 297, unit: 'mm' };
    const k = page.unit === c.unit ? 1 : c.unit === 'mm' ? 25.4 : 1 / 25.4;
    const fit = fitCards({ pageW: page.w * k, pageH: page.h * k, w: c.w, h: c.h, gapX: c.gapX, gapY: c.gapY, margin: c.unit === 'in' ? 0.2 : 5 });
    if (!fit) { toast(t('cAutoNone')); return; }
    const r = (v) => Math.round(v * (c.unit === 'in' ? 1000 : 100)) / (c.unit === 'in' ? 1000 : 100);
    Object.assign(c, { cols: fit.cols, rows: fit.rows, left: r(fit.left), top: r(fit.top) });
    syncCustomFields();
    refreshData();
    toast(t('cAutoDone', { cols: fit.cols, rows: fit.rows }));
  });
  $('calibrate').addEventListener('click', printCalibration);
  $('c-roll').addEventListener('change', (e) => {
    const [w, h, unit] = e.target.value.split(',');
    e.target.value = '';
    if (unit) oneLabelPerPage(Number(w), Number(h), unit);
  });
  $('c-fill').addEventListener('click', () => { readCustomFields(); oneLabelPerPage(state.custom.pw, state.custom.ph, state.custom.unit); });

  // the quantity column, the rows to print, saved lists, the logo
  $('qty-col').addEventListener('change', (e) => { state.qty = { col: e.target.value, touched: true }; refreshData(); });
  $('rows-box').addEventListener('toggle', renderRows);
  $('rows-find').addEventListener('input', renderRows);
  $('rows-all').addEventListener('click', () => { for (const [r] of rowsFound()) state.off.delete(rowKey(r)); refreshData(); });
  $('rows-none').addEventListener('click', () => { for (const [r] of rowsFound()) state.off.add(rowKey(r)); refreshData(); });
  $('dedupe').addEventListener('change', (e) => { state.dedupe = e.target.checked; refreshData(); });
  wireLists({ $, t, toast, getData: () => $('data').value, setData: (text) => { $('data').value = text; state.headerTouched = false; state.off.clear(); if (state.mode !== 'list') setMode('list'); onDataInput(); } });
  $('logo-file').addEventListener('change', (e) => { if (e.target.files[0]) loadLogo(e.target.files[0]); e.target.value = ''; });
  $('logo-remove').addEventListener('click', () => { state.logoImg = null; state.logoUrl = ''; storeLogo(); syncLogo(); refreshData(); });
  $('logo-place').addEventListener('change', (e) => { state.logoOpt.place = e.target.value; storeLogo(); update(); });
  $('logo-size').addEventListener('input', (e) => { state.logoOpt.size = Math.min(Math.max(parseInt(e.target.value, 10) || 80, 20), 100); storeLogo(); update(); });
  restoreLogo();
  syncLogo();

  for (const b of document.querySelectorAll('[data-mode-tab]')) b.addEventListener('click', () => setMode(b.dataset.modeTab));
  $('data').addEventListener('input', onDataInput);
  $('header').addEventListener('change', (e) => { state.hasHeader = e.target.checked; state.headerTouched = true; refreshData(); });
  $('sample').addEventListener('click', () => { $('data').value = boot.sample; state.headerTouched = false; sampleTitle(); onDataInput(); });
  $('empty-sample').addEventListener('click', () => $('sample').click());
  $('clear').addEventListener('click', () => { $('data').value = ''; state.headerTouched = false; state.off.clear(); $('rows-find').value = ''; onDataInput(); $('data').focus(); });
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
  for (const id of ['same-text', 'same-sheets', 'seq-from', 'seq-to', 'seq-prefix', 'seq-suffix', 'seq-digits', 'copies', 'start']) $(id).addEventListener('input', refreshData);

  $('font').addEventListener('change', (e) => { state.style.font = e.target.value; presetTouched.font = true; update(); });
  $('max-size').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) { state.style.maxSize = Math.min(Math.max(v, 4), 96); state.sizeTouched = true; presetTouched.maxSize = true; update(); }
  });
  $('auto-size').addEventListener('click', () => { state.sizeTouched = false; presetTouched.maxSize = true; update(); });
  $('bold-first').addEventListener('change', (e) => { state.style.boldFirst = e.target.checked; refreshData(); });
  $('big-first').addEventListener('change', (e) => { state.style.bigFirst = e.target.checked; presetTouched.bigFirst = true; refreshData(); });
  for (const b of document.querySelectorAll('[data-align]')) {
    b.addEventListener('click', () => {
      state.style.align = b.dataset.align;
      presetTouched.align = true;
      for (const o of document.querySelectorAll('[data-align]')) o.setAttribute('aria-pressed', o === b);
      update();
    });
  }
  $('outlines').addEventListener('change', update);
  for (const [id, lo, hi] of [['same-sheets', 1, 200], ['copies', 1, 100]]) {
    $(id).addEventListener('change', (e) => {
      const v = Math.min(Math.max(parseInt(e.target.value, 10) || lo, lo), hi);
      if (String(v) !== e.target.value) { e.target.value = v; refreshData(); }
    });
  }
  $('code-type').addEventListener('change', (e) => { state.code.type = e.target.value; refreshData(); });
  $('code-col').addEventListener('change', (e) => { state.code.col = e.target.value; refreshData(); });
  $('code-place').addEventListener('change', (e) => { state.code.place = e.target.value; refreshData(); });
  $('code-show').addEventListener('change', (e) => { state.code.show = e.target.checked; refreshData(); });
  $('code-text').addEventListener('input', refreshData);
  for (const axis of ['x', 'y']) {
    $('nudge-' + axis).addEventListener('input', (e) => {
      const v = parseFloat(e.target.value.replace(',', '.'));
      const cur = state.nudge[state.productId] || { x: 0, y: 0 };
      cur[axis] = Number.isFinite(v) ? Math.min(Math.max(v, -20), 20) : 0;
      state.nudge[state.productId] = cur;
      update();
    });
  }
  $('prev').addEventListener('click', () => { state.page = Math.max(0, state.page - 1); update(); });
  $('next').addEventListener('click', () => { state.page += 1; update(); });
  $('print').addEventListener('click', printSheets);
  $('pdf').addEventListener('click', downloadPdf);
  window.addEventListener('resize', update);

  // click a label in the preview to start printing there (for sheets with some labels already used)
  $('preview').addEventListener('click', (e) => {
    const st = sheetState();
    if (state.page !== 0 || st.problems.length || st.per < 2) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * st.sheet.pageW;
    const y = ((e.clientY - box.top) / box.height) * st.sheet.pageH;
    for (let i = 0; i < st.per; i++) {
      const r = labelRect(st.sheet, i);
      if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) continue;
      if (String(i + 1) === $('start').value) return;
      $('start').value = i + 1;
      refreshData();
      toast(t(i === 0 ? 'startReset' : 'startSet', { n: i + 1 }));
      return;
    }
  });

  // Ctrl+P (or ⌘P) prints the labels, not the web page around them
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'p') return;
    e.preventDefault();
    if ($('print').disabled) toast(t(state.codeAllBad ? 'codeAllBad' : 'summaryEmpty')); else printSheets();
  });

  $('copy-link').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(setupLink()); toast(t('linkCopied')); } catch { toast(setupLink()); }
  });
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

  setMode(state.mode);
  if (new URLSearchParams(location.search).has('sample')) { $('data').value = boot.sample; sampleTitle(); } // ?sample opens with the example list
  const carried = link.used ? null : takeCarried('labels');
  if (carried) {
    const text = (v) => (typeof v === 'string' ? v : '');
    $('data').value = text(carried.data);
    $('same-text').value = text(carried.same);
    $('code-text').value = text(carried.codeText);
    for (const [id, v] of Object.entries(carried.seq || {})) if (/^seq-(from|to|digits|prefix|suffix)$/.test(id)) $(id).value = text(v);
    if (carried.code && CODE_TYPES.includes(carried.code.type)) Object.assign(state.code, { type: carried.code.type, col: text(carried.code.col), place: carried.code.place === 'top' || carried.code.place === 'left' ? carried.code.place : '', show: carried.code.show !== false });
    if (['list', 'same', 'seq'].includes(carried.mode)) setMode(carried.mode);
  }
  carryOnLanguageSwitch('labels', () => {
    const kept = { mode: state.mode, data: $('data').value, same: $('same-text').value, codeText: $('code-text').value, code: state.code.type ? state.code : null,
      seq: Object.fromEntries(['seq-from', 'seq-to', 'seq-digits', 'seq-prefix', 'seq-suffix'].map((id) => [id, $(id).value])) };
    return kept.data.trim() || kept.same.trim() || kept.codeText.trim() || kept.mode === 'seq' ? kept : null;
  });
  onDataInput();
  if (link.template != null) { $('template').value = link.template; state.templateTouched = true; refreshData(); }
  if (link.adjust) { const more = $('adjust'); more.open = true; setTimeout(() => more.scrollIntoView({ block: 'center' }), 60); }
  if (link.used || link.warn) {
    toast(link.warn || t('linkLoaded'));
    // the list has been read: take it out of the address bar so it is not bookmarked or shared by accident
    try { history.replaceState(null, '', location.pathname + (new URLSearchParams(location.search).has('sample') ? '?sample' : '')); } catch { /* not allowed here; harmless */ }
  }
  root.dataset.ready = 'true';
}

init();
