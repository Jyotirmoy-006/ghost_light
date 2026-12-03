// Ghost Light — One Euro filter property test P5.

import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { OneEuro, OneEuro2D } from '../shared/filter.js';

test('P5: output stays within the range of inputs seen; constant input stays constant', () => {
  const signalArb = fc.array(fc.double({ min: -100, max: 100, noNaN: true }), { minLength: 5, maxLength: 200 });
  fc.assert(fc.property(signalArb, fc.double({ min: 0.001, max: 0.1, noNaN: true }), (signal, dt) => {
    const f = new OneEuro({ minCutoff: 0.5, beta: 0.05 });
    let lo = Infinity, hi = -Infinity;
    let ok = true;
    let t = 0;
    for (const x of signal) {
      lo = Math.min(lo, x); hi = Math.max(hi, x);
      const y = f.filter(t, x);
      t += dt * 1000;
      if (y === null || !Number.isFinite(y) || y < lo - 1e-9 || y > hi + 1e-9) { ok = false; break; }
    }
    return ok;
  }), { numRuns: 200 });
});

test('P5b: constant input stays constant (exactly)', () => {
  fc.assert(fc.property(
    fc.double({ min: -50, max: 50, noNaN: true }),
    fc.integer({ min: 10, max: 300 }),
    (c, n) => {
      const f = new OneEuro();
      let t = 0;
      for (let i = 0; i < n; i++) {
        const y = f.filter(t, c);
        if (y !== c) return false;
        t += 16;
      }
      return true;
    }), { numRuns: 100 });
});

test('P5c: 2D filter bounds and reset', () => {
  const f = new OneEuro2D();
  let t = 0;
  let ok = true;
  for (let i = 0; i < 100; i++) {
    const p = f.filter(t, Math.sin(i / 10), Math.cos(i / 13));
    if (!p) { ok = false; break; }
    t += 20;
  }
  assert.ok(ok);
  f.reset();
  assert.equal(f.filter(0, 0.5, 0.5).x, 0.5);
});
