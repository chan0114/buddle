// The money-envelope helper: shows what to write on the front and the back, and prints it.
import { $, toast, busy, pageCanvas, printPages, savePdf, fitPreview, debounced } from './out.js?v=41c4e230';
import { A4, FACES, MM, paintOps } from './paper.js?v=41c4e230';
import { faceOutline, giftFaces, shifted } from './occasion-core.js?v=41c4e230';

const boot = JSON.parse($('boot').textContent);
const t = (k) => boot.strings[k] || k;
const KEY = 'yomokit-gift-v1';
const state = { occasion: boot.occasions[0], phrase: 0 };
const family = FACES.myeongjo;

const byId = (id) => boot.occasions.find((o) => o.id === id) || boot.occasions[0];

function settings() {
  const hangul = $('hangul').checked;
  const p = state.occasion.phrases[state.phrase] || state.occasion.phrases[0];
  const num = (id, least, most, fallback) => { const n = Number($(id).value); return Number.isFinite(n) && n >= least && n <= most ? n : fallback; };
  return {
    p, hangul, phrase: hangul ? p.hangul : p.hanja, name: $('name').value.trim(), org: $('org').value.trim(),
    mode: $('mode').value, w: num('env-w', 50, 200, 90) * MM, h: num('env-h', 100, 330, 190) * MM, nameAt: state.occasion.nameAt || 'back',
  };
}

/** Both faces side by side with a word under each; returns { page, ops }. */
function pair(s, { captions = true, pad = 16 * MM, gap = 12 * MM } = {}) {
  const faces = giftFaces({ w: s.w, h: s.h, phrase: s.phrase, name: s.name, org: s.org, nameAt: s.nameAt, family });
  const cap = captions ? 22 : 0;
  const page = { w: s.w * 2 + gap + pad * 2, h: s.h + pad * 2 + cap };
  const ops = [
    ...shifted([...faceOutline(s.w, s.h), ...faces.front], pad, pad),
    ...shifted([...faceOutline(s.w, s.h, { flap: true }), ...faces.back], pad + s.w + gap, pad),
  ];
  if (captions) {
    ops.push({ k: 'text', x: pad + s.w / 2, y: pad + s.h + 14, text: t('giftFront'), size: 11, bold: true, align: 'center', color: '#6b7280', family: FACES.gothic });
    ops.push({ k: 'text', x: pad + s.w + gap + s.w / 2, y: pad + s.h + 14, text: t('giftBack'), size: 11, bold: true, align: 'center', color: '#6b7280', family: FACES.gothic });
  }
  return { page, ops };
}

/** What goes to the printer: a list of { page, ops }. */
function sheets(s) {
  const faces = giftFaces({ w: s.w, h: s.h, phrase: s.phrase, name: s.name, org: s.org, nameAt: s.nameAt, family });
  if (s.mode === 'direct') {
    const page = { w: s.w, h: s.h };
    return [{ page, ops: faces.front }, ...(faces.back.length ? [{ page, ops: faces.back }] : [])];
  }
  const p = pair(s, { pad: 0, gap: 10 * MM });
  if (p.page.w <= A4.w - 16 * MM && p.page.h <= A4.h - 30 * MM) {
    const dx = (A4.w - p.page.w) / 2;
    const dy = (A4.h - p.page.h) / 2;
    return [{ page: A4, ops: [...shifted(p.ops, dx, dy), { k: 'text', x: A4.w / 2, y: dy - 16, text: t('giftGuideNote'), size: 10, bold: false, align: 'center', color: '#6b7280', family: FACES.gothic }] }];
  }
  // a large envelope: one face to a page
  const one = (ops, flap, label) => ({ page: A4, ops: [...shifted([...faceOutline(s.w, s.h, { flap }), ...ops], (A4.w - s.w) / 2, (A4.h - s.h) / 2), { k: 'text', x: A4.w / 2, y: (A4.h - s.h) / 2 - 14, text: label, size: 10, align: 'center', color: '#6b7280', family: FACES.gothic }] });
  return [one(faces.front, false, t('giftFront')), one(faces.back, true, t('giftBack'))];
}

function phraseButtons() {
  const holder = $('phrases');
  holder.textContent = '';
  state.occasion.phrases.forEach((p, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(i === state.phrase));
    const strong = document.createElement('strong');
    strong.textContent = p.hanja;
    const span = document.createElement('span');
    span.textContent = p.hangul;
    b.append(strong, span);
    b.addEventListener('click', () => { state.phrase = i; phraseButtons(); paint(); });
    holder.append(b);
  });
}

function paint() {
  const s = settings();
  const p = pair(s);
  const { ctx, scale } = fitPreview($('preview'), p.page, 560);
  paintOps(ctx, p.ops, scale, { family });
  $('phrase-note').textContent = s.p.note || '';
  $('reading').textContent = s.hangul ? s.p.hangul : `${s.p.hanja} (${s.p.hangul})`;
  $('where').textContent = (s.nameAt === 'front' ? t('giftWhereFront') : t('giftWhereBack'));
  $('summary').textContent = `${state.occasion.name} · ${s.hangul ? s.p.hangul : s.p.hanja}`;
  $('size-row').hidden = false;
  $('direct-tip').hidden = s.mode !== 'direct';
  try { localStorage.setItem(KEY, JSON.stringify({ hangul: s.hangul, mode: s.mode, w: $('env-w').value, h: $('env-h').value })); } catch { /* fine */ }
}

const update = debounced(paint);

function render(list) {
  return (i) => pageCanvas(list[i].page, (ctx, scale) => paintOps(ctx, list[i].ops, scale, { family }));
}

function setOccasion(id) {
  state.occasion = byId(id);
  state.phrase = 0;
  $('occasion').value = state.occasion.id;
  phraseButtons();
}

function init() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { saved = null; }
  if (saved) {
    $('hangul').checked = !!saved.hangul;
    if (saved.mode) $('mode').value = saved.mode;
    if (saved.w) $('env-w').value = saved.w;
    if (saved.h) $('env-h').value = saved.h;
  }
  const q = new URLSearchParams(location.search);
  setOccasion(q.get('for') || $('tool').dataset.occasion || boot.occasions[0].id);
  if (q.has('sample')) { $('name').value = boot.sample.name; $('org').value = boot.sample.org; }
  $('occasion').addEventListener('change', () => { setOccasion($('occasion').value); paint(); });
  $('tool').addEventListener('input', update);
  $('copy').addEventListener('click', async () => {
    const s = settings();
    try { await navigator.clipboard.writeText(s.phrase); toast(t('giftCopied').replace('{text}', s.phrase)); } catch { toast(t('giftCopyFailed')); }
  });
  const run = (button, save) => busy($(button), t('docWorking'), async (progress) => {
    const s = settings();
    const list = sheets(s);
    // every page of one job has one size
    if (save) { await savePdf(list.length, list[0].page, render(list), `${state.occasion.file || 'envelope'}.pdf`, { progress }); toast(t('docPdfReady')); }
    else await printPages(list.length, list[0].page, render(list), progress);
  }, t('docFailed'));
  $('print').addEventListener('click', () => run('print', false));
  $('pdf').addEventListener('click', () => run('pdf', true));
  window.addEventListener('resize', update);
  paint();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(paint);
  $('tool').dataset.ready = 'true';
}

init();
