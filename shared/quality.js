// Ghost Light — automatic quality governor (pure, R96).
// Fed once per frame with the frame interval and the measured CPU work time (ms). It lowers
// the effects tier when frames run long for a sustained period and raises it again after
// a longer period with headroom (hysteresis, so it never oscillates frame to frame).
//   tier 2 = full, 1 = reduced (fewer motes/particles), 0 = minimal (no dust, no grain).

export const TIERS = Object.freeze([
  Object.freeze({ tier: 0, label: 'low', dust: 0, particleRate: 0.35, grain: false }),
  Object.freeze({ tier: 1, label: 'medium', dust: 30, particleRate: 0.6, grain: true }),
  Object.freeze({ tier: 2, label: 'high', dust: 70, particleRate: 1, grain: true }),
]);

export const QUALITY_DEFAULTS = Object.freeze({
  slowIntervalMs: 22,   // below ~45 fps
  slowWorkMs: 9,        // CPU work over half a 60 Hz frame
  fastIntervalMs: 18.5,
  fastWorkMs: 4,
  downAfterS: 2,        // sustained slowness before stepping down
  upAfterS: 12,         // sustained headroom before stepping up
});

export class QualityGovernor {
  constructor({ tier = 2, maxTier = 2, opts = QUALITY_DEFAULTS } = {}) {
    this.maxTier = Math.max(0, Math.min(2, maxTier | 0));
    this.tier = Math.max(0, Math.min(this.maxTier, tier | 0));
    this.opts = opts;
    this.slowFor = 0; this.fastFor = 0;
    this.ema = null;       // smoothed interval
    this.workEma = null;   // smoothed work
  }

  get settings() { return TIERS[this.tier]; }

  // Returns true when the tier changed.
  sample(intervalMs, workMs) {
    if (!Number.isFinite(intervalMs) || !Number.isFinite(workMs) || intervalMs <= 0 || workMs < 0) return false;
    if (intervalMs > 250) return false;                // tab was hidden / debugger: ignore
    const k = 0.1;
    this.ema = this.ema == null ? intervalMs : this.ema + (intervalMs - this.ema) * k;
    this.workEma = this.workEma == null ? workMs : this.workEma + (workMs - this.workEma) * k;
    const dt = intervalMs / 1000;
    const o = this.opts;
    const slow = this.ema > o.slowIntervalMs || this.workEma > o.slowWorkMs;
    const fast = this.ema < o.fastIntervalMs && this.workEma < o.fastWorkMs;
    this.slowFor = slow ? this.slowFor + dt : 0;
    this.fastFor = fast ? this.fastFor + dt : 0;
    if (this.slowFor >= o.downAfterS && this.tier > 0) {
      this.tier--; this.slowFor = 0; this.fastFor = 0; return true;
    }
    if (this.fastFor >= o.upAfterS && this.tier < this.maxTier) {
      this.tier++; this.fastFor = 0; this.slowFor = 0; return true;
    }
    return false;
  }
}
