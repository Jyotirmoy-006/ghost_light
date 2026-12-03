// Ghost Light — Step 3 pure state: seal visibility (R57, R58), layout (R61), oil (R69),
// contrast (R55).

import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {
  createSealVisibility, onGunMessage, tick, sealOpacity, shouldRenderSeals, FADE_MS, UNPAIR_MS,
} from '../shared/seal-visibility.js';
import { uiRects, keepOutRects, quietZoneRects, intersectsSeal, circleClear, ghostPositionOk, GHOST_EXTENT_H, rectsIntersect } from '../shared/ui-layout.js';
import { createOil, stepOil, beamScale, isLow, OIL_DEFAULTS } from '../shared/oil.js';
import { TOKENS, TEXT_PAIRS, tokenContrast, contrastRatio, relativeLuminance } from '../shared/contrast.js';

const SCREENS = ['title', 'notice', 'pairing', 'play', 'gameover', 'calibrate'];
const ASPECTS = { '16:9': 16 / 9, '16:10': 16 / 10, '4:3': 4 / 3, '21:9': 21 / 9 };

// ---------- seal visibility ----------
test('seals: hidden with no gun, on every screen and menu state', () => {
  fc.assert(fc.property(fc.double({ min: 0, max: 1e7, noNaN: true }), fc.constantFrom(...SCREENS), fc.boolean(), (now, screen, menuOpen) => {
    const s = tick(createSealVisibility(), now);
    return !shouldRenderSeals(s, now, { screen, menuOpen }) && sealOpacity(s, now) === 0;
  }), { numRuns: 300 });
});

test('seals: rendered from the pairing instant and fully opaque within 300 ms', () => {
  assert.ok(FADE_MS <= 300);
  fc.assert(fc.property(fc.double({ min: 0, max: 1e7, noNaN: true }), fc.double({ min: 0, max: 5000, noNaN: true }), (t0, dt) => {
    const s = onGunMessage(createSealVisibility(), t0);
    if (!shouldRenderSeals(s, t0 + dt)) return false;        // rendered immediately
    if (dt >= 300 && sealOpacity(s, t0 + dt) !== 1) return false; // full brightness by 300 ms
    return sealOpacity(s, t0 + dt) <= 1;
  }), { numRuns: 300 });
});

test('seals: visible while paired on every screen, including with the menu open', () => {
  fc.assert(fc.property(fc.array(fc.double({ min: 1, max: 190, noNaN: true }), { minLength: 1, maxLength: 80 }),
    fc.constantFrom(...SCREENS), fc.boolean(), (gaps, screen, menuOpen) => {
      let now = 1000;
      let s = onGunMessage(createSealVisibility(), now);
      for (const g of gaps) {
        now += g;                       // gun messages keep arriving (<= 200 ms apart)
        s = tick(onGunMessage(s, now), now);
        if (!shouldRenderSeals(s, now, { screen, menuOpen })) return false;
      }
      return sealOpacity(s, now + 300) === 1;
    }), { numRuns: 200 });
});

test('seals: unpaired only after prolonged silence', () => {
  let s = onGunMessage(createSealVisibility(), 0);
  s = tick(s, UNPAIR_MS - 1);
  assert.ok(shouldRenderSeals(s, UNPAIR_MS - 1));
  s = tick(s, UNPAIR_MS + 1);
  assert.equal(shouldRenderSeals(s, UNPAIR_MS + 1), false);
});

// ---------- layout ----------
test('layout: no HUD, menu or screen card intersects a seal quiet zone (or plaque) at 16:9, 16:10, 4:3, 21:9', () => {
  for (const [name, aspect] of Object.entries(ASPECTS)) {
    const rects = uiRects(aspect);
    for (const [k, r] of Object.entries(rects)) {
      assert.ok(r.w > 0.2 && r.h > 0.03, `${name} ${k}: degenerate rect`);
      assert.ok(r.x >= 0 && r.x + r.w <= aspect && r.y >= 0 && r.y + r.h <= 1, `${name} ${k}: off screen`);
      assert.equal(intersectsSeal(r, aspect), false, `${name} ${k} intersects a seal keep-out`);
      for (const q of quietZoneRects(aspect)) assert.equal(rectsIntersect(r, q), false, `${name} ${k} intersects quiet zone ${q.id}`);
    }
    // HUD rows that are shown together must not overlap each other
    assert.equal(rectsIntersect(rects.topBar, rects.aimLost), false);
    assert.equal(rectsIntersect(rects.aimLost, rects.a11yBar), false);
    // Step 5: the hint plate is shown with the HUD and AIM LOST
    assert.equal(rectsIntersect(rects.hint, rects.topBar), false);
    assert.equal(rectsIntersect(rects.hint, rects.aimLost), false);
  }
});

test('layout: ghost positions accepted by the movement clamp never touch a quiet zone (property)', () => {
  fc.assert(fc.property(fc.constantFrom(...Object.values(ASPECTS)),
    fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (aspect, nx, ny) => {
      if (!ghostPositionOk(nx, ny, aspect)) return true;
      const cx = nx * aspect, cy = ny, r = GHOST_EXTENT_H;
      for (const q of quietZoneRects(aspect)) {
        const dx = Math.max(q.x, Math.min(cx, q.x + q.w)) - cx, dy = Math.max(q.y, Math.min(cy, q.y + q.h)) - cy;
        if (dx * dx + dy * dy < r * r) return false;
      }
      return true;
    }), { numRuns: 2000 });
  // and there is room to roam: the centre is always valid
  for (const a of Object.values(ASPECTS)) assert.ok(ghostPositionOk(0.5, 0.5, a));
});

test('layout: circleClear rejects off-screen and garbage', () => {
  assert.equal(circleClear(NaN, 0.5, 0.1, 1.77), false);
  assert.equal(circleClear(0.05, 0.5, 0.1, 1.77), false);
  assert.ok(keepOutRects(1.77).length === 4);
});

// ---------- oil ----------
const stepsArb = fc.array(fc.record({ dt: fc.double({ min: 0, max: 0.2, noNaN: true }), on: fc.boolean() }), { minLength: 1, maxLength: 400 });

test('oil: always within [0, 1]; drains while on, refills while off (monotonic)', () => {
  fc.assert(fc.property(fc.double({ min: 0, max: 1, noNaN: true }), stepsArb, (start, steps) => {
    let s = createOil(start);
    for (const { dt, on } of steps) {
      const n = stepOil(s, dt, on);
      if (!(n.level >= 0 && n.level <= 1)) return false;
      if (!s.gameOver) {
        if (on && n.level > s.level) return false;
        if (!on && n.level < s.level) return false;
      }
      s = n;
    }
    return true;
  }), { numRuns: 500 });
});

test('oil: game over only at exactly 0, and it latches', () => {
  fc.assert(fc.property(fc.double({ min: 0, max: 1, noNaN: true }), stepsArb, (start, steps) => {
    let s = createOil(start);
    for (const { dt, on } of steps) {
      const n = stepOil(s, dt, on);
      if (n.gameOver !== (n.level === 0)) return false;
      if (s.gameOver && !n.gameOver) return false;
      s = n;
    }
    return true;
  }), { numRuns: 500 });
  // continuous light from full empties in drain time
  let s = createOil(1); let t = 0;
  while (!s.gameOver && t < 200) { s = stepOil(s, 0.1, true); t += 0.1; }
  assert.ok(s.gameOver && Math.abs(t - 1 / OIL_DEFAULTS.drainPerSec) < 0.2, `empties after ~75 s, got ${t.toFixed(1)}`);
  // garbage never escapes the range
  for (const dt of [NaN, -5, Infinity, 1e9]) {
    const n = stepOil(createOil(0.5), dt, true);
    assert.ok(n.level >= 0 && n.level <= 1);
  }
});

test('oil: low threshold 20% and beam narrows monotonically with oil', () => {
  assert.equal(isLow(createOil(0.19)), true);
  assert.equal(isLow(createOil(0.2)), false);
  fc.assert(fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (a, b) => {
    const [lo, hi] = a <= b ? [a, b] : [b, a];
    return beamScale(lo) <= beamScale(hi) && beamScale(lo) >= 0.35 && beamScale(hi) <= 1;
  }), { numRuns: 500 });
  assert.equal(beamScale(0), 0.35);
  assert.equal(beamScale(1), 1);
});

// ---------- contrast ----------
test('contrast: function matches WCAG reference values', () => {
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff') * 100) / 100, 21);
  assert.equal(contrastRatio('#777777', '#777777'), 1);
  assert.ok(Math.abs(contrastRatio('#767676', '#ffffff') - 4.54) < 0.01); // classic AA grey
  assert.equal(contrastRatio('nope', '#fff'), null);
  assert.ok(relativeLuminance([255, 255, 255]) === 1);
});

test('contrast: every text token pair in use is >= 4.5:1', () => {
  for (const [fg, bg] of TEXT_PAIRS) {
    const c = tokenContrast(fg, bg);
    console.log(`[contrast] ${fg} on ${bg}: ${c.toFixed(2)}:1`);
    assert.ok(c >= 4.5, `${fg} on ${bg} is only ${c.toFixed(2)}:1`);
  }
  // blood is NOT a text colour on dark backgrounds (it is a plate behind bone text)
  assert.ok(tokenContrast('blood', 'void') < 4.5);
  assert.deepEqual(Object.keys(TOKENS).sort(), ['blood', 'bone', 'lantern', 'phosphor', 'soot', 'void']);
});
