// Ghost Light — lantern test room. Almost-black scene; the beam reveals one ghost.
// Original art drawn in code. No third-party assets.

const GHOST_RADIUS = 0.05; // of viewport height

export class LanternRoom {
  constructor(audio, opts = {}) {
    this.audio = audio;
    this.reduceEffects = false;
    this.ghost = { x: 0.62, y: 0.45, vx: 0.006, vy: 0.004, noticed: 0, dissolving: 0, alive: true, respawn: 0 };
    this.time = 0;
    this._flicker = 1;
  }

  setReduceEffects(v) { this.reduceEffects = v; }

  // dt seconds; aim {x, y} normalised or null (beam off / AIM LOST); aspect = w/h.
  update(dt, aim, aspect) {
    this.time += dt;
    this._flicker = 0.92 + 0.08 * Math.sin(this.time * 9.1) * Math.sin(this.time * 3.7 + 1.2)
      + (this.reduceEffects ? 0 : 0.03 * (Math.random() - 0.5));

    const g = this.ghost;
    if (!g.alive) {
      g.respawn -= dt;
      if (g.respawn <= 0) {
        g.alive = true; g.dissolving = 0; g.noticed = 0;
        g.x = 0.15 + Math.random() * 0.7; g.y = 0.25 + Math.random() * 0.5;
      }
      return;
    }
    if (g.dissolving > 0) {
      g.dissolving += dt;
      if (g.dissolving > 1) { g.alive = false; g.respawn = 3 + Math.random() * 3; }
      return;
    }
    // drift
    g.x += g.vx * dt * (1 + Math.sin(this.time * 0.7));
    g.y += g.vy * dt * (1 + Math.cos(this.time * 0.5));
    if (g.x < 0.08 || g.x > 0.92) g.vx *= -1;
    if (g.y < 0.18 || g.y > 0.85) g.vy *= -1;

    // proximity -> heartbeat; direction -> whisper
    const dx = (aim ? aim.x : 0.5) - g.x, dy = (aim ? aim.y : 0.5) - g.y;
    const dist = Math.hypot(dx * aspect, dy);
    this.audio.heartbeat(dt, 1 - Math.min(1, dist * 1.4));
    if (Math.random() < dt * 0.12) this.audio.whisper(Math.max(-1, Math.min(1, dx * 2.5)));

    // recoil when noticed (beam on it)
    if (aim) {
      const dToGhost = Math.hypot((aim.x - g.x) * aspect, aim.y - g.y);
      if (dToGhost < GHOST_RADIUS * 2.5) {
        g.noticed += dt;
        if (g.noticed > 0.25) {
          // dart away from the beam
          const len = Math.max(1e-6, dToGhost);
          g.vx = -(dx / len) * 0.10 * (1 + Math.random() * 0.4);
          g.vy = -(dy / len) * 0.10 * (1 + Math.random() * 0.4);
          g.noticed = -0.8;
          this.audio.whisper(Math.max(-1, Math.min(1, -dx * 3)));
        }
      } else if (g.noticed > 0) g.noticed = 0;
    }
  }

  // shot: aim {x,y} normalised, aspect. Returns true if the ghost was hit and starts dissolving.
  shoot(aim, aspect) {
    if (!aim || !this.ghost.alive || this.ghost.dissolving > 0) return false;
    const d = Math.hypot((aim.x - this.ghost.x) * aspect, aim.y - this.ghost.y);
    if (d <= GHOST_RADIUS) {
      this.ghost.dissolving = 0.001;
      this.audio.cry();
      return true;
    }
    this.audio.click();
    return false;
  }

  render(ctx, w, h, aim) {
    ctx.clearRect(0, 0, w, h);
    // near-black room
    ctx.fillStyle = '#050507';
    ctx.fillRect(0, 0, w, h);
    // faint vignette edges only (rest is darkness)

    const beamR = 0.30 * h * this._flicker;
    if (aim) {
      const cx = aim.x * w, cy = aim.y * h;
      // warm lantern beam
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, beamR);
      grad.addColorStop(0, 'rgba(232,169,75,0.55)');
      grad.addColorStop(0.55, 'rgba(120,84,38,0.18)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, beamR, 0, Math.PI * 2);
      ctx.fill();
    }

    // ghost: drawn to an offscreen layer, then masked by the beam (visible only in light)
    if (this.ghost.alive) {
      const gx = this.ghost.x * w, gy = this.ghost.y * h;
      const r = GHOST_RADIUS * h * (this.ghost.dissolving > 0 ? 1 + this.ghost.dissolving * 1.5 : 1);
      ctx.save();
      if (aim) {
        ctx.beginPath();
        ctx.arc(aim.x * w, aim.y * h, beamR, 0, Math.PI * 2);
        ctx.clip();
      } else {
        ctx.beginPath();
        ctx.rect(0, 0, 0, 0); // fully dark: nothing visible
        ctx.clip();
      }
      const alpha = this.ghost.dissolving > 0 ? Math.max(0, 1 - this.ghost.dissolving) : 0.85;
      ctx.globalAlpha = alpha;
      // pale phosphor body: shroud shape
      ctx.fillStyle = '#bfe6c1';
      ctx.beginPath();
      ctx.moveTo(gx - r, gy + r * 0.9);
      ctx.quadraticCurveTo(gx - r * 1.1, gy - r * 0.4, gx - r * 0.35, gy - r);
      ctx.quadraticCurveTo(gx, gy - r * 1.35, gx + r * 0.35, gy - r);
      ctx.quadraticCurveTo(gx + r * 1.1, gy - r * 0.4, gx + r, gy + r * 0.9);
      // ragged bottom
      for (let i = 3; i >= -3; i--) {
        ctx.quadraticCurveTo(gx + (i + 0.5) * r / 3, gy + r * (i % 2 ? 0.55 : 1.25), gx + i * r / 3, gy + r * 0.9);
      }
      ctx.closePath();
      ctx.fill();
      // hollow eyes
      ctx.fillStyle = '#050507';
      ctx.beginPath();
      ctx.ellipse(gx - r * 0.32, gy - r * 0.25, r * 0.13, r * 0.22, 0, 0, Math.PI * 2);
      ctx.ellipse(gx + r * 0.32, gy - r * 0.25, r * 0.13, r * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    return { ghostAlive: this.ghost.alive };
  }
}
