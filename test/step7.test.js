// Step 7b — fair phone shots (R120–R122, P23–P26).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { ClockOffset, shotWindow, windowTimes, GhostHistory, rewindMs, MAX_REWIND_MS,
  SHOT_LOOKBACK_MS, CAPTURE_EST_MS, DISPLAY_EST_MS, BAND_MS } from '../shared/lag-comp.js';
import { SoulField, DEFAULT_MODS } from '../shared/souls.js';
import { mulberry32 } from '../shared/rng.js';

const any = fc.oneof(fc.double({ noNaN: false }), fc.constantFrom(null, undefined, NaN, Infinity, -Infinity, 'x', {}));

test('P23: every tested time lies within [0, 250] ms of now, whatever the inputs', () => {
  fc.assert(fc.property(any, any, any, any, any, any, (hostNow, shotT, offset, peerOneWay, detectionMs, display) => {
    const w = shotWindow({ hostNow, shotT, offset, peerOneWay, detectionMs, display });
    if (!(w.near >= 0 && w.near <= MAX_REWIND_MS && w.far >= 0 && w.far <= MAX_REWIND_MS)) return false;
    const now = 5000;
    return windowTimes(now, w.near, w.far).every((t) => now - t >= 0 && now - t <= MAX_REWIND_MS);
  }), { numRuns: 2000 });
  assert.deepEqual(windowTimes(1000, 0, 0), [], 'zero window -> no past times');
});

test('P24: clock offset = sliding minimum; ignores garbage; follows a restarted phone clock', () => {
  const c = new ClockOffset(10);
  assert.equal(c.value(), null);
  c.push(NaN, 1); c.push(1, Infinity); c.push('a', 2);
  assert.equal(c.value(), null, 'garbage ignored');
  for (const [p, h, d] of [[0, 1030, 1030], [33, 1050, 1017], [66, 1100, 1034]]) c.push(p, h);
  assert.equal(c.value(), 1017, 'minimum of host - phone');
  for (let i = 0; i < 10; i++) c.push(100 + i, 1200 + i + 40);   // the low sample slides out
  assert.equal(c.value(), 1140);
  c.push(5, 900000);                                                // phone page reloaded: clock jumped
  assert.equal(c.value(), 900000 - 5, 'old offsets forgotten after a clock jump');
  fc.assert(fc.property(fc.array(fc.tuple(fc.double({ min: 0, max: 1e6, noNaN: true }), fc.double({ min: 0, max: 50, noNaN: true })), { minLength: 1, maxLength: 200 }), (xs) => {
    const k = new ClockOffset(500), off = 123456;
    for (const [p, delay] of xs) k.push(p, p + off + delay);
    return k.value() >= off - 1e-6 && k.value() <= off + 50 + 1e-6;   // float rounding of (p + off) - p
  }), { numRuns: 300 });
});

// A wisp moving left at constant speed. The phone saw it (through its camera) at the scene
// time; the shot aims exactly there. Step 6's rewind missed; the Step 7b window hits.
function movingWisp(seed, speed) {
  const f = new SoulField({ rng: mulberry32(seed), mods: DEFAULT_MODS });
  const s = f.spawn('wisp'); s.alpha = 1; s.state = 'drift';
  const h = new GhostHistory();
  const x0 = 0.8, y = 0.5;
  for (let t = 0; t <= 1000; t += 16) { s.x = x0 - speed * t / 1000; s.y = y; h.record(t, f.souls); }
  return { f, s, h, at: (t) => x0 - speed * t / 1000, y };
}

test('P25: the aim on where the phone saw the ghost hits; the Step 6 formula misses it', () => {
  fc.assert(fc.property(fc.integer({ min: 1, max: 1e6 }), fc.double({ min: 10, max: 40, noNaN: true }), fc.double({ min: 15, max: 40, noNaN: true }),
    fc.double({ min: -BAND_MS + 5, max: BAND_MS - 5, noNaN: true }), (seed, oneWay, det, err) => {
      const speed = 0.42;                                       // a fleeing Wisp at Nightmare (fastest)
      const { f, s, h, at, y } = movingWisp(seed, speed);
      const now = 1000, shotT = 600, offset = now - shotT - oneWay;   // phone time + offset = host time
      // true age of the scene behind the aim (the estimates are off by `err`)
      const sceneAge = oneWay + SHOT_LOOKBACK_MS + det + CAPTURE_EST_MS + DISPLAY_EST_MS + err;
      if (sceneAge > MAX_REWIND_MS) return true;               // beyond the clamp: not claimed
      const aim = { x: at(now - sceneAge), y };
      const old = f.shoot(aim, h.positionsAt(now - rewindMs(oneWay, 35)));
      s.hp = 1; s.state = 'drift'; s.x = at(now);              // undo any strike for the second test
      const w = shotWindow({ hostNow: now, shotT, offset, peerOneWay: 0, detectionMs: det, display: 35 });
      const neu = f.shoot(aim, windowTimes(now, w.near, w.far).map((t) => h.positionsAt(t)));
      return old.type === 'miss' && neu.type !== 'miss' && neu.rewound === true;
    }), { numRuns: 400 });
});

test('P26: with zero delays (no window) the result equals the uncompensated behaviour', () => {
  fc.assert(fc.property(fc.integer(), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (seed, ax, ay) => {
    const mk = () => { const f = new SoulField({ rng: mulberry32(seed), mods: DEFAULT_MODS }); const s = f.spawn('shade'); s.alpha = 1; s.state = 'drift'; return f; };
    const a = mk(), b = mk();
    const h = new GhostHistory(); h.record(1000, b.souls);
    const past = windowTimes(1000, 0, 0).map((t) => h.positionsAt(t));   // empty list
    const r1 = a.shoot({ x: ax, y: ay }), r2 = b.shoot({ x: ax, y: ay }, past);
    return r1.type === r2.type && !r2.rewound;
  }), { numRuns: 500 });
  // a list holding the current positions behaves like Step 6's single Map
  const f = new SoulField({ rng: mulberry32(7), mods: DEFAULT_MODS }); const s = f.spawn('wisp'); s.alpha = 1; s.state = 'drift';
  const h = new GhostHistory(); h.record(0, f.souls); h.record(16, f.souls);
  assert.equal(f.shoot({ x: s.x, y: s.y }, [h.positionsAt(8)]).type, 'banish');
});
