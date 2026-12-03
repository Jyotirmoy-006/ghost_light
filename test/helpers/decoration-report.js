// Before/after detection with the plaque decoration rendered (R60).
// node test/helpers/decoration-report.js   (also used by test/decoration.test.js)
// Real js-aruco2 detector + real solver + production acceptance; synthetic, NOT a phone.

import { POSES, CONDITIONS, RESOLUTIONS, runCase, screen } from './dictionary-compare.js';
import { plaqueRects } from '../../shared/plaque.js';
import { DEFAULT_DICTIONARY, SEAL_SIZE_H } from '../../shared/seals.js';

export const BACKGROUNDS = [
  { name: 'dark room (30)', value: 30 },
  { name: 'ambient room (70)', value: 70 },
];

export function decorations(opts) {
  return plaqueRects(screen.w / screen.h, opts).flatMap((p) => p.rects.map(({ x, y, w, h, rgb }) => ({ x, y, w, h, rgb })));
}

export function compare({ decor = decorations(), resolutions = RESOLUTIONS, poses = POSES, conditions = CONDITIONS, backgrounds = BACKGROUNDS, quietFrac } = {}) {
  const rows = [];
  for (const bg of backgrounds) for (const res of resolutions) {
    const acc = { plain: { solved: 0, seals: 0, err: 0, n: 0 }, decorated: { solved: 0, seals: 0, err: 0, n: 0 }, pairs: [] };
    for (const pose of poses) for (const cond of conditions) {
      const base = { dict: DEFAULT_DICTIONARY, size: SEAL_SIZE_H, res, pose, cond, maxHamming: undefined, background: bg.value, quietFrac };
      const a = runCase(base);
      const b = runCase({ ...base, decorations: decor });
      for (const [k, r] of [['plain', a], ['decorated', b]]) {
        acc[k].n++;
        if (!r) continue;
        acc[k].seals += r.seen;
        if (r.aim) { acc[k].solved++; acc[k].err += r.err; }
      }
      acc.pairs.push({ pose: pose.name, cond: cond.name, plain: a, decorated: b });
    }
    rows.push({ background: bg.name, res: res.label, ...acc });
  }
  return rows;
}

function fmt(t) {
  return `${t.solved}/${t.n} solved, seals ${(t.seals / t.n).toFixed(2)}/4, mean err ${t.solved ? (t.err / t.solved * 100).toFixed(2) + '%H' : '—'}`;
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  for (const r of compare()) {
    console.log(`${r.background} ${r.res}`);
    console.log(`  before (no plaque): ${fmt(r.plain)}`);
    console.log(`  after  (plaque)   : ${fmt(r.decorated)}`);
    const worse = r.pairs.filter((p) => (p.plain?.aim ? 1 : 0) > (p.decorated?.aim ? 1 : 0) || (p.plain?.seen ?? 0) > (p.decorated?.seen ?? 0));
    if (worse.length) console.log(`  WORSE in: ${worse.map((p) => `${p.pose}/${p.cond} (${p.plain?.seen}->${p.decorated?.seen})`).join(', ')}`);
  }
}
