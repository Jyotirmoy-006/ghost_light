// Ghost Light — aim history property test P6.

import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { AimHistory, SHOT_LATENCY_MS, STALE_MS } from '../shared/aim-history.js';

const sampleArb = fc.array(
  fc.record({
    dt: fc.double({ min: 5, max: 120, noNaN: true }),
    x: fc.double({ min: 0, max: 1, noNaN: true }),
    y: fc.double({ min: 0, max: 1, noNaN: true }),
  }),
  { minLength: 2, maxLength: 60 },
);

test('P6: never returns a sample later than (touch time - 80 ms); rejects stale samples', () => {
  fc.assert(fc.property(sampleArb, fc.double({ min: 1, max: 300, noNaN: true }), (samples, lag) => {
    const h = new AimHistory();
    let t = 1000;
    const stamps = [];
    for (const s of samples) {
      t += s.dt;
      h.push(t, s.x, s.y);
      stamps.push(t);
    }
    const touchTime = t + lag;
    const now = touchTime + 5; // lookup happens ~5ms after the touch
    const got = h.lookupShot(touchTime, now);
    // expected: latest sample with t <= touchTime - 80, if not older than 200ms at lookup
    const cutoff = touchTime - SHOT_LATENCY_MS;
    let expected = null;
    for (const st of stamps) if (st <= cutoff) expected = st;
    if (got === null) {
      return expected === null || now - expected > STALE_MS;
    }
    // invariant: never later than the cutoff
    if (got.t > cutoff) return false;
    // invariant: it is the latest such sample
    const anyLater = stamps.some((st) => st > got.t && st <= cutoff);
    if (anyLater) return false;
    // invariant: not stale at lookup
    if (now - got.t > STALE_MS) return false;
    return true;
  }), { numRuns: 300 });
});

test('P6b: stale samples are rejected regardless of history', () => {
  const h = new AimHistory();
  h.push(0, 0.5, 0.5);
  h.push(50, 0.5, 0.5);
  // touch at 1000, lookup now 1000: sample at t=50 (cutoff 920 -> none... 50<=920) age 950 > 200 -> null
  assert.equal(h.lookupShot(1000, 1000), null);
  const h2 = new AimHistory();
  h2.push(900, 0.4, 0.4);
  // touch 1000, cutoff 920, latest <=920 is t=900, age 105 < 200 -> accepted
  const got = h2.lookupShot(1000, 1000);
  assert.ok(got && got.t === 900);
});

test('P6c: out-of-order pushes are refused', () => {
  const h = new AimHistory();
  assert.equal(h.push(100, 0, 0), true);
  assert.equal(h.push(50, 0, 0), false);
  assert.equal(h.push(120, 0, 0), true);
  assert.equal(h.push(Number.NaN, 0, 0), false);
});
