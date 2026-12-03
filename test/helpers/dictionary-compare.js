// Ghost Light — dictionary comparison harness (shared by the test and the report script).
// Uses the REAL js-aruco2 detector and the REAL solver; projection/render are independent.
// Synthetic results are NOT proof that real phones work.

import jsAruco from 'js-aruco2';
import { solveAim } from '../../shared/homography.js';
import { acceptMarkers as acceptShared } from '../../shared/seals.js';
import {
  makeScreen, makeCamera, sealLayoutForScreen, renderSealScene,
} from './synthetic-camera.js';

const AR = jsAruco.AR;
export const screen = makeScreen(0.3445, 0.1938); // 15.6" 16:9 laptop

// Seeded PRNG so noise cases are reproducible.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const RESOLUTIONS = [
  { label: '720p', w: 720, h: 1280 },
  { label: '1080p', w: 1080, h: 1920 },
];

// STATED ASSUMPTION: portrait phone camera, ~60 degree vertical FOV (see test file).
export const POSES = [
  { name: '1m front', d: 1.0, yaw: 0, pitch: 0, roll: 0 },
  { name: '1m yaw+30', d: 1.0, yaw: 0.52, pitch: -0.05, roll: 0 },
  { name: '1m yaw-30', d: 1.0, yaw: -0.52, pitch: 0.05, roll: 0 },
  { name: '0.75m roll', d: 0.75, yaw: 0.1, pitch: 0, roll: 0.05 },
  { name: '1.25m front', d: 1.25, yaw: 0, pitch: 0, roll: 0 },
  { name: '1.5m yaw+30', d: 1.5, yaw: 0.52, pitch: 0, roll: 0 },
];
export const CONDITIONS = [
  { name: 'clean', blur: 0, noise: 0 },
  { name: 'blur1', blur: 1, noise: 0 },
  { name: 'noise8', blur: 0, noise: 8 },
  { name: 'blur1+noise6', blur: 1, noise: 6 },
  // stress cases (added because the mild cases above do not separate the dictionaries)
  { name: 'blur3', blur: 3, noise: 0 },
  { name: 'noise30', blur: 0, noise: 30 },
  { name: 'blur2+noise20', blur: 2, noise: 20 },
  { name: 'lowcontrast+blur2', blur: 2, noise: 10, white: 150, black: 70 },
];

export function buildCamera(pose, aimNorm = { x: 0.5, y: 0.5 }) {
  const aimWorld = screen.toWorld(aimNorm.x, aimNorm.y);
  const tmp = makeCamera({ pos: { x: 0, y: 0, z: 1 }, yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll });
  const f = tmp.f;
  const pos = { x: aimWorld.x - pose.d * f.x, y: aimWorld.y - pose.d * f.y, z: -pose.d * f.z };
  return makeCamera({ pos, yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll });
}

// Acceptance policy under evaluation: known ids only, hamming <= maxHamming, dedupe per id
// (lowest hamming wins), solver requires >= 2 markers (8 pairs) and RMS < 0.02.
// With maxHamming === undefined, the production policy (shared/seals.js) is used verbatim.
export function acceptMarkers(markers, seals, maxHamming, dict) {
  if (maxHamming === undefined) return acceptShared(markers, seals, dict);
  const known = new Map(seals.map((s) => [s.id, s]));
  const best = new Map();
  for (const m of markers) {
    if (!known.has(m.id)) continue;
    if ((m.hammingDistance ?? 99) > maxHamming) continue;
    const prev = best.get(m.id);
    if (!prev || m.hammingDistance < prev.hammingDistance) best.set(m.id, m);
  }
  const pairs = [];
  for (const m of best.values()) {
    const seal = known.get(m.id);
    for (let i = 0; i < 4; i++)
      pairs.push({ cam: { x: m.corners[i].x, y: m.corners[i].y }, screen: { x: seal.corners[i].x, y: seal.corners[i].y } });
  }
  return { accepted: [...best.values()].map((m) => ({ ...m, hd: m.hammingDistance })), pairs };
}

// Run one view. Returns null if the view cannot be rendered (seals outside the FOV).
export function runCase({ dict, size, res, pose, cond, maxHamming, seed = 1, ids, decorations = [], background, quietFrac }) {
  const seals = sealLayoutForScreen(screen, { size, dict, ids, ...(quietFrac != null ? { quietFrac } : {}) });
  const camera = buildCamera(pose);
  const trueAim = camera.aimOn(screen);
  const shot = renderSealScene({
    imgW: res.w, imgH: res.h, screen, camera, sealDefs: seals, decorations,
    ...(background != null ? { background } : {}),
    blur: cond.blur, noise: cond.noise, rng: mulberry32(seed),
    ...(cond.white != null ? { white: cond.white } : {}),
    ...(cond.black != null ? { black: cond.black } : {}),
  });
  if (!shot.ok || !trueAim) return null;
  const detector = new AR.Detector({ dictionaryName: dict });
  const markers = detector.detect({ width: res.w, height: res.h, data: shot.data });
  const { accepted, pairs } = acceptMarkers(markers, seals, maxHamming, dict);
  const aim = solveAim(pairs, { x: res.w / 2, y: res.h / 2 });
  return {
    raw: markers.length,
    seen: accepted.length,
    hamming: accepted.map((m) => m.hd),
    aim,
    trueAim,
    err: aim ? Math.hypot(aim.x - trueAim.x, aim.y - trueAim.y) : null,
  };
}
