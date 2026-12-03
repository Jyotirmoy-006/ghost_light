// Ghost Light — privacy mask for the phone view (pure; no DOM, no Node APIs).
// The phone must never display raw camera frames. The only camera-derived pixels that may be
// shown are those inside the screen quadrilateral detected in the SAME frame, inset ~2%.
// Everything else is opaque black. A fixed centre crosshair is drawn on top.
// Fail closed: null / invalid / non-convex / degenerate quad => all black (caller shows AIM LOST).

export const DEFAULT_INSET = 0.02;

function finitePt(p) {
  return p && typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y);
}

function cross(o, a, b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }

// Strictly convex, non-degenerate 4-gon (either winding). Returns +1 / -1 winding or 0.
export function convexWinding(quad) {
  if (!Array.isArray(quad) || quad.length !== 4 || !quad.every(finitePt)) return 0;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const c = cross(quad[i], quad[(i + 1) % 4], quad[(i + 2) % 4]);
    if (!Number.isFinite(c) || Math.abs(c) < 1e-9) return 0;
    const s = c > 0 ? 1 : -1;
    if (sign === 0) sign = s; else if (s !== sign) return 0;
  }
  // reject self-intersecting "bow-tie" (cannot pass the sign test above) and tiny areas
  let area = 0;
  for (let i = 0; i < 4; i++) area += quad[i].x * quad[(i + 1) % 4].y - quad[(i + 1) % 4].x * quad[i].y;
  if (!Number.isFinite(area) || Math.abs(area) / 2 < 1) return 0;
  return sign;
}

export function isValidQuad(quad) { return convexWinding(quad) !== 0; }

// Inset a convex quad towards its centroid by `inset` (fraction, 0..0.5).
export function insetQuad(quad, inset = DEFAULT_INSET) {
  if (!isValidQuad(quad) || !Number.isFinite(inset) || inset < 0 || inset >= 0.5) return null;
  const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4;
  const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4;
  const out = quad.map((p) => ({ x: p.x + (cx - p.x) * inset * 2, y: p.y + (cy - p.y) * inset * 2 }));
  return isValidQuad(out) ? out : null;
}

// Point-in-convex-quad (inclusive of edges within eps).
export function insideConvex(quad, x, y, winding = convexWinding(quad)) {
  if (winding === 0) return false;
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) % 4];
    const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (c * winding < -1e-9) return false;
  }
  return true;
}

// The screen quadrilateral in camera pixels for the current frame: the inverse homography
// (screen -> camera) applied to the screen corners. Hinv: 3x3 or null.
export function screenQuadInCamera(Hinv) {
  if (!Array.isArray(Hinv) || Hinv.length !== 3) return null;
  const pts = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => {
    const r = Hinv;
    if (!r.every((row) => Array.isArray(row) && row.length === 3 && row.every(Number.isFinite))) return null;
    const w = r[2][0] * x + r[2][1] * y + r[2][2];
    if (!Number.isFinite(w) || Math.abs(w) < 1e-12 || w < 0 !== (r[2][2] < 0)) return null;
    return { x: (r[0][0] * x + r[0][1] * y + r[0][2]) / w, y: (r[1][0] * x + r[1][1] * y + r[1][2]) / w };
  });
  if (pts.some((p) => !p || !finitePt(p))) return null;
  return pts;
}

// Fixed centre crosshair (drawn after masking; not camera-derived).
function drawCrosshair(out, w, h) {
  const cx = Math.floor(w / 2), cy = Math.floor(h / 2);
  const len = Math.max(6, Math.round(Math.min(w, h) * 0.05));
  const put = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    out[i] = 232; out[i + 1] = 169; out[i + 2] = 75; out[i + 3] = 255; // lantern amber
  };
  for (let d = -len; d <= len; d++) { put(cx + d, cy); put(cx, cy + d); }
}

// Apply the mask to an RGBA frame IN PLACE-free fashion: returns a NEW Uint8ClampedArray.
// src: RGBA Uint8ClampedArray (w*h*4) of the SAME frame the quad was solved from.
// quad: the detected screen quad in this frame's pixel coordinates, or null.
// Returns { data, valid } where valid=false means the result is fully black (+ crosshair).
export function maskFrame(src, w, h, quad, { inset = DEFAULT_INSET, crosshair = true } = {}) {
  const ok = Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 &&
    src && typeof src.length === 'number' && src.length === w * h * 4;
  const W = ok ? w : Math.max(0, Number.isInteger(w) ? w : 0);
  const H = ok ? h : Math.max(0, Number.isInteger(h) ? h : 0);
  const out = new Uint8ClampedArray(W * H * 4);
  for (let i = 3; i < out.length; i += 4) out[i] = 255; // opaque black everywhere
  const q = ok ? insetQuad(quad, inset) : null;
  if (!q) {
    if (crosshair && W > 0 && H > 0) drawCrosshair(out, W, H);
    return { data: out, valid: false };
  }
  const wind = convexWinding(q);
  // bounding box, clipped to the frame
  const x0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p.x))));
  const x1 = Math.min(W - 1, Math.ceil(Math.max(...q.map((p) => p.x))));
  const y0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p.y))));
  const y1 = Math.min(H - 1, Math.ceil(Math.max(...q.map((p) => p.y))));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      // pixel (x, y) covers [x, x+1) x [y, y+1); keep it only if its centre is inside
      if (!insideConvex(q, x + 0.5, y + 0.5, wind)) continue;
      const i = (y * W + x) * 4;
      out[i] = src[i]; out[i + 1] = src[i + 1]; out[i + 2] = src[i + 2]; out[i + 3] = 255;
    }
  }
  if (crosshair) drawCrosshair(out, W, H);
  return { data: out, valid: true };
}

// Exposed for tests: the exact pixel set a crosshair may touch.
export function isCrosshairPixel(x, y, w, h) {
  const cx = Math.floor(w / 2), cy = Math.floor(h / 2);
  const len = Math.max(6, Math.round(Math.min(w, h) * 0.05));
  return (y === cy && Math.abs(x - cx) <= len) || (x === cx && Math.abs(y - cy) <= len);
}
