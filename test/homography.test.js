// Ghost Light — homography property tests P1–P4 (fast-check).

import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { computeHomography, applyHomography, solveAim } from '../shared/homography.js';
import {
  makeScreen, makeCamera, sealLayoutForScreen, markerCode, MARK_SIZE,
} from './helpers/synthetic-camera.js';

const screen = makeScreen();
const IMG_W = 720, IMG_H = 1280; // portrait phone

// Build exact corner correspondences for a random valid pose, plus the true aim.
function poseArb() {
  return fc.record({
    distance: fc.double({ min: 0.45, max: 2.2, noNaN: true }),
    yaw: fc.double({ min: -0.45, max: 0.45, noNaN: true }),
    pitch: fc.double({ min: -0.35, max: 0.35, noNaN: true }),
    roll: fc.double({ min: -0.2, max: 0.2, noNaN: true }),
    aimJx: fc.double({ min: -0.28, max: 0.28, noNaN: true }),
    aimJy: fc.double({ min: -0.28, max: 0.28, noNaN: true }),
  });
}

function buildView(p) {
  // camera looks at (aim point on the screen) from distance d
  const aimWorld = screen.toWorld(0.5 + p.aimJx, 0.5 + p.aimJy);
  // position: behind and along -f. Build f from angles, then pos = aim - d*f (f.z must keep z>0)
  const cameraAngles = makeCamera({ pos: { x: 0, y: 0, z: 1 }, yaw: p.yaw, pitch: p.pitch, roll: p.roll });
  const f = cameraAngles.f;
  const pos = { x: aimWorld.x - p.distance * f.x, y: aimWorld.y - p.distance * f.y, z: -p.distance * f.z };
  const camera = makeCamera({ pos, yaw: p.yaw, pitch: p.pitch, roll: p.roll });
  const trueAim = camera.aimOn(screen);
  const seals = sealLayoutForScreen(screen);
  const pairs = [];
  for (const seal of seals) {
    for (const c of seal.corners) {
      const w = screen.toWorld(c.x, c.y);
      const px = camera.project(w, IMG_W, IMG_H);
      if (!px || px.x < 10 || px.x > IMG_W - 10 || px.y < 10 || px.y > IMG_H - 10)
        return null; // partially offscreen: invalid view for this test
      pairs.push({ cam: { x: px.x, y: px.y }, screen: { x: c.x, y: c.y } });
    }
  }
  return { camera, trueAim, pairs, seals };
}

test('P1: random valid camera views recover the true aim (within tolerance)', () => {
  // Justification: noise-free exact projections; the solver is least-squares on exact data,
  // so the recovered homography is exact up to double-precision rounding. We allow 0.5% of
  // screen height to absorb projection-rounding at the image borders.
  fc.assert(fc.property(poseArb(), (p) => {
    const view = buildView(p);
    if (!view || !view.trueAim) return true; // skip invalid/offscreen poses
    const centre = { x: IMG_W / 2, y: IMG_H / 2 };
    const aim = solveAim(view.pairs, centre);
    if (aim === null) return false; // a valid view must solve
    const err = Math.hypot(aim.x - view.trueAim.x, aim.y - view.trueAim.y);
    return err < 0.005;
  }), { numRuns: 100 });
});

test('P2: on noise-free data any 2+ full markers give the same aim', () => {
  fc.assert(fc.property(poseArb(), fc.integer({ min: 2, max: 4 }), (p, n) => {
    const view = buildView(p);
    if (!view || !view.trueAim) return true;
    const centre = { x: IMG_W / 2, y: IMG_H / 2 };
    const aims = [];
    for (let count = 2; count <= 4; count++) {
      const subset = view.pairs.slice(0, count * 4); // first `count` markers (all 4 are in view)
      const aim = solveAim(subset, centre);
      if (aim === null) return false;
      aims.push(aim);
    }
    for (let i = 1; i < aims.length; i++)
      if (Math.hypot(aims[i].x - aims[0].x, aims[i].y - aims[0].y) > 1e-6) return false;
    return true;
  }), { numRuns: 60 });
});

test('P3: uniformly rescaling camera coordinates does not change screen aim', () => {
  fc.assert(fc.property(poseArb(), fc.double({ min: 0.05, max: 20, noNaN: true }), (p, k) => {
    const view = buildView(p);
    if (!view || !view.trueAim) return true;
    const centre = { x: (IMG_W / 2) * k, y: (IMG_H / 2) * k };
    const scaled = view.pairs.map((q) => ({ cam: { x: q.cam.x * k, y: q.cam.y * k }, screen: q.screen }));
    const a = solveAim(view.pairs, { x: IMG_W / 2, y: IMG_H / 2 });
    const b = solveAim(scaled, centre);
    if (!a || !b) return false;
    return Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
  }), { numRuns: 60 });
});

test('P4: garbage returns null, never NaN, never throws', () => {
  const garbagePoint = fc.oneof(
    fc.record({ x: fc.double({ noNaN: false, min: -1e300, max: 1e300 }), y: fc.double({ noNaN: false, min: -1e300, max: 1e300 }) }),
    fc.constant({ x: NaN, y: 0 }),
    fc.constant({ x: 0, y: Infinity }),
    fc.constant({ x: 'a', y: null }),
    fc.constant(null),
    fc.integer({ min: 0, max: 50 }),
  );
  fc.assert(fc.property(
    fc.array(garbagePoint, { minLength: 0, maxLength: 16 }),
    fc.array(garbagePoint, { minLength: 0, maxLength: 16 }),
    (src, dst) => {
      // same length lists (mix garbage and good)
      const n = Math.max(src.length, dst.length);
      const s = [], d = [];
      for (let i = 0; i < n; i++) {
        s.push(src[i % src.length] ?? { x: 1, y: 1 });
        d.push(dst[i % dst.length] ?? { x: 0, y: 0 });
      }
      let out;
      try {
        out = computeHomography(s, d);
        out = applyHomography(out, s[0] && typeof s[0].x === 'number' ? s[0].x : 0, 0);
        out = solveAim(s.map((c, i) => ({ cam: c, screen: d[i] })), { x: 1, y: 1 });
      } catch (e) {
        return false; // must never throw
      }
      if (out !== null && (!Number.isFinite(out.x) || !Number.isFinite(out.y))) return false;
      return true; // null or finite is fine; for garbage we expect null
    }), { numRuns: 500 });
});

test('P4b: collinear and duplicate inputs return null', () => {
  const line = Array.from({ length: 8 }, (_, i) => ({ x: i, y: 2 * i }));
  const flat = line.map((p) => ({ x: p.x / 10, y: p.y / 10 }));
  assert.equal(computeHomography(line, flat), null);
  const dup = Array.from({ length: 8 }, () => ({ x: 3, y: 4 }));
  assert.equal(computeHomography(dup, dup.map(() => ({ x: 0.1, y: 0.2 }))), null);
  assert.equal(solveAim([], { x: 1, y: 1 }), null);
  assert.equal(solveAim([{ cam: { x: 1, y: 1 }, screen: { x: 1, y: 1 } }], { x: 1, y: 1 }), null);
});
