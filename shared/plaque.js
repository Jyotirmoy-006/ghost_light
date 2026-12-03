// Ghost Light — seal plaque frames ("wards"), pure geometry shared by the host canvas and
// the synthetic detection test, so the test measures exactly what the laptop draws.
// Rules: everything lies OUTSIDE the white quiet zone (the quiet zone and the marker are
// drawn afterwards, unmodified); colours are dark and low-contrast (no bright rings, no
// high-contrast square outlines near the marker).

import { sealLayout } from './seals.js';

export const PLAQUE_FRAME_H = 0.03; // frame width beyond the quiet zone, viewport-height units

// Draw order, outermost first. inset: distance OUTSIDE the quiet zone where the rect starts
// (fraction of PLAQUE_FRAME_H: 1 = full frame edge, 0 = quiet-zone edge).
export const PLAQUE_STYLE = Object.freeze([
  { name: 'brass-rim', out: 1.0, rgb: [54, 44, 30] },   // tarnished brass, thin outer rim
  { name: 'wood', out: 0.86, rgb: [33, 24, 17] },       // carved dark wood body
  { name: 'groove', out: 0.28, rgb: [22, 16, 11] },     // shadow groove next to the quiet zone
]);

// Faint wood-grain stripes inside the body (rgb within a few levels of the wood).
const GRAIN = Object.freeze([
  { t: 0.18, rgb: [37, 27, 19] }, { t: 0.47, rgb: [30, 22, 15] }, { t: 0.76, rgb: [36, 26, 18] },
]);

// Rects in screen-normalised coords {x, y, w, h, rgb}, per seal, in draw order.
export function plaqueRects(aspect, opts = {}) {
  const F = opts.frame ?? PLAQUE_FRAME_H;
  const style = opts.style ?? PLAQUE_STYLE;
  const grain = opts.grain ?? GRAIN;
  const out = [];
  for (const seal of sealLayout(aspect, opts.layout)) {
    // quiet-zone outer rect in height units
    const q = { x: seal.outer.x * aspect, y: seal.outer.y, w: seal.outer.w * aspect, h: seal.outer.h };
    const rects = [];
    for (const s of style) {
      const e = F * s.out;
      rects.push({ x: (q.x - e) / aspect, y: q.y - e, w: (q.w + 2 * e) / aspect, h: q.h + 2 * e, rgb: s.rgb, part: s.name });
    }
    // grain stripes: thin horizontal bands across the wood body only (above/below quiet zone)
    const eBody = F * (style.find((s) => s.name === 'wood')?.out ?? 0.86);
    const eGroove = F * (style.find((s) => s.name === 'groove')?.out ?? 0.28);
    const band = eBody - eGroove;
    for (const g of grain) {
      const th = band * 0.08;
      const yTop = q.y - eBody + band * g.t, yBot = q.y + q.h + eGroove + band * g.t;
      for (const y of [yTop, yBot]) rects.push({ x: (q.x - eBody) / aspect, y, w: (q.w + 2 * eBody) / aspect, h: th, rgb: g.rgb, part: 'grain' });
    }
    out.push({ id: seal.id, rects });
  }
  return out;
}
