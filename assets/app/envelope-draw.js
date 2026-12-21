// Draws one envelope on a canvas. The same drawing is used for the preview, for printing and for the PDF.
import { layoutEnvelope, pageSize, returnSizeFor, KR, isKrStandard } from './envelope-layout.js?v=471538e8';
import { fitText } from './text.js?v=471538e8';
import { FONTS } from './render.js?v=471538e8';

/**
 * @param ctx    2D canvas context; the canvas must already have the size of pageSize() times scale
 * @param env    envelope in points
 * @param item   { rec: [{text, bold}], ret: [{text, bold}] }; rec.zipGap is true when its last line is a postal code
 *               that must stand clear of the lines above it (Korea)
 * @param style  { font, maxSize, align, recLeft, recMid, dx, dy }
 * @param opts   { scale, orient: 'landscape' | 'right' | 'left', guide: preview-only marks }
 * @returns true when the recipient's text had to be cut off
 */
export function drawEnvelope(ctx, env, item, style, opts) {
  const { scale, orient = 'landscape', guide = false } = opts;
  const page = pageSize(env, orient);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  // turned pages: 'right' puts the top of the envelope on the right-hand side of the page, 'left' on the left
  if (orient === 'right') { ctx.translate(page.w, 0); ctx.rotate(Math.PI / 2); }
  if (orient === 'left') { ctx.translate(0, page.h); ctx.rotate(-Math.PI / 2); }

  const family = FONTS[style.font] || FONTS.sans;
  const fontOf = (size, bold) => `${bold ? 700 : 400} ${size}px ${family}`;
  const measure = (text, size, bold) => { ctx.font = fontOf(size, bold); return ctx.measureText(text).width; };
  const lineHeight = 1.25;
  const { margin, ret, rec } = layoutEnvelope(env, style);

  if (guide) {
    ctx.setLineDash([3, 2]);
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = '#c9d1e0';
    if ((style.zone === 'kr' || style.zone === 'upu') && isKrStandard(env)) {
      // the zones of the postal diagram: the stamp's corner and, in Korea, the strip the sorting machines print on
      if (style.zone === 'kr') {
        ctx.fillStyle = '#eef1f6';
        ctx.fillRect(0, env.H - KR.strip, env.W, KR.strip);
      }
      ctx.beginPath();
      ctx.moveTo(env.W - KR.stampW, 0);
      ctx.lineTo(env.W - KR.stampW, KR.top);
      ctx.lineTo(env.W, KR.top);
      ctx.stroke();
    } else {
      // where the stamp goes, so the preview reads as an envelope
      const s = Math.min(env.H * 0.2, 64);
      ctx.strokeRect(env.W - margin - s * 0.85, margin, s * 0.85, s);
    }
    ctx.setLineDash([]);
  }

  ctx.fillStyle = '#000';
  ctx.textBaseline = 'alphabetic';
  let overflow = false;
  const block = (lines, box, maxSize, { center, middle, gapLast = 0 }) => {
    if (!lines || !lines.length) return;
    const fit = fitText({ lines, boxW: box.w, boxH: box.h - gapLast, maxSize, minSize: 5, lineHeight, measure });
    if (fit.overflow && middle) overflow = true;
    const step = fit.size * lineHeight;
    const blockH = fit.lines.length * step + gapLast;
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.textAlign = center ? 'center' : 'left';
    const x = center ? box.x + box.w / 2 : box.x;
    let y = box.y + (middle ? Math.max(0, (box.h - blockH) / 2) : 0) + fit.size * 0.92;
    fit.lines.forEach((l, i) => {
      if (gapLast && i === fit.lines.length - 1) y += gapLast;
      ctx.font = fontOf(fit.size, l.bold);
      ctx.fillText(l.text, x, y);
      y += step;
    });
    ctx.restore();
  };
  block(item.ret, ret, returnSizeFor(style.maxSize), { center: false, middle: false });
  block(item.rec, rec, style.maxSize, { center: rec.center, middle: true, gapLast: item.rec && item.rec.zipGap && item.rec.length > 1 ? KR.zipGap : 0 });
  ctx.restore();
  return overflow;
}
