// Ghost Light — synthetic camera for tests.
// INDEPENDENT projection: this helper must not import or reuse the solver
// (shared/homography.js) so the solver cannot grade itself.

import jsAruco from 'js-aruco2';
import { sealLayout } from '../../shared/seals.js';

const dictionaries = {};
function dict(name) {
  if (!dictionaries[name]) dictionaries[name] = new jsAruco.AR.Dictionary(name);
  return dictionaries[name];
}
export const DICT_NAMES = ['ARUCO', 'ARUCO_MIP_36h12'];
export function markSizeOf(dictName) { return dict(dictName).markSize; }
export function markerCode(id, dictName = 'ARUCO_MIP_36h12') { return dict(dictName).codeList[id]; }

// Screen plane: centred at origin, z = 0, width w, height h (metres).
export function makeScreen(w = 0.3445, h = 0.1938) { // 15.6" 16:9 laptop
  return {
    w, h,
    // screen-normalised [0,1] (top-left origin) -> world point
    toWorld(nx, ny) { return { x: (nx - 0.5) * w, y: (0.5 - ny) * h, z: 0 }; },
    // world point -> screen-normalised
    toNorm(p) { return { x: p.x / w + 0.5, y: 0.5 - p.y / h }; },
  };
}

// Camera: position + yaw/pitch/roll (radians), vertical FOV. Phone assumption:
// portrait image, vertical FOV ~60 degrees (stated assumption for a typical mid-range phone).
export function makeCamera({ pos, yaw = 0, pitch = 0, roll = 0, fovY = (60 * Math.PI) / 180 }) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  // forward = Ry(yaw) * Rx(pitch) * (0,0,1); world up (0,1,0) projected onto the plane ⊥ f
  const f = { x: sy * cp, y: sp, z: cy * cp };
  const up = { x: -sy * sp, y: cp, z: -cy * sp };
  const right = cross(up, f); // orthonormal to both
  // roll: rotate up/right around f
  const upR = add(mul(up, cr), mul(right, sr));
  const rightR = sub(mul(right, cr), mul(up, sr));
  return {
    pos, fovY, f, up: upR, right: rightR,
    // project world point to image pixels (x right, y down), W/H set by image
    project(p, imgW, imgH) {
      const d = sub(p, pos);
      const Z = dot(d, f);
      if (Z <= 0) return null;
      const X = dot(d, rightR);
      const Y = dot(d, upR);
      const fy = imgH / 2 / Math.tan(fovY / 2);
      const fx = fy; // square pixels
      return { x: (fx * X) / Z + imgW / 2, y: (-fy * Y) / Z + imgH / 2, z: Z };
    },
    // where the optical axis hits z=0 (the true aim, in screen-normalised coords)
    aimOn(screen) {
      if (Math.abs(f.z) < 1e-9) return null;
      const t = -pos.z / f.z;
      if (t <= 0) return null;
      return screen.toNorm({ x: pos.x + t * f.x, y: pos.y + t * f.y, z: 0 });
    },
  };
}

function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
function add(a, b) { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
function mul(a, s) { return { x: a.x * s, y: a.y * s, z: a.z * s }; }
function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function cross(a, b) {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

// ---- rasteriser (scanline convex quad fill, no canvas, independent of everything) ----
function fillQuad(buf, imgW, imgH, quad, value) {
  const pts = quad.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  let minY = Infinity, maxY = -Infinity;
  for (const p of pts) { minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  minY = Math.max(0, minY); maxY = Math.min(imgH - 1, maxY);
  for (let y = minY; y <= maxY; y++) {
    const xs = [];
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4];
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
        xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    }
    if (!xs.length) continue;
    xs.sort((p, q) => p - q);
    for (let x = Math.max(0, Math.round(xs[0])); x <= Math.min(imgW - 1, Math.round(xs[xs.length - 1])); x++) {
      const i = (y * imgW + x) * 4;
      buf[i] = buf[i + 1] = buf[i + 2] = value; buf[i + 3] = 255;
    }
  }
}

// Render the seal scene as the laptop would show it, seen by the camera.
// Per-pixel inverse projection (exact, no per-module rasterisation rounding).
// sealDefs: [{ id, corners: 4x {x,y} screen-normalised TL,TR,BR,BL, quiet: fraction }]
// Returns { data: Uint8ClampedArray (RGBA), width, height }.
// decorations: optional [{x, y, w, h, rgb:[r,g,b]}] axis-aligned rects in screen-normalised
// coords, painted in order BEFORE the seals (e.g. the plaque frames from shared/plaque.js).
export function renderSealScene({ imgW = 720, imgH = 1280, screen, camera, sealDefs,
  background = 30, white = 235, black = 20, blur = 0, noise = 0, rng = Math.random, decorations = [] }) {
  const buf = new Uint8ClampedArray(imgW * imgH * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = buf[i + 1] = buf[i + 2] = background; buf[i + 3] = 255;
  }
  const fx = (imgH / 2) / Math.tan(camera.fovY / 2), cx = imgW / 2, cy = imgH / 2;
  // pixel -> screen-normalised point on the laptop plane (independent inverse projection)
  const pixelToScreen = (px, py) => {
    const X = (px + 0.5 - cx) / fx, Y = -(py + 0.5 - cy) / fx;
    const dir = add(add(mul(camera.right, X), mul(camera.up, Y)), camera.f);
    const t = -camera.pos.z / dir.z;
    if (!(t > 0)) return null;
    return screen.toNorm({ x: camera.pos.x + t * dir.x, y: camera.pos.y + t * dir.y, z: 0 });
  };
  for (const d of decorations) {
    const corners = [[d.x, d.y], [d.x + d.w, d.y], [d.x + d.w, d.y + d.h], [d.x, d.y + d.h]]
      .map(([x, y]) => camera.project(screen.toWorld(x, y), imgW, imgH));
    if (corners.some((p) => !p)) continue;
    const x0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p.x)))),
      x1 = Math.min(imgW - 1, Math.ceil(Math.max(...corners.map((p) => p.x)))),
      y0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p.y)))),
      y1 = Math.min(imgH - 1, Math.ceil(Math.max(...corners.map((p) => p.y))));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const s = pixelToScreen(px, py);
        if (!s || s.x < d.x || s.x > d.x + d.w || s.y < d.y || s.y > d.y + d.h) continue;
        const i = (py * imgW + px) * 4;
        buf[i] = d.rgb[0]; buf[i + 1] = d.rgb[1]; buf[i + 2] = d.rgb[2]; buf[i + 3] = 255;
      }
    }
  }
  for (const seal of sealDefs) {
    const c = seal.corners.map((p) => screen.toWorld(p.x, p.y));
    const w3 = sub(c[1], c[0]);
    const h3 = sub(c[3], c[0]);
    const wLen = Math.hypot(w3.x, w3.y), hLen = Math.hypot(h3.x, h3.y);
    const q = seal.quiet ?? 0.25; // quiet zone as a FRACTION OF THE MARKER SIDE
    const dictName = seal.dict ?? 'ARUCO_MIP_36h12';
    const MARK_SIZE = markSizeOf(dictName);
    const code = markerCode(seal.id, dictName);
    // pixel bbox of the whole seal (marker + quiet zone)
    const ext = [
      add(add(c[0], mul(w3, -q)), mul(h3, -q)),
      add(add(c[1], mul(w3, q)), mul(h3, -q)),
      add(add(c[2], mul(w3, q)), mul(h3, q)),
      add(add(c[3], mul(w3, -q)), mul(h3, q)),
    ].map((p) => camera.project(p, imgW, imgH));
    if (ext.some((p) => !p)) return { ok: false, reason: 'offscreen' };
    const x0 = Math.max(0, Math.floor(Math.min(...ext.map((p) => p.x)))),
      x1 = Math.min(imgW - 1, Math.ceil(Math.max(...ext.map((p) => p.x)))),
      y0 = Math.max(0, Math.floor(Math.min(...ext.map((p) => p.y)))),
      y1 = Math.min(imgH - 1, Math.ceil(Math.max(...ext.map((p) => p.y))));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        // pixel -> camera ray -> intersect screen plane (z = 0)
        const X = (px + 0.5 - cx) / fx, Y = -(py + 0.5 - cy) / fx;
        const dir = add(add(mul(camera.right, X), mul(camera.up, Y)), camera.f);
        const t = -camera.pos.z / dir.z;
        if (t <= 0) continue;
        const P = { x: camera.pos.x + t * dir.x, y: camera.pos.y + t * dir.y, z: 0 };
        // local marker coordinates in [0,1]^2
        const rel = sub(P, c[0]);
        const u = (rel.x * w3.x + rel.y * w3.y) / (wLen * wLen);
        const v = (rel.x * h3.x + rel.y * h3.y) / (hLen * hLen);
        let value = null;
        if (u >= -q && u <= 1 + q && v >= -q && v <= 1 + q) {
          if (u < 0 || u > 1 || v < 0 || v > 1) {
            value = white; // quiet zone
          } else {
            const mu = u * MARK_SIZE, mv = v * MARK_SIZE;
            const cu = Math.min(MARK_SIZE - 1, Math.max(0, Math.floor(mu)));
            const cv2 = Math.min(MARK_SIZE - 1, Math.max(0, Math.floor(mv)));
            const border = cu === 0 || cu === MARK_SIZE - 1 || cv2 === 0 || cv2 === MARK_SIZE - 1;
            value = border ? black : (code[(cv2 - 1) * (MARK_SIZE - 2) + (cu - 1)] === '1' ? white : black);
          }
        }
        if (value !== null) {
          const i = (py * imgW + px) * 4;
          buf[i] = buf[i + 1] = buf[i + 2] = value; buf[i + 3] = 255;
        }
      }
    }
  }
  if (noise > 0) {
    for (let i = 0; i < buf.length; i += 4) {
      const n = (rng() * 2 - 1) * noise;
      buf[i] += n; buf[i + 1] += n; buf[i + 2] += n;
    }
  }
  if (blur > 0) boxBlur(buf, imgW, imgH, blur);
  return { ok: true, data: buf, width: imgW, height: imgH };
}

function boxBlur(buf, w, h, passes) {
  for (let p = 0; p < passes; p++) {
    const src = new Uint8ClampedArray(buf);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        for (let ch = 0; ch < 3; ch++) {
          let s = 0;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++)
              s += src[((y + dy) * w + x + dx) * 4 + ch];
          buf[(y * w + x) * 4 + ch] = s / 9;
        }
      }
    }
  }
}

// The host's real seal layout (must match public/host.js).
// The host's real seal layout comes from shared/seals.js (the layout is the ground truth the
// laptop draws; it is not part of the solver, so sharing it does not let the solver grade
// itself). size/margin in viewport-height units; quietFrac = quiet zone fraction of side.
export function sealLayoutForScreen(screen, { size = 0.22, quietFrac = 0.25, margin = 0.04, dict = 'ARUCO_MIP_36h12', ids = [10, 40, 70, 100] } = {}) {
  const aspect = screen.w / screen.h;
  return sealLayout(aspect, { size, quietFrac, margin, ids }).map((s) => ({
    id: s.id, quiet: quietFrac, dict, corners: s.corners,
  }));
}

// Projected marker side in pixels (for the "smallest reliable marker" report).
export function projectedMarkerPx(camera, screen, sealDef, imgW, imgH) {
  const c = sealDef.corners.map((p) => screen.toWorld(p.x, p.y));
  const p0 = camera.project(c[0], imgW, imgH);
  const p1 = camera.project(c[1], imgW, imgH);
  if (!p0 || !p1) return null;
  return Math.hypot(p1.x - p0.x, p1.y - p0.y);
}
