// Ghost Light — integration test: synthetic perspective camera images containing the REAL
// markers, fed to the REAL js-aruco2 detector and the REAL solver, with the PRODUCTION
// acceptance policy (shared/seals.js). The projection used to grade comes from
// test/helpers/synthetic-camera.js, which is independent of the solver.
// STATED ASSUMPTION: 15.6-inch 16:9 laptop (0.3445 x 0.1938 m); portrait phone camera with
// ~60 degree vertical FOV (typical mid-range device; NOT measured on the Nothing Phone (3a)).
// Synthetic results are NOT proof that real phones work.

import test from 'node:test';
import assert from 'node:assert/strict';
import jsAruco from 'js-aruco2';
import { solveAim } from '../shared/homography.js';
import { DEFAULT_DICTIONARY, DICTIONARIES, acceptMarkers, sealLayout, SEAL_SIZE_H } from '../shared/seals.js';
import { renderSealScene, projectedMarkerPx, sealLayoutForScreen } from './helpers/synthetic-camera.js';
import { screen, buildCamera, POSES, CONDITIONS, RESOLUTIONS, runCase } from './helpers/dictionary-compare.js';

const AR = jsAruco.AR;
const RES720 = RESOLUTIONS[0], RES1080 = RESOLUTIONS[1];
const pose = (name) => POSES.find((p) => p.name === name);
const cond = (name) => CONDITIONS.find((c) => c.name === name);

function prod(res, p, c, dict = DEFAULT_DICTIONARY, size = SEAL_SIZE_H) {
  // maxHamming undefined => production acceptance policy from shared/seals.js
  return runCase({ dict, size, res, pose: p, cond: c, maxHamming: undefined });
}

test('integration: seal layout is the corrected one (right seals at the right edge)', () => {
  const aspect = screen.w / screen.h;
  const seals = sealLayout(aspect);
  const tr = seals[1].corners[1];
  assert.ok(tr.x > 0.9, `TR seal right edge must be near the right edge, got x=${tr.x.toFixed(3)}`);
  const synth = sealLayoutForScreen(screen);
  assert.deepEqual(synth.map((s) => s.corners), seals.map((s) => s.corners));
});

test('integration: production pipeline recovers aim at 1 m front and ~30 deg, 720p and 1080p', () => {
  let worst = 0;
  for (const res of [RES720, RES1080]) {
    for (const name of ['1m front', '1m yaw+30', '1m yaw-30', '0.75m roll']) {
      for (const cname of ['clean', 'blur1', 'noise8', 'blur1+noise6']) {
        const r = prod(res, pose(name), cond(cname));
        assert.ok(r, `${res.label} ${name} ${cname}: view must render`);
        assert.ok(r.seen >= 2, `${res.label} ${name} ${cname}: expected >= 2 seals, got ${r.seen}`);
        assert.ok(r.aim, `${res.label} ${name} ${cname}: solver must produce an aim`);
        worst = Math.max(worst, r.err);
        console.log(`[integration] ${DEFAULT_DICTIONARY} ${res.label} ${name} ${cname}: seals ${r.seen}/4 ` +
          `h[${r.hamming}] aimErr ${(r.err * 100).toFixed(2)}%H`);
      }
    }
  }
  console.log(`[integration] worst aim error: ${(worst * 100).toFixed(2)}% of viewport height`);
  // Acceptance: under 2% of viewport height (target radius is 7.5%).
  assert.ok(worst < 0.02, `worst error too high: ${(worst * 100).toFixed(2)}%`);
});

test('integration: dictionary choice — default is at least as reliable as the alternative at 1 m / 30 deg', () => {
  const alt = Object.keys(DICTIONARIES).find((d) => d !== DEFAULT_DICTIONARY);
  for (const res of [RES720, RES1080]) {
    let solvedDefault = 0, solvedAlt = 0, cases = 0;
    for (const name of ['1m front', '1m yaw+30', '1m yaw-30']) {
      for (const c of CONDITIONS) {
        const a = prod(res, pose(name), c, DEFAULT_DICTIONARY);
        const b = prod(res, pose(name), c, alt);
        cases++;
        if (a && a.aim) solvedDefault++;
        if (b && b.aim) solvedAlt++;
      }
    }
    console.log(`[integration] ${res.label} 1m/30deg: ${DEFAULT_DICTIONARY} solved ${solvedDefault}/${cases}, ${alt} solved ${solvedAlt}/${cases}`);
    assert.ok(solvedDefault >= solvedAlt, `${DEFAULT_DICTIONARY} must be >= ${alt} at ${res.label}`);
  }
});

test('integration: low-contrast + blur fails closed (AIM LOST, never a wrong aim)', () => {
  const r = prod(RES720, pose('1m front'), cond('lowcontrast+blur2'));
  console.log(`[integration] lowcontrast+blur2 720p: seals ${r ? r.seen : 'n/a'} aim ${r && r.aim ? 'yes' : 'null'}`);
  if (r && r.aim) assert.ok(r.err < 0.02, 'if an aim is produced it must be accurate');
});

test('integration: smallest reliably-detected marker size (pixels), production policy', () => {
  let lastReliable = null, firstUnreliable = null;
  for (const d of [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0]) {
    for (const res of [RES720]) {
      const p = { name: `${d}m`, d, yaw: 0, pitch: 0, roll: 0 };
      const r = prod(res, p, cond('clean'));
      if (!r) continue;
      const camera = buildCamera(p);
      const px = projectedMarkerPx(camera, screen, sealLayoutForScreen(screen)[0], res.w, res.h);
      const reliable = r.seen >= 2 && r.aim && r.err < 0.02;
      console.log(`[integration] ${res.label} d=${d}m markerPx=${px.toFixed(1)} seals=${r.seen} reliable=${!!reliable}`);
      if (reliable && firstUnreliable === null) lastReliable = { d, px };
      else if (!reliable && firstUnreliable === null) firstUnreliable = { d, px };
    }
  }
  assert.ok(lastReliable, 'some distance must detect reliably');
  console.log(`[integration] smallest reliably detected marker side (before first failure): ${lastReliable.px.toFixed(1)} px at ${lastReliable.d} m (720p)`);
  console.log(`[integration] first unreliable: ${firstUnreliable ? firstUnreliable.px.toFixed(1) + ' px at ' + firstUnreliable.d + ' m' : 'not reached'}`);
});

test('integration: a marker with a wrong id never produces aim (real detector)', () => {
  // Render the scene with ids the host never shows; the gun's seal table is the real one.
  const res = RES720;
  const camera = buildCamera(pose('1m front'));
  const wrong = sealLayoutForScreen(screen, { ids: [11, 41, 71, 101] });
  const shot = renderSealScene({ imgW: res.w, imgH: res.h, screen, camera, sealDefs: wrong });
  assert.ok(shot.ok);
  const det = new AR.Detector({ dictionaryName: DEFAULT_DICTIONARY });
  const markers = det.detect({ width: res.w, height: res.h, data: shot.data });
  assert.ok(markers.length >= 2, 'the wrong-id markers themselves must be detected (test validity)');
  const real = sealLayout(screen.w / screen.h);
  const { accepted, pairs } = acceptMarkers(markers, real, DEFAULT_DICTIONARY);
  assert.equal(accepted.length, 0);
  assert.equal(solveAim(pairs, { x: res.w / 2, y: res.h / 2 }), null);
});
