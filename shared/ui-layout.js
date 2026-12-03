// Ghost Light — UI rectangles that keep HUD, menus, screen cards and ghosts clear of the
// seals (pure). Units: viewport-height units ("h"): y in [0,1], x in [0, aspect].
// The host applies these rects as inline px styles, so the tests check what is shown.

import { sealLayout, sealExtentH } from './seals.js';
import { PLAQUE_FRAME_H } from './plaque.js';

export const KEEP_OUT_GAP_H = 0.01;   // breathing room beyond the plaque frame
export const GHOST_EXTENT_H = 0.12;   // bounding radius of the ghost incl. dissolve growth

// Seal keep-out zones: quiet zone + plaque frame + gap, per seal, in h units.
export function keepOutRects(aspect) {
  const e = PLAQUE_FRAME_H + KEEP_OUT_GAP_H;
  return sealLayout(aspect).map((s) => ({
    id: s.id,
    x: s.outer.x * aspect - e, y: s.outer.y - e, w: s.outer.w * aspect + 2 * e, h: s.outer.h + 2 * e,
  }));
}

// Quiet zones only (the hard requirement), h units.
export function quietZoneRects(aspect) {
  return sealLayout(aspect).map((s) => ({ id: s.id, x: s.outer.x * aspect, y: s.outer.y, w: s.outer.w * aspect, h: s.outer.h }));
}

// The centre column between the left and right seal columns (full height).
export function centreColumn(aspect) {
  const x0 = sealExtentH() + PLAQUE_FRAME_H + 2 * KEEP_OUT_GAP_H;
  return { x0, x1: aspect - x0 };
}

function inColumn(aspect, y, h, maxW = Infinity) {
  const { x0, x1 } = centreColumn(aspect);
  const w = Math.min(x1 - x0, maxW);
  return { x: (x0 + x1) / 2 - w / 2, y, w, h };
}

// Every screen-space UI rect (h units). `card` hosts title, notice, pairing, game over.
export function uiRects(aspect) {
  return {
    topBar: inColumn(aspect, 0.015, 0.07, 1.1),     // oil bar + souls count (top-centre)
    aimLost: inColumn(aspect, 0.835, 0.07, 0.6),    // AIM LOST plate (bottom-centre)
    a11yBar: inColumn(aspect, 0.925, 0.06, 0.9),    // Mute / Reduce effects / Menu, every screen
    card: inColumn(aspect, 0.09, 0.8, 1.05),        // title / notice / pairing / game over
    ledger: inColumn(aspect, 0, 0.9, 0.62),         // slide-down menu from the top edge
    calibPanel: inColumn(aspect, 0.015, 0.3, 1.1),  // calibration controls (hidden during a block)
    debug: inColumn(aspect, 0.5, 0.3, 0.55),        // debug overlay (read-only)
    toast: inColumn(aspect, 0.1, 0.06, 0.5),        // "Lantern bound" etc.
    hint: inColumn(aspect, 0.755, 0.065, 0.9),      // first-run hints (play only, Step 5)
  };
}

export function rectsIntersect(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function intersectsSeal(rect, aspect, zones = keepOutRects(aspect)) {
  return zones.some((z) => rectsIntersect(rect, z));
}

// Circle (centre cx,cy, radius r, all h units) fully on screen and clear of every keep-out.
export function circleClear(cx, cy, r, aspect, zones = keepOutRects(aspect)) {
  if (![cx, cy, r, aspect].every(Number.isFinite)) return false;
  if (cx - r < 0 || cx + r > aspect || cy - r < 0 || cy + r > 1) return false;
  for (const z of zones) {
    const nx = Math.max(z.x, Math.min(cx, z.x + z.w));
    const ny = Math.max(z.y, Math.min(cy, z.y + z.h));
    if ((cx - nx) ** 2 + (cy - ny) ** 2 < r * r) return false;
  }
  return true;
}

// Ghost position check in screen-normalised coords (what lantern.js stores).
export function ghostPositionOk(nx, ny, aspect, r = GHOST_EXTENT_H) {
  return circleClear(nx * aspect, ny, r, aspect);
}
