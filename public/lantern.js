// Ghost Light — the ghost and the lantern beam state (behaviour only; drawing of the room
// and the beam reveal lives in room.js). Original art drawn in code.
// The ghost never enters a seal's keep-out zone (shared/ui-layout.js, tested).

import { ghostPositionOk } from '../shared/ui-layout.js';

const GHOST_RADIUS = 0.05;      // hit radius, fraction of viewport height
export const BEAM_RADIUS_H = 0.30;

export class LanternRoom {
  constructor(audio) {
    this.audio = audio;
    this.reduceEffects = false;
    this.time = 0;
    this.flicker = 1;
    this.proximity = 0;          // 0..1, drives heartbeat audio + visual pulse
    this.reset(16 / 9);
  }

  setReduceEffects(v) { this.reduceEffects = v; }

  reset(aspect) {
    this.ghost = { x: 0.62, y: 0.45, vx: 0.006, vy: 0.004, noticed: 0, dissolving: 0, alive: true, respawn: 0 };
    if (!ghostPositionOk(this.ghost.x, this.ghost.y, aspect)) { this.ghost.x = 0.5; this.ghost.y = 0.5; }
  }

  _spawn(aspect) {
    const g = this.ghost;
    for (let i = 0; i < 40; i++) {
      const x = 0.2 + Math.random() * 0.6, y = 0.2 + Math.random() * 0.6;
      if (ghostPositionOk(x, y, aspect)) { g.x = x; g.y = y; return; }
    }
    g.x = 0.5; g.y = 0.5; // always valid (tested)
  }

  // dt seconds; aim {x, y} normalised or null (beam off / AIM LOST); aspect = w/h.
  update(dt, aim, aspect) {
    this.time += dt;
    // continuous small flicker (<= ~8% amplitude, never a flash); steady when reduced
    this.flicker = this.reduceEffects ? 1
      : 0.94 + 0.05 * Math.sin(this.time * 9.1) * Math.sin(this.time * 3.7 + 1.2) + 0.02 * (Math.random() - 0.5);

    const g = this.ghost;
    if (!g.alive) {
      this.proximity = 0;
      g.respawn -= dt;
      if (g.respawn <= 0) {
        g.alive = true; g.dissolving = 0; g.noticed = 0;
        this._spawn(aspect);
      }
      return;
    }
    if (g.dissolving > 0) {
      g.dissolving += dt;
      if (g.dissolving > 1) { g.alive = false; g.respawn = 3 + Math.random() * 3; }
      return;
    }
    // drift, clamped so the ghost never touches a seal keep-out or leaves the screen
    const nx = g.x + g.vx * dt * (1 + Math.sin(this.time * 0.7));
    const ny = g.y + g.vy * dt * (1 + Math.cos(this.time * 0.5));
    if (ghostPositionOk(nx, ny, aspect)) { g.x = nx; g.y = ny; }
    else if (ghostPositionOk(nx, g.y, aspect)) { g.x = nx; g.vy *= -1; }
    else if (ghostPositionOk(g.x, ny, aspect)) { g.y = ny; g.vx *= -1; }
    else { g.vx *= -1; g.vy *= -1; }
    if (!ghostPositionOk(g.x, g.y, aspect)) this._spawn(aspect); // e.g. after a resize

    // proximity -> heartbeat; direction -> whisper
    const dx = (aim ? aim.x : 0.5) - g.x, dy = (aim ? aim.y : 0.5) - g.y;
    const dist = Math.hypot(dx * aspect, dy);
    this.proximity = 1 - Math.min(1, dist * 1.4);
    this.audio.heartbeat(dt, this.proximity);
    if (Math.random() < dt * 0.12) this.audio.whisper(Math.max(-1, Math.min(1, -dx * 2.5)));

    // recoil when noticed (beam on it)
    if (aim) {
      const dToGhost = Math.hypot((aim.x - g.x) * aspect, aim.y - g.y);
      if (dToGhost < GHOST_RADIUS * 2.5) {
        g.noticed += dt;
        if (g.noticed > 0.25) {
          const len = Math.max(1e-6, dToGhost);
          g.vx = -(dx / len) * 0.10 * (1 + Math.random() * 0.4);
          g.vy = -(dy / len) * 0.10 * (1 + Math.random() * 0.4);
          g.noticed = -0.8;
          this.audio.whisper(Math.max(-1, Math.min(1, (g.x - 0.5) * 3)));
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

  // Draw the ghost in pixel space (caller clips/masks it to the beam). ox, oy: canvas origin.
  drawGhost(ctx, w, h, ox = 0, oy = 0) {
    const g = this.ghost;
    if (!g.alive) return;
    const gx = g.x * w - ox, gy = g.y * h - oy;
    const grow = g.dissolving > 0 ? 1 + g.dissolving * 0.6 : 1; // bounded: see GHOST_EXTENT_H
    const r = GHOST_RADIUS * h * grow;
    const alpha = g.dissolving > 0 ? Math.max(0, 1 - g.dissolving) : 0.82;
    ctx.save();
    ctx.globalAlpha = alpha;
    const body = ctx.createRadialGradient(gx, gy - r * 0.3, r * 0.1, gx, gy, r * 1.3);
    body.addColorStop(0, 'rgba(206,236,226,0.95)');
    body.addColorStop(0.6, 'rgba(168,216,200,0.75)');   // --phosphor
    body.addColorStop(1, 'rgba(168,216,200,0)');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(gx - r, gy + r * 0.9);
    ctx.quadraticCurveTo(gx - r * 1.1, gy - r * 0.4, gx - r * 0.35, gy - r);
    ctx.quadraticCurveTo(gx, gy - r * 1.35, gx + r * 0.35, gy - r);
    ctx.quadraticCurveTo(gx + r * 1.1, gy - r * 0.4, gx + r, gy + r * 0.9);
    const sway = Math.sin(this.time * 2.3) * r * 0.08;
    for (let i = 3; i >= -3; i--) {
      ctx.quadraticCurveTo(gx + (i + 0.5) * r / 3 + sway, gy + r * (i % 2 ? 0.55 : 1.25), gx + i * r / 3, gy + r * 0.9);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(4,5,6,0.9)'; // hollow eyes
    ctx.beginPath();
    ctx.ellipse(gx - r * 0.32, gy - r * 0.25, r * 0.13, r * 0.22, 0, 0, Math.PI * 2);
    ctx.ellipse(gx + r * 0.32, gy - r * 0.25, r * 0.13, r * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Faint cue just outside the beam, on the beam edge facing the ghost. Pixel coords or null.
  ghostCue(aim, beamRpx, w, h) {
    const g = this.ghost;
    if (!aim || !g.alive || g.dissolving > 0) return null;
    const ax = aim.x * w, ay = aim.y * h, gx = g.x * w, gy = g.y * h;
    const d = Math.hypot(gx - ax, gy - ay);
    if (d < beamRpx * 0.95 || d > beamRpx * 2.6) return null; // inside the beam, or too far
    const k = (beamRpx * 1.08) / d;
    return { x: ax + (gx - ax) * k, y: ay + (gy - ay) * k, strength: 1 - (d - beamRpx) / (beamRpx * 1.6) };
  }
}
