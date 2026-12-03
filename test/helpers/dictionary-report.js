// Prints the dictionary comparison table: node test/helpers/dictionary-report.js
// SEAL_SIZE env (default 0.22). Synthetic results are NOT proof that real phones work.
import { POSES, CONDITIONS, RESOLUTIONS, runCase } from './dictionary-compare.js';
import { SEAL_QUIET_FRAC } from '../../shared/seals.js';

export const CONFIGS = [
  { dict: 'ARUCO_MIP_36h12', maxHamming: 10, label: 'MIP36 h<=10' },
  { dict: 'ARUCO_MIP_36h12', maxHamming: 4, label: 'MIP36 h<=4' },
  { dict: 'ARUCO', maxHamming: 0, label: 'ARUCO25 h=0' },
  { dict: 'ARUCO', maxHamming: 2, label: 'ARUCO25 h<=2' },
];
const SIZE = Number(process.env.SEAL_SIZE || 0.22);
const VERBOSE = process.env.VERBOSE === '1';

function key(...a) { return a.join('|'); }
const agg = new Map();
function add(k, r) {
  const t = agg.get(k) || { cases: 0, solved: 0, seen: 0, errSum: 0, hSum: 0, hN: 0 };
  t.cases++;
  if (r) {
    t.seen += r.seen;
    for (const h of r.hamming) { t.hSum += h; t.hN++; }
    if (r.aim) { t.solved++; t.errSum += r.err; }
  }
  agg.set(k, t);
}

console.log(`seal size ${(SIZE * 100).toFixed(0)}% of viewport height, quiet zone ${(SEAL_QUIET_FRAC * 100).toFixed(0)}% of side`);
console.log(`poses: ${POSES.map((p) => p.name).join(', ')}`);
console.log(`conditions per pose: ${CONDITIONS.map((c) => c.name).join(', ')}`);
for (const res of RESOLUTIONS) for (const pose of POSES) for (const cond of CONDITIONS) {
  for (const cfg of CONFIGS) {
    const r = runCase({ dict: cfg.dict, size: SIZE, res, pose, cond, maxHamming: cfg.maxHamming });
    add(key(cfg.label, res.label, 'all'), r);
    add(key(cfg.label, res.label, pose.name), r);
    if (VERBOSE) console.log(`${cfg.label} | ${res.label} | ${pose.name} | ${cond.name} | ` +
      (r ? `${r.seen}/4 raw ${r.raw} h[${r.hamming}] ${r.err != null ? (r.err * 100).toFixed(2) + '%H' : 'AIM LOST'}` : 'offscreen'));
  }
}

function fmt(t) {
  if (!t) return 'n/a';
  const err = t.solved ? (t.errSum / t.solved * 100).toFixed(2) + '%H' : '—';
  const h = t.hN ? (t.hSum / t.hN).toFixed(2) : '—';
  return `${t.solved}/${t.cases} solved, seals ${(t.seen / t.cases).toFixed(2)}, mean h ${h}, err ${err}`;
}

for (const res of RESOLUTIONS) {
  console.log(`\n== ${res.label} ==`);
  for (const pose of POSES) {
    console.log(`  ${pose.name}`);
    for (const cfg of CONFIGS) console.log(`    ${cfg.label.padEnd(13)} ${fmt(agg.get(key(cfg.label, res.label, pose.name)))}`);
  }
  console.log('  ALL POSES');
  for (const cfg of CONFIGS) console.log(`    ${cfg.label.padEnd(13)} ${fmt(agg.get(key(cfg.label, res.label, 'all')))}`);
}
