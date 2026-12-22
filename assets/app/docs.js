// The paper-form tool: reads the form, draws the page, prints it or saves it as a PDF.
import { $, toast, busy, pageCanvas, printPages, savePdf, fitPreview, measurer, pictureFile, debounced } from './out.js?v=bce65ec4';
import { A4, FACES, layoutDoc, paintOps } from './paper.js?v=bce65ec4';
import { DOCS } from './doc-forms.js?v=bce65ec4';
import { hangulAmount, parseMoney } from './money.js?v=bce65ec4';

const boot = JSON.parse($('boot').textContent);
const t = (k) => boot.strings[k] || k;
const doc = DOCS[boot.doc];
const KEY = `yomokit-doc-${boot.doc}`;
const fields = doc.form.flatMap((sec) => sec.fields);
const state = { page: 0, pages: 1, images: {}, face: 'gothic' };

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ---------- rows that can be added and removed ----------

function addRow(field, values = {}) {
  const holder = $(`rows-${field.id}`);
  if (holder.children.length >= field.max) return null;
  const row = document.createElement('div');
  row.className = 'rowset';
  const grid = document.createElement('div');
  grid.className = 'rowgrid';
  for (const col of field.cols) {
    const label = document.createElement('label');
    if (col.wide) label.className = 'wide';
    const span = document.createElement('span');
    span.textContent = col.label;
    const input = document.createElement('input');
    input.type = 'text';
    input.dataset.col = col.id;
    input.autocomplete = 'off';
    if (col.ph) input.placeholder = col.ph;
    if (col.mode) input.inputMode = col.mode;
    input.value = values[col.id] ?? '';
    label.append(span, input);
    grid.append(label);
  }
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'btn link rowdel';
  remove.textContent = t('docRowRemove');
  remove.addEventListener('click', () => {
    if (holder.children.length > 1) row.remove();
    else row.querySelectorAll('input').forEach((i) => { i.value = ''; });
    changed();
  });
  row.append(grid, remove);
  holder.append(row);
  return row;
}

const readRows = (field) => [...$(`rows-${field.id}`).children].map((row) => Object.fromEntries([...row.querySelectorAll('input')].map((i) => [i.dataset.col, i.value])));

function writeRows(field, list) {
  const holder = $(`rows-${field.id}`);
  holder.textContent = '';
  const rows = list && list.length ? list : [];
  for (const r of rows) addRow(field, r);
  while (holder.children.length < field.start) addRow(field);
}

// ---------- values ----------

function values() {
  const v = {};
  for (const f of fields) {
    if (f.type === 'rows') v[f.id] = readRows(f);
    else if (f.type === 'image') v[f.id] = state.images[f.id] ? '1' : '';
    else v[f.id] = $(`f-${f.id}`).value;
  }
  return v;
}

function fill(v, defaults) {
  for (const f of fields) {
    if (f.type === 'rows') { writeRows(f, v[f.id]); continue; }
    if (f.type === 'image') continue;
    const el = $(`f-${f.id}`);
    const given = v[f.id];
    el.value = given != null ? given : defaults ? (f.def === 'today' ? today() : f.def || (f.type === 'select' ? f.options[0][0] : '')) : '';
  }
}

function keep() {
  try {
    const v = values();
    for (const f of fields) if (f.type === 'image') delete v[f.id];
    sessionStorage.setItem(KEY, JSON.stringify({ v, face: state.face }));
  } catch { /* a private window may refuse; the form still works */ }
}

function kept() {
  try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; }
}

// ---------- drawing ----------

const measureFor = {};
const measure = () => (measureFor[state.face] ||= measurer(FACES[state.face]));

function laidOut() {
  return layoutDoc(doc.blocks(values()).filter(Boolean), { page: A4, margin: 48, measure: measure() });
}

function moneyHints() {
  for (const f of fields) {
    if (f.type !== 'money') continue;
    const n = parseMoney($(`f-${f.id}`).value);
    $(`read-${f.id}`).textContent = n == null ? '' : `${hangulAmount(n)} 원`;
  }
  for (const f of fields) {
    if (f.type !== 'rate' || !boot.maxRate) continue;
    const n = Number($(`f-${f.id}`).value);
    const warn = $(`warn-${f.id}`);
    if (warn) warn.hidden = !(n > boot.maxRate);
  }
}

function paint() {
  const out = laidOut();
  state.pages = out.pages.length;
  state.page = Math.min(state.page, state.pages - 1);
  const { ctx, scale } = fitPreview($('preview'), A4);
  paintOps(ctx, out.pages[state.page], scale, { family: FACES[state.face], images: state.images });
  $('summary').textContent = t('docSummary').replace('{n}', state.pages);
  $('pager').hidden = state.pages < 2;
  $('page-label').textContent = `${state.page + 1} / ${state.pages}`;
  $('prev').disabled = state.page === 0;
  $('next').disabled = state.page >= state.pages - 1;
  moneyHints();
}

const update = debounced(paint);
function changed() { keep(); update(); }

function render(out) {
  return (i) => pageCanvas(A4, (ctx, scale) => paintOps(ctx, out.pages[i], scale, { family: FACES[state.face], images: state.images }));
}

const colour = () => Object.keys(state.images).length > 0;

// ---------- wiring ----------

function init() {
  for (const f of fields) {
    if (f.type !== 'rows') continue;
    $(`add-${f.id}`).addEventListener('click', () => {
      const row = addRow(f);
      if (!row) { toast(t('docRowsFull')); return; }
      row.querySelector('input').focus();
      changed();
    });
  }
  const saved = kept();
  const sample = new URLSearchParams(location.search).has('sample');
  if (sample) fill(doc.sample, true);
  else if (saved && saved.v) fill(saved.v, false);
  else fill({}, true);
  if (saved && saved.face && FACES[saved.face]) state.face = saved.face;
  $('face').value = state.face;

  $('tool').addEventListener('input', (e) => { if (e.target.type !== 'file') changed(); });
  $('face').addEventListener('change', () => { state.face = $('face').value; changed(); });
  for (const f of fields) {
    if (f.type !== 'image') continue;
    const input = $(`f-${f.id}`);
    const clear = $(`clear-${f.id}`);
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      try {
        state.images[f.id] = await pictureFile(file);
        clear.hidden = false;
      } catch {
        toast(t('docImageBad'));
        input.value = '';
      }
      update();
    });
    clear.addEventListener('click', () => { delete state.images[f.id]; input.value = ''; clear.hidden = true; update(); });
  }
  $('sample').addEventListener('click', () => { fill(doc.sample, true); state.page = 0; changed(); toast(t('docSampleDone')); });
  $('clear').addEventListener('click', () => {
    fill({}, true);
    for (const f of fields) if (f.type === 'image') { delete state.images[f.id]; $(`f-${f.id}`).value = ''; $(`clear-${f.id}`).hidden = true; }
    state.page = 0;
    changed();
    toast(t('docCleared'));
  });
  $('prev').addEventListener('click', () => { state.page = Math.max(0, state.page - 1); paint(); });
  $('next').addEventListener('click', () => { state.page = Math.min(state.pages - 1, state.page + 1); paint(); });
  $('print').addEventListener('click', () => busy($('print'), t('docWorking'), async (progress) => {
    const out = laidOut();
    await printPages(out.pages.length, A4, render(out), progress);
  }, t('docFailed')));
  $('pdf').addEventListener('click', () => busy($('pdf'), t('docWorking'), async (progress) => {
    const out = laidOut();
    await savePdf(out.pages.length, A4, render(out), `${doc.file}.pdf`, { colour: colour(), progress });
    toast(t('docPdfReady'));
  }, t('docFailed')));
  window.addEventListener('resize', update);
  paint();
  // the first paint can run before the system fonts are ready
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { for (const k of Object.keys(measureFor)) delete measureFor[k]; paint(); });
  $('tool').dataset.ready = 'true';
}

init();
