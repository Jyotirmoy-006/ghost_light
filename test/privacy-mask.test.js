// Ghost Light — privacy mask properties P10, P11 (R48, R49) and DOM wiring (R50).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fc from 'fast-check';
import {
  maskFrame, insetQuad, insideConvex, convexWinding, isValidQuad, isCrosshairPixel, screenQuadInCamera, DEFAULT_INSET,
} from '../shared/privacy-mask.js';
import { computeHomography, invertHomography } from '../shared/homography.js';

const W = 48, H = 64; // small portrait frame keeps runs fast

function randomFrame(rng) {
  const d = new Uint8ClampedArray(W * H * 4);
  // never pure black, so any leaked pixel is detectable
  for (let i = 0; i < d.length; i += 4) { d[i] = 1 + (rng() * 254) | 0; d[i + 1] = 1 + (rng() * 254) | 0; d[i + 2] = 1 + (rng() * 254) | 0; d[i + 3] = 255; }
  return d;
}
function seeded(seed) { let a = seed >>> 0; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }

function isBlack(out, i) { return out[i] === 0 && out[i + 1] === 0 && out[i + 2] === 0 && out[i + 3] === 255; }

const pt = fc.record({ x: fc.double({ min: -20, max: W + 20, noNaN: true }), y: fc.double({ min: -20, max: H + 20, noNaN: true }) });
const quadArb = fc.array(pt, { minLength: 4, maxLength: 4 });
// convex quads: perturbed rectangle (often convex), plus arbitrary 4 points (often not)
const convexishArb = fc.record({
  cx: fc.double({ min: 5, max: W - 5, noNaN: true }), cy: fc.double({ min: 5, max: H - 5, noNaN: true }),
  rx: fc.double({ min: 3, max: 30, noNaN: true }), ry: fc.double({ min: 3, max: 40, noNaN: true }),
  rot: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  j: fc.array(fc.double({ min: -2, max: 2, noNaN: true }), { minLength: 8, maxLength: 8 }),
}).map(({ cx, cy, rx, ry, rot, j }) => {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v], k) => ({
    x: cx + (u * rx) * c - (v * ry) * s + j[2 * k], y: cy + (u * rx) * s + (v * ry) * c + j[2 * k + 1],
  }));
});

test('P10: no output pixel outside the inset quadrilateral differs from black', () => {
  fc.assert(fc.property(fc.oneof(convexishArb, quadArb), fc.integer(), (quad, seed) => {
    const src = randomFrame(seeded(seed));
    const { data, valid } = maskFrame(src, W, H, quad);
    const q = insetQuad(quad, DEFAULT_INSET);
    if (valid !== (q !== null)) return false;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (isCrosshairPixel(x, y, W, H)) continue; // fixed overlay, not camera-derived
      const i = (y * W + x) * 4;
      const inside = q && insideConvex(q, x + 0.5, y + 0.5);
      if (!inside && !isBlack(data, i)) return false;
      if (inside && (data[i] !== src[i] || data[i + 1] !== src[i + 1] || data[i + 2] !== src[i + 2])) return false;
    }
    return true;
  }), { numRuns: 300 });
});

test('P10b: the inset quad lies strictly inside the detected quad', () => {
  fc.assert(fc.property(convexishArb, (quad) => {
    const q = insetQuad(quad, DEFAULT_INSET);
    if (!q) return true; // nothing to show; covered by P11
    return q.every((p) => insideConvex(quad, p.x, p.y));
  }), { numRuns: 300 });
});

function allBlackExceptCrosshair(data, w, h) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (isCrosshairPixel(x, y, w, h)) continue;
    if (!isBlack(data, (y * w + x) * 4)) return false;
  }
  return true;
}

test('P11: null, invalid or non-convex input gives an all-black result', () => {
  const src = randomFrame(seeded(7));
  const bad = [
    null, undefined, [], [{ x: 0, y: 0 }], 'quad', 42,
    [{ x: 1, y: 1 }, { x: 40, y: 1 }, { x: 40, y: 60 }],                                   // 3 points
    [{ x: 1, y: 1 }, { x: 40, y: 60 }, { x: 40, y: 1 }, { x: 1, y: 60 }],                  // bow-tie
    [{ x: 1, y: 1 }, { x: 40, y: 1 }, { x: 10, y: 10 }, { x: 1, y: 60 }],                  // concave
    [{ x: 1, y: 1 }, { x: 20, y: 1 }, { x: 40, y: 1 }, { x: 60, y: 1 }],                   // collinear
    [{ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 5 }],                      // duplicate
    [{ x: NaN, y: 1 }, { x: 40, y: 1 }, { x: 40, y: 60 }, { x: 1, y: 60 }],                // NaN
    [{ x: Infinity, y: 1 }, { x: 40, y: 1 }, { x: 40, y: 60 }, { x: 1, y: 60 }],           // Infinity
  ];
  for (const q of bad) {
    const { data, valid } = maskFrame(src, W, H, q);
    assert.equal(valid, false, `must be invalid: ${JSON.stringify(q)}`);
    assert.ok(allBlackExceptCrosshair(data, W, H), `must be all black: ${JSON.stringify(q)}`);
  }
  // property: any quad that is not strictly convex gives all black
  fc.assert(fc.property(quadArb, fc.integer(), (quad, seed) => {
    if (isValidQuad(quad)) return true;
    const { data, valid } = maskFrame(randomFrame(seeded(seed)), W, H, quad);
    return valid === false && allBlackExceptCrosshair(data, W, H);
  }), { numRuns: 500 });
  // malformed frame buffers also fail closed and never throw
  fc.assert(fc.property(fc.anything(), fc.anything(), (s, q) => {
    try { const r = maskFrame(s, W, H, q); return r.valid === false || r.data.length === W * H * 4; }
    catch { return false; }
  }), { numRuns: 300 });
});

test('P11b: the mask never reuses an old quadrilateral (stateless)', () => {
  const src = randomFrame(seeded(3));
  const good = [{ x: 2, y: 2 }, { x: 45, y: 3 }, { x: 44, y: 60 }, { x: 3, y: 61 }];
  assert.equal(maskFrame(src, W, H, good).valid, true);
  const after = maskFrame(src, W, H, null); // next frame has no solution
  assert.equal(after.valid, false);
  assert.ok(allBlackExceptCrosshair(after.data, W, H));
});

test('screenQuadInCamera: inverse homography maps the screen corners back to camera pixels', () => {
  const cam = [{ x: 10, y: 12 }, { x: 40, y: 9 }, { x: 43, y: 55 }, { x: 8, y: 58 }];
  const scr = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const Hm = computeHomography(cam, scr);
  const q = screenQuadInCamera(invertHomography(Hm));
  assert.ok(q);
  for (let i = 0; i < 4; i++) assert.ok(Math.hypot(q[i].x - cam[i].x, q[i].y - cam[i].y) < 1e-6);
  assert.notEqual(convexWinding(q), 0);
  assert.equal(screenQuadInCamera(null), null);
  assert.equal(screenQuadInCamera([[NaN, 0, 0], [0, 1, 0], [0, 0, 1]]), null);
});

// ---- DOM wiring (static checks of the shipped files; no browser needed) ----
const gunJs = fs.readFileSync(new URL('../public/gun.js', import.meta.url), 'utf8');
const gunHtml = fs.readFileSync(new URL('../public/gun.html', import.meta.url), 'utf8');

test('R50: the raw capture video is never attached to the DOM or displayed', () => {
  assert.ok(!/<video/i.test(gunHtml), 'gun.html must not contain a <video> element');
  // the video element is created in JS but never inserted anywhere
  const videoVars = [...gunJs.matchAll(/(\w+(?:\.\w+)?)\s*=\s*document\.createElement\(\s*['"]video['"]\s*\)/g)].map((m) => m[1]);
  assert.ok(videoVars.length >= 1, 'expected the capture video to be created in gun.js');
  for (const v of videoVars) {
    const name = v.split('.').pop();
    const re = new RegExp(`(appendChild|append|prepend|insertBefore|replaceWith|after|before)\\(\\s*[\\w.]*\\b${name}\\b`);
    assert.ok(!re.test(gunJs), `video "${name}" must never be inserted into the DOM`);
  }
  assert.ok(!/state\.video\b[^;\n]*\.style/.test(gunJs), 'video must never be styled visible');
});

test('R50: the only camera-derived drawing goes through maskFrame on the SAME frame', () => {
  // no drawImage of the video or the raw processing canvas onto any visible canvas
  const drawCalls = [...gunJs.matchAll(/(\w+)\.drawImage\(\s*([\w.]+)/g)];
  for (const [, ctx, srcName] of drawCalls) {
    // drawImage is allowed only on the hidden processing canvas context (procCtx/ctx in drawFrame)
    assert.ok(/procCtx|^ctx$/.test(ctx), `drawImage on "${ctx}" (source ${srcName}) is not allowed`);
  }
  assert.ok(/maskFrame\(/.test(gunJs), 'phone view must use maskFrame');
  assert.ok(/putImageData\(/.test(gunJs), 'phone view must paint the masked buffer');
  // no camera preview element remains
  assert.ok(!/cam-preview/.test(gunHtml) && !/cam-preview/.test(gunJs), 'raw camera preview must be gone');
  // nothing camera-derived is uploaded: no toDataURL / toBlob / fetch with image data
  assert.ok(!/toDataURL|toBlob|captureStream|MediaRecorder/.test(gunJs));
});
