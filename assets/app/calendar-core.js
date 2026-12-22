// A printable calendar: which days go where, and the drawing steps for a month page and a year page.
// Pure: no page, no canvas. `measure(text, size, bold)` gives a text width in points.

export const RED = '#d42a2a';
export const BLUE = '#1f5fd0';
const GRAY = '#8a8f98';
const LIGHT = '#c9cdd3';

const pad2 = (n) => String(n).padStart(2, '0');
export const keyOf = (month, day) => `${pad2(month)}-${pad2(day)}`;

/** Weeks of a month: rows of seven, each a day number or null. `mondayFirst` starts the week on Monday. */
export function monthGrid(year, month, mondayFirst = false) {
  const first = new Date(year, month - 1, 1).getDay();
  const days = new Date(year, month, 0).getDate();
  const lead = mondayFirst ? (first + 6) % 7 : first;
  const cells = [...new Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Day of the week (0 = Sunday) of a column. */
export const weekdayOf = (col, mondayFirst) => (mondayFirst ? (col + 1) % 7 : col);

/**
 * Lines someone typed, one date each: "3/14 결혼기념일", "2027-03-14 결혼기념일", "3.14 결혼기념일", "3월 14일 결혼기념일".
 * A line without a year repeats every year. Returns { list: [{ year, month, day, text }], bad: [line numbers] }.
 */
export function parseEvents(text, english = null) {
  const list = [];
  const bad = [];
  String(text || '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    if (english) {
      const e = englishDate(line, english);
      if (e) list.push(e); else bad.push(i + 1);
      return;
    }
    const m = /^(?:(\d{4})\s*[-./년]\s*)?(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?[\s:,]+(.+)$/.exec(line);
    const month = m && Number(m[2]);
    const day = m && Number(m[3]);
    if (!m || month < 1 || month > 12 || day < 1 || day > new Date(m[1] ? Number(m[1]) : 2024, month, 0).getDate()) { bad.push(i + 1); return; }
    list.push({ year: m[1] ? Number(m[1]) : null, month, day, text: m[4].trim() });
  });
  return { list, bad };
}

/**
 * One line with an English date: "Mar 14 Anniversary", "March 14, 2027 Trip", "14 March Anniversary", "2027-10-02 Trip",
 * "3/14 Anniversary". `months` are the twelve month names; `order` says how two numbers are read: 'md' (month/day) or 'dm'.
 */
export function englishDate(line, { months, order = 'md' }) {
  const monthOf = (word) => {
    const w = word.toLowerCase();
    return w.length < 3 ? 0 : months.findIndex((name) => name.toLowerCase().startsWith(w) || (w === 'sept' && name.toLowerCase().startsWith('sep'))) + 1;
  };
  let year = null;
  let month = 0;
  let day = 0;
  let text = '';
  let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})[\s:,]+(.+)$/.exec(line))) [year, month, day, text] = [Number(m[1]), Number(m[2]), Number(m[3]), m[4]];
  else if ((m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?[\s:,-]+(.+)$/.exec(line))) [year, month, day, text] = [m[3] ? Number(m[3]) : null, monthOf(m[1]), Number(m[2]), m[4]];
  else if ((m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?(?:,?\s+(\d{4}))?[\s:,-]+(.+)$/.exec(line))) [year, month, day, text] = [m[3] ? Number(m[3]) : null, monthOf(m[2]), Number(m[1]), m[4]];
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}))?[\s:,]+(.+)$/.exec(line))) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    [month, day] = order === 'dm' ? [b, a] : [a, b];
    year = m[3] ? Number(m[3]) : null;
    text = m[4];
  } else return null;
  if (month < 1 || month > 12 || day < 1 || day > new Date(year || 2024, month, 0).getDate()) return null;
  return { year, month, day, text: text.trim() };
}

/** What is written on each day of a year: { 'MM-DD': { holiday: [names], notes: [texts] } }. */
export function marksOf(year, holidays, events) {
  const marks = {};
  const at = (k) => (marks[k] ||= { holiday: [], notes: [] });
  for (const [k, name] of Object.entries(holidays || {})) at(k).holiday.push(name);
  for (const e of events || []) if (e.year == null || e.year === year) at(keyOf(e.month, e.day)).notes.push(e.text);
  return marks;
}

/** A text cut to fit a width, ending in … when cut. */
export function clip(text, maxW, size, bold, measure) {
  if (measure(text, size, bold) <= maxW) return text;
  let out = [...text];
  while (out.length > 1 && measure(out.join('') + '…', size, bold) > maxW) out.pop();
  return out.join('') + '…';
}

const WEEKEND = '#6b7280';
const dayColor = (weekday, holiday, mono, style = 'kr') => {
  if (mono) return null;
  if (holiday) return RED;
  if (style === 'plain') return weekday === 0 || weekday === 6 ? WEEKEND : null;
  return weekday === 0 ? RED : weekday === 6 ? BLUE : null;
};

/** A text broken between words into at most `maxLines` lines; what does not fit is cut with …. */
export function wrapWords(text, maxW, size, bold, measure, maxLines = 2) {
  const out = [];
  let cur = '';
  for (const word of String(text).split(' ')) {
    const next = cur ? `${cur} ${word}` : word;
    if (!cur || measure(next, size, bold) <= maxW) cur = next; else { out.push(cur); cur = word; }
  }
  if (cur) out.push(cur);
  const kept = out.length > maxLines ? [...out.slice(0, maxLines - 1), out.slice(maxLines - 1).join(' ')] : out;
  return kept.map((line) => clip(line, maxW, size, bold, measure));
}

/**
 * One month on one page. page: { w, h } in points. opts: { mondayFirst, mono, notes (ruled lines under the grid), names: weekday names from Sunday,
 * title: (year, month) => text, head: (year, month) => { big, small } for a heading in words ("January" "2027"),
 * wrap: break long names over two lines, weekend: 'kr' (Sunday red, Saturday blue) or 'plain' }.
 */
export function monthPage(year, month, marks, page, opts, measure) {
  const { mondayFirst = false, mono = false, names, title, weekend = 'kr' } = opts;
  const ops = [];
  const m = Math.min(page.w, page.h) * 0.055;
  const x0 = m;
  const w = page.w - m * 2;
  const portrait = page.h > page.w;
  const headH = portrait ? 74 : 62;
  const weeks = monthGrid(year, month, mondayFirst);
  const notesH = opts.notes ? (portrait ? (page.h - m * 2) * 0.3 : 0) : 0;
  const wkH = 22;
  const gridTop = m + headH + wkH;
  const gridH = page.h - m - notesH - gridTop;
  const rowH = gridH / weeks.length;
  const colW = w / 7;

  // heading: a large month number and the year beside it
  const head = opts.head ? opts.head(year, month) : null;
  const big = head ? (portrait ? 40 : 38) : portrait ? 56 : 50;
  const bigText = head ? head.big : String(month);
  ops.push({ k: 'text', x: x0, y: m + headH / 2 - 4, text: bigText, size: big, bold: true, align: 'left' });
  const numW = measure(bigText, big, true);
  ops.push({ k: 'text', x: x0 + numW + (head ? 12 : 10), y: m + headH / 2 + (head ? big * 0.06 : big * 0.12), text: head ? head.small : title(year, month), size: head ? 22 : 15, bold: true, align: 'left', color: GRAY });

  // weekday names
  for (let c = 0; c < 7; c++) {
    const wd = weekdayOf(c, mondayFirst);
    ops.push({ k: 'text', x: x0 + colW * (c + 0.5), y: m + headH + wkH / 2, text: names[wd], size: 11, bold: true, align: 'center', ...(dayColor(wd, false, mono, weekend) ? { color: dayColor(wd, false, mono, weekend) } : {}) });
  }
  ops.push({ k: 'line', x1: x0, y1: gridTop, x2: x0 + w, y2: gridTop, w: 1.2 });

  const numSize = Math.min(20, rowH * 0.24);
  const small = Math.max(7, Math.min(9.5, rowH * 0.115));
  weeks.forEach((week, r) => {
    const top = gridTop + rowH * r;
    week.forEach((day, c) => {
      if (!day) return;
      const wd = weekdayOf(c, mondayFirst);
      const mark = marks[keyOf(month, day)] || { holiday: [], notes: [] };
      const color = dayColor(wd, mark.holiday.length > 0, mono, weekend);
      const cx = x0 + colW * c;
      ops.push({ k: 'text', x: cx + 6, y: top + 5 + numSize / 2, text: String(day), size: numSize, bold: mark.holiday.length > 0 || (weekend === 'kr' && wd === 0), align: 'left', ...(color ? { color } : {}) });
      const items = [...mark.holiday.map((text) => ({ text, color: mono ? null : RED, bold: mono })), ...mark.notes.map((text) => ({ text }))];
      const lines = opts.wrap ? items.flatMap((it) => wrapWords(it.text, colW - 10, small, !!it.bold, measure, 2).map((text) => ({ ...it, text }))) : items;
      const room = Math.max(1, Math.floor((rowH - numSize - 12) / (small * 1.3)));
      lines.slice(0, room).forEach((line, i) => {
        const shown = i === room - 1 && lines.length > room ? `${clip(line.text, colW - 22, small, false, measure)} +${lines.length - room}` : clip(line.text, colW - 10, small, !!line.bold, measure);
        ops.push({ k: 'text', x: cx + 6, y: top + numSize + 10 + small * 1.3 * (i + 0.5), text: shown, size: small, bold: !!line.bold, align: 'left', ...(line.color ? { color: line.color } : {}) });
      });
    });
    ops.push({ k: 'line', x1: x0, y1: top + rowH, x2: x0 + w, y2: top + rowH, w: 0.6, color: r === weeks.length - 1 ? '#000' : LIGHT });
  });
  for (let c = 1; c < 7; c++) ops.push({ k: 'line', x1: x0 + colW * c, y1: gridTop, x2: x0 + colW * c, y2: gridTop + gridH, w: 0.6, color: LIGHT });

  if (notesH) {
    const top = gridTop + gridH + 16;
    ops.push({ k: 'text', x: x0, y: top + 6, text: opts.notesTitle || '', size: 11, bold: true, align: 'left', color: GRAY });
    const step = 24;
    for (let y = top + 16 + step; y <= page.h - m + 0.01; y += step) ops.push({ k: 'line', x1: x0, y1: y, x2: x0 + w, y2: y, w: 0.5, color: LIGHT });
  }
  return ops;
}

/** Twelve small months on one page, with the holidays listed underneath when there is room. */
export function yearPage(year, marksByMonth, page, opts, measure) {
  const { mondayFirst = false, mono = false, names, monthName, holidayList = [], weekend = 'kr' } = opts;
  const ops = [];
  const m = Math.min(page.w, page.h) * 0.06;
  const portrait = page.h > page.w;
  const cols = portrait ? 3 : 4;
  const rows = 12 / cols;
  const headH = 58;
  const w = page.w - m * 2;
  // the holidays under the months, as many lines as they need (a long list takes a little more room from the months)
  const listSize = 8.5;
  const listLineH = listSize * 1.5;
  const listLines = [];
  let listCur = '';
  for (const item of holidayList) {
    const next = listCur ? `${listCur}   ·   ${item}` : item;
    if (listCur && measure(next, listSize, false) > w) { listLines.push(listCur); listCur = item; } else listCur = next;
  }
  if (listCur) listLines.push(listCur);
  const listH = listLines.length ? Math.max(portrait ? 78 : 40, 14 + Math.min(listLines.length, 6) * listLineH) : 0;
  const top = m + headH;
  const h = page.h - m - listH - top;
  const gapX = 18;
  const gapY = 14;
  const boxW = (w - gapX * (cols - 1)) / cols;
  const boxH = (h - gapY * (rows - 1)) / rows;
  ops.push({ k: 'text', x: page.w / 2, y: m + headH / 2 - 6, text: String(year), size: 38, bold: true, align: 'center' });

  for (let i = 0; i < 12; i++) {
    const month = i + 1;
    const bx = m + (boxW + gapX) * (i % cols);
    const by = top + (boxH + gapY) * Math.floor(i / cols);
    const titleH = 20;
    ops.push({ k: 'text', x: bx + 2, y: by + titleH / 2, text: monthName(month), size: 12.5, bold: true, align: 'left' });
    ops.push({ k: 'line', x1: bx, y1: by + titleH, x2: bx + boxW, y2: by + titleH, w: 0.8 });
    const cw = boxW / 7;
    const rh = (boxH - titleH - 4) / 7; // a weekday row and up to six weeks
    const size = Math.min(10.5, rh * 0.62, cw * 0.52);
    for (let c = 0; c < 7; c++) {
      const wd = weekdayOf(c, mondayFirst);
      ops.push({ k: 'text', x: bx + cw * (c + 0.5), y: by + titleH + 4 + rh / 2, text: names[wd], size: size * 0.86, bold: false, align: 'center', color: dayColor(wd, false, mono, weekend) || GRAY });
    }
    monthGrid(year, month, mondayFirst).forEach((week, r) => week.forEach((day, c) => {
      if (!day) return;
      const wd = weekdayOf(c, mondayFirst);
      const mark = marksByMonth[keyOf(month, day)];
      const holiday = !!(mark && mark.holiday.length);
      const noted = !!(mark && mark.notes.length);
      const color = dayColor(wd, holiday, mono, weekend);
      const cx = bx + cw * (c + 0.5);
      const cy = by + titleH + 4 + rh * (r + 1.5);
      if (noted) ops.push({ k: 'rect', x: cx - cw * 0.42, y: cy - rh * 0.44, w: cw * 0.84, h: rh * 0.88, stroke: 0.6, color: color || '#000' });
      ops.push({ k: 'text', x: cx, y: cy, text: String(day), size, bold: holiday || (mono && wd === 0), align: 'center', ...(color ? { color } : {}) });
    }));
  }

  if (listH) {
    const maxLines = Math.floor((listH - 12) / listLineH);
    listLines.slice(0, maxLines).forEach((text, i) => ops.push({ k: 'text', x: m, y: page.h - m - listH + 14 + listLineH * (i + 0.5), text, size: listSize, bold: false, align: 'left', color: mono ? '#000' : RED }));
  }
  return ops;
}

/** "1/1 신정", "2/6~2/8 설날 연휴"-style list for the year page: neighbouring days with one name are joined. */
export function holidayLines(holidays) {
  const days = Object.keys(holidays || {}).sort();
  const out = [];
  const base = (name) => name.replace(/\s*(연휴|전날|다음 날|다음날)$/, '').replace(/^대체공휴일\s*\((.+)\)$/, '$1');
  const dayNo = (k) => Math.round((Date.UTC(2000, Number(k.slice(0, 2)) - 1, Number(k.slice(3))) - Date.UTC(2000, 0, 1)) / 86400000);
  for (const k of days) {
    const name = holidays[k];
    const last = out[out.length - 1];
    if (last && base(last.name) === base(name) && dayNo(k) - dayNo(last.to) === 1) { last.to = k; last.name = base(name); continue; }
    out.push({ from: k, to: k, name });
  }
  const md = (k) => `${Number(k.slice(0, 2))}/${Number(k.slice(3))}`;
  return out.map((o) => (o.from === o.to ? `${md(o.from)} ${o.name}` : `${md(o.from)}~${md(o.to)} ${o.name}`));
}
