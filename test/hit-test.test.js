// Ghost Light — hit testing property test P8 (aspect correctness).

import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { hitTest, distanceH, errorPercentOfHeight, TARGET_RADIUS_H } from '../shared/hit-test.js';

const normPt = fc.record({ x: fc.double({ min: 0, max: 1, noNaN: true }), y: fc.double({ min: 0, max: 1, noNaN: true }) });
const aspectArb = fc.double({ min: 0.4, max: 3.5, noNaN: true });

test('P8: hit iff isotropic distance <= radius, across aspect ratios', () => {
  fc.assert(fc.property(normPt, normPt, aspectArb, (aim, target, aspect) => {
    const got = hitTest(aim, target, aspect);
    // independent truth: convert to pixels (any consistent viewport), compare to pixel radius
    const Hpx = 1000, Wpx = aspect * 1000;
    const rPx = TARGET_RADIUS_H * Hpx;
    const ax = aim.x * Wpx, ay = aim.y * Hpx;
    const tx = target.x * Wpx, ty = target.y * Hpx;
    const dPx = Math.hypot(ax - tx, ay - ty);
    const truth = dPx <= rPx;
    return got === truth;
  }), { numRuns: 2000 });
});

test('P8b: radius never depends on width (wide vs tall viewport same geometry)', () => {
  fc.assert(fc.property(normPt, normPt, (aim, target) => {
    // place the aim exactly at radius distance in height units, vary aspect: verdict must hold
    const aspect = 1.77;
    const dx = (0.5 + TARGET_RADIUS_H / aspect) - 0.5; // offset so dx*aspect = radius
    const a1 = { x: 0.5 + TARGET_RADIUS_H / aspect, y: 0.5 };
    const edgeOnWide = hitTest(a1, { x: 0.5, y: 0.5 }, aspect);
    // same y offset on a tall viewport must also hit (radius is in height units)
    const a2 = { x: 0.5, y: 0.5 + TARGET_RADIUS_H };
    const edgeOnTall = hitTest(a2, { x: 0.5, y: 0.5 }, 0.5625);
    return edgeOnWide === true && edgeOnTall === true;
  }), { numRuns: 50 });
});

test('P8c: invalid inputs never hit', () => {
  assert.equal(hitTest(null, { x: 0.5, y: 0.5 }, 1.77), false);
  assert.equal(hitTest({ x: NaN, y: 0.5 }, { x: 0.5, y: 0.5 }, 1.77), false);
  assert.equal(hitTest({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }, 0), false);
  assert.equal(hitTest({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }, -1), false);
});

test('P8d: error percent is distance in height units x 100', () => {
  assert.equal(errorPercentOfHeight({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.75 }, 1), 25);
  // 10% of width at aspect 2 = 20% of height (width = 2 height units)
  assert.equal(Math.round(errorPercentOfHeight({ x: 0.6, y: 0.5 }, { x: 0.5, y: 0.5 }, 2)), 20);
});
