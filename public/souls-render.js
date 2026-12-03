// Ghost Light — soul rendering, particles and dust (original art, drawn in code).
// Performance rules (R81): no gradients or canvases are created per frame. Glows and dots
// are sprites cached at resize; particles live in a fixed pool and are reused.

import { BANISH_SECONDS } from '../shared/souls.js';
import { circleClear } from '../shared/ui-layout.js';

const POOL = 320;
const DUST = 70;

function sprite(size, stops) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d').createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) g.addColorStop(o, col);
  const x = c.getContext('2d'); x.fillStyle = g; x.fillRect(0, 0, size, size);
  return c;
}

export class SoulRenderer {
  constructor() {
    this.parts = Array.from({ length: POOL }, () => ({ live: false }));
    this.dust = Array.from({ length: DUST }, () => ({ x: Math.random(), y: Math.random(), vx: 0, vy: 0, s: 0, p: Math.random() * 10 }));
    for (const d of this.dust) { d.vx = (Math.random() - 0.5) * 0.004; d.vy = -0.002 - Math.random() * 0.004; d.s = 0.6 + Math.random() * 1.6; }
    this.emitAcc = new Map();
    this.dustCount = DUST;
    this.particleRate = 1;
    this.texts = Array.from({ length: 10 }, () => ({ live: false }));
  }

  // Quality tier settings from shared/quality.js (R96).
  setQuality(q) { this.dustCount = Math.min(DUST, q.dust); this.particleRate = q.particleRate; }

  // Floating score text at a normalised position (pooled; never allocates per frame).
  popText(nx, ny, text, kind = 'score') {
    const t = this.texts.find((q) => !q.live) || this.texts[0];
    t.live = true; t.x = nx * this.W; t.y = ny * this.H; t.text = text; t.kind = kind; t.age = 0;
  }

  resize(W, H) {
    this.W = W; this.H = H;
    // cached sprites (built once per resize, never per frame)
    this.glow = sprite(128, [[0, 'rgba(168,216,200,0.55)'], [0.5, 'rgba(168,216,200,0.16)'], [1, 'rgba(168,216,200,0)']]);
    this.dot = sprite(32, [[0, 'rgba(220,245,236,1)'], [0.4, 'rgba(168,216,200,0.6)'], [1, 'rgba(168,216,200,0)']]);
    this.ember = sprite(32, [[0, 'rgba(255,236,190,1)'], [0.4, 'rgba(240,180,90,0.7)'], [1, 'rgba(240,180,90,0)']]);
    this.eye = sprite(24, [[0, 'rgba(230,255,246,1)'], [0.35, 'rgba(168,216,200,0.85)'], [1, 'rgba(168,216,200,0)']]);
    this.smoke = sprite(64, [[0, 'rgba(30,34,32,0.5)'], [1, 'rgba(30,34,32,0)']]);
  }

  _emit(kind, x, y, vx, vy, life, size, extra = {}) {
    const p = this.parts.find((q) => !q.live);
    if (!p) return;
    p.live = true; p.kind = kind; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.age = 0; p.life = life; p.size = size;
    p.cx = extra.cx; p.cy = extra.cy; p.ang = extra.ang || 0; p.rad = extra.rad || 0; p.spin = extra.spin || 0;
  }

  // events from SoulField.tick / shoot; aim normalised (lantern position for the spiral)
  onEvent(e, aim) {
    const { W, H } = this;
    const s = e.soul;
    if (!s) return;
    const x = s.x * W, y = s.y * H, r = s.r * H;
    if (e.type === 'banish') {
      // the soul is torn into motes that spiral into the lantern
      const cx = (aim ? aim.x : s.x) * W, cy = (aim ? aim.y : s.y) * H;
      const n = Math.max(10, Math.round((s.type === 'widow' ? 80 : s.type === 'shade' ? 46 : 32) * this.particleRate));
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2;
        const rad = r * (0.6 + Math.random() * 1.2);
        this._emit('spiral', x, y, 0, 0, 1.0 + Math.random() * 0.5, 2 + Math.random() * 3,
          { cx, cy, ang, rad, spin: 3 + Math.random() * 3 });
      }
      for (let i = 0; i < 10; i++) this._emit('ember', cx, cy, (Math.random() - 0.5) * H * 0.2, (Math.random() - 0.5) * H * 0.2, 0.6, 3);
    } else if (e.type === 'hurt') {
      for (let i = 0; i < 14; i++) this._emit('ecto', x, y, (Math.random() - 0.5) * H * 0.4, (Math.random() - 0.7) * H * 0.4, 0.7, 3);
    } else if (e.type === 'snuff') {
      for (let i = 0; i < 18; i++) this._emit('smoke', x, y, (Math.random() - 0.5) * H * 0.08, -H * (0.03 + Math.random() * 0.06), 1.6, 18 + Math.random() * 20);
    }
  }

  update(dt, field) {
    const { W, H } = this;
    // ectoplasm trails: each soul sheds a few motes per second behind it
    for (const s of field.souls) {
      if (s.state === 'banishing') continue;
      const rate = (s.type === 'wisp' ? 14 : s.type === 'shade' || s.type === 'widow' ? 9 : 5) * this.particleRate;
      const acc = (this.emitAcc.get(s.id) || 0) + dt * rate * s.alpha;
      let n = Math.floor(acc);
      this.emitAcc.set(s.id, acc - n);
      const r = s.r * H;
      while (n-- > 0) {
        this._emit('ecto', s.x * W - s.vx * W * 0.3 + (Math.random() - 0.5) * r, s.y * H + r * 0.6,
          -s.vx * W * 0.2 + (Math.random() - 0.5) * H * 0.02, -H * (0.01 + Math.random() * 0.03), 0.9 + Math.random() * 0.6, 1.5 + Math.random() * 2.5);
      }
    }
    if (this.emitAcc.size > 32) for (const id of this.emitAcc.keys()) if (!field.souls.some((s) => s.id === id)) this.emitAcc.delete(id);
    for (const p of this.parts) {
      if (!p.live) continue;
      p.age += dt;
      if (p.age >= p.life) { p.live = false; continue; }
      if (p.kind === 'spiral') {
        // ease the orbit radius to 0 while spinning: the soul is drawn into the flame
        const k = p.age / p.life, e = k * k * (3 - 2 * k);
        p.ang += p.spin * dt * (1 + 2 * k);
        const sx = p.x + (p.cx - p.x) * e, sy = p.y + (p.cy - p.y) * e;
        p.px = sx + Math.cos(p.ang) * p.rad * (1 - e);
        p.py = sy + Math.sin(p.ang) * p.rad * (1 - e);
      } else {
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx *= Math.exp(-dt * 1.5); p.vy *= Math.exp(-dt * 1.5);
        p.px = p.x; p.py = p.y;
      }
    }
    for (const tx of this.texts) if (tx.live && (tx.age += dt) > 1.1) tx.live = false;
    for (const d of this.dust) {
      d.p += dt;
      d.x += (d.vx + Math.sin(d.p * 0.7) * 0.002) * dt; d.y += d.vy * dt;
      if (d.y < -0.02) { d.y = 1.02; d.x = Math.random(); }
      if (d.x < -0.02) d.x = 1.02; else if (d.x > 1.02) d.x = -0.02;
    }
  }

  // Drawn INTO the beam layer (masked by the beam afterwards): dust motes and the souls.
  drawInBeam(bc, ox, oy, field, aim, t) {
    const { W, H } = this;
    bc.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.dustCount; i++) {
      const d = this.dust[i];
      const x = d.x * W - ox, y = d.y * H - oy;
      if (x < -4 || y < -4 || x > bc.canvas.width + 4 || y > bc.canvas.height + 4) continue;
      bc.globalAlpha = 0.25 + 0.25 * Math.sin(d.p * 2.3);
      bc.drawImage(this.ember, x - d.s * 2, y - d.s * 2, d.s * 4, d.s * 4);
    }
    bc.globalAlpha = 1;
    bc.globalCompositeOperation = 'source-over';
    for (const s of field.souls) this._drawSoul(bc, s, ox, oy, aim, t);
    // ectoplasm motes near souls are only seen in the light too
    bc.globalCompositeOperation = 'lighter';
    for (const p of this.parts) {
      if (!p.live || (p.kind !== 'ecto')) continue;
      const a = 1 - p.age / p.life;
      bc.globalAlpha = 0.5 * a;
      bc.drawImage(this.dot, p.px - ox - p.size * 2, p.py - oy - p.size * 2, p.size * 4, p.size * 4);
    }
    bc.globalAlpha = 1;
    bc.globalCompositeOperation = 'source-over';
  }

  _drawSoul(c, s, ox, oy, aim, t) {
    const { W, H } = this;
    const widow = s.type === 'widow';
    const banishK = s.state === 'banishing' ? Math.min(1, s.t / BANISH_SECONDS) : 0;
    const grow = 1 + banishK * 0.6;
    const r = s.r * H * grow;
    const shake = s.hurt > 0 ? Math.sin(t * 70) * r * 0.12 * (s.hurt / 0.6) : 0;
    const x = s.x * W - ox + shake, y = s.y * H - oy + Math.sin(s.phase * 1.7) * r * 0.08; // gentle bob
    const alpha = s.alpha * (1 - banishK) * (1 - banishK); // torn away quickly while the motes spiral out
    if (alpha <= 0.01) return;
    const breathe = 1 + Math.sin(s.phase * 2.1) * 0.04;
    // glow halo (cached sprite)
    c.globalAlpha = alpha * (s.type === 'shade' ? 0.8 : 1);
    c.drawImage(this.glow, x - r * 2.2, y - r * 2.2, r * 4.4, r * 4.4);
    // tail: hangs DOWN like a shroud and trails a little behind the motion
    const sp = Math.hypot(s.vx * W, s.vy * H);
    let tx = (sp > 1 ? -(s.vx * W) / sp : 0) * 0.55, ty = (sp > 1 ? -(s.vy * H) / sp : 0) * 0.55 + 1;
    const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    const nx = -ty, ny = tx; // tail normal
    const len = r * (s.type === 'wisp' ? 2.7 : s.type === 'shade' ? 2.1 : widow ? 1.25 : 1.4);
    const wide = s.type === 'shade' ? 1.2 : widow ? 1.05 : s.type === 'lurker' ? 1.05 : 0.9;
    // outline points: head arc, then both sides of the wavering tail
    const pts = [];
    const ha = Math.atan2(ty, tx);
    for (let i = 0; i <= 8; i++) {
      const a = ha + Math.PI * 0.5 + (i / 8) * Math.PI;
      pts.push([x + Math.cos(a) * r * breathe * wide, y + Math.sin(a) * r * breathe]);
    }
    const N = 7;
    for (let i = 1; i <= N; i++) {                                   // one side, down the tail
      const k = i / N, w = r * wide * (1 - k * 0.8);
      const wave = Math.sin(t * 3.4 + i * 0.8 + s.id) * r * 0.32 * k;
      pts.push([x + tx * len * k - nx * (w - wave), y + ty * len * k - ny * (w - wave)]);
    }
    for (let i = N; i >= 1; i--) {                                   // other side, back up
      const k = i / N, w = r * wide * (1 - k * 0.8);
      const wave = Math.sin(t * 3.4 + i * 0.8 + s.id + 1.3) * r * 0.32 * k;
      const tatter = (s.type === 'shade' || widow) && i > 2 ? Math.sin(i * 2.7 + t * 2) * r * 0.14 : 0; // ragged hem
      pts.push([x + tx * len * k + nx * (w + wave + tatter), y + ty * len * k + ny * (w + wave + tatter)]);
    }
    // smooth closed curve through the midpoints (no straight facets)
    const trace = () => {
      c.beginPath();
      const n = pts.length;
      c.moveTo((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2);
      for (let i = 1; i <= n; i++) {
        const p = pts[i % n], q = pts[(i + 1) % n];
        c.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
      }
      c.closePath();
    };
    const body = widow ? '#a7c9c0' : s.type === 'shade' ? '#6f9c92' : s.type === 'lurker' ? '#88b4a4' : '#b8e0d2';
    const baseA = s.type === 'wisp' ? 0.5 : s.type === 'shade' ? 0.62 : widow ? 0.66 : 0.7;
    trace();
    // feathered edge: a soft wide stroke first, then the body itself
    c.globalAlpha = alpha * baseA * 0.35;
    c.strokeStyle = body; c.lineWidth = r * 0.45; c.lineJoin = 'round';
    c.stroke();
    c.globalAlpha = alpha * baseA;
    c.fillStyle = body;
    c.fill();
    // inner light, high in the head
    c.globalAlpha = alpha * (s.type === 'shade' ? 0.28 : 0.42);
    c.fillStyle = '#e6fff6';
    c.beginPath(); c.ellipse(x, y - r * 0.15, r * 0.5 * wide, r * 0.42, 0, 0, Math.PI * 2); c.fill();
    // face: hollow, elongated sockets that turn toward the lantern; blink now and then
    const lookX = aim ? Math.max(-1, Math.min(1, (aim.x * W - ox - x) / (H * 0.3))) : 0;
    const lookY = aim ? Math.max(-1, Math.min(1, (aim.y * H - oy - y) / (H * 0.3))) : 0;
    const blink = (Math.sin(s.phase * 0.8 + s.id * 2) > 0.985) ? 0.12 : 1;
    const ex = r * (s.type === 'shade' ? 0.3 : 0.26), ey = y - r * 0.14 + lookY * r * 0.06;
    const ew = r * (s.type === 'wisp' ? 0.07 : 0.1), eh = r * (s.type === 'wisp' ? 0.12 : 0.24);
    c.globalAlpha = alpha * 0.92;
    c.fillStyle = '#040506';
    c.beginPath();
    c.ellipse(x - ex + lookX * r * 0.08, ey, ew, eh * blink, 0.18, 0, Math.PI * 2);   // tilted inward:
    c.ellipse(x + ex + lookX * r * 0.08, ey, ew, eh * blink, -0.18, 0, Math.PI * 2);  // grief, not cartoon
    c.fill();
    if (s.type !== 'wisp' && blink === 1) {
      // a cold pinprick deep in each socket
      c.globalAlpha = alpha * 0.75;
      const pr = ew * 0.9;
      c.drawImage(this.eye, x - ex + lookX * r * 0.1 - pr, ey + eh * 0.25 - pr, pr * 2, pr * 2);
      c.drawImage(this.eye, x + ex + lookX * r * 0.1 - pr, ey + eh * 0.25 - pr, pr * 2, pr * 2);
    }
    const scream = Math.max(s.hurt / 0.6, banishK);
    if (scream > 0.05) {
      // only when struck or torn away: a long, silent gape
      c.globalAlpha = alpha;
      c.fillStyle = '#040506';
      c.beginPath(); c.ellipse(x, y + r * 0.3, r * 0.07 * (0.6 + scream), r * (0.1 + 0.32 * scream), 0, 0, Math.PI * 2); c.fill();
    }
    if (widow) this._drawVeil(c, s, x, y, r, alpha, t);
    c.globalAlpha = 1;
  }

  // The Widow: a mourning veil over the head, falling in strands past the shoulders, a band of
  // dark lace across the eyes, and one faint pip per strike she can still take.
  _drawVeil(c, s, x, y, r, alpha, t) {
    c.globalAlpha = alpha * 0.55;
    c.fillStyle = '#101614';
    c.beginPath();
    c.moveTo(x - r * 1.25, y + r * 0.9);
    c.quadraticCurveTo(x - r * 1.2, y - r * 1.25, x, y - r * 1.15);
    c.quadraticCurveTo(x + r * 1.2, y - r * 1.25, x + r * 1.25, y + r * 0.9);
    c.quadraticCurveTo(x + r * 0.7, y + r * 0.1 + Math.sin(t * 1.3 + s.id) * r * 0.06, x + r * 0.55, y - r * 0.2);
    c.quadraticCurveTo(x, y - r * 0.8, x - r * 0.55, y - r * 0.2);
    c.quadraticCurveTo(x - r * 0.7, y + r * 0.1 + Math.sin(t * 1.1 + s.id) * r * 0.06, x - r * 1.25, y + r * 0.9);
    c.fill();
    c.strokeStyle = '#0b100e'; c.lineWidth = Math.max(1, r * 0.03);
    for (let i = -3; i <= 3; i++) {                     // veil strands
      const sx = x + i * r * 0.32, sway = Math.sin(t * 1.7 + i + s.id) * r * 0.08;
      c.beginPath(); c.moveTo(sx, y - r * 0.9 + Math.abs(i) * r * 0.08);
      c.quadraticCurveTo(sx + sway, y + r * 0.4, sx + sway * 1.6, y + r * (1.1 + 0.15 * Math.abs(Math.sin(i * 1.7)))); c.stroke();
    }
    c.globalAlpha = alpha * 0.45;                        // lace across the eyes
    c.fillStyle = '#05080a';
    c.fillRect(x - r * 0.55, y - r * 0.3, r * 1.1, r * 0.22);
    if (s.state !== 'banishing' && s.maxHp > 1) {
      c.globalAlpha = alpha * 0.8;
      const n = s.maxHp, gap = r * 0.22, x0 = x - ((n - 1) * gap) / 2;
      for (let i = 0; i < n; i++) {
        const pr = r * (i < s.hp ? 0.09 : 0.05);
        c.drawImage(this.eye, x0 + i * gap - pr, y - r * 1.45 - pr, pr * 2, pr * 2);
      }
    }
  }

  // Drawn on the scene ABOVE the beam: banish spirals, embers, smoke, Lurker eyes in the
  // dark, and a faint cue for the nearest unlit soul just outside the beam.
  drawOverlay(ctx, field, aim, beamRpx, t, reduce) {
    const { W, H } = this;
    for (const p of this.parts) {
      if (!p.live) continue;
      const a = 1 - p.age / p.life;
      if (p.kind === 'spiral' || p.kind === 'ember') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a * (p.kind === 'ember' ? 0.8 : 0.9);
        ctx.drawImage(p.kind === 'ember' ? this.ember : this.dot, p.px - p.size * 2, p.py - p.size * 2, p.size * 4, p.size * 4);
      } else if (p.kind === 'smoke') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = a * 0.7;
        const sz = p.size * (1 + p.age);
        ctx.drawImage(this.smoke, p.px - sz, p.py - sz, sz * 2, sz * 2);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // floating score text (rises and fades over ~1 s; amber for points, red for lost chains)
    ctx.textAlign = 'center';
    for (const tx of this.texts) {
      if (!tx.live) continue;
      const k = tx.age / 1.1;
      ctx.globalAlpha = Math.max(0, 1 - k * k);
      ctx.font = `${Math.round(H * (tx.kind === 'big' ? 0.05 : 0.034))}px 'IM Fell English', Georgia, serif`;
      ctx.fillStyle = tx.kind === 'lost' ? '#d8d0b8' : tx.kind === 'big' ? '#f6c77f' : '#f0b45a';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = Math.max(2, H * 0.004);
      const y = tx.y - H * 0.07 * k;
      ctx.strokeText(tx.text, tx.x, y);
      ctx.fillText(tx.text, tx.x, y);
    }
    ctx.globalAlpha = 1;
    // Lurker eyes glint in the darkness (only while unlit) — the one thing you can see
    for (const s of field.souls) {
      if (s.type !== 'lurker' || s.lit || s.state !== 'drift') continue;
      const glint = reduce ? 0.5 : 0.35 + 0.25 * Math.sin(t * 2.2 + s.id);
      const r = s.r * H, x = s.x * W, y = s.y * H - r * 0.18, pr = r * 0.12;
      ctx.globalAlpha = glint * s.alpha;
      ctx.drawImage(this.eye, x - r * 0.3 - pr, y - pr, pr * 2, pr * 2);
      ctx.drawImage(this.eye, x + r * 0.3 - pr, y - pr, pr * 2, pr * 2);
    }
    ctx.globalAlpha = 1;
    // faint cue: the nearest unlit soul within ~2.6 beam radii shows a phosphor stir at the
    // beam's edge in its direction (never inside a seal keep-out)
    if (!aim) return;
    const ax = aim.x * W, ay = aim.y * H;
    let best = null, bd = Infinity;
    for (const s of field.souls) {
      if (s.lit || s.state === 'banishing') continue;
      const d = Math.hypot(s.x * W - ax, s.y * H - ay);
      if (d > beamRpx * 0.95 && d < beamRpx * 2.6 && d < bd) { best = s; bd = d; }
    }
    if (!best) return;
    const k = (beamRpx * 1.08) / bd;
    const cx = ax + (best.x * W - ax) * k, cy = ay + (best.y * H - ay) * k;
    if (!circleClear(cx / H, cy / H, 0.045, W / H)) return;
    const strength = Math.max(0.2, 1 - (bd - beamRpx) / (beamRpx * 1.6));
    ctx.globalAlpha = 0.22 * strength * best.alpha;
    const rr = H * 0.05;
    ctx.drawImage(this.glow, cx - rr, cy - rr, rr * 2, rr * 2);
    ctx.globalAlpha = 1;
  }
}
