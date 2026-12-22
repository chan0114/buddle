// The calendar maker: choose a year and month, see the page, print it or save it as a PDF.
import { $, toast, busy, pageCanvas, printPages, savePdf, fitPreview, measurer, debounced } from './out.js?v=bce65ec4';
import { A4, FACES, paintOps } from './paper.js?v=bce65ec4';
import { holidayLines, marksOf, monthPage, parseEvents, yearPage } from './calendar-core.js?v=bce65ec4';

const boot = JSON.parse($('boot').textContent);
const t = (k) => boot.strings[k] || k;
const KEY = 'yomokit-calendar-v1';
const state = { page: 0 };
const measure = measurer(FACES.gothic);

function defaults() {
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth() + 1;
  if (now.getDate() >= 20) { month += 1; if (month > 12) { month = 1; year += 1; } }
  if (boot.year) return { year: boot.year, month: year === boot.year ? month : 1, what: 'all' };
  if (!boot.years.includes(year)) year = boot.years[0];
  return { year, month, what: 'month' };
}

function settings() {
  return {
    year: Number($('year').value), month: Number($('month').value), what: $('what').value,
    orient: $('orient').value, mondayFirst: $('start').value === 'mon', mono: $('mono').checked,
    holidays: $('holidays').checked, notes: $('notes').checked, events: $('events').value,
  };
}

function pageOf(s) {
  const landscape = s.orient === 'landscape';
  return landscape ? { w: A4.h, h: A4.w } : { w: A4.w, h: A4.h };
}

/** The pages to draw: a list of functions that return ops. */
function plan(s) {
  const page = pageOf(s);
  const holidays = s.holidays ? boot.holidays[s.year] || {} : {};
  const { list, bad } = parseEvents(s.events);
  const marks = marksOf(s.year, holidays, list);
  const names = boot.weekdays;
  const month = (m) => () => monthPage(s.year, m, marks, page, { mondayFirst: s.mondayFirst, mono: s.mono, notes: s.notes, notesTitle: t('calNotesTitle'), names, title: (y, mo) => t('calMonthTitle').replace('{y}', y).replace('{m}', mo) }, measure);
  const year = () => yearPage(s.year, marks, page, { mondayFirst: s.mondayFirst, mono: s.mono, names, monthName: (mo) => t('calMonthName').replace('{m}', mo), holidayList: holidayLines(holidays) }, measure);
  const pages = s.what === 'year' ? [year] : s.what === 'all' ? Array.from({ length: 12 }, (_, i) => month(i + 1)) : [month(s.month)];
  return { page, pages, bad, known: !!boot.holidays[s.year] };
}

function keep(s) {
  if (new URLSearchParams(location.search).has('sample')) return; // the example is not the visitor's own
  try { localStorage.setItem(KEY, JSON.stringify({ orient: s.orient, start: s.mondayFirst ? 'mon' : 'sun', mono: s.mono, holidays: s.holidays, notes: s.notes, events: s.events })); } catch { /* still works without it */ }
}

function paint() {
  const s = settings();
  const p = plan(s);
  state.page = Math.min(state.page, p.pages.length - 1);
  const canvas = $('preview');
  const { ctx, scale } = fitPreview(canvas, p.page, p.page.w > p.page.h ? 900 : 640);
  paintOps(ctx, p.pages[state.page](), scale, { family: FACES.gothic });
  $('month-row').hidden = s.what !== 'month';
  $('notes-row').hidden = s.what === 'year' || s.orient === 'landscape';
  $('summary').textContent = (s.what === 'year' ? t('calSumYear') : s.what === 'all' ? t('calSumAll') : t('calSumMonth')).replace('{y}', s.year).replace('{m}', s.month);
  $('pager').hidden = p.pages.length < 2;
  $('page-label').textContent = `${state.page + 1} / ${p.pages.length}`;
  $('prev').disabled = state.page === 0;
  $('next').disabled = state.page >= p.pages.length - 1;
  $('no-holidays').hidden = p.known || !s.holidays;
  const bad = $('events-bad');
  bad.hidden = p.bad.length === 0;
  bad.textContent = t('calEventsBad').replace('{n}', p.bad.join(', '));
  keep(s);
}

const update = debounced(paint);

function render(p, mono) {
  return (i) => pageCanvas(p.page, (ctx, scale) => paintOps(ctx, p.pages[i](), scale, { family: FACES.gothic }), mono ? 300 : 240);
}

function init() {
  const d = defaults();
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { saved = null; }
  $('year').value = String(d.year);
  $('month').value = String(d.month);
  $('what').value = d.what;
  if (saved) {
    if (saved.orient) $('orient').value = saved.orient;
    if (saved.start) $('start').value = saved.start;
    $('mono').checked = !!saved.mono;
    $('holidays').checked = saved.holidays !== false;
    $('notes').checked = !!saved.notes;
    $('events').value = saved.events || '';
  }
  const q = new URLSearchParams(location.search);
  if (q.has('sample')) { $('events').value = boot.sampleEvents; $('what').value = 'month'; $('orient').value = 'landscape'; }
  $('tool').addEventListener('input', () => { update(); });
  $('tool').addEventListener('change', (e) => { if (['what', 'year', 'orient'].includes(e.target.id)) state.page = 0; update(); });
  $('prev').addEventListener('click', () => { state.page = Math.max(0, state.page - 1); paint(); });
  $('next').addEventListener('click', () => { state.page += 1; paint(); });
  $('print').addEventListener('click', () => busy($('print'), t('docWorking'), async (progress) => {
    const s = settings();
    const p = plan(s);
    await printPages(p.pages.length, p.page, render(p, s.mono), progress);
  }, t('docFailed')));
  $('pdf').addEventListener('click', () => busy($('pdf'), t('docWorking'), async (progress) => {
    const s = settings();
    const p = plan(s);
    const name = s.what === 'month' ? `${s.year}-${String(s.month).padStart(2, '0')}` : String(s.year);
    await savePdf(p.pages.length, p.page, render(p, s.mono), `calendar-${name}.pdf`, { colour: !s.mono, progress });
    toast(t('docPdfReady'));
  }, t('docFailed')));
  window.addEventListener('resize', update);
  paint();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(paint);
  $('tool').dataset.ready = 'true';
}

init();
