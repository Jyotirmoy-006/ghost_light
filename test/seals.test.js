// Ghost Light — seal layout and marker acceptance policy (R42, R43, R44).

import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {
  DICTIONARIES, DEFAULT_DICTIONARY, SEAL_IDS, SEAL_SIZE_H, sealLayout, sealExtentH, acceptMarkers, isDictionary,
} from '../shared/seals.js';
import { solveAim } from '../shared/homography.js';
import { PRESETS } from '../public/trial.js';
import { TARGET_RADIUS_H } from '../shared/hit-test.js';

const aspectArb = fc.double({ min: 1.25, max: 2.4, noNaN: true });

test('dictionary config: default exists; ARUCO 25-bit requires hamming 0', () => {
  assert.ok(isDictionary(DEFAULT_DICTIONARY));
  assert.equal(DICTIONARIES.ARUCO.maxHamming, 0);
  assert.ok(DICTIONARIES.ARUCO_MIP_36h12.maxHamming <= 4);
  assert.equal(isDictionary('ARUCO_4X4_1000'), false); // not shipped by js-aruco2 2.0.0
  assert.equal(SEAL_SIZE_H, 0.22);
});

test('layout: seals sit in the four corners, inside the viewport, for any aspect', () => {
  fc.assert(fc.property(aspectArb, (aspect) => {
    const s = sealLayout(aspect);
    const [tl, tr, bl, br] = s;
    for (const seal of s) {
      const o = seal.outer;
      if (o.x < 0 || o.y < 0 || o.x + o.w > 1 + 1e-9 || o.y + o.h > 1 + 1e-9) return false;
      // marker side is 22% of viewport height in height units
      const sideH = (seal.corners[1].x - seal.corners[0].x) * aspect;
      if (Math.abs(sideH - SEAL_SIZE_H) > 1e-9) return false;
    }
    return tl.corners[0].x < 0.25 && tr.corners[1].x > 0.75 && bl.corners[3].y > 0.75 && br.corners[2].x > 0.75;
  }), { numRuns: 200 });
});

test('layout: trial targets never overlap the seals (incl. quiet zone) for laptop aspects', () => {
  fc.assert(fc.property(aspectArb, (aspect) => {
    const seals = sealLayout(aspect);
    for (const p of PRESETS) {
      // circle centre in height units, radius in height units
      const cx = p.x * aspect, cy = p.y, r = TARGET_RADIUS_H;
      // circle must be fully on screen
      if (cx - r < 0 || cx + r > aspect || cy - r < 0 || cy + r > 1) return false;
      for (const s of seals) {
        const o = { x: s.outer.x * aspect, y: s.outer.y, w: s.outer.w * aspect, h: s.outer.h };
        const nx = Math.max(o.x, Math.min(cx, o.x + o.w));
        const ny = Math.max(o.y, Math.min(cy, o.y + o.h));
        if (Math.hypot(cx - nx, cy - ny) <= r) return false;
      }
    }
    return true;
  }), { numRuns: 300 });
});

test('layout: seal extent band matches the outer rectangles', () => {
  const s = sealLayout(16 / 9);
  assert.ok(Math.abs(s[0].outer.y + s[0].outer.h - sealExtentH()) < 1e-9);
});

// ---- acceptance policy ----
const seals = sealLayout(16 / 9);
function markerFor(seal, hd = 0, jitter = 0) {
  // fake detection: camera px = screen * 1000 (a pure similarity), corners in TL TR BR BL
  return { id: seal.id, hd, corners: seal.corners.map((c) => ({ x: c.x * 1000 + jitter, y: c.y * 1000 })) };
}
const centre = { x: 500, y: 500 };

test('acceptance: two correct seals produce aim; a wrong id never does (property)', () => {
  const ok = acceptMarkers([markerFor(seals[0]), markerFor(seals[3])], seals, DEFAULT_DICTIONARY);
  assert.equal(ok.accepted.length, 2);
  assert.ok(solveAim(ok.pairs, centre));
  const known = new Set(SEAL_IDS);
  fc.assert(fc.property(
    fc.array(fc.integer({ min: 0, max: 1022 }).filter((id) => !known.has(id)), { minLength: 1, maxLength: 8 }),
    fc.integer({ min: 0, max: 3 }),
    (wrongIds, which) => {
      // wrong-id markers placed at real seal geometry must contribute nothing
      const ms = wrongIds.map((id, i) => ({ ...markerFor(seals[(which + i) % 4]), id }));
      for (const dict of Object.keys(DICTIONARIES)) {
        const r = acceptMarkers(ms, seals, dict);
        if (r.accepted.length !== 0 || r.pairs.length !== 0) return false;
        if (solveAim(r.pairs, centre) !== null) return false;
        // one real seal + any number of wrong ids: still < 2 markers -> no aim
        const r2 = acceptMarkers([markerFor(seals[which]), ...ms], seals, dict);
        if (r2.accepted.length !== 1 || solveAim(r2.pairs, centre) !== null) return false;
      }
      return true;
    }), { numRuns: 300 });
});

test('acceptance: hamming policy per dictionary', () => {
  const two = (hd) => [markerFor(seals[0], hd), markerFor(seals[1], hd)];
  assert.equal(acceptMarkers(two(0), seals, 'ARUCO').accepted.length, 2);
  assert.equal(acceptMarkers(two(1), seals, 'ARUCO').accepted.length, 0);
  assert.equal(acceptMarkers(two(4), seals, 'ARUCO_MIP_36h12').accepted.length, 2);
  assert.equal(acceptMarkers(two(5), seals, 'ARUCO_MIP_36h12').accepted.length, 0);
  assert.equal(acceptMarkers(two(0), seals, 'NOT_A_DICT').accepted.length, 0);
  // missing hamming is treated as unknown -> rejected
  const noHd = two(0).map(({ hd, ...m }) => m);
  assert.equal(acceptMarkers(noHd, seals, 'ARUCO').accepted.length, 0);
});

test('acceptance: dedupe keeps one marker per id (lowest hamming)', () => {
  const dup = [markerFor(seals[0], 3, 50), markerFor(seals[0], 1), markerFor(seals[1], 0)];
  const r = acceptMarkers(dup, seals, 'ARUCO_MIP_36h12');
  assert.equal(r.accepted.length, 2);
  assert.equal(r.accepted.find((m) => m.id === seals[0].id).hd, 1);
  assert.equal(r.pairs.length, 8);
});

test('acceptance: garbage never throws', () => {
  fc.assert(fc.property(fc.anything(), fc.anything(), (m, s) => {
    try { acceptMarkers(m, s, DEFAULT_DICTIONARY); acceptMarkers([m], seals, DEFAULT_DICTIONARY); }
    catch { return false; }
    return true;
  }), { numRuns: 500 });
});
