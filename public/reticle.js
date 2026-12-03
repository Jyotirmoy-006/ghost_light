// Ghost Light — the player's reticle on the laptop (Step 6, R105–R107).
// A thin amber ring with four ticks at the SMOOTHED aim (render-only). Phosphor and
// tightened over a LIT, hittable soul (so it never reveals a ghost outside the beam).
// A shot pulses a ring for 150 ms at the REGISTERED shot point, then leaves a marker there
// (phosphor = hit, dim bone = miss) that fades over 400 ms. AIM LOST: nothing is drawn.
// Drawn on the scene canvas, which is always under the seals layer.

const AMBER = '240,180,90', PHOSPHOR = '168,216,200', BONE = '216,208,184';
export const RETICLE_R_H = 0.012;  // ring radius, fraction of viewport height (size 1)
export const PULSE_MS = 150;
export const MARK_MS = 400;

export class Reticle {
  constructor() {
    this.enabled = true;
    this.size = 1;
    this.shots = [];       // [{x, y, hit, at}] (normalised), newest last, max 6
    this.clock = null;     // test hook: fixed time for screenshots (null = live)
  }

  now(t) { return this.clock != null ? this.clock : t; }

  // A registered shot: aim actually used by the shot (null when AIM LOST: no marker).
  shot(aim, hit, t) {
    if (!aim || !Number.isFinite(aim.x) || !Number.isFinite(aim.y)) return;
    this.shots.push({ x: aim.x, y: aim.y, hit: !!hit, at: t });
    if (this.shots.length > 6) this.shots.shift();
  }

  // aim: smoothed {x, y} or null; hot: a lit, hittable soul is under the aim.
  draw(ctx, W, H, aim, { hot = false, reduce = false, t = performance.now() } = {}) {
    const now = this.now(t);
    // shot pulses and markers (also when aim is lost now: they mark where shots landed)
    for (const s of this.shots) {
      const age = now - s.at;
      if (age < 0 || age > PULSE_MS + MARK_MS) continue;
      const x = s.x * W, y = s.y * H, base = RETICLE_R_H * H * this.size;
      if (age < PULSE_MS) {
        if (!reduce) {
          const k = age / PULSE_MS;
          ctx.strokeStyle = `rgba(${s.hit ? PHOSPHOR : AMBER},${(0.9 * (1 - k)).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.5, H * 0.002);
          ctx.beginPath(); ctx.arc(x, y, base * (1 + 1.6 * k), 0, Math.PI * 2); ctx.stroke();
        }
      } else {
        const k = (age - PULSE_MS) / MARK_MS;
        ctx.fillStyle = `rgba(${s.hit ? PHOSPHOR : BONE},${((s.hit ? 0.95 : 0.6) * (1 - k)).toFixed(3)})`;
        const m = Math.max(2, base * 0.28);
        ctx.beginPath(); ctx.arc(x, y, m, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (!this.enabled || !aim || !Number.isFinite(aim.x) || !Number.isFinite(aim.y)) return;
    const x = aim.x * W, y = aim.y * H;
    const r = RETICLE_R_H * H * this.size * (hot ? 0.72 : 1);
    const col = hot ? PHOSPHOR : AMBER;
    ctx.lineWidth = Math.max(1.25, H * 0.0016);
    // a dark under-stroke keeps the thin ring readable on the lit wallpaper
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth += 1.5;
    this._shape(ctx, x, y, r);
    ctx.lineWidth -= 1.5;
    ctx.strokeStyle = `rgba(${col},0.95)`;
    this._shape(ctx, x, y, r);
  }

  _shape(ctx, x, y, r) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    const a = r * 1.35, b = r * 2.05;          // four short ticks outside the ring
    ctx.beginPath();
    ctx.moveTo(x - b, y); ctx.lineTo(x - a, y);
    ctx.moveTo(x + a, y); ctx.lineTo(x + b, y);
    ctx.moveTo(x, y - b); ctx.lineTo(x, y - a);
    ctx.moveTo(x, y + a); ctx.lineTo(x, y + b);
    ctx.stroke();
  }
}
