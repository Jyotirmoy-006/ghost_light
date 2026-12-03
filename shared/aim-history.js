// Ghost Light — timestamped aim buffer and shot lookup.
// Shot timing rule: a shot uses the latest valid aim at or before (touchTime - 80 ms).
// The sample is rejected if older than 200 ms at the lookup point (i.e. relative to the
// clock time when lookup happens). Pure logic; time values are ms on one clock.

export const SHOT_LATENCY_MS = 80;  // aim used: latest at or before touch - 80ms
export const STALE_MS = 200;        // sample older than this at lookup => reject

export class AimHistory {
  constructor(maxAge = 2000) {
    this.samples = []; // {t, x, y}
    this.maxAge = maxAge;
  }

  push(t, x, y) {
    if (!Number.isFinite(t) || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    const last = this.samples[this.samples.length - 1];
    if (last && t < last.t) return false; // monotonic clock expected
    this.samples.push({ t, x, y });
    const cutoff = t - this.maxAge;
    while (this.samples.length && this.samples[0].t < cutoff) this.samples.shift();
    return true;
  }

  // Latest sample with t <= atOrBefore (ms on the same clock).
  latestAtOrBefore(atOrBefore) {
    let lo = 0, hi = this.samples.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.samples[mid].t <= atOrBefore) { ans = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    return ans >= 0 ? this.samples[ans] : null;
  }

  // Shot lookup. touchTime: touch timestamp; now: clock at the moment of lookup.
  // Returns {t, x, y} or null (too stale / no sample).
  lookupShot(touchTime, now) {
    if (!Number.isFinite(touchTime) || !Number.isFinite(now)) return null;
    const sample = this.latestAtOrBefore(touchTime - SHOT_LATENCY_MS);
    if (!sample) return null;
    if (now - sample.t > STALE_MS) return null; // stale at lookup point
    return sample;
  }

  get latest() {
    return this.samples.length ? this.samples[this.samples.length - 1] : null;
  }
}
