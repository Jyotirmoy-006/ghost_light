// Synthetic motion paths for One Euro PARAMETER tuning (Step 6, R99). Seeded, repeatable.
// Normalised screen units, sampled at the phone's tracking rate. Synthetic: they show the
// filter's lag/jitter trade-off, not how a real hand or a real phone camera behaves.
//   rest   — held still, sensor noise only
//   pan    — slow constant-speed pan (0.08 screen/s), noise + 6 Hz tremor
//   flick  — fast 0.35 jumps in 120 ms (smoothstep), then held, repeated

import { OneEuro } from '../../shared/filter.js';

function rng(seed) { let a = seed >>> 0; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }
function gauss(r) { let u = 0, v = 0; while (u === 0) u = r(); while (v === 0) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

export function path(kind, { hz = 30, noise = 0.002, seed = 11 } = {}) {
  const r = rng(seed + kind.length * 101), dt = 1000 / hz, out = [];
  const seconds = kind === 'rest' ? 4 : kind === 'pan' ? 5 : 4.5;
  for (let i = 0; i < seconds * hz; i++) {
    const t = i * dt, s = t / 1000;
    let truth = 0.5, scored = true;
    if (kind === 'pan') { truth = 0.3 + 0.08 * s + 0.002 * Math.sin(s * 2 * Math.PI * 6); scored = s > 0.8; }
    if (kind === 'flick') {
      const k = Math.floor(s / 1.5), u = s - k * 1.5;                 // a flick every 1.5 s
      const from = 0.3 + (k % 2) * 0.35, to = 0.3 + ((k + 1) % 2) * 0.35;
      const e = Math.min(1, u / 0.12), sm = e * e * (3 - 2 * e);
      truth = from + (to - from) * sm;
      scored = u < 0.45;                                               // the flick and its settle
    }
    if (kind === 'rest') scored = s > 0.6;
    out.push({ t, truth, meas: truth + noise * gauss(r), scored });
  }
  return out;
}

// RMS jitter at rest (output deviation from the true still point); mean |error| in motion.
export function measure(params) {
  const run = (kind) => {
    const f = new OneEuro(params), errs = [];
    for (const p of path(kind)) { const y = f.filter(p.t / 1000, p.meas); if (p.scored) errs.push(y - p.truth); }
    return errs;
  };
  const rest = run('rest');
  const jitter = Math.sqrt(rest.reduce((a, e) => a + e * e, 0) / rest.length);
  const mae = (e) => e.reduce((a, v) => a + Math.abs(v), 0) / e.length;
  const pan = mae(run('pan')), flick = mae(run('flick'));
  return { jitter, pan, flick, lag: pan + flick };
}

export const CANDIDATES = [];
for (const minCutoff of [0.2, 0.3, 0.45, 0.6, 1.0, 1.5]) for (const beta of [5, 10, 15, 18, 20, 22, 25, 40, 60]) CANDIDATES.push({ minCutoff, beta, dCutoff: 1.0 });

// Rule (R99): the lowest total lag whose rest jitter does not exceed the reference's.
export function choose(reference) {
  const ref = measure(reference);
  const rows = CANDIDATES.map((p) => ({ p, ...measure(p) }));
  const ok = rows.filter((r) => r.jitter <= ref.jitter + 1e-12).sort((a, b) => a.lag - b.lag);
  return { ref, rows, best: ok[0] || { p: reference, ...ref } };
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const step4 = { minCutoff: 0.6, beta: 15, dCutoff: 1.0 };
  const { ref, rows, best } = choose(step4);
  const f = (v) => (v * 1000).toFixed(3);
  console.log('params (minCutoff, beta) | rest RMS jitter e-3 | pan lag e-3 | flick lag e-3 | total lag e-3');
  console.log(`STEP 4 (0.6, 15)         | ${f(ref.jitter)} | ${f(ref.pan)} | ${f(ref.flick)} | ${f(ref.lag)}`);
  for (const r of rows) console.log(`(${r.p.minCutoff}, ${r.p.beta})`.padEnd(25) + `| ${f(r.jitter)}${r.jitter > ref.jitter ? ' (worse)' : ''} | ${f(r.pan)} | ${f(r.flick)} | ${f(r.lag)}`);
  console.log(`CHOSEN: (${best.p.minCutoff}, ${best.p.beta}) jitter ${f(best.jitter)} lag ${f(best.lag)}`);
}
