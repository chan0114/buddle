// A test sheet with rulers: printed on plain paper and held against the label sheet, it shows by how many
// millimetres the print has to move. The numbers on the rulers are the values to type into the two
// "move" boxes, whatever is in them now.
import { labelRect } from './layout.js?v=bce65ec4';
import { wrapLine } from './text.js?v=bce65ec4';

const MM = 72 / 25.4;
const REACH = 5; // millimetres shown either side of the present setting

/**
 * Where the rulers go. Each one crosses an edge that is cut into the label sheet:
 * `across` rulers lie level and cross an upright edge (they give the move to the right),
 * `down` rulers stand upright and cross a level edge (they give the move down).
 * A is near the top left of the sheet and B near the bottom right; if the two disagree, the print is scaled or skewed.
 */
export function rulerSpots(sheet) {
  const cols = sheet.cols; const rows = sheet.rows;
  const cell = (c, r) => labelRect(sheet, r * cols + c);
  const first = cell(0, 0); const last = cell(cols - 1, rows - 1);
  const edgeX = (c) => (cols >= 2 ? cell(Math.max(c, 1), 0).x : c === 0 ? first.x : first.x + first.w);
  const edgeY = (r) => (rows >= 2 ? cell(0, Math.max(r, 1)).y : r === 0 ? first.y : first.y + first.h);
  return [
    { name: 'A', across: { x: edgeX(0), y: first.y + first.h / 2 }, down: { x: first.x + first.w / 4, y: edgeY(0) } },
    { name: 'B', across: { x: edgeX(cols - 1), y: last.y + last.h / 2 }, down: { x: last.x + last.w * 3 / 4, y: edgeY(rows - 1) } },
  ];
}

/** The numbers printed on a ruler: every half millimetre around the present setting. */
export function rulerValues(now) {
  const mid = Math.round(now || 0);
  const out = [];
  for (let v = mid - REACH; v <= mid + REACH + 1e-9; v += 0.5) out.push(Math.round(v * 2) / 2);
  return out;
}

/** Distance in points from the printed edge to the mark for `value`, when the sheet is printed moved by `now` mm. */
export const markOffset = (value, now) => (value - (now || 0)) * MM;

const boxesMeet = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * @param ctx    2D canvas context
 * @param sheet  sheet description in points
 * @param opts   { scale: pixels per point, nudgeX, nudgeY: the present setting in mm, family: font family,
 *                 text: { title, name, steps: [..], line100, across, down } }
 */
export function drawCalibration(ctx, sheet, opts) {
  const { scale, nudgeX = 0, nudgeY = 0, family = 'Arial, sans-serif', text } = opts;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(scale, 0, 0, scale, nudgeX * MM * scale, nudgeY * MM * scale); // printed where the labels will be
  ctx.strokeStyle = '#000';
  ctx.fillStyle = '#000';

  // every label, as it will be printed
  ctx.lineWidth = 0.4;
  for (let i = 0; i < sheet.cols * sheet.rows; i++) {
    const r = labelRect(sheet, i);
    ctx.beginPath();
    if (sheet.round) ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
    else ctx.rect(r.x, r.y, r.w, r.h);
    ctx.stroke();
  }

  const spots = rulerSpots(sheet);
  const half = (REACH + 1.2) * MM;
  const keepClear = [];
  for (const s of spots) {
    keepClear.push({ x: s.across.x - half - 30, y: s.across.y - 12, w: half * 2 + 60, h: 24 });
    keepClear.push({ x: s.down.x - 12, y: s.down.y - half - 12, w: 40, h: half * 2 + 24 });
  }

  // the instructions, in a box placed where it covers no ruler
  const font = (size, bold) => `${bold ? 700 : 400} ${size}px ${family}`;
  const measure = (t, size, bold) => { ctx.font = font(size, bold); return ctx.measureText(t).width; };
  const boxW = Math.min(118 * MM, sheet.pageW - 30 * MM);
  const inner = boxW - 16;
  const lines = [{ t: text.title, size: 11, bold: true }, { t: text.name, size: 8.5, bold: false }];
  for (const step of text.steps) for (const piece of wrapLine(step, false, 8.5, inner, measure)) lines.push({ t: piece, size: 8.5, bold: false });
  const textH = lines.reduce((h, l) => h + l.size * 1.4, 0);
  const boxH = textH + 16 + 20; // the 100 mm line goes underneath
  const bx = (sheet.pageW - boxW) / 2;
  let by = (sheet.pageH - boxH) / 2;
  for (let step = 0; step < 60; step++) {
    const y = (sheet.pageH - boxH) / 2 + (step % 2 ? -1 : 1) * Math.ceil(step / 2) * 6 * MM;
    if (y < 14 * MM || y + boxH > sheet.pageH - 14 * MM) continue;
    if (!keepClear.some((k) => boxesMeet(k, { x: bx, y, w: boxW, h: boxH }))) { by = y; break; }
  }
  ctx.fillStyle = '#fff';
  ctx.fillRect(bx, by, boxW, boxH);
  ctx.lineWidth = 0.6;
  ctx.strokeRect(bx, by, boxW, boxH);
  ctx.fillStyle = '#000';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let ty = by + 8;
  for (const l of lines) {
    ctx.font = font(l.size, l.bold);
    ctx.fillText(l.t, bx + 8, ty + l.size);
    ty += l.size * 1.4;
  }
  // a line of exactly 100 mm: measured with a ruler, it shows at once whether the page was scaled
  const lx = bx + 8; const ly = by + boxH - 12; const len = Math.min(100 * MM, inner);
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(lx, ly); ctx.lineTo(lx + len, ly);
  ctx.moveTo(lx, ly - 4); ctx.lineTo(lx, ly + 4);
  ctx.moveTo(lx + len, ly - 4); ctx.lineTo(lx + len, ly + 4);
  ctx.stroke();
  ctx.font = font(7, false);
  ctx.fillText(text.line100.replace('{mm}', String(Math.round(len / MM))), lx + 6, ly - 3);

  // the rulers
  const ruler = (at, upright, now, label) => {
    ctx.save();
    ctx.translate(at.x, at.y);
    // a white patch so the marks stay readable over outlines
    ctx.fillStyle = '#fff';
    if (upright) ctx.fillRect(-9, -half, 20, half * 2); else ctx.fillRect(-half, -9, half * 2, 20);
    ctx.fillStyle = '#000';
    ctx.lineWidth = 0.35;
    ctx.beginPath();
    if (upright) { ctx.moveTo(0, -half); ctx.lineTo(0, half); } else { ctx.moveTo(-half, 0); ctx.lineTo(half, 0); }
    ctx.stroke();
    for (const v of rulerValues(now)) {
      const d = markOffset(v, now);
      const whole = Number.isInteger(v);
      const size = whole ? 3.2 : 1.8;
      ctx.lineWidth = 0.35;
      ctx.beginPath();
      if (upright) { ctx.moveTo(-size, d); ctx.lineTo(size, d); } else { ctx.moveTo(d, -size); ctx.lineTo(d, size); }
      ctx.stroke();
      if (!whole) continue;
      const even = Math.abs(v) % 2 === 0;
      ctx.font = font(4.6, Math.abs(d) < 0.01);
      const word = String(v).replace('-', '\u2212');
      if (upright) {
        ctx.textAlign = even ? 'right' : 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(word, even ? -5.4 : 5.4, d);
      } else {
        ctx.textAlign = 'center';
        ctx.textBaseline = even ? 'alphabetic' : 'top';
        ctx.fillText(word, d, even ? -5.2 : 5.4);
      }
    }
    // the thick mark lies on the printed edge: it stands for the setting the sheet was printed with
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    if (upright) { ctx.moveTo(-4.6, 0); ctx.lineTo(4.6, 0); } else { ctx.moveTo(0, -4.6); ctx.lineTo(0, 4.6); }
    ctx.stroke();
    ctx.font = font(7, true);
    ctx.textBaseline = 'middle';
    if (upright) { ctx.textAlign = 'left'; ctx.fillText(label, 13, -9); } // clear of the edge the ruler crosses
    else { ctx.textAlign = 'left'; ctx.fillText(label, half + 3, 0); }
    ctx.restore();
  };
  for (const s of spots) {
    ruler(s.across, false, nudgeX, `${s.name} ${text.across}`);
    ruler(s.down, true, nudgeY, `${s.name} ${text.down}`);
  }
  ctx.restore();
}
