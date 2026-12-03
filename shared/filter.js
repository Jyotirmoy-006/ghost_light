// Ghost Light — One Euro filter (1D, composed for x/y).
// Pure maths.

class LowPass {
  constructor() { this.y = null; }
  filter(x, alpha) {
    this.y = this.y === null ? x : alpha * x + (1 - alpha) * this.y;
    return this.y;
  }
  get value() { return this.y; }
  reset() { this.y = null; }
}

function alphaFor(cutoff, dt) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

export class OneEuro {
  constructor({ minCutoff = 1.0, beta = 0.007, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.x = new LowPass();
    this.dx = new LowPass();
    this.lastTime = null;
    this.minSeen = null;
    this.maxSeen = null;
  }

  filter(t, x) {
    if (!Number.isFinite(x) || !Number.isFinite(t)) return null;
    if (this.x.value === null) {
      this.lastTime = t;
      this.minSeen = this.maxSeen = x;
      this.x.filter(x, 1);
      this.dx.filter(0, 1);
      return this.x.value;
    }
    let dt = t - this.lastTime;
    if (dt <= 0) dt = 1 / 60; // tolerate equal/out-of-order timestamps
    this.lastTime = t;
    this.minSeen = Math.min(this.minSeen, x);
    this.maxSeen = Math.max(this.maxSeen, x);
    const prev = this.x.value;
    const dxRaw = (x - prev) / dt;
    const edx = this.dx.filter(dxRaw, alphaFor(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    // Clamp output to the range of inputs seen (bounded-output guarantee).
    let y = this.x.filter(x, alphaFor(cutoff, dt));
    y = Math.min(Math.max(y, this.minSeen), this.maxSeen);
    return y;
  }

  reset() {
    this.x.reset(); this.dx.reset();
    this.lastTime = null; this.minSeen = this.maxSeen = null;
  }
}

// Parameters used by the gun for screen-normalised aim (units: screen fractions, TIME IN
// SECONDS). Step 6 (R99): chosen from the table in test/helpers/motion-paths.js (slow pan,
// fast flick, rest): vs Step 4's (0.6, 15) rest RMS jitter 0.641e-3 vs 0.655e-3 and total
// motion lag 9.03e-3 vs 11.21e-3 (-19%). Parameters only; the filter code is unchanged.
// NOTE: filter(t, ...) takes t in SECONDS.
export const STEP4_FILTER = Object.freeze({ minCutoff: 0.6, beta: 15, dCutoff: 1.0 });
export const GUN_FILTER = Object.freeze({ minCutoff: 0.2, beta: 22, dCutoff: 1.0 });

export class OneEuro2D {
  constructor(opts = {}) {
    this.fx = new OneEuro(opts);
    this.fy = new OneEuro(opts);
  }
  filter(t, x, y) {
    const rx = this.fx.filter(t, x);
    const ry = this.fy.filter(t, y);
    if (rx === null || ry === null) return null;
    return { x: rx, y: ry };
  }
  reset() { this.fx.reset(); this.fy.reset(); }
}
