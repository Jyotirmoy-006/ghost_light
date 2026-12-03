// Ghost Light — integration test: synthetic perspective camera images containing the REAL
// markers, fed to the REAL js-aruco2 detector and the REAL solver.
// The projection used to grade comes from test/helpers/synthetic-camera.js, which is
// independent of the solver. Synthetic results are NOT proof that real phones work.

import test from 'node:test';
import assert from 'node:assert/strict';
import jsAruco from 'js-aruco2';
import { solveAim } from '../shared/homography.js';
import {
  makeScreen, makeCamera, sealLayoutForScreen, renderSealScene, projectedMarkerPx,
} from './helpers/synthetic-camera.js';

const AR = jsAruco.AR;
const detector = new AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12' });

const screen = makeScreen(0.3445, 0.1938); // 15.6-inch 16:9 laptop
const seals = sealLayoutForScreen(screen);
// STATED ASSUMPTION: portrait phone camera with ~60 degree vertical FOV (typical mid-range
// device), 720x1280 processing image, held ~1 metre from the laptop screen.
const IMG_W = 720, IMG_H = 1280;

function buildCamera(pose) {
  const aimWorld = screen.toWorld(pose.ax, pose.ay);
  const tmp = makeCamera({ pos: { x: 0, y: 0, z: 1 }, yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll });
  const f = tmp.f;
  const pos = { x: aimWorld.x - pose.d * f.x, y: aimWorld.y - pose.d * f.y, z: -pose.d * f.z };
  return makeCamera({ pos, yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll });
}

function runView(pose, { blur = 0, noise = 0, white = 235, black = 20 } = {}) {
  const camera = buildCamera(pose);
  const trueAim = camera.aimOn(screen);
  if (!trueAim) return null;
  const shot = renderSealScene({
    imgW: IMG_W, imgH: IMG_H, screen, camera, sealDefs: seals,
    blur, noise, white, black,
  });
  if (!shot.ok) return null;
  const markers = detector.detect({ width: IMG_W, height: IMG_H, data: shot.data });
  const sealIds = new Set(seals.map((s) => s.id));
  // same acceptance and dedupe rule as the gun: known ids, hamming <= 10, best per id
  const best = new Map();
  for (const m of markers) {
    if (!sealIds.has(m.id) || (m.hammingDistance ?? 0) > 10) continue;
    const prev = best.get(m.id);
    if (!prev || m.hammingDistance < prev.hammingDistance) best.set(m.id, m);
  }
  const pairs = [];
  let correct = 0;
  for (const m of best.values()) {
    correct++;
    const seal = seals.find((s) => s.id === m.id);
    for (let i = 0; i < 4; i++)
      pairs.push({ cam: { x: m.corners[i].x, y: m.corners[i].y }, screen: { x: seal.corners[i].x, y: seal.corners[i].y } });
  }
  const aim = solveAim(pairs, { x: IMG_W / 2, y: IMG_H / 2 });
  return { markers: correct, rawMarkers: markers.length, pairs: pairs.length, aim, trueAim,
    aimErr: aim && trueAim ? Math.hypot(aim.x - trueAim.x, aim.y - trueAim.y) : null,
    markerPx: projectedMarkerPx(camera, screen, seals[0], IMG_W, IMG_H) };
}

const POSES = [
  { d: 1.0, yaw: 0, pitch: 0, roll: 0, ax: 0.5, ay: 0.5 },      // 1 m, straight on
  { d: 1.0, yaw: 0.15, pitch: -0.05, roll: 0, ax: 0.5, ay: 0.5 },
  { d: 1.0, yaw: -0.15, pitch: 0.05, roll: 0, ax: 0.5, ay: 0.5 },
  { d: 1.0, yaw: 0.52, pitch: -0.05, roll: 0, ax: 0.5, ay: 0.5 }, // ~30 deg left block
  { d: 1.0, yaw: -0.52, pitch: 0.05, roll: 0, ax: 0.5, ay: 0.5 }, // ~30 deg right block
  { d: 0.75, yaw: 0.1, pitch: 0, roll: 0.05, ax: 0.5, ay: 0.5 },
  { d: 0.5, yaw: 0, pitch: 0, roll: 0.05, ax: 0.5, ay: 0.5 },
  // report-only: aiming far off centre while standing 30 deg off pushes the far seals
  // out of the portrait field of view; the spec-default 720p pipeline is marginal there.
  { d: 1.0, yaw: 0.3, pitch: -0.1, roll: 0.05, ax: 0.35, ay: 0.55, reportOnly: true },
  { d: 1.0, yaw: -0.3, pitch: 0.15, roll: -0.05, ax: 0.65, ay: 0.45, reportOnly: true },
];

test('integration: clean renders — detector + solver recover the aim', () => {
  let worst = 0;
  for (const pose of POSES) {
    const r = runView(pose);
    if (!r) {
      if (pose.reportOnly) { console.log(`[integration] REPORT-ONLY d=${pose.d}m yaw=${pose.yaw.toFixed(2)}: seals partially outside the portrait FOV`); continue; }
      assert.fail('view must render');
    }
    if (pose.reportOnly) {
      console.log(`[integration] REPORT-ONLY d=${pose.d}m yaw=${pose.yaw.toFixed(2)} good=${r.markers} ` +
        `aimErr=${r.aimErr != null ? (r.aimErr * 100).toFixed(2) + '%' : 'N/A'} (720p processing is marginal off-axis; use high-res mode)`);
      continue;
    }
    assert.ok(r.markers >= 2, `expected >= 2 markers, got ${r.markers}`);
    assert.ok(r.aim, `solver must produce an aim (markers=${r.markers})`);
    const errH = r.aimErr;
    worst = Math.max(worst, errH);
    console.log(`[integration] d=${pose.d}m yaw=${pose.yaw.toFixed(2)} markers=${r.markers} ` +
      `markerPx=${r.markerPx.toFixed(1)} aimErr=${(errH * 100).toFixed(2)}% of viewport height`);
  }
  console.log(`[integration] worst clean-render aim error: ${(worst * 100).toFixed(2)}% of viewport height`);
  // Detector corner quantisation is ~1-2 px; acceptance: under 2% of viewport height clean.
  assert.ok(worst < 0.02, `worst error too high: ${(worst * 100).toFixed(2)}%`);
});

test('integration: high-res processing (1080p) covers the 1 m / 30-degree block geometry', () => {
  // same phone assumption, but 1920x1080 capture processed at full width
  const camera = buildCamera({ d: 1.0, yaw: 0.52, pitch: -0.05, roll: 0, ax: 0.5, ay: 0.5 });
  const trueAim = camera.aimOn(screen);
  const shot = renderSealScene({ imgW: 1080, imgH: 1920, screen, camera, sealDefs: seals });
  if (!shot.ok) { console.log('[integration] 1080p render offscreen'); return; }
  const det = new AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12' });
  const markers = det.detect({ width: 1080, height: 1920, data: shot.data });
  const sealIds = new Set(seals.map((s) => s.id));
  const best = new Map();
  for (const m of markers) {
    if (!sealIds.has(m.id) || (m.hammingDistance ?? 0) > 10) continue;
    const prev = best.get(m.id);
    if (!prev || m.hammingDistance < prev.hammingDistance) best.set(m.id, m);
  }
  console.log(`[integration] 1080p yaw=0.52 good=${best.size} (raw ${markers.length})`);
  assert.ok(best.size >= 2, `high-res should detect >= 2, got ${best.size}`);
  const pairs = [];
  for (const m of best.values()) {
    const seal = seals.find((s) => s.id === m.id);
    for (let i = 0; i < 4; i++)
      pairs.push({ cam: { x: m.corners[i].x, y: m.corners[i].y }, screen: { x: seal.corners[i].x, y: seal.corners[i].y } });
  }
  const aim = solveAim(pairs, { x: 540, y: 960 });
  assert.ok(aim, 'high-res solver must produce aim');
  const errH = Math.hypot(aim.x - trueAim.x, aim.y - trueAim.y);
  console.log(`[integration] 1080p aimErr=${(errH * 100).toFixed(2)}% of viewport height`);
  assert.ok(errH < 0.02);
});

test('integration: blur and noise cases', () => {
  const cases = [
    { blur: 1, noise: 0 },
    { blur: 0, noise: 8 },
    { blur: 1, noise: 6 },
  ];
  for (const c of cases) {
    const r = runView(POSES[0], c);
    assert.notEqual(r, null, 'view must render');
    console.log(`[integration] blur=${c.blur} noise=${c.noise} -> markers=${r.markers} ` +
      `aimErr=${r.aim ? (Math.hypot(r.aim.x - r.trueAim.x, r.aim.y - r.trueAim.y) * 100).toFixed(2) : 'N/A'}%`);
    if (r.markers >= 2) {
      assert.ok(r.aim, 'with >= 2 markers the solver must answer');
      const errH = Math.hypot(r.aim.x - r.trueAim.x, r.aim.y - r.trueAim.y);
      assert.ok(errH < 0.10, `noisy error too high: ${(errH * 100).toFixed(2)}%`);
    }
  }
});

test('integration: smallest reliably-detected marker size (pixels)', () => {
  let lastReliable = null, firstUnreliable = null;
  for (const d of [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.25, 2.5, 3.0]) {
    const r = runView({ d, yaw: 0, pitch: 0, roll: 0, ax: 0.5, ay: 0.5 });
    if (!r) continue;
    const reliable = r.markers >= 2 && r.aimErr != null && r.aimErr < 0.02;
    console.log(`[integration] d=${d}m markerPx=${r.markerPx.toFixed(1)} markers=${r.markers} ` +
      `aimErr=${r.aimErr != null ? (r.aimErr * 100).toFixed(2) + '%' : 'N/A'} reliable=${reliable}`);
    if (reliable) lastReliable = { d, px: r.markerPx };
    else if (firstUnreliable === null) firstUnreliable = { d, px: r.markerPx };
  }
  assert.ok(lastReliable, 'some distance must detect reliably');
  console.log(`[integration] smallest reliably detected marker side: ${lastReliable.px.toFixed(1)} px (at ${lastReliable.d} m)`);
  console.log(`[integration] first unreliable marker side: ${firstUnreliable ? firstUnreliable.px.toFixed(1) + ' px (at ' + firstUnreliable.d + ' m)' : 'not reached'}`);
});
