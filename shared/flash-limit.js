// Ghost Light — flash limiter (pure). Any bright, sudden visual event (hit glint, banish
// flare) must ask permission; at most MAX_PER_SECOND are granted in any 1-second window,
// keeping the game under the 3-flashes-per-second accessibility limit by construction.

export const MAX_PER_SECOND = 3;

export class FlashLimiter {
  constructor(max = MAX_PER_SECOND) { this.max = max; this.times = []; }
  // now: ms. Returns true if a flash may be shown now (and records it).
  allow(now) {
    if (!Number.isFinite(now)) return false;
    while (this.times.length && now - this.times[0] >= 1000) this.times.shift();
    if (this.times.length >= this.max) return false;
    this.times.push(now);
    return true;
  }
}
