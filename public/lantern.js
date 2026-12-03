// Ghost Light — the lantern and the souls in the room (behaviour glue + audio cues).
// Soul behaviour is pure logic in shared/souls.js; drawing is public/souls-render.js.

import { SoulField } from '../shared/souls.js';

export const BEAM_RADIUS_H = 0.30;

export class LanternRoom {
  constructor(audio) {
    this.audio = audio;
    this.reduceEffects = false;
    this.time = 0;
    this.flicker = 1;
    this.proximity = 0;
    this.field = new SoulField();
    this._whisperT = 0;
  }

  setReduceEffects(v) { this.reduceEffects = v; }

  reset(aspect) { this.field.reset(aspect); this.time = 0; }

  // dt seconds; aim normalised or null (beam out); beamRh: beam radius in height units.
  // Returns SoulField events (spawn / snuff / gone).
  update(dt, aim, aspect, beamRh) {
    this.time += dt;
    // continuous small flicker (<= ~8% amplitude, never a flash); steady when reduced
    this.flicker = this.reduceEffects ? 1
      : 0.94 + 0.05 * Math.sin(this.time * 9.1) * Math.sin(this.time * 3.7 + 1.2) + 0.02 * (Math.random() - 0.5);
    const events = this.field.tick(dt, aim, beamRh, aspect);
    this.proximity = this.field.proximity(aim);
    this.audio.heartbeat(dt, this.proximity);
    // a whisper now and then, panned toward the nearest unlit soul
    this._whisperT -= dt;
    if (this._whisperT <= 0) {
      this._whisperT = 4 + Math.random() * 5;
      const s = this.field.souls.filter((q) => !q.lit && q.state !== 'banishing')[0];
      if (s) this.audio.whisper(Math.max(-1, Math.min(1, (s.x - (aim ? aim.x : 0.5)) * 2.5)));
    }
    for (const e of events) {
      if (e.type === 'snuff') this.audio.snuff();
      if (e.type === 'spawn' && e.soul.type === 'lurker') this.audio.whisper(Math.max(-1, Math.min(1, (e.soul.x - 0.5) * 2.5)));
    }
    return events;
  }

  // Returns {type:'banish'|'hurt'|'miss', soul?, points?, oil?, rewound?}
  // past: lag-compensated positions (game mode only), see shared/lag-comp.js
  shoot(aim, past = null) {
    const r = this.field.shoot(aim, past);
    if (r.type === 'banish') this.audio.cry(r.soul.type);
    else if (r.type === 'hurt') this.audio.moan();
    else this.audio.click();
    return r;
  }
}
