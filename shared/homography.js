// Ghost Light — homography (camera px -> screen normalised).
// Normalised DLT, least squares over all correspondences, degeneracy guards.
// Pure maths: no DOM, no Node APIs.

const EPS_PIVOT = 1e-10;
const MAX_RMS_DEFAULT = 0.02; // screen units

function isFinitePt(p) {
  return (
    p && typeof p.x === 'number' && typeof p.y === 'number' &&
    Number.isFinite(p.x) && Number.isFinite(p.y)
  );
}

// Normalisation transform (Hartley): translate centroid to origin, scale mean distance to sqrt(2).
function normalisationTransform(pts) {
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p.x; cy += p.y; }
  cx /= pts.length; cy /= pts.length;
  let mean = 0;
  for (const p of pts) { mean += Math.hypot(p.x - cx, p.y - cy); }
  mean /= pts.length;
  const s = mean > 1e-12 ? Math.SQRT2 / mean : 1;
  // T p = (s*(x-cx), s*(y-cy), 1); matrix rows
  return { s, cx, cy };
}

function applyT(T, p) {
  return { x: T.s * (p.x - T.cx), y: T.s * (p.y - T.cy) };
}

// Solve (A^T A) h = A^T b, A is n x 8, via Gaussian elimination with partial pivoting.
function solveNormalEquations(rows, b) {
  const n = 8;
  const M = Array.from({ length: n }, () => new Array(n + 1).fill(0));
  // A^T A and A^T b
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const rhs = b[r];
    for (let i = 0; i < n; i++) {
      if (row[i] === 0) continue;
      for (let j = 0; j < n; j++) M[i][j] += row[i] * row[j];
      M[i][n] += row[i] * rhs;
    }
  }
  for (let col = 0; col < n; col++) {
    // pivot
    let best = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[best][col])) best = r;
    }
    if (Math.abs(M[best][col]) < EPS_PIVOT) return null;
    if (best !== col) { const t = M[col]; M[col] = M[best]; M[best] = t; }
    const pivot = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const f = M[r][col] / pivot;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  const h = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let c = r + 1; c < n; c++) s -= M[r][c] * h[c];
    h[r] = s / M[r][r];
  }
  return h;
}

function mat3Mul(A, B) {
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += A[i][k] * B[k][j];
      C[i][j] = s;
    }
  return C;
}

function mat3Inv(A) {
  const [a, b, c] = A[0], [d, e, f] = A[1], [g, h, i] = A[2];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-14) return null;
  return [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ];
}

// Compute homography mapping src -> dst. Returns 3x3 array or null.
export function computeHomography(src, dst) {
  if (!Array.isArray(src) || !Array.isArray(dst) || src.length !== dst.length || src.length < 4)
    return null;
  for (let i = 0; i < src.length; i++)
    if (!isFinitePt(src[i]) || !isFinitePt(dst[i])) return null;

  const Ts = normalisationTransform(src);
  const Td = normalisationTransform(dst);
  const rows = [];
  const b = [];
  for (let i = 0; i < src.length; i++) {
    const sp = applyT(Ts, src[i]);
    const dp = applyT(Td, dst[i]);
    // h = [h11,h12,h13,h21,h22,h23,h31,h32], h33 = 1
    rows.push([sp.x, sp.y, 1, 0, 0, 0, -dp.x * sp.x, -dp.x * sp.y]); b.push(dp.x);
    rows.push([0, 0, 0, sp.x, sp.y, 1, -dp.y * sp.x, -dp.y * sp.y]); b.push(dp.y);
  }
  const h = solveNormalEquations(rows, b);
  if (!h) return null;
  const Hn = [
    [h[0], h[1], h[2]],
    [h[3], h[4], h[5]],
    [h[6], h[7], 1],
  ];
  const TsM = [[Ts.s, 0, -Ts.s * Ts.cx], [0, Ts.s, -Ts.s * Ts.cy], [0, 0, 1]];
  const TdM = [[Td.s, 0, -Td.s * Td.cx], [0, Td.s, -Td.s * Td.cy], [0, 0, 1]];
  const TdInv = mat3Inv(TdM);
  if (!TdInv) return null;
  const H = mat3Mul(TdInv, mat3Mul(Hn, TsM));
  for (const row of H)
    for (const v of row)
      if (!Number.isFinite(v) || v === 0 && Object.is(v, -0)) return null;
  if (!Number.isFinite(H[2][2]) || H[2][2] === 0) return null;
  // normalise so H[2][2] = 1
  const w = H[2][2];
  return H.map((r) => r.map((v) => v / w));
}

export function applyHomography(H, x, y) {
  if (!H || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const d = H[2][0] * x + H[2][1] * y + H[2][2];
  if (!Number.isFinite(d) || Math.abs(d) < 1e-12) return null;
  const px = (H[0][0] * x + H[0][1] * y + H[0][2]) / d;
  const py = (H[1][0] * x + H[1][1] * y + H[1][2]) / d;
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
  return { x: px, y: py };
}

// RMS reprojection error of H over correspondences (dst units).
export function reprojectionRms(H, src, dst) {
  if (!H) return Infinity;
  let sum = 0;
  for (let i = 0; i < src.length; i++) {
    const p = applyHomography(H, src[i].x, src[i].y);
    if (!p) return Infinity;
    sum += (p.x - dst[i].x) ** 2 + (p.y - dst[i].y) ** 2;
  }
  return Math.sqrt(sum / src.length);
}

// Solve the aim point given correspondence pairs {cam:{x,y}, screen:{x,y}}.
// Requires at least MIN_MARKERS distinct marker ids upstream; here we require >= 8 points
// (2 full markers) and a reliable (low RMS) solution. Returns {x, y} or null.
export function solveAim(pairs, frameCenter, opts = {}) {
  const maxRms = opts.maxRms ?? MAX_RMS_DEFAULT;
  if (!Array.isArray(pairs) || pairs.length < 8) return null;
  if (!isFinitePt(frameCenter)) return null;
  const src = [], dst = [];
  for (const p of pairs) {
    if (!p || !isFinitePt(p.cam) || !isFinitePt(p.screen)) return null;
    src.push(p.cam); dst.push(p.screen);
  }
  const H = computeHomography(src, dst);
  if (!H) return null;
  const rms = reprojectionRms(H, src, dst);
  if (!Number.isFinite(rms) || rms > maxRms) return null;
  const aim = applyHomography(H, frameCenter.x, frameCenter.y);
  if (!aim) return null;
  // Aim must land on (or very near) the screen plane region we mapped.
  if (aim.x < -0.5 || aim.x > 1.5 || aim.y < -0.5 || aim.y > 1.5) return null;
  return aim;
}

export const HOMOGRAPHY_MIN_PAIRS = 8;

export function invertHomography(H) {
  if (!Array.isArray(H) || H.length !== 3) return null;
  for (const row of H) if (!Array.isArray(row) || row.length !== 3 || !row.every(Number.isFinite)) return null;
  return mat3Inv(H);
}

// Same reliability rules as solveAim, but also returns H (camera->screen) for this frame so
// the phone view can build the SAME frame's screen quadrilateral. {aim, H} or null.
export function solveFrame(pairs, frameCenter, opts = {}) {
  const aim = solveAim(pairs, frameCenter, opts);
  if (!aim) return null;
  const H = computeHomography(pairs.map((p) => p.cam), pairs.map((p) => p.screen));
  if (!H) return null;
  return { aim, H };
}
