// The calendar maker: choose a year and month, see the page, print it or save it as a PDF.
import { $, toast, busy, pageCanvas, printPages, savePdf, fitPreview, measurer, debounced } from './out.js?v=ea27baa3';
import { A4, FACES, PAPERS, paintOps } from './paper.js?v=ea27baa3';
import { countryHere, letterHere } from './region.js?v=ea27baa3';
import { holidayLines, marksOf, monthPage, parseEvents, yearPage } from './calendar-core.js?v=ea27baa3';

const boot = JSON.parse($('boot').textContent);
const t = (k) => boot.strings[k] || k;
const KEY = boot.key || 'yomokit-calendar-v1';
const state = { page: 0 };
const FACE = FACES[boot.face] || FACES.gothic;
const measure = measurer(FACE);
const pick = (id, fallback) => ($(id) ? $(id).value : fallback);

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
    holidays: $('holidays') ? $('holidays').checked : pick('hset', 'none') !== 'none', notes: $('notes').checked, events: $('events').value,
    paper: pick('paper', 'a4'), hset: pick('hset', ''), order: pick('order', 'md'),
  };
}

function pageOf(s) {
  const base = PAPERS[s.paper] || A4;
  return s.orient === 'landscape' ? { w: base.h, h: base.w } : { w: base.w, h: base.h };
}

/** The pages to draw: a list of functions that return ops. */
function plan(s) {
  const page = pageOf(s);
  // the English page offers several countries' holidays (boot.sets); the Korean page has one list (boot.holidays)
  const set = boot.sets ? boot.sets[s.hset] : null;
  const holidays = boot.sets ? (set && set.years[s.year]) || {} : s.holidays ? boot.holidays[s.year] || {} : {};
  const { list, bad } = parseEvents(s.events, boot.months ? { months: boot.months, order: s.order } : null);
  const marks = marksOf(s.year, holidays, list);
  const names = boot.weekdays;
  const weekend = boot.weekend || 'kr';
  const head = boot.months ? (y, mo) => ({ big: boot.months[mo - 1], small: String(y) }) : null;
  const month = (m) => () => monthPage(s.year, m, marks, page, { mondayFirst: s.mondayFirst, mono: s.mono, notes: s.notes, notesTitle: t('calNotesTitle'), names, weekend, head, wrap: !!boot.months, title: (y, mo) => t('calMonthTitle').replace('{y}', y).replace('{m}', mo) }, measure);
  const year = () => yearPage(s.year, marks, page, { mondayFirst: s.mondayFirst, mono: s.mono, names: boot.weekdaysTiny || names, weekend, monthName: (mo) => (boot.months ? boot.months[mo - 1] : t('calMonthName').replace('{m}', mo)), holidayList: boot.sets ? (set && set.lists[s.year]) || [] : holidayLines(holidays) }, measure);
  const pages = s.what === 'year' ? [year] : s.what === 'all' ? Array.from({ length: 12 }, (_, i) => month(i + 1)) : [month(s.month)];
  return { page, pages, bad, known: boot.sets ? !set || !!set.years[s.year] : !!boot.holidays[s.year] };
}

function keep(s) {
  if (new URLSearchParams(location.search).has('sample')) return; // the example is not the visitor's own
  try { localStorage.setItem(KEY, JSON.stringify({ orient: s.orient, start: s.mondayFirst ? 'mon' : 'sun', mono: s.mono, holidays: s.holidays, notes: s.notes, events: s.events, paper: s.paper, hset: s.hset, order: s.order })); } catch { /* still works without it */ }
}

function paint() {
  const s = settings();
  const p = plan(s);
  state.page = Math.min(state.page, p.pages.length - 1);
  const canvas = $('preview');
  const { ctx, scale } = fitPreview(canvas, p.page, p.page.w > p.page.h ? 900 : 640);
  paintOps(ctx, p.pages[state.page](), scale, { family: FACE });
  $('month-row').hidden = s.what !== 'month';
  $('notes-row').hidden = s.what === 'year' || s.orient === 'landscape';
  $('summary').textContent = (s.what === 'year' ? t('calSumYear') : s.what === 'all' ? t('calSumAll') : t('calSumMonth')).replace('{y}', s.year).replace('{m}', s.month).replace('{M}', boot.months ? boot.months[s.month - 1] : '');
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
  return (i) => pageCanvas(p.page, (ctx, scale) => paintOps(ctx, p.pages[i](), scale, { family: FACE }), mono ? 300 : 240);
}

function init() {
  const d = defaults();
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { saved = null; }
  $('year').value = String(d.year);
  $('month').value = String(d.month);
  $('what').value = d.what;
  if (boot.sets) {
    // start with the paper, holidays and week the visitor's country uses; what they chose before wins
    const country = countryHere();
    const letter = letterHere();
    $('paper').value = saved && PAPERS[saved.paper] ? saved.paper : letter ? 'letter' : 'a4';
    $('hset').value = saved && (saved.hset === 'none' || boot.sets[saved.hset]) ? saved.hset : country === 'us' ? 'us' : country === 'gb' ? 'gb-eng' : 'none';
    $('order').value = saved && saved.order ? saved.order : letter ? 'md' : 'dm';
    if (!saved) $('start').value = letter ? 'sun' : 'mon';
  }
  if (saved) {
    if (saved.orient) $('orient').value = saved.orient;
    if (saved.start) $('start').value = saved.start;
    $('mono').checked = !!saved.mono;
    if ($('holidays')) $('holidays').checked = saved.holidays !== false;
    $('notes').checked = !!saved.notes;
    $('events').value = saved.events || '';
  }
  const q = new URLSearchParams(location.search);
  if (q.has('sample')) {
    $('events').value = boot.sampleEvents; $('what').value = 'month'; $('orient').value = 'landscape';
    if (boot.sets) { $('paper').value = 'letter'; $('hset').value = 'us'; $('order').value = 'md'; $('start').value = 'sun'; $('year').value = String(boot.years[0]); $('month').value = '1'; }
  }
  $('tool').addEventListener('input', () => { update(); });
  $('tool').addEventListener('change', (e) => { if (['what', 'year', 'orient', 'paper'].includes(e.target.id)) state.page = 0; update(); });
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
