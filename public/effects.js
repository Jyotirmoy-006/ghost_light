// Ghost Light — cheap screen effects, all drawn on the scene canvas (UNDER the seals).
// Cached per resize: grain tile, scanline + vignette layer, pulse vignette.
// Reduce effects: no grain, no scanlines, no pulse (static vignette only).
// No flashes: every effect is continuous and low-amplitude.

export class Effects {
  constructor() {
    this.grainTile = null; this.grainPattern = null; this.overlay = null; this.pulseLayer = null;
    this.beatTimer = 0; this.beatEnv = 0;
  }

  resize(ctx, W, H) {
    this.W = W; this.H = H;
    // grain: one 128 px tile of noise, precomputed once
    if (!this.grainTile) {
      const t = document.createElement('canvas'); t.width = t.height = 128;
      const tc = t.getContext('2d'); const img = tc.createImageData(128, 128);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = (Math.random() * 255) | 0;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 20;
      }
      tc.putImageData(img, 0, 0);
      this.grainTile = t;
    }
    this.grainPattern = ctx.createPattern(this.grainTile, 'repeat');
    // static layer: faint scanlines + vignette
    const o = document.createElement('canvas'); o.width = W; o.height = H;
    const oc = o.getContext('2d');
    oc.fillStyle = 'rgba(0,0,0,0.07)';
    for (let y = 0; y < H; y += 3) oc.fillRect(0, y, W, 1);
    this.overlay = o;
    this.vignette = this._vignette(W, H, 0.62);
    this.pulseLayer = this._vignette(W, H, 0.5);
  }

  _vignette(W, H, strength) {
    const v = document.createElement('canvas'); v.width = W; v.height = H;
    const vc = v.getContext('2d');
    const g = vc.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.hypot(W, H) * 0.56);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${strength})`);
    vc.fillStyle = g; vc.fillRect(0, 0, W, H);
    return v;
  }

  // The deterministic part of the effects (vignette + scanlines): used by the room to
  // calibrate its ambient brightness against what is actually displayed.
  drawStatic(ctx) {
    ctx.drawImage(this.vignette, 0, 0);
    ctx.drawImage(this.overlay, 0, 0);
  }

  // proximity 0..1 (ghost closeness) sets the heartbeat rate; same formula as audio.js.
  draw(ctx, dt, { reduce, proximity = 0, pulse = true, grain = true }) {
    ctx.drawImage(this.vignette, 0, 0);
    if (reduce) return;
    ctx.drawImage(this.overlay, 0, 0);
    // grain: shift the precomputed tile each frame (off at the lowest quality tier)
    if (grain) {
      ctx.save();
      ctx.translate((Math.random() * 128) | 0, (Math.random() * 128) | 0);
      ctx.fillStyle = this.grainPattern;
      ctx.fillRect(-128, -128, this.W + 256, this.H + 256);
      ctx.restore();
    }
    if (!pulse) return;
    // heartbeat pulse in the vignette: interval 1.1 s -> 0.55 s as the ghost nears (< 2 Hz)
    const p = Math.max(0, Math.min(1, proximity));
    const interval = 1.1 - 0.55 * p;
    this.beatTimer += dt;
    if (this.beatTimer >= interval) { this.beatTimer = 0; this.beatEnv = 1; }
    this.beatEnv = Math.max(0, this.beatEnv - dt * 3.2);
    const a = this.beatEnv * (0.06 + 0.22 * p); // subtle: a darkening of the edges, < 2 per second
    if (a > 0.01) { ctx.globalAlpha = a; ctx.drawImage(this.pulseLayer, 0, 0); ctx.globalAlpha = 1; }
  }
}
