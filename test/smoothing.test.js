// Ghost Light — Step 4 smoothing: One Euro units + retune (R74), snapshot interpolation (R72, R73 / P12).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fc from 'fast-check';
import { evaluate } from './helpers/hand-track.js';
import { AimInterp, MAX_EXTRAP_MS, STALE_MS, MIN_DELAY_MS, MAX_DELAY_MS } from '../shared/aim-interp.js';
import { GUN_FILTER } from '../shared/filter.js';

// ---------- One Euro ----------
test('R74: retuned One Euro cuts lag vs Step 1 parameters without >25% more jitter at rest', () => {
  const step1 = evaluate({ minCutoff: 1.0, beta: 0.007 });
  const shipped = evaluate({ minCutoff: 1.0, beta: 0.007 }, {}, true); // the ms-units bug
  const now = evaluate(GUN_FILTER);
  console.log(`[smoothing] as shipped (ms bug): jitter ${(shipped.jitter * 1e3).toFixed(3)}e-3, lag ${(shipped.lag * 1e3).toFixed(2)}e-3`);
  console.log(`[smoothing] step-1 params      : jitter ${(step1.jitter * 1e3).toFixed(3)}e-3, lag ${(step1.lag * 1e3).toFixed(2)}e-3`);
  console.log(`[smoothing] step-4 ${JSON.stringify(GUN_FILTER)}: jitter ${(now.jitter * 1e3).toFixed(3)}e-3, lag ${(now.lag * 1e3).toFixed(2)}e-3`);
  assert.ok(now.lag < step1.lag * 0.2, 'lag must drop by > 5x vs step-1 parameters');
  assert.ok(now.jitter <= step1.jitter * 1.25, 'jitter at rest must not grow > 25%');
  assert.ok(now.jitter <= shipped.jitter * 0.35, 'must remove most of the raw jitter the ms bug let through');
});

test('the gun passes SECONDS to the One Euro filter (regression guard for the ms bug)', () => {
  const gun = fs.readFileSync(new URL('../public/gun.js', import.meta.url), 'utf8');
  const calls = [...gun.matchAll(/state\.filter\.filter\(([^,]+),/g)].map((m) => m[1].trim());
  assert.ok(calls.length >= 1, 'expected a filter call in gun.js');
  for (const c of calls) assert.match(c, /\/\s*1000/, `filter time argument must be seconds, got "${c}"`);
});

// ---------- snapshot interpolation (P12) ----------
const seqArb = fc.array(fc.record({
  dt: fc.double({ min: 5, max: 60, noNaN: true }),          // sender interval, ms
  lat: fc.double({ min: 20, max: 140, noNaN: true }),       // network delay, ms
  x: fc.double({ min: 0, max: 1, noNaN: true }),
  y: fc.double({ min: 0, max: 1, noNaN: true }),
  lost: fc.boolean(),
}), { minLength: 2, maxLength: 120 });

function feed(seq, sender0 = 10000, offset = 5e6) {
  const it = new AimInterp();
  let s = sender0;
  const arrivals = [];
  for (const p of seq) {
    s += p.dt;
    const arrival = s + offset + p.lat;
    arrivals.push(arrival);
    it.push(s, p.lost ? -1 : p.x, p.lost ? -1 : p.y, arrival);
  }
  return { it, lastArrival: Math.max(...arrivals) };
}

test('P12: interpolated output lies on the segment between the bracketing samples', () => {
  fc.assert(fc.property(seqArb, fc.double({ min: 0, max: 400, noNaN: true }), (seq, probe) => {
    const { it, lastArrival } = feed(seq);
    const d = it.sampleDetailed(lastArrival - 200 + probe);
    if (!d) return true;
    if (!Number.isFinite(d.x) || !Number.isFinite(d.y)) return false;
    if (d.mode === 'interp') {
      const lo = (a, b) => Math.min(a, b) - 1e-9, hi = (a, b) => Math.max(a, b) + 1e-9;
      return d.x >= lo(d.a.x, d.b.x) && d.x <= hi(d.a.x, d.b.x) && d.y >= lo(d.a.y, d.b.y) && d.y <= hi(d.a.y, d.b.y)
        && d.a.valid && d.b.valid;
    }
    return d.a.valid;
  }), { numRuns: 1500 });
});

test('P12: extrapolation never exceeds the cap', () => {
  fc.assert(fc.property(seqArb, fc.double({ min: 0, max: 400, noNaN: true }), (seq, probe) => {
    const { it, lastArrival } = feed(seq.map((p) => ({ ...p, lost: false })));
    const d = it.sampleDetailed(lastArrival + probe);
    if (!d || d.mode !== 'extrap') return true;
    const a = d.a, p = d.b, span = a.s - p.s;
    const maxDx = Math.abs(a.x - p.x) * (MAX_EXTRAP_MS / span) + 1e-9;
    const maxDy = Math.abs(a.y - p.y) * (MAX_EXTRAP_MS / span) + 1e-9;
    return Math.abs(d.x - a.x) <= maxDx && Math.abs(d.y - a.y) <= maxDy;
  }), { numRuns: 1500 });
});

test('stale or lost aim renders as null (AIM LOST), never a frozen live beam', () => {
  const it = new AimInterp();
  for (let i = 0; i < 20; i++) it.push(1000 + i * 33, 0.5, 0.5, 2000 + i * 33);
  const last = 2000 + 19 * 33;
  assert.ok(it.sample(last + 10));
  assert.equal(it.sample(last + STALE_MS + 1), null, 'stale must be null');
  const lost = new AimInterp();
  for (let i = 0; i < 20; i++) lost.push(1000 + i * 33, i < 10 ? 0.5 : -1, i < 10 ? 0.5 : -1, 2000 + i * 33);
  assert.equal(lost.sample(2000 + 19 * 33 + 5), null, 'lost tracking must be null');
});

test('delay adapts to the packet interval and stays within bounds', () => {
  for (const dt of [8, 16, 33, 66, 120]) {
    const it = new AimInterp();
    for (let i = 0; i < 60; i++) it.push(i * dt, 0.5, 0.5, 1e6 + i * dt + 30);
    assert.ok(it.delay >= MIN_DELAY_MS && it.delay <= MAX_DELAY_MS, `dt ${dt}: delay ${it.delay}`);
  }
  const fast = new AimInterp(), slow = new AimInterp();
  for (let i = 0; i < 60; i++) { fast.push(i * 16, 0.5, 0.5, i * 16 + 30); slow.push(i * 50, 0.5, 0.5, i * 50 + 30); }
  assert.ok(fast.delay < slow.delay);
});

test('garbage never throws or yields NaN; sender restart resets', () => {
  fc.assert(fc.property(fc.array(fc.tuple(fc.anything(), fc.anything(), fc.anything(), fc.anything()), { maxLength: 30 }), fc.anything(), (rows, now) => {
    const it = new AimInterp();
    try {
      for (const r of rows) it.push(...r);
      const s = it.sample(now);
      return s === null || (Number.isFinite(s.x) && Number.isFinite(s.y));
    } catch { return false; }
  }), { numRuns: 500 });
  const it = new AimInterp();
  for (let i = 0; i < 10; i++) it.push(50000 + i * 33, 0.2, 0.2, 60000 + i * 33);
  it.push(100, 0.8, 0.8, 60400); // phone reloaded: clock restarted
  assert.equal(it.buf.length, 1);
});

test('smooth motion is reproduced without stair-steps at a 144 Hz render rate', () => {
  // 30 Hz linear sweep with network jitter; rendered at 144 Hz the path must be monotonic
  const it = new AimInterp();
  const r = (() => { let a = 7; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
  for (let i = 0; i < 90; i++) { const s = i * 33.3; it.push(s, 0.1 + i * 0.008, 0.5, s + 1e5 + 40 + r() * 25); }
  let prev = -Infinity, steps = 0, frames = 0;
  for (let t = 1e5 + 1000; t < 1e5 + 2900; t += 1000 / 144) {
    const s = it.sample(t);
    if (!s) continue;
    frames++;
    if (s.x < prev - 1e-6) return assert.fail(`beam moved backwards at ${t}`);
    if (Math.abs(s.x - prev) < 1e-9) steps++;
    prev = s.x;
  }
  assert.ok(frames > 200 && steps / frames < 0.05, `held frames ${steps}/${frames}`);
});
