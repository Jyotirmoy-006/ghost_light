// Ghost Light — render-only aim smoother for the laptop (Step 6, R98).
// A critically damped spring follows the latest valid phone aim; a bounded extrapolation
// from the spring's filtered velocity (<= 50 ms) wins back most of the spring's lag.
// It never feeds hit-testing: shots carry their own aim from the phone's aim history.
// Pure (no DOM): the same file is imported by the host and by the Node tests.

export const SMOOTHER_DEFAULTS = Object.freeze({
  smoothMs: 75,       // spring smoothing time, configurable within 60..90
  extrapMs: 40,       // velocity extrapolation, hard cap EXTRAP_CAP_MS
  staleMs: 250,       // no valid sample for this long -> AIM LOST (null)
  jump: 0.25,         // a jump larger than this (screen units) snaps instead of sliding
});
export const SMOOTH_MIN_MS = 60;
export const SMOOTH_MAX_MS = 90;
export const EXTRAP_CAP_MS = 50;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fin = (v) => typeof v === 'number' && Number.isFinite(v);

export class AimSmoother {
  constructor(opts = {}) {
    const o = { ...SMOOTHER_DEFAULTS, ...opts };
    this.smoothMs = clamp(fin(o.smoothMs) ? o.smoothMs : SMOOTHER_DEFAULTS.smoothMs, SMOOTH_MIN_MS, SMOOTH_MAX_MS);
    this.extrapMs = clamp(fin(o.extrapMs) ? o.extrapMs : SMOOTHER_DEFAULTS.extrapMs, 0, EXTRAP_CAP_MS);
    this.staleMs = fin(o.staleMs) && o.staleMs > 0 ? o.staleMs : SMOOTHER_DEFAULTS.staleMs;
    this.jump = fin(o.jump) && o.jump > 0 ? o.jump : SMOOTHER_DEFAULTS.jump;
    this.reset();
  }

  reset() {
    this.target = null;      // latest valid aim {x, y}
    this.lastValidAt = -Infinity;
    this.pos = null;         // spring state
    this.vel = { x: 0, y: 0 };   // screen units per ms
    this.lastT = null;
    this.resets = 0;
  }

  // A new phone sample. x/y outside [-0.5, 1.5] or non-finite (e.g. -1 = AIM LOST) reset.
  push(x, y, now) {
    if (!fin(x) || !fin(y) || !fin(now) || x < -0.5 || x > 1.5 || y < -0.5 || y > 1.5) { this.lost(); return; }
    if (this.target && Math.hypot(x - this.target.x, y - this.target.y) > this.jump) {
      this.pos = { x, y }; this.vel = { x: 0, y: 0 }; this.resets++;   // large jump: snap
    }
    this.target = { x, y };
    this.lastValidAt = now;
  }

  lost() { if (this.target || this.pos) this.resets++; this.target = null; this.pos = null; this.vel = { x: 0, y: 0 }; this.lastT = null; this.lastValidAt = -Infinity; }

  // Advance to `now` (ms) and return the rendered point, or null (AIM LOST / stale).
  sample(now) {
    if (!fin(now) || !this.target) return null;
    if (now - this.lastValidAt > this.staleMs) { this.lost(); return null; }
    if (!this.pos) { this.pos = { ...this.target }; this.vel = { x: 0, y: 0 }; this.lastT = now; }
    const dt = this.lastT == null ? 0 : clamp(now - this.lastT, 0, 100);
    this.lastT = now;
    if (dt > 0) {
      // critically damped spring, exact-step form (stable for any dt; Game Programming Gems 4)
      const omega = 2 / this.smoothMs;
      const xk = omega * dt;
      const exp = 1 / (1 + xk + 0.48 * xk * xk + 0.235 * xk * xk * xk);
      for (const k of ['x', 'y']) {
        const change = this.pos[k] - this.target[k];
        const temp = (this.vel[k] + omega * change) * dt;
        this.vel[k] = (this.vel[k] - omega * temp) * exp;
        this.pos[k] = this.target[k] + (change + temp) * exp;
      }
    }
    return {
      x: clamp(this.pos.x + this.vel.x * this.extrapMs, 0, 1),
      y: clamp(this.pos.y + this.vel.y * this.extrapMs, 0, 1),
    };
  }

  // Approximate visual delay (ms) of the rendered point behind the aim: spring lag minus the
  // extrapolation (used by the lag compensation rewind).
  displayDelayMs() { return Math.max(0, this.smoothMs - this.extrapMs); }
}
