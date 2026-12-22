// The 지방 maker: choose whom the rite is for, see the wording, print slips to cut out.
import { $, toast, busy, pageCanvas, printPages, savePdf, fitPreview, debounced } from './out.js?v=41c4e230';
import { A4, FACES, MM, paintOps } from './paper.js?v=41c4e230';
import { JIBANG, clanKey, fillPattern, jibangOps, shifted, tileSlips } from './occasion-core.js?v=41c4e230';

const boot = JSON.parse($('boot').textContent);
const t = (k) => boot.strings[k] || k;
const family = FACES.myeongjo;
const state = { kept: [], live: true };
const MAX = 9;

const relOf = (id) => boot.relations.find((r) => r.id === id) || boot.relations[0];

/** The wording of the slip the form describes: { columns, reading, label, missing }. */
function current() {
  const rel = relOf($('rel').value);
  const mode = $('script').value;
  const hangul = mode !== 'hanja';
  const plain = mode === 'plain';
  const key = clanKey($('clan').value);
  const typed = $('clan-hanja').value.trim().replace(/氏$/, '');
  const known = boot.clans[key];
  const needsClan = rel.cols.some((c) => c.hanja.includes('{clan}'));
  const needsName = rel.cols.some((c) => c.hanja.includes('{name}'));
  const given = $('given').value.trim();
  let missing = '';
  if (needsClan && !key) missing = 'clan';
  else if (needsClan && !hangul && !known && !typed) missing = 'hanja';
  else if (needsName && !given) missing = 'name';
  const text = (c, asHangul, asPlain) => {
    if (asPlain && c.plain) return fillPattern(c.plain, { clan: key || '○○○' });
    const own = (c.sex === 'f' ? $('title-f') : $('title-m')).value.trim();
    const title = own || (asHangul ? boot.titles[c.sex].hangul : boot.titles[c.sex].hanja);
    const clan = asHangul ? key || '○○○' : typed || known || key || '○○○';
    return fillPattern(asHangul ? c.hangul : c.hanja, { title, clan, name: given || '○○' });
  };
  return {
    columns: rel.cols.map((c) => text(c, hangul, plain)),
    reading: rel.cols.map((c) => text(c, true, plain)).join(' · '),
    noPlain: plain && rel.cols.some((c) => !c.plain),
    label: rel.name, missing, needsClan, needsName, unknown: needsClan && !!key && !known, hangul,
  };
}

const slipOf = (columns) => jibangOps({ columns, family });

function slips() {
  const cur = current();
  return [...state.kept.map((k) => k.columns), ...(state.live || !state.kept.length ? [cur.columns] : [])];
}

function listKept() {
  const ul = $('slips');
  ul.textContent = '';
  state.kept.forEach((k, i) => {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = `${k.label} · ${k.reading}`;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn link';
    b.textContent = t('jbRemove');
    b.addEventListener('click', () => { state.kept.splice(i, 1); if (!state.kept.length) state.live = true; listKept(); paint(); });
    li.append(span, b);
    ul.append(li);
  });
  $('slips-box').hidden = state.kept.length === 0;
}

function paint() {
  const cur = current();
  const all = slips();
  const gap = 6 * MM;
  const pad = 8 * MM;
  const page = { w: all.length * JIBANG.w + (all.length - 1) * gap + pad * 2, h: JIBANG.h + pad * 2 };
  const ops = all.flatMap((columns, i) => shifted(slipOf(columns), pad + i * (JIBANG.w + gap), pad));
  const { ctx, scale } = fitPreview($('preview'), page, Math.min(640, 150 + all.length * 150));
  paintOps(ctx, ops, scale, { family });
  $('clan-block').hidden = !cur.needsClan;
  $('name-block').hidden = !cur.needsName;
  $('clan-hanja-row').hidden = !(cur.needsClan && !cur.hangul && cur.unknown);
  $('reading').textContent = cur.reading;
  $('no-plain').hidden = !cur.noPlain;
  const note = $('missing');
  note.hidden = !cur.missing;
  note.textContent = cur.missing ? t(cur.missing === 'clan' ? 'jbNeedClan' : cur.missing === 'hanja' ? 'jbNeedHanja' : 'jbNeedName') : '';
  $('summary').textContent = t('jbSummary').replace('{n}', all.length);
  $('add').disabled = state.kept.length >= MAX - 1;
}

const update = debounced(() => { state.live = true; paint(); });

function sheetPages() {
  return tileSlips(slips().map(slipOf), A4, { w: JIBANG.w, h: JIBANG.h, across: 3 });
}

function init() {
  const q = new URLSearchParams(location.search);
  if (q.get('for') && boot.relations.some((r) => r.id === q.get('for'))) $('rel').value = q.get('for');
  if (q.has('sample')) { $('rel').value = boot.sample.rel; $('clan').value = boot.sample.clan; }
  $('tool').addEventListener('input', update);
  $('add').addEventListener('click', () => {
    const cur = current();
    if (cur.missing) { toast(t(cur.missing === 'clan' ? 'jbNeedClan' : cur.missing === 'hanja' ? 'jbNeedHanja' : 'jbNeedName')); return; }
    state.kept.push({ columns: cur.columns, reading: cur.reading, label: cur.label });
    state.live = false;
    listKept();
    paint();
    toast(t('jbAdded'));
  });
  $('copy').addEventListener('click', async () => {
    const text = current().columns.join(' ');
    try { await navigator.clipboard.writeText(text); toast(t('giftCopied').replace('{text}', text)); } catch { toast(t('giftCopyFailed')); }
  });
  const run = (button, save) => busy($(button), t('docWorking'), async (progress) => {
    const pages = sheetPages();
    const render = (i) => pageCanvas(A4, (ctx, scale) => paintOps(ctx, pages[i], scale, { family }));
    if (save) { await savePdf(pages.length, A4, render, 'jibang.pdf', { progress }); toast(t('docPdfReady')); }
    else await printPages(pages.length, A4, render, progress);
  }, t('docFailed'));
  $('print').addEventListener('click', () => run('print', false));
  $('pdf').addEventListener('click', () => run('pdf', true));
  window.addEventListener('resize', paint);
  listKept();
  paint();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(paint);
  $('tool').dataset.ready = 'true';
}

init();
