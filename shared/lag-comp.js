// Ghost Light — game-mode lag compensation (pure, Step 6, R110/R111).
// The host records every ghost's position once per frame (~600 ms ring buffer). A game
// shot is tested against each ghost NOW and at (now − rewind); either hits. The rewind is
// clamped to [0, 250] ms. The calibration trial never uses this.

export const MAX_REWIND_MS = 250;
export const HISTORY_MS = 600;
export const RTT_WINDOW = 10;

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

// rewind = one-way delay + display delay, clamped to [0, MAX_REWIND_MS]; garbage -> 0 parts.
export function rewindMs(oneWayMs, displayDelayMs) {
  const a = fin(oneWayMs) && oneWayMs > 0 ? oneWayMs : 0;
  const b = fin(displayDelayMs) && displayDelayMs > 0 ? displayDelayMs : 0;
  return Math.min(MAX_REWIND_MS, a + b);
}

// One-way delay from peer round trips: median of the last RTT_WINDOW samples, halved.
// No (valid) samples -> 0.
export function oneWayFromRtts(samples) {
  if (!Array.isArray(samples)) return 0;
  const v = samples.slice(-RTT_WINDOW).filter((x) => fin(x) && x >= 0 && x < 10000).sort((p, q) => p - q);
  if (!v.length) return 0;
  const m = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return m / 2;
}

// Ring buffer of frames: { t, n, ids[], xs[], ys[] }, preallocated (no per-frame allocation).
export class GhostHistory {
  constructor({ capacity = 192, maxSouls = 8, spanMs = HISTORY_MS } = {}) {
    this.capacity = capacity; this.maxSouls = maxSouls; this.spanMs = spanMs;
    this.frames = Array.from({ length: capacity }, () => ({ t: -Infinity, n: 0, ids: new Int32Array(maxSouls), xs: new Float64Array(maxSouls), ys: new Float64Array(maxSouls) }));
    this.head = 0; this.size = 0;
  }

  clear() { this.size = 0; this.head = 0; }

  // souls: array of {id, x, y, state}; only live (not banishing/gone) souls are recorded.
  record(t, souls) {
    if (!fin(t)) return;
    const last = this.size ? this.frames[(this.head - 1 + this.capacity) % this.capacity] : null;
    if (last && t <= last.t) return;                       // time must move forward
    const f = this.frames[this.head];
    f.t = t; f.n = 0;
    for (const s of souls || []) {
      if (f.n >= this.maxSouls) break;
      if (!s || s.state === 'banishing' || s.state === 'gone' || !fin(s.x) || !fin(s.y)) continue;
      f.ids[f.n] = s.id; f.xs[f.n] = s.x; f.ys[f.n] = s.y; f.n++;
    }
    this.head = (this.head + 1) % this.capacity;
    if (this.size < this.capacity) this.size++;
    // frames older than spanMs are simply overwritten as the ring turns (capacity is sized for it)
  }

  _frame(i) { return this.frames[(this.head - this.size + i + this.capacity) % this.capacity]; }

  // Positions at time t (linear between the bracketing frames). Map id -> {x, y}.
  // Only ids present in both bracketing frames are returned; t outside the buffer -> empty map.
  positionsAt(t) {
    const out = new Map();
    if (!fin(t) || this.size === 0) return out;
    const first = this._frame(0), last = this._frame(this.size - 1);
    if (t < first.t || t > last.t) return out;
    let lo = 0, hi = this.size - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this._frame(mid).t <= t) lo = mid; else hi = mid; }
    const a = this._frame(lo), b = this._frame(hi);
    const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
    for (let i = 0; i < a.n; i++) {
      const id = a.ids[i];
      let j = -1;
      for (let q = 0; q < b.n; q++) if (b.ids[q] === id) { j = q; break; }
      if (j < 0) { if (k === 0) out.set(id, { x: a.xs[i], y: a.ys[i] }); continue; }
      out.set(id, { x: a.xs[i] + (b.xs[j] - a.xs[i]) * k, y: a.ys[i] + (b.ys[j] - a.ys[i]) * k });
    }
    return out;
  }
}
