// Ghost Light — souls (pure behaviour; drawing lives in public/souls-render.js).
// Original designs, no references to existing works:
//   Wisp   — small, quick, darts away when the light finds it. 1 hit.
//   Shade  — large and slow; stares into the beam; writhes when struck. 2 hits.
//   Lurker — moves ONLY while unlit, creeping toward the lantern; if it reaches it, it
//            snuffs oil. Freezes the moment the beam is on it. 1 hit.
// Every position a soul takes is clear of the seal keep-outs for its own extent
// (shared/ui-layout.js), banish growth included. Randomness is injectable (tests).

import { ghostPositionOk } from './ui-layout.js';

export const SOUL_TYPES = Object.freeze({
  wisp: { r: 0.032, speed: 0.16, hp: 1, points: 1, fleeSpeed: 0.42 },
  shade: { r: 0.058, speed: 0.045, hp: 2, points: 3, fleeSpeed: 0.12 },
  lurker: { r: 0.045, speed: 0.075, hp: 1, points: 2, fleeSpeed: 0, snuff: 0.15 },
});
export const EXTENT_FACTOR = 2.2;  // bounding radius / body radius, incl. banish growth (1.6x)
export const BANISH_SECONDS = 1.1;
export const EMERGE_SECONDS = 1.2;
export const BANISH_OIL = 0.08;
export const MAX_SOULS = 3;

export function extentOf(type) { return SOUL_TYPES[type].r * EXTENT_FACTOR; }
export function maxConcurrent(banished) { return Math.min(MAX_SOULS, 1 + Math.floor(Math.max(0, banished) / 4)); }

function dist(ax, ay, bx, by, aspect) { return Math.hypot((ax - bx) * aspect, ay - by); }

export class SoulField {
  constructor({ rng = Math.random, aspect = 16 / 9 } = {}) {
    this.rng = rng;
    this.aspect = aspect;
    this.reset(aspect);
  }

  reset(aspect = this.aspect) {
    this.aspect = aspect;
    this.souls = [];
    this.nextId = 1;
    this.banished = 0;
    this.counts = { wisp: 0, shade: 0, lurker: 0 };
    this.score = 0;
    this.spawnTimer = 1.5;
    this.time = 0;
  }

  _pickType() {
    if (this.banished < 2) return 'wisp';
    const r = this.rng();
    if (r < 0.5) return 'wisp';
    if (r < 0.8) return 'shade';
    return 'lurker';
  }

  // Spawn at a valid position, away from the lantern.
  spawn(type = this._pickType(), aim = null) {
    const ext = extentOf(type);
    for (let i = 0; i < 60; i++) {
      const x = 0.15 + this.rng() * 0.7, y = 0.2 + this.rng() * 0.62;
      if (!ghostPositionOk(x, y, this.aspect, ext)) continue;
      if (aim && dist(x, y, aim.x, aim.y, this.aspect) < 0.4) continue;
      return this._add(type, x, y);
    }
    return ghostPositionOk(0.5, 0.5, this.aspect, ext) ? this._add(type, 0.5, 0.5) : null;
  }

  _add(type, x, y) {
    const t = SOUL_TYPES[type];
    const a = this.rng() * Math.PI * 2;
    const s = {
      id: this.nextId++, type, x, y, vx: Math.cos(a) * t.speed, vy: Math.sin(a) * t.speed,
      hp: t.hp, state: 'emerging', t: 0, heading: a, lit: false, litTime: 0, flee: 0,
      hurt: 0, alpha: 0, phase: this.rng() * 10, banishAt: null,
    };
    this.souls.push(s);
    return s;
  }

  _move(s, nx, ny) {
    const ext = extentOf(s.type), A = this.aspect;
    if (ghostPositionOk(nx, ny, A, ext)) { s.x = nx; s.y = ny; return; }
    if (ghostPositionOk(nx, s.y, A, ext)) { s.x = nx; s.vy *= -1; s.heading = Math.atan2(s.vy, s.vx); return; }
    if (ghostPositionOk(s.x, ny, A, ext)) { s.y = ny; s.vx *= -1; s.heading = Math.atan2(s.vy, s.vx); return; }
    s.vx *= -1; s.vy *= -1; s.heading += Math.PI;
  }

  // dt seconds; aim {x,y} or null (beam out); beamR in viewport-height units.
  // Returns events: [{type:'spawn'|'snuff'|'gone', soul, amount?}]
  tick(dt, aim, beamR, aspect = this.aspect) {
    const events = [];
    if (!(dt > 0)) return events;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    if (aspect !== this.aspect) {
      this.aspect = aspect;
      for (const s of this.souls) if (!ghostPositionOk(s.x, s.y, aspect, extentOf(s.type))) { s.x = 0.5; s.y = 0.5; }
    }
    for (const s of this.souls) {
      const T = SOUL_TYPES[s.type];
      s.t += dt;
      s.phase += dt;
      s.lit = !!aim && dist(s.x, s.y, aim.x, aim.y, this.aspect) < beamR + T.r * 0.5;
      s.litTime = s.lit ? s.litTime + dt : 0;
      if (s.state === 'emerging') {
        s.alpha = Math.min(1, s.t / EMERGE_SECONDS);
        if (s.t >= EMERGE_SECONDS) { s.state = 'drift'; s.t = 0; }
      } else if (s.state === 'banishing') {
        if (s.t >= BANISH_SECONDS) { s.state = 'gone'; events.push({ type: 'gone', soul: s }); }
        continue;
      }
      if (s.state === 'gone') continue;
      s.hurt = Math.max(0, s.hurt - dt);

      // ---- steering per type ----
      let speed = T.speed;
      if (s.type === 'lurker') {
        if (s.lit) speed = 0;                       // frozen in the light
        else {
          // creep toward the lantern (beam centre, or the room's middle with the beam out)
          const tx = aim ? aim.x : 0.5, ty = aim ? aim.y : 0.55;
          const want = Math.atan2(ty - s.y, (tx - s.x) * this.aspect);
          s.heading += Math.atan2(Math.sin(want - s.heading), Math.cos(want - s.heading)) * Math.min(1, dt * 2);
          if (aim && dist(s.x, s.y, tx, ty, this.aspect) < T.r + 0.04 && s.state === 'drift') {
            s.state = 'gone';
            events.push({ type: 'snuff', soul: s, amount: T.snuff });
            continue;
          }
        }
      } else {
        // wandering: a slowly turning heading (smooth, no jitter)
        s.heading += (Math.sin(s.phase * 0.9 + s.id) * 0.9 + (this.rng() - 0.5) * 0.6) * dt;
        if (s.type === 'wisp' && s.litTime > 0.15 && s.flee <= 0) {
          // dart away from the beam
          s.flee = 0.7;
          s.heading = Math.atan2(s.y - aim.y, (s.x - aim.x) * this.aspect);
        }
        if (s.type === 'shade' && s.lit) {
          speed *= 0.4;                              // it stares back, drifting closer slowly
          const want = Math.atan2(aim.y - s.y, (aim.x - s.x) * this.aspect);
          s.heading += Math.atan2(Math.sin(want - s.heading), Math.cos(want - s.heading)) * Math.min(1, dt * 0.8);
        }
      }
      if (s.flee > 0) { s.flee -= dt; speed = T.fleeSpeed; }
      if (s.hurt > 0) speed *= 0.2;
      s.vx = Math.cos(s.heading) * speed / this.aspect;  // heading is in isotropic units
      s.vy = Math.sin(s.heading) * speed;
      this._move(s, s.x + s.vx * dt, s.y + s.vy * dt);
    }
    // remove finished souls, then spawn up to the current cap
    this.souls = this.souls.filter((s) => s.state !== 'gone');
    const cap = maxConcurrent(this.banished);
    this.spawnTimer -= dt;
    if (this.souls.length < cap && this.spawnTimer <= 0) {
      const s = this.spawn(undefined, aim);
      if (s) events.push({ type: 'spawn', soul: s });
      this.spawnTimer = 2.5 + this.rng() * 2.5;
    }
    return events;
  }

  // A shot at aim. Returns {type:'banish'|'hurt'|'miss', soul?, points?, oil?}
  shoot(aim) {
    if (!aim || !Number.isFinite(aim.x) || !Number.isFinite(aim.y)) return { type: 'miss' };
    let best = null, bd = Infinity;
    for (const s of this.souls) {
      if (s.state === 'banishing' || s.state === 'gone' || s.alpha < 0.5) continue;
      const d = dist(aim.x, aim.y, s.x, s.y, this.aspect);
      if (d <= SOUL_TYPES[s.type].r && d < bd) { best = s; bd = d; }
    }
    if (!best) return { type: 'miss' };
    best.hp -= 1;
    if (best.hp > 0) {
      best.hurt = 0.6;
      best.heading += Math.PI;                       // knocked back
      return { type: 'hurt', soul: best };
    }
    best.state = 'banishing'; best.t = 0; best.banishAt = { x: aim.x, y: aim.y };
    this.banished += 1;
    this.counts[best.type] += 1;
    const points = SOUL_TYPES[best.type].points;
    this.score += points;
    return { type: 'banish', soul: best, points, oil: BANISH_OIL };
  }

  // 0..1: how close the nearest live soul is to the lantern (drives heartbeat + pulse)
  proximity(aim) {
    const ax = aim ? aim.x : 0.5, ay = aim ? aim.y : 0.5;
    let p = 0;
    for (const s of this.souls) {
      if (s.state === 'banishing' || s.state === 'gone') continue;
      p = Math.max(p, 1 - Math.min(1, dist(s.x, s.y, ax, ay, this.aspect) * 1.4));
    }
    return p;
  }
}
