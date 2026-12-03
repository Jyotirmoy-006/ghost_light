// Ghost Light — R59/R60: the plaque decoration must not modify the quiet zone or the
// marker, and must not make synthetic detection worse (real js-aruco2 + real solver).
// Synthetic results are NOT proof that real phones work.

import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { plaqueRects, PLAQUE_STYLE } from '../shared/plaque.js';
import { quietZoneRects } from '../shared/ui-layout.js';
import { renderSealScene, sealLayoutForScreen } from './helpers/synthetic-camera.js';
import { screen, buildCamera, POSES, CONDITIONS, RESOLUTIONS } from './helpers/dictionary-compare.js';
import { compare, decorations } from './helpers/decoration-report.js';
import { relativeLuminance } from '../shared/contrast.js';

test('plaque rects never intersect a quiet zone (any laptop aspect)', () => {
  fc.assert(fc.property(fc.double({ min: 1.2, max: 2.5, noNaN: true }), (aspect) => {
    const zones = quietZoneRects(aspect);
    for (const p of plaqueRects(aspect)) {
      const z = zones.find((q) => q.id === p.id);
      for (const r of p.rects) {
        // a plaque rect may SURROUND the quiet zone (it is painted first, then covered),
        // but every painted pixel left visible must lie outside it: check that the rect
        // either contains the quiet zone entirely (frame body) or does not touch it (grain).
        const rx = r.x * aspect, rw = r.w * aspect;
        const contains = rx <= z.x && r.y <= z.y && rx + rw >= z.x + z.w && r.y + r.h >= z.y + z.h;
        const disjoint = rx + rw <= z.x || rx >= z.x + z.w || r.y + r.h <= z.y || r.y >= z.y + z.h;
        if (!contains && !disjoint) return false;
      }
    }
    return true;
  }), { numRuns: 200 });
});

test('plaque colours are dark and low-contrast (no bright rings)', () => {
  for (const s of PLAQUE_STYLE) {
    const L = relativeLuminance(s.rgb);
    assert.ok(L < 0.04, `${s.name} too bright: L=${L.toFixed(3)}`);
  }
});

test('rendering the plaque leaves the quiet zone and marker pixels identical', () => {
  const camera = buildCamera(POSES[0]);
  const seals = sealLayoutForScreen(screen);
  const plain = renderSealScene({ imgW: 720, imgH: 1280, screen, camera, sealDefs: seals, background: 70 });
  const deco = renderSealScene({ imgW: 720, imgH: 1280, screen, camera, sealDefs: seals, background: 70, decorations: decorations() });
  let changedInside = 0, changedOutside = 0;
  for (let i = 0; i < plain.data.length; i += 4) {
    const same = plain.data[i] === deco.data[i] && plain.data[i + 1] === deco.data[i + 1] && plain.data[i + 2] === deco.data[i + 2];
    if (same) continue;
    // any change must be on a pixel the seal render did not paint (white 235 / black 20)
    if (plain.data[i] === 235 || plain.data[i] === 20) changedInside++; else changedOutside++;
  }
  assert.equal(changedInside, 0, 'quiet zone / marker pixels must be unmodified');
  assert.ok(changedOutside > 1000, 'the plaque must actually be rendered (test validity)');
});

test('R60: detection with the plaque is not worse than without (720p + 1080p, two room brightnesses)', () => {
  const poses = POSES.filter((p) => ['1m front', '1m yaw+30', '1m yaw-30', '1.5m yaw+30'].includes(p.name));
  const conditions = CONDITIONS.filter((c) => ['clean', 'blur1', 'noise8', 'blur1+noise6', 'blur3', 'noise30'].includes(c.name));
  const rows = compare({ poses, conditions, resolutions: RESOLUTIONS });
  for (const r of rows) {
    const f = (t) => `${t.solved}/${t.n} solved, seals ${(t.seals / t.n).toFixed(2)}, err ${t.solved ? (t.err / t.solved * 100).toFixed(2) : '—'}%H`;
    console.log(`[decoration] ${r.background} ${r.res}: before ${f(r.plain)} | after ${f(r.decorated)}`);
    assert.ok(r.decorated.solved >= r.plain.solved, 'views solved must not drop');
    assert.ok(r.decorated.seals >= r.plain.seals, 'seals detected must not drop');
    const ea = r.plain.solved ? r.plain.err / r.plain.solved : 0;
    const eb = r.decorated.solved ? r.decorated.err / r.decorated.solved : 0;
    assert.ok(eb <= ea * 1.05 + 1e-4, `aim error must not grow: ${eb} vs ${ea}`);
    for (const p of r.pairs) {
      assert.ok((p.decorated?.seen ?? 0) >= (p.plain?.seen ?? 0), `${r.res} ${p.pose} ${p.cond}: seals dropped with plaque`);
    }
  }
});
