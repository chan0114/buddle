// Draws one envelope on a canvas. The same drawing is used for the preview, for printing and for the PDF.
import { layoutEnvelope, pageSize, returnSizeFor, KR, postalAreas } from './envelope-layout.js?v=41c4e230';
import { fitText } from './text.js?v=41c4e230';
import { FONTS } from './render.js?v=41c4e230';

/**
 * @param ctx    2D canvas context; the canvas must already have the size of pageSize() times scale
 * @param env    envelope in points
 * @param item   { rec: [{text, bold}], ret: [{text, bold}] }; rec.zipGap is true when its last line is a postal code
 *               that must stand clear of the lines above it and flush right (Korea)
 * @param style  { font, maxSize, align, recLeft, recMid, dx, dy }
 * @param opts   { scale, orient: 'landscape' | 'right' | 'left', guide: preview-only marks, labels: words for those marks }
 * @returns true when the recipient's text had to be cut off
 */
export function drawEnvelope(ctx, env, item, style, opts) {
  const { scale, orient = 'landscape' } = opts;
  const page = pageSize(env, orient);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  // turned pages: 'right' puts the top of the envelope on the right-hand side of the page, 'left' on the left
  if (orient === 'right') { ctx.translate(page.w, 0); ctx.rotate(Math.PI / 2); }
  if (orient === 'left') { ctx.translate(0, page.h); ctx.rotate(-Math.PI / 2); }

  const overflow = paintFace(ctx, env, item, style, opts);
  ctx.restore();
  return overflow;
}

// The addresses and, in the preview, the areas the postal rules name. The canvas is already set up so that
// the top left corner of the envelope is at 0, 0 and one unit is one point.
function paintFace(ctx, env, item, style, opts) {
  const { guide = false } = opts;
  const family = FONTS[style.font] || FONTS.sans;
  const fontOf = (size, bold) => `${bold ? 700 : 400} ${size}px ${family}`;
  const measure = (text, size, bold) => { ctx.font = fontOf(size, bold); return ctx.measureText(text).width; };
  const lineHeight = 1.25;
  const { margin, ret, rec } = layoutEnvelope(env, style);

  if (guide) {
    // preview only: the areas the postal rules name, so the placement can be checked by eye
    const labels = opts.labels || {};
    const areas = postalAreas(env, style.zone);
    const tag = (text, r) => {
      if (!text) return;
      ctx.font = `400 7.5px ${FONTS.sans}`;
      ctx.fillStyle = '#93a0b5';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(text, r.x + 4, r.y + 3);
    };
    ctx.setLineDash([3, 2]);
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = '#c3cbdb';
    if (areas.strip) {
      ctx.fillStyle = '#eef1f6';
      ctx.fillRect(areas.strip.x, areas.strip.y, areas.strip.w, areas.strip.h);
      tag(labels.strip, areas.strip);
    }
    if (areas.stamp) {
      // one line under the top band, one beside the stamp's corner
      ctx.beginPath();
      ctx.moveTo(0, areas.stamp.h);
      ctx.lineTo(env.W, areas.stamp.h);
      ctx.moveTo(areas.stamp.x, 0);
      ctx.lineTo(areas.stamp.x, areas.stamp.h);
      ctx.stroke();
      tag(labels.stamp, areas.stamp);
      tag(labels.from, areas.from);
    } else {
      // where the stamp goes, so the preview reads as an envelope
      const s = Math.min(env.H * 0.2, 64);
      ctx.strokeRect(env.W - margin - s * 0.85, margin, s * 0.85, s);
    }
    for (const [key, r] of [['to', areas.to], ['read', areas.read]]) {
      if (!r) continue;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      tag(labels[key], r);
    }
    ctx.setLineDash([]);
  }

  ctx.fillStyle = '#000';
  ctx.textBaseline = 'alphabetic';
  let overflow = false;
  // valign: where the lines sit in the box. anchorRight: the lines form a block, at least minW wide, that ends at
  // the right end of the box. lastRight: the last line (a postal code) is set flush right.
  const block = (lines, box, maxSize, { center = false, valign = 'top', main = false, gapLast = 0, anchorRight = false, minW = 0, lastRight = false }) => {
    if (!lines || !lines.length) return;
    const fit = fitText({ lines, boxW: box.w, boxH: box.h - gapLast, maxSize, minSize: 5, lineHeight, measure });
    if (fit.overflow && main) overflow = true;
    const step = fit.size * lineHeight;
    const blockH = fit.lines.length * step + gapLast;
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    const widest = Math.max(...fit.lines.map((l) => measure(l.text, fit.size, l.bold)));
    const blockW = Math.min(box.w, Math.max(widest, minW));
    const x = center ? box.x + box.w / 2 : anchorRight ? box.x + box.w - blockW : box.x;
    const free = Math.max(0, box.h - blockH);
    let y = box.y + (valign === 'bottom' ? free : valign === 'middle' ? free / 2 : 0) + fit.size * 0.92;
    fit.lines.forEach((l, i) => {
      const last = i === fit.lines.length - 1;
      if (gapLast && last) y += gapLast;
      ctx.font = fontOf(fit.size, l.bold);
      if (lastRight && last && !center) {
        ctx.textAlign = 'right';
        ctx.fillText(l.text, box.x + box.w, y);
      } else {
        ctx.textAlign = center ? 'center' : 'left';
        ctx.fillText(l.text, x, y);
      }
      y += step;
    });
    ctx.restore();
  };
  // a logo sits in the sender's corner, as tall as the sender's lines, and the lines move to its right
  let from = ret;
  const logo = opts.logo && opts.logo.src && opts.logo.aspect > 0 ? opts.logo : null;
  if (logo) {
    const lines = item.ret ? item.ret.length : 0;
    const size = returnSizeFor(style.maxSize);
    let h = Math.min(ret.h, size * lineHeight * Math.min(Math.max(lines, 2.5), 4));
    let w = h * logo.aspect;
    const maxW = ret.w * (lines ? 0.4 : 1);
    if (w > maxW) { w = maxW; h = w / logo.aspect; }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(logo.src, ret.x, ret.y, w, h);
    const gap = Math.min(8, ret.w * 0.05);
    from = { x: ret.x + w + gap, y: ret.y, w: Math.max(0, ret.w - w - gap), h: ret.h };
  }
  if (from.w > 1) block(item.ret, from, returnSizeFor(style.maxSize), {});
  const zip = Boolean(item.rec && item.rec.zipGap && item.rec.length > 1);
  block(item.rec, rec, style.maxSize, {
    center: rec.center, valign: rec.low ? 'bottom' : 'middle', main: true,
    anchorRight: rec.anchor === 'right', minW: rec.minW || 0, gapLast: zip ? KR.zipGap : 0, lastRight: zip,
  });
  return overflow;
}

/**
 * Draws the sheet that is cut and folded into an envelope: the outline, the fold lines, the word "glue" on the tabs,
 * the steps under the shape, and the addresses on the part that becomes the front.
 * @param opts { scale, sheet: from foldSheet(), labels: { glue, steps: [lines] },
 *               turn: draw a sideways sheet on an upright page, which is how it goes through the printer }
 * @returns true when the recipient's text had to be cut off
 */
export function drawFoldSheet(ctx, env, item, style, opts) {
  const { scale, sheet, labels = {}, turn = false } = opts;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  if (turn) { ctx.translate(sheet.paper.w, 0); ctx.rotate(Math.PI / 2); }
  // fold lines first, so the cut line stays whole where they meet
  ctx.lineWidth = 0.5;
  ctx.strokeStyle = '#9aa3b2';
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of sheet.folds) { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = '#4b5563';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  sheet.cut.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#6b7280';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `400 8px ${FONTS.sans}`;
  if (labels.glue) {
    for (const tab of sheet.tabs) { // read from the side; hidden once the back is glued on
      ctx.save();
      ctx.translate(tab.x + tab.w / 2, tab.y + tab.h / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(labels.glue, 0, 0);
      ctx.restore();
    }
  }
  if (sheet.note && labels.steps) labels.steps.forEach((line, i) => ctx.fillText(line, sheet.note.x + sheet.note.w / 2, sheet.note.y + 9 + i * 12));
  ctx.translate(sheet.front.x, sheet.front.y);
  const overflow = paintFace(ctx, env, item, style, opts);
  ctx.restore();
  return overflow;
}
