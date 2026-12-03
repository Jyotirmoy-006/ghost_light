// Ghost Light — Step 4 souls (R77–R79), oil refill/snuff, flash limiter (R80).

import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { SoulField, SOUL_TYPES, extentOf, maxConcurrent, BANISH_OIL, BANISH_SECONDS } from '../shared/souls.js';
import { quietZoneRects } from '../shared/ui-layout.js';
import { addOil, createOil } from '../shared/oil.js';
import { FlashLimiter } from '../shared/flash-limit.js';

const ASPECTS = [16 / 9, 16 / 10, 4 / 3, 21 / 9];
function seeded(seed) { let a = seed >>> 0; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }

function touchesQuietZone(s, aspect) {
  const cx = s.x * aspect, cy = s.y, r = extentOf(s.type);
  if (cx - r < 0 || cx + r > aspect || cy - r < 0 || cy + r > 1) return true;
  return quietZoneRects(aspect).some((q) => {
    const dx = Math.max(q.x, Math.min(cx, q.x + q.w)) - cx, dy = Math.max(q.y, Math.min(cy, q.y + q.h)) - cy;
    return dx * dx + dy * dy < r * r;
  });
}

const aimPathArb = fc.array(fc.option(fc.record({ x: fc.double({ min: 0, max: 1, noNaN: true }), y: fc.double({ min: 0, max: 1, noNaN: true }) }), { nil: null }), { minLength: 1, maxLength: 12 });

test('R78: no soul of any type ever overlaps a seal quiet zone or leaves the screen (property)', () => {
  fc.assert(fc.property(fc.integer(), fc.constantFrom(...ASPECTS), aimPathArb, fc.integer({ min: 50, max: 600 }), (seed, aspect, aims, steps) => {
    const f = new SoulField({ rng: seeded(seed), aspect });
    for (const t of Object.keys(SOUL_TYPES)) f.spawn(t);
    for (let i = 0; i < steps; i++) {
      const aim = aims[i % aims.length];
      f.tick(1 / 30, aim, 0.28, aspect);
      if (i % 37 === 0 && aim) f.shoot(aim);
      for (const s of f.souls) if (touchesQuietZone(s, aspect)) return false;
    }
    return true;
  }), { numRuns: 150 });
});

test('R77: Wisp banished in 1 hit, Shade needs 2, Lurker 1; banish returns oil and points', () => {
  const f = new SoulField({ rng: seeded(3) });
  const shootAt = (type) => {
    const s = f.spawn(type);
    s.alpha = 1; s.state = 'drift';
    return [f.shoot({ x: s.x, y: s.y }), f.shoot({ x: s.x, y: s.y }), s];
  };
  const [w1] = shootAt('wisp');
  assert.equal(w1.type, 'banish'); assert.equal(w1.oil, BANISH_OIL); assert.equal(w1.points, 1);
  const [s1, s2] = shootAt('shade');
  assert.equal(s1.type, 'hurt'); assert.equal(s2.type, 'banish'); assert.equal(s2.points, 3);
  const [l1] = shootAt('lurker');
  assert.equal(l1.type, 'banish');
  assert.deepEqual(f.counts, { wisp: 1, shade: 1, lurker: 1, widow: 0 }); // widow: Step 5 boss, none here
  assert.equal(f.score, 6);
  assert.equal(f.shoot(null).type, 'miss');
  assert.equal(f.shoot({ x: NaN, y: 0.5 }).type, 'miss');
});

test('R77: a banished soul is removed after the banish animation', () => {
  const f = new SoulField({ rng: seeded(4) });
  const s = f.spawn('wisp'); s.alpha = 1; s.state = 'drift';
  f.shoot({ x: s.x, y: s.y });
  let gone = false;
  for (let t = 0; t < BANISH_SECONDS + 0.2; t += 1 / 30) for (const e of f.tick(1 / 30, null, 0.28)) if (e.type === 'gone') gone = true;
  assert.ok(gone && !f.souls.includes(s));
});

test('R77: Lurker freezes while lit and creeps toward the lantern while unlit', () => {
  const f = new SoulField({ rng: seeded(5) });
  const s = f.spawn('lurker'); s.state = 'drift'; s.alpha = 1;
  const aim = { x: s.x + 0.05, y: s.y };                 // beam right on it
  const x0 = s.x, y0 = s.y;
  for (let i = 0; i < 60; i++) f.tick(1 / 30, aim, 0.28);
  assert.ok(Math.hypot(s.x - x0, s.y - y0) < 1e-9, 'must not move while lit');
  const far = { x: 0.5, y: 0.5 };
  const d0 = Math.hypot((s.x - far.x) * f.aspect, s.y - far.y);
  for (let i = 0; i < 60; i++) f.tick(1 / 30, { x: far.x, y: far.y }, 0.02); // tiny beam, not on it
  const d1 = Math.hypot((s.x - far.x) * f.aspect, s.y - far.y);
  assert.ok(d1 < d0, `must approach the lantern: ${d0.toFixed(3)} -> ${d1.toFixed(3)}`);
});

test('R77: a Lurker that reaches the lantern snuffs oil', () => {
  const f = new SoulField({ rng: seeded(6) });
  const s = f.spawn('lurker'); s.state = 'drift'; s.alpha = 1;
  const aim = { x: s.x + 0.03 / f.aspect, y: s.y };        // lantern right beside it, beam tiny
  const ev = f.tick(1 / 30, aim, 0.0001);
  const snuff = ev.find((e) => e.type === 'snuff');
  assert.ok(snuff, 'expected a snuff event');
  assert.equal(snuff.amount, SOUL_TYPES.lurker.snuff);
});

test('R79: concurrent souls ramp from 1 to 3 and never exceed the cap', () => {
  assert.equal(maxConcurrent(0), 1); assert.equal(maxConcurrent(4), 2); assert.equal(maxConcurrent(8), 3); assert.equal(maxConcurrent(99), 3);
  fc.assert(fc.property(fc.integer(), fc.integer({ min: 0, max: 20 }), (seed, banished) => {
    const f = new SoulField({ rng: seeded(seed) });
    f.banished = banished;
    for (let i = 0; i < 900; i++) {
      f.tick(1 / 30, { x: 0.5, y: 0.5 }, 0.01);
      if (f.souls.filter((s) => s.state !== 'banishing').length > maxConcurrent(f.banished)) return false;
    }
    return true;
  }), { numRuns: 60 });
});

test('oil: banish refill and snuff stay within [0, 1]; game over only at 0', () => {
  fc.assert(fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.array(fc.constantFrom(BANISH_OIL, -SOUL_TYPES.lurker.snuff), { maxLength: 40 }), (start, deltas) => {
    let s = createOil(start);
    for (const d of deltas) {
      const n = addOil(s, d);
      if (!(n.level >= 0 && n.level <= 1) || n.gameOver !== (n.level === 0)) return false;
      if (s.gameOver && !n.gameOver) return false;
      s = n;
    }
    return true;
  }), { numRuns: 500 });
});

test('R80: flash limiter grants at most 3 flashes in any 1-second window', () => {
  fc.assert(fc.property(fc.array(fc.double({ min: 0, max: 400, noNaN: true }), { minLength: 1, maxLength: 200 }), (gaps) => {
    const lim = new FlashLimiter();
    let t = 0; const granted = [];
    for (const g of gaps) { t += g; if (lim.allow(t)) granted.push(t); }
    for (let i = 0; i + 3 < granted.length; i++) if (granted[i + 3] - granted[i] < 1000) return false;
    return true;
  }), { numRuns: 500 });
});
