// Ghost Light — snapshot interpolation for the phone aim on the laptop (pure, visual only).
// The phone sends aim samples at <= 60 Hz with its own clock; the laptop draws at 60–144 Hz.
// Drawing the newest packet makes the beam step and judder. Instead (as in game netcode),
// render slightly in the past and blend between the two samples that bracket that time.
//  - clock sync: hostTime = senderTime + offset, offset = min(arrival - senderTime) over a
//    sliding window (the least-delayed packet bounds the true offset);
//  - render delay: about two sender intervals plus jitter, clamped to [MIN_DELAY, MAX_DELAY];
//  - extrapolation past the newest sample is capped at MAX_EXTRAP_MS;
//  - tracking lost (x < 0 samples) or silence > STALE_MS renders as null (AIM LOST), never
//    as a frozen live beam.
// Shots are NOT affected: the gun still sends the aim it used for each shot (aim-history).

export const MIN_DELAY_MS = 30;
export const MAX_DELAY_MS = 120;
export const MAX_EXTRAP_MS = 60;
export const STALE_MS = 250;
const WINDOW = 64;

function fin(v) { return typeof v === 'number' && Number.isFinite(v); }

export class AimInterp {
  constructor() { this.reset(); }

  reset() {
    this.buf = [];          // {h: hostTime, x, y, valid}
    this.offsets = [];      // arrival - sender, sliding window
    this.offset = null;
    this.lastSender = null;
    this.interval = 33;     // ms, EMA of sender intervals
    this.jitter = 8;        // ms, EMA of |arrival-time error|
  }

  get delay() { return Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, 2 * this.interval + 2 * this.jitter)); }

  // senderT: phone performance.now(); arrival: host performance.now(); x,y normalised (x<0 = lost)
  push(senderT, x, y, arrival) {
    if (!fin(senderT) || !fin(arrival) || !fin(x) || !fin(y)) return false;
    if (this.lastSender !== null && senderT <= this.lastSender) {
      if (senderT < this.lastSender - 1000) this.reset(); // sender restarted (page reload)
      else return false;                                   // duplicate / reordered: drop
    }
    if (this.lastSender !== null) {
      const dt = senderT - this.lastSender;
      if (dt > 0 && dt < 500) this.interval += (dt - this.interval) * 0.1;
    }
    this.lastSender = senderT;
    const off = arrival - senderT;
    this.offsets.push(off);
    if (this.offsets.length > WINDOW) this.offsets.shift();
    const minOff = Math.min(...this.offsets);
    this.jitter += (Math.min(200, off - minOff) - this.jitter) * 0.1;
    this.offset = minOff;
    const valid = x >= 0 && y >= 0;
    // samples keep the SENDER time; they are mapped with the current offset when read
    this.buf.push({ s: senderT, x, y, valid });
    if (this.buf.length > WINDOW) this.buf.shift();
    return true;
  }

  // Detailed sample at host time `now`: {x, y, mode, a, b, u} or null.
  sampleDetailed(now) {
    if (!fin(now) || this.offset === null || this.buf.length === 0) return null;
    const hostT = (s) => s + this.offset;
    const newest = this.buf[this.buf.length - 1];
    if (now - hostT(newest.s) > STALE_MS) return null;
    const target = now - this.delay;
    // find the last sample at or before target
    let i = this.buf.length - 1;
    while (i >= 0 && hostT(this.buf[i].s) > target) i--;
    if (i < 0) {
      // target older than the whole buffer: use the oldest sample if valid
      const o = this.buf[0];
      return o.valid ? { x: o.x, y: o.y, mode: 'hold', a: o, b: o, u: 0 } : null;
    }
    const a = this.buf[i];
    if (!a.valid) return null;                     // tracking was lost at that moment
    const b = this.buf[i + 1];
    if (b) {
      if (!b.valid) return { x: a.x, y: a.y, mode: 'hold', a, b: a, u: 0 }; // about to be lost
      const span = hostT(b.s) - hostT(a.s);
      const u = span > 0 ? Math.min(1, Math.max(0, (target - hostT(a.s)) / span)) : 1;
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, mode: 'interp', a, b, u };
    }
    // a is the newest sample: extrapolate from the previous valid one, capped
    const p = this.buf[i - 1];
    const ahead = Math.min(MAX_EXTRAP_MS, target - hostT(a.s));
    if (!p || !p.valid || ahead <= 0) return { x: a.x, y: a.y, mode: 'hold', a, b: a, u: 0 };
    const span = a.s - p.s;
    if (!(span > 0) || span > 200) return { x: a.x, y: a.y, mode: 'hold', a, b: a, u: 0 };
    const k = ahead / span;
    return { x: a.x + (a.x - p.x) * k, y: a.y + (a.y - p.y) * k, mode: 'extrap', a, b: p, u: k };
  }

  sample(now) {
    const d = this.sampleDetailed(now);
    return d ? { x: d.x, y: d.y } : null;
  }
}
