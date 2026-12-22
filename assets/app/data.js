// Turns pasted text into rows, and rows into the lines printed on each label. No browser dependencies.

/** Splits delimited text into rows of cells, honouring double-quoted cells (which may contain line breaks). */
export function parseDelimited(text, delimiter) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let started = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && !started) {
      quoted = true;
      started = true;
    } else if (ch === delimiter) {
      row.push(cell); cell = ''; started = false;
    } else if (ch === '\n') {
      row.push(cell); rows.push(row); row = []; cell = ''; started = false;
    } else {
      cell += ch;
      started = true;
    }
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const tidy = (rows) => {
  const kept = rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
  const width = kept.reduce((n, r) => Math.max(n, r.length), 0);
  return kept.map((r) => (r.length < width ? r.concat(Array(width - r.length).fill('')) : r));
};

/**
 * Reads whatever a person pastes:
 *  - cells copied from a spreadsheet (tabs), or CSV with commas or semicolons  -> kind "table"
 *  - addresses typed as blocks separated by blank lines                          -> kind "blocks"
 *  - anything else, one label per line                                           -> kind "lines"
 */
export function parseTable(input) {
  const text = String(input || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  if (!text.trim()) return { kind: 'empty', rows: [] };
  if (text.includes('\t')) return { kind: 'table', rows: tidy(parseDelimited(text, '\t')) };

  const lines = text.split('\n').filter((l) => l.trim() !== '');
  for (const d of [',', ';', '|']) {
    if (lines.length < 2 || !lines.every((l) => l.includes(d))) continue;
    const rows = parseDelimited(text, d).filter((r) => r.some((c) => c.trim() !== ''));
    const width = rows[0].length;
    if (width > 1 && rows.every((r) => r.length === width)) return { kind: 'table', rows: tidy(rows) };
  }

  const blocks = text.split(/\n[ \t]*\n+/).map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean).join('\n')).filter(Boolean);
  if (blocks.length > 1 && blocks.some((b) => b.includes('\n'))) return { kind: 'blocks', rows: blocks.map((b) => [b]) };
  return { kind: 'lines', rows: lines.map((l) => [l.trim()]) };
}

const ROLES = [
  ['first', /^(first|given)[ _]?name$|^first$/i],
  ['last', /^(last|family|sur)[ _]?name$|^last$|^surname$|^성$/i],
  ['zip', /zip|postal|post ?code|우편|郵便/i],
  ['addr2', /address[ _]?(line)?[ _]?2|^apt|suite|^unit$|상세 ?주소/i],
  ['addr1', /address|street|^addr|주소|住所|direcci[oó]n/i],
  ['city', /^city$|^town$|ciudad|^시$|^도시$/i],
  ['state', /^state$|^province$|^region$|^st$|^시도$|^도$/i],
  ['country', /country|국가|pa[ií]s/i],
  ['company', /company|organi[sz]ation|business|회사|상호|업체|empresa|会社/i],
  // what a name badge carries under the name
  ['org', /소속|부서|학교|학과|department|^dept\.?$|^team$|affiliation|school/i],
  ['job', /직책|직위|직함|job[ _]?title|position/i],
  // the kind of visitor, printed at the bottom of a badge and never among the lines of a label
  ['kind', /^(구분|역할|분류|참가 ?구분|참가 ?유형|type|role|category|group|ticket( type)?|badge( type)?)$/i],
  ['name', /name|recipient|이름|성명|수취인|받는|고객|nombre|氏名|名前|宛名/i],
];

export function roleOf(header) {
  const h = String(header || '').trim();
  for (const [role, re] of ROLES) if (re.test(h)) return role;
  return null;
}

/** True when the first row looks like column titles rather than data. */
export function guessHeader(rows) {
  if (rows.length < 2 || rows[0].length < 2) return false;
  const first = rows[0];
  if (first.some((c) => c === '' || c.length > 40 || /\d/.test(c))) return false;
  if (first.some((c) => roleOf(c))) return true;
  return rows.slice(1, 6).some((r) => r.some((c) => /\d/.test(c)));
}

/** Column names: the header row when there is one, otherwise "Column 1", "Column 2", ... */
export function columnNames(rows, hasHeader, columnWord = 'Column') {
  if (!rows.length) return [];
  const seen = new Map();
  return rows[0].map((cell, i) => {
    let name = hasHeader && cell ? cell : `${columnWord} ${i + 1}`;
    name = name.replace(/[{}]/g, '').trim() || `${columnWord} ${i + 1}`;
    const n = seen.get(name.toLowerCase()) || 0;
    seen.set(name.toLowerCase(), n + 1);
    return n ? `${name} ${n + 1}` : name;
  });
}

/**
 * A sensible starting layout: one column per line in the order of the sheet, except that
 * first + last name share a line, and city, state and ZIP share a line.
 */
export function autoTemplate(headers) {
  const roles = headers.map(roleOf);
  const hasRoles = roles.some(Boolean);
  const used = new Set();
  const field = (i) => `{${headers[i]}}`;
  const find = (role) => roles.indexOf(role);
  const lines = [];
  headers.forEach((_, i) => {
    if (used.has(i)) return;
    const role = roles[i];
    if (role === 'first' || role === 'last') {
      const f = find('first'); const l = find('last');
      const pair = [f, l].filter((x) => x >= 0);
      pair.forEach((x) => used.add(x));
      lines.push(pair.map(field).join(' '));
    } else if (role === 'city' || role === 'state' || role === 'zip') {
      const c = find('city'); const s = find('state'); const z = find('zip');
      if (c < 0 && s < 0) { used.add(i); lines.push(field(i)); return; }
      [c, s, z].filter((x) => x >= 0).forEach((x) => used.add(x));
      let line = c >= 0 ? field(c) : '';
      if (s >= 0) line += (line ? ', ' : '') + field(s);
      if (z >= 0) line += (line ? ' ' : '') + field(z);
      lines.push(line);
    } else if ((role && role !== 'kind') || !hasRoles) {
      used.add(i);
      lines.push(field(i));
    }
  });
  return lines.slice(0, 8).join('\n');
}

/** Which line of the layout holds the person's name, the line a badge prints large: 0 when no column looks like a name. */
export function nameLine(template, headers) {
  const names = headers.filter((h) => ['name', 'first', 'last'].includes(roleOf(h))).map((h) => h.toLowerCase());
  const at = String(template).split('\n').findIndex((l) => [...l.matchAll(/\{([^{}]+)\}/g)].some((m) => names.includes(m[1].trim().toLowerCase())));
  return Math.max(at, 0);
}

/** The layout for a badge where the affiliation is printed above the name, as is usual on Korean badges. */
export function orgFirstTemplate(headers) {
  const lines = autoTemplate(headers).split('\n');
  const name = nameLine(lines.join('\n'), headers);
  const orgs = headers.filter((h) => ['org', 'company'].includes(roleOf(h))).map((h) => `{${h}}`);
  const org = lines.findIndex((l, i) => i > name && orgs.some((o) => l.includes(o)));
  if (org < 0 || !headers.some((h) => ['name', 'first', 'last'].includes(roleOf(h)))) return lines.join('\n');
  const [moved] = lines.splice(org, 1);
  lines.splice(name, 0, moved);
  return lines.join('\n');
}

/** Replaces {Column} with that row's value and returns the non-empty lines. */
export function fillTemplate(template, headers, row) {
  const index = new Map(headers.map((h, i) => [h.toLowerCase(), i]));
  const out = [];
  for (const rawLine of String(template).split('\n')) {
    let hadField = false;
    let hadValue = false;
    let line = rawLine.replace(/\{([^{}]+)\}/g, (whole, name) => {
      const i = index.get(name.trim().toLowerCase());
      if (i === undefined) return whole;
      hadField = true;
      const v = (row[i] || '').trim();
      if (v) hadValue = true;
      return v;
    });
    if (hadField && !hadValue) continue;
    line = line.replace(/[ \t]+/g, ' ').replace(/^[\s,;·-]+|[\s,;·-]+$/g, '').replace(/ ,/g, ',').replace(/,(\s*,)+/g, ',');
    for (const piece of line.split('\n')) if (piece.trim()) out.push(piece.trim());
  }
  return out;
}

/**
 * Spreadsheets drop the leading zero of ZIP codes such as 02134. In columns that hold ZIP codes,
 * restores it. Returns how many cells were changed.
 */
export function restoreZipZeros(headers, rows) {
  let fixed = 0;
  headers.forEach((h, i) => {
    if (roleOf(h) !== 'zip') return;
    const values = rows.map((r) => r[i] || '').filter(Boolean);
    const numeric = values.filter((v) => /^\d{3,5}(-\d{4})?$/.test(v));
    if (!values.length || numeric.length < values.length * 0.8) return;
    if (!values.some((v) => /^\d{5}(-\d{4})?$/.test(v))) return;
    for (const r of rows) {
      const m = /^(\d{3,4})(-\d{4})?$/.exec(r[i] || '');
      if (m) { r[i] = m[1].padStart(5, '0') + (m[2] || ''); fixed++; }
    }
  });
  return fixed;
}

/** Rows for numbered labels: prefix + zero-padded number + suffix. */
export function sequenceRows({ from = 1, to = 30, prefix = '', suffix = '', digits = 0 }) {
  const a = Math.floor(Number(from)) || 0;
  const b = Math.floor(Number(to)) || 0;
  const count = Math.min(Math.abs(b - a) + 1, 5000);
  const step = b >= a ? 1 : -1;
  const rows = [];
  for (let k = 0; k < count; k++) rows.push([prefix + String(a + k * step).padStart(digits || 0, '0') + suffix]);
  return rows;
}

/** The column that says how many labels its row gets ("수량", "Qty"): its index in `headers`, or -1. */
export function qtyColumn(headers) {
  return headers.findIndex((h) => /^(수량|매수|개수|부수|장수|인쇄 ?수량|라벨 ?수|qty|quantity|copies|count|pcs|pieces)\.?$/i.test(String(h ?? '').trim()));
}

/** How many labels a quantity cell asks for. An empty or unreadable cell counts as one; "3장" is three. */
export function qtyOf(value, max = 999) {
  const s = String(value ?? '').replace(/[,\s]/g, '');
  const n = parseInt(s, 10);
  if (s === '' || !Number.isFinite(n)) return 1;
  return Math.min(Math.max(n, 0), max);
}

/** The column most likely to hold the value for a barcode or QR code: its index in `headers`. */
export function codeColumn(headers, type) {
  const find = (re) => headers.findIndex((h) => re.test(String(h)));
  const link = find(/url|link|링크|주소창|홈페이지|웹|qr/i);
  const number = find(/barcode|바코드|ean|upc|gtin|isbn|sku|품번|상품\s*코드|상품\s*번호|관리\s*번호|자산\s*번호|코드|code|번호|no\.?$|id$/i);
  const first = type === 'qr' ? [link, number] : [number, link];
  for (const i of first) if (i >= 0) return i;
  return type === 'qr' ? Math.max(headers.length - 1, 0) : 0;
}
