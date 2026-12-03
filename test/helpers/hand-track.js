// Synthetic hand track for filter tuning (normalised screen units). Seeded, repeatable.
// Rest: aim held still with sensor noise. Sweep: smooth motion with noise and tremor.
// Synthetic: it says how the filter trades lag for jitter, not how a real hand feels.

import { OneEuro } from '../../shared/filter.js';

export function rng(seed) { let a = seed >>> 0; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }
function gauss(r) { let u = 0, v = 0; while (u === 0) u = r(); while (v === 0) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// returns [{t (ms), truth, meas}]; noise sigma in normalised units (0.002 ~ 2 px at 1000 px)
export function handTrack({ hz = 30, seconds = 6, noise = 0.002, seed = 1 } = {}) {
  const r = rng(seed), out = [], dt = 1000 / hz;
  for (let i = 0; i < seconds * hz; i++) {
    const t = i * dt, s = t / 1000;
    let truth;
    if (s < 2) truth = 0.5;                                                  // rest
    else truth = 0.5 + 0.4 * Math.sin((s - 2) * 1.9) + 0.004 * Math.sin(s * 47); // sweep + tremor
    out.push({ t, truth, meas: truth + noise * gauss(r), phase: s < 2 ? 'rest' : 'sweep' });
  }
  return out;
}

// unitsMs = true reproduces the Step 1-3 bug (time passed in milliseconds instead of seconds)
export function evaluate(params, opts = {}, unitsMs = false) {
  const track = handTrack(opts);
  const f = new OneEuro(params);
  const rest = [], lagErr = [];
  for (const p of track) {
    const y = f.filter(unitsMs ? p.t : p.t / 1000, p.meas);
    if (p.phase === 'rest' && p.t > 500) rest.push(y);
    if (p.phase === 'sweep' && p.t > 2500) lagErr.push(Math.abs(y - p.truth));
  }
  const mean = rest.reduce((a, b) => a + b, 0) / rest.length;
  const jitter = Math.sqrt(rest.reduce((a, b) => a + (b - mean) ** 2, 0) / rest.length);
  const lag = lagErr.reduce((a, b) => a + b, 0) / lagErr.length;
  return { jitter, lag };
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const shipped = evaluate({ minCutoff: 1.0, beta: 0.007 }, {}, true);
  console.log(`AS SHIPPED (ms bug, 1.0, 0.007): jitter ${(shipped.jitter * 1000).toFixed(3)}e-3, lag ${(shipped.lag * 1000).toFixed(2)}e-3`);
  const base = evaluate({ minCutoff: 1.0, beta: 0.007 });
  console.log(`step-1 params in seconds (1.0, 0.007): jitter ${(base.jitter * 1000).toFixed(3)}e-3, lag ${(base.lag * 1000).toFixed(2)}e-3`);
  for (const minCutoff of [0.6, 0.8, 1.0, 1.2, 1.5]) {
    for (const beta of [0.5, 1, 2, 4, 8, 15]) {
      const r = evaluate({ minCutoff, beta });
      const ok = r.jitter <= base.jitter * 1.25;
      console.log(`mc ${minCutoff} beta ${beta}: jitter ${(r.jitter * 1000).toFixed(3)}e-3 (${(r.jitter / base.jitter).toFixed(2)}x), lag ${(r.lag * 1000).toFixed(2)}e-3 (${(r.lag / base.lag).toFixed(2)}x)${ok ? '' : '  JITTER>1.25x'}`);
    }
  }
}
