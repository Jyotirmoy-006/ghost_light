// Ghost Light — Step 6: render smoother (R98), One Euro parameter table (R99), transport
// negotiation + peer RTT (R100, R101), tracking hints (R103), reticle settings (R107),
// lag compensation P18–P22 (R110, R111).

import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { AimSmoother, EXTRAP_CAP_MS, SMOOTH_MIN_MS, SMOOTH_MAX_MS } from '../public/aim-smoother.js';
import { choose, measure } from './helpers/motion-paths.js';
import { GUN_FILTER, STEP4_FILTER } from '../shared/filter.js';
import { trackingHints, sealSidePx, MIN_SEAL_PX, SLOW_DETECT_MS } from '../shared/tracking-hints.js';
import { rewindMs, oneWayFromRtts, GhostHistory, MAX_REWIND_MS } from '../shared/lag-comp.js';
import { SoulField, DEFAULT_MODS } from '../shared/souls.js';
import { mulberry32 } from '../shared/rng.js';
import { repairSave, defaultSave } from '../shared/progress.js';

// ---------------------------------------------------------------- R98 smoother
test('R98: spring follows, never NaN, stays in [0,1], extrapolation bounded by 50 ms of velocity', () => {
  fc.assert(fc.property(fc.array(fc.record({ x: fc.double({ min: -0.2, max: 1.2, noNaN: true }), y: fc.double({ min: -0.2, max: 1.2, noNaN: true }), dt: fc.double({ min: 1, max: 60, noNaN: true }), lost: fc.boolean() }), { minLength: 1, maxLength: 80 }),
    fc.integer({ min: 0, max: 200 }), fc.integer({ min: 0, max: 200 }), (rows, sm, ex) => {
      const s = new AimSmoother({ smoothMs: sm, extrapMs: ex });
      if (s.smoothMs < SMOOTH_MIN_MS || s.smoothMs > SMOOTH_MAX_MS || s.extrapMs > EXTRAP_CAP_MS) return false;
      let t = 1000;
      for (const r of rows) {
        t += r.dt;
        if (r.lost) s.push(-1, -1, t); else s.push(r.x, r.y, t);
        const o = s.sample(t);
        if (r.lost && o !== null) return false;             // AIM LOST renders nothing
        if (o && !(o.x >= 0 && o.x <= 1 && o.y >= 0 && o.y <= 1)) return false;
        if (o && s.pos) {
          const bound = EXTRAP_CAP_MS * Math.hypot(s.vel.x, s.vel.y) + 1e-9;
          const raw = { x: Math.min(1, Math.max(0, s.pos.x)), y: Math.min(1, Math.max(0, s.pos.y)) };
          if (Math.hypot(o.x - raw.x, o.y - raw.y) > bound + 1e-9) return false;
        }
      }
      return true;
    }), { numRuns: 800 });
});

test('R98: converges on a still target, resets on stale and on large jumps', () => {
  const s = new AimSmoother();
  s.push(0.2, 0.2, 0);
  let o = s.sample(0);
  s.push(0.3, 0.2, 1);
  for (let t = 2; t < 600; t += 1000 / 144) { if (Math.floor(t) % 33 === 0) s.push(0.3, 0.2, t); o = s.sample(t); }
  assert.ok(Math.abs(o.x - 0.3) < 1e-3, `converged x ${o.x}`);
  assert.equal(s.sample(600 + 300), null, 'stale (> 250 ms) is AIM LOST');
  const j = new AimSmoother();
  j.push(0.1, 0.1, 0); j.sample(0); j.sample(16);
  j.push(0.9, 0.9, 20);                                     // a 1.1 jump: snap, do not slide
  const after = j.sample(20);
  assert.ok(Math.hypot(after.x - 0.9, after.y - 0.9) < 1e-9);
  assert.ok(j.displayDelayMs() >= 0 && j.displayDelayMs() <= SMOOTH_MAX_MS);
});

test('R98: on a 30 Hz pan rendered at 144 Hz the beam moves every frame (no stair-steps)', () => {
  const s = new AimSmoother();
  let prev = null, held = 0, frames = 0;
  for (let t = 0; t < 2000; t += 1000 / 144) {
    const k = Math.floor(t / 33.3);
    if (Math.abs(t - k * 33.3) < 1000 / 144) s.push(0.2 + k * 0.004, 0.5, t);
    const o = s.sample(t);
    if (t < 300 || !o) continue;
    frames++;
    if (prev && Math.abs(o.x - prev.x) < 1e-7) held++;
    prev = o;
  }
  assert.ok(frames > 200 && held / frames < 0.02, `held ${held}/${frames}`);
});

// ---------------------------------------------------------------- R99 One Euro table
test('R99: shipped One Euro parameters are the table\'s choice; rest jitter not worse than Step 4', () => {
  const { ref, best } = choose(STEP4_FILTER);
  const shipped = measure(GUN_FILTER);
  console.log(`[R99] step 4 (0.6,15): rest RMS ${(ref.jitter * 1e3).toFixed(3)}e-3  pan ${(ref.pan * 1e3).toFixed(3)}e-3  flick ${(ref.flick * 1e3).toFixed(3)}e-3`);
  console.log(`[R99] shipped (${GUN_FILTER.minCutoff},${GUN_FILTER.beta}): rest RMS ${(shipped.jitter * 1e3).toFixed(3)}e-3  pan ${(shipped.pan * 1e3).toFixed(3)}e-3  flick ${(shipped.flick * 1e3).toFixed(3)}e-3`);
  assert.equal(best.p.minCutoff, GUN_FILTER.minCutoff);
  assert.equal(best.p.beta, GUN_FILTER.beta);
  assert.ok(shipped.jitter <= ref.jitter && shipped.lag < ref.lag);
});

// ---------------------------------------------------------------- R100/R101 transport
globalThis.location = globalThis.location || { search: '', protocol: 'http:', host: 'test.local' };
const { Transport } = await import('../public/transport.js');

class FakePC {
  constructor() { this.connectionState = 'new'; this.localDescription = null; FakePC.made++; }
  createDataChannel(label) { return { label, readyState: 'connecting', close() {}, send() {} }; }
  createOffer() { FakePC.offers++; return Promise.resolve({ type: 'offer', sdp: 'x' }); }
  setLocalDescription(d) { this.localDescription = d; return Promise.resolve(); }
  setRemoteDescription() { return Promise.resolve(); }
  createAnswer() { return Promise.resolve({ type: 'answer', sdp: 'y' }); }
  addIceCandidate() { return Promise.resolve(); }
  close() {}
}
FakePC.made = 0; FakePC.offers = 0;
globalThis.RTCPeerConnection = FakePC;

function wsTransport(role) {
  const t = new Transport({ room: 'ABC234', role, onMessage: () => {} });
  const sent = [];
  t.ws = { readyState: 1, send: (s) => sent.push(JSON.parse(s)) };
  t._startPeerPing = () => {}; // no timers in tests
  return { t, sent };
}
const joined = (t) => { const ws = { readyState: 1, send: t.ws.send }; t._openWs = () => {}; return ws; };

test('R100: the host never offers into an empty room; it says hello, and offers only on need-offer', async () => {
  FakePC.offers = 0;
  const { t: host, sent } = wsTransport('host');
  // simulate the server's 'joined' arriving on the host's socket
  const fakeWs = { readyState: 1, send: host.ws.send };
  globalThis.WebSocket = function () { return fakeWs; };
  host._openWs();
  host.ws.onmessage({ data: JSON.stringify({ type: 'joined', room: 'ABC234', role: 'host' }) });
  await Promise.resolve();
  assert.equal(FakePC.offers, 0, 'no offer without a gun');
  assert.ok(sent.some((m) => m.type === 'relay' && m.payload.type === 'rtc' && m.payload.data.kind === 'hello'));
  host._handleSignal({ kind: 'need-offer' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(FakePC.offers, 1, 'one offer once a gun asks');
  assert.ok(sent.some((m) => m.type === 'relay' && m.payload.data && m.payload.data.kind === 'offer'));
  host.close();
});

test('R100: a gun answers hello with need-offer (host reloaded while the gun stayed)', () => {
  const { t: gun, sent } = wsTransport('gun');
  gun._handleSignal({ kind: 'hello' });
  assert.ok(sent.some((m) => m.payload && m.payload.data && m.payload.data.kind === 'need-offer'));
  const { t: host, sent: hs } = wsTransport('host');
  host._handleSignal({ kind: 'hello' });                        // a host ignores hello
  assert.equal(hs.length, 0);
  gun.close(); host.close();
});

test('R100: ?transport=relay forces relay (no P2P at all)', () => {
  const t = new Transport({ room: 'ABC234', role: 'host' });
  t.forceRelay = true;
  let started = 0; t._startP2P = () => { started++; };
  t._handleSignal({ kind: 'need-offer' });
  assert.equal(started, 0);
});

test('R101: peer ping is answered with pong over the same path; RTT median over the last 10', () => {
  const { t, sent } = wsTransport('gun');
  t._handleRelay({ type: 'ping', t: 123 });
  assert.deepEqual(sent.at(-1), { type: 'relay', payload: { type: 'pong', t: 123 } });
  assert.equal(t.peerRtt, null, 'NOT MEASURED until a pong returns');
  for (const v of [50, 10, 30, 20, 40]) t._recordPeerRtt(v);
  assert.equal(t.peerRtt, 30);
  for (let i = 0; i < 20; i++) t._recordPeerRtt(100);
  assert.equal(t.peerRtts.length, 10); assert.equal(t.peerRtt, 100);
  t._recordPeerRtt(NaN); t._recordPeerRtt(-1);
  assert.equal(t.peerRtts.length, 10);
});

// ---------------------------------------------------------------- R103 hints
const sq = (x, y, s) => [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }];
test('R103: tracking hints come only from the measurements', () => {
  assert.equal(sealSidePx(sq(0, 0, 40)), 40);
  assert.ok(Number.isNaN(sealSidePx(null)));
  const none = trackingHints({ accepted: [], detectionMs: 20 });
  assert.deepEqual(none.hints.map((h) => h.id), ['none']);
  assert.match(trackingHints({ accepted: [], rejected: 3 }).hints[0].text, /glare/);
  const one = trackingHints({ accepted: [{ id: 1, corners: sq(0, 0, 60) }], detectionMs: 20 });
  assert.deepEqual(one.hints.map((h) => h.id), ['one']);
  assert.match(one.hints[0].text, /Only 1 seal visible: face the screen \/ reduce glare/);
  const small = trackingHints({ accepted: [{ id: 1, corners: sq(0, 0, 25) }, { id: 2, corners: sq(100, 0, 80) }], detectionMs: 20 });
  assert.deepEqual(small.hints.map((h) => h.id), ['small']);
  assert.match(small.hints[0].text, /Move closer/);
  assert.equal(Math.round(small.minSidePx), 25);
  const ok = trackingHints({ accepted: [{ id: 1, corners: sq(0, 0, MIN_SEAL_PX) }, { id: 2, corners: sq(100, 0, 80) }], detectionMs: SLOW_DETECT_MS });
  assert.deepEqual(ok.hints, [], 'at the thresholds: no hint');
  const slow = trackingHints({ accepted: [{ id: 1, corners: sq(0, 0, 50) }, { id: 2, corners: sq(100, 0, 50) }], detectionMs: 95, highRes: true });
  assert.match(slow.hints[0].text, /Slow.*try standard resolution/);
  fc.assert(fc.property(fc.anything(), (m) => { const r = trackingHints(m && typeof m === 'object' ? m : {}); return Array.isArray(r.hints); }), { numRuns: 300 });
});

// ---------------------------------------------------------------- R107 settings
test('R107: reticle on/off and size are remembered and repaired', () => {
  assert.equal(defaultSave().settings.reticle, true);
  assert.equal(defaultSave().settings.reticleSize, 1);
  const s = repairSave({ settings: { reticle: false, reticleSize: 9 } });
  assert.equal(s.settings.reticle, false); assert.equal(s.settings.reticleSize, 2);
  assert.equal(repairSave({ settings: { reticle: 'yes', reticleSize: 'big' } }).settings.reticle, true);
});

// ---------------------------------------------------------------- R110/R111 lag compensation
test('P18: the rewind is always within 0..250 ms', () => {
  fc.assert(fc.property(fc.anything(), fc.anything(), (a, b) => { const r = rewindMs(a, b); return r >= 0 && r <= MAX_REWIND_MS; }), { numRuns: 1000 });
  fc.assert(fc.property(fc.double({ noNaN: false }), fc.double({ noNaN: false }), (a, b) => { const r = rewindMs(a, b); return r >= 0 && r <= MAX_REWIND_MS; }), { numRuns: 1000 });
  assert.equal(oneWayFromRtts([]), 0, 'no estimate -> 0');
  assert.equal(oneWayFromRtts([100, 20, 60]), 30);
  assert.equal(oneWayFromRtts([...Array(30)].map((_, i) => (i < 20 ? 1000 : 80))), 40, 'only the last 10 count');
});

function fieldWith(seed, positions) {
  const f = new SoulField({ rng: mulberry32(seed), mods: DEFAULT_MODS });
  for (const [x, y] of positions) { const s = f.spawn('wisp'); s.x = x; s.y = y; s.alpha = 1; s.state = 'drift'; }
  return f;
}

test('P19: a null or stale (lost) aim never produces a hit, whatever the history', () => {
  fc.assert(fc.property(fc.integer(), fc.array(fc.tuple(fc.double({ min: 0.3, max: 0.7, noNaN: true }), fc.double({ min: 0.3, max: 0.7, noNaN: true })), { minLength: 1, maxLength: 4 }),
    fc.constantFrom(null, undefined, { x: NaN, y: 0.5 }, { x: 0.5, y: Infinity }), (seed, pos, aim) => {
      const f = fieldWith(seed, pos);
      const h = new GhostHistory();
      for (let t = 0; t < 600; t += 16) h.record(t, f.souls);
      return f.shoot(aim, h.positionsAt(600 - 100)).type === 'miss';
    }), { numRuns: 400 });
});

test('P20: with zero delay the result equals the old (uncompensated) behaviour', () => {
  fc.assert(fc.property(fc.integer(), fc.array(fc.tuple(fc.double({ min: 0.3, max: 0.7, noNaN: true }), fc.double({ min: 0.3, max: 0.7, noNaN: true })), { minLength: 1, maxLength: 4 }),
    fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (seed, pos, ax, ay) => {
      const a = fieldWith(seed, pos), b = fieldWith(seed, pos);
      const h = new GhostHistory();
      h.record(1000, b.souls);
      const now = 1000, past = h.positionsAt(now - rewindMs(0, 0));
      const r1 = a.shoot({ x: ax, y: ay }), r2 = b.shoot({ x: ax, y: ay }, past);
      return r1.type === r2.type && (r1.soul ? r1.soul.id : null) === (r2.soul ? r2.soul.id : null) && !r2.rewound;
    }), { numRuns: 600 });
});

test('P21: deterministic with a seed (same seed, same shots -> same outcomes)', () => {
  fc.assert(fc.property(fc.integer(), fc.array(fc.tuple(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.integer({ min: 0, max: 250 })), { minLength: 1, maxLength: 20 }), (seed, shots) => {
    const run = () => {
      const f = new SoulField({ rng: mulberry32(seed) });
      const h = new GhostHistory();
      for (const t of ['wisp', 'shade', 'lurker']) { const s = f.spawn(t); s.alpha = 1; s.state = 'drift'; }
      const out = []; let now = 0;
      for (const [x, y, d] of shots) {
        for (let i = 0; i < 6; i++) { now += 16; f.tick(0.016, { x, y }, 0.28); h.record(now, f.souls); }
        const r = f.shoot({ x, y }, h.positionsAt(now - rewindMs(d, 0)));
        out.push(`${r.type}:${r.soul ? r.soul.id : '-'}:${r.rewound ? 1 : 0}`);
      }
      return out.join(',');
    };
    return run() === run();
  }), { numRuns: 200 });
});

test('P22: a ghost that moved away after the shot time is hit within the clamp, never beyond it', () => {
  fc.assert(fc.property(fc.integer({ min: 0, max: 600 }), fc.integer({ min: 1, max: 1e6 }), (gapMs, seed) => {
    const f = fieldWith(seed, [[0.5, 0.5]]);
    const s = f.souls[0];
    const h = new GhostHistory();
    const t0 = 10000;
    // the ghost sits at the aim until t0, then is far away (teleported clear of the aim)
    for (let t = t0 - 600; t <= t0; t += 8) h.record(t, f.souls);
    s.x = 0.5 + 0.3 / f.aspect; s.y = 0.5;
    const now = t0 + gapMs;
    for (let t = t0 + 8; t <= now; t += 8) h.record(t, f.souls);
    h.record(now, f.souls);
    const rewind = rewindMs(gapMs, 0);                    // the estimate equals the true delay
    const r = f.shoot({ x: 0.5, y: 0.5 }, h.positionsAt(now - rewind));
    // within the clamp the shot time is reachable -> hit; beyond it the rewound time is still
    // after t0, when the ghost was already gone -> miss
    return gapMs <= MAX_REWIND_MS ? (r.type !== 'miss' && r.rewound === true) : r.type === 'miss';
  }), { numRuns: 600 });
});
