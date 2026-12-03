// Ghost Light — scored accuracy trial. Fully visible targets, separate from the scary room.

import { TARGET_RADIUS_H, hitTest, errorPercentOfHeight } from '../shared/hit-test.js';

const BLOCKS = {
  front: 7,
  left: 7,
  right: 6,
  restart: 10,
};

// Preset positions (screen-normalised). They cover centre, edges and areas near the corners
// and never overlap the 22% seals or their quiet zones for laptop aspects 1.25–2.4
// (checked by test/seals.test.js). Positions and target size are fixed for the whole session.
export const PRESETS = [
  { x: 0.50, y: 0.50 },                                               // centre
  { x: 0.08, y: 0.50 }, { x: 0.92, y: 0.50 },                         // left / right edge
  { x: 0.50, y: 0.10 }, { x: 0.50, y: 0.90 },                         // top / bottom edge
  { x: 0.10, y: 0.46 }, { x: 0.90, y: 0.46 },                         // beside corner seals
  { x: 0.10, y: 0.54 }, { x: 0.90, y: 0.54 },
  { x: 0.36, y: 0.42 }, { x: 0.64, y: 0.42 },                         // diagonal near corners
  { x: 0.36, y: 0.58 }, { x: 0.64, y: 0.58 },
  { x: 0.35, y: 0.50 }, { x: 0.65, y: 0.50 },
  { x: 0.50, y: 0.30 }, { x: 0.50, y: 0.70 },
  { x: 0.40, y: 0.15 }, { x: 0.60, y: 0.15 },                         // near top / bottom edge
  { x: 0.40, y: 0.85 }, { x: 0.60, y: 0.85 },
  { x: 0.25, y: 0.50 }, { x: 0.75, y: 0.50 },
];

export class Trial {
  constructor() {
    this.block = null;
    this.shotIndex = 0;
    this.target = null;
    this.records = [];
    this.startedAt = null;
  }

  get quota() { return BLOCKS[this.block] ?? 0; }

  // Stop the running block without discarding fired shots (they stay in the export).
  abandon() {
    this.target = null;
  }

  startBlock(name) {
    if (!BLOCKS[name]) return false;
    this.block = name;
    this.shotIndex = 0;
    this.startedAt = this.startedAt || Date.now();
    this._nextTarget();
    return true;
  }

  _nextTarget() {
    // deterministic sequence: preset list offset by shot index and block
    const blockNames = Object.keys(BLOCKS);
    const blockOffset = blockNames.indexOf(this.block) * 6;
    const idx = (this.shotIndex + blockOffset) % PRESETS.length;
    this.target = { ...PRESETS[idx] };
  }

  // shot: {x, y, lost} normalised; stats {markers, fps, rtt, transport}. aspect = w/h.
  // Returns {hit, error, finished}.
  record(shot, aspect, stats = {}) {
    if (!this.block || !this.target) return { hit: false, error: 100, finished: false, counted: false };
    const lost = shot.lost === true || !Number.isFinite(shot.x) || !Number.isFinite(shot.y);
    const aim = lost ? null : { x: shot.x, y: shot.y };
    const hit = !lost && hitTest(aim, this.target, aspect, TARGET_RADIUS_H);
    const error = lost ? 100 : errorPercentOfHeight(aim, this.target, aspect);
    this.records.push({
      timestamp: new Date().toISOString(),
      block: this.block,
      shot: this.shotIndex + 1,
      hit,
      errorPercentViewportHeight: Math.round(error * 10) / 10,
      aimLost: lost,
      markersSeen: stats.markers ?? null,
      trackingFps: stats.fps ?? null,
      roundTripMs: stats.rtt ?? null,
      transport: stats.transport ?? null,
    });
    this.shotIndex++;
    const finished = this.shotIndex >= this.quota;
    if (!finished) this._nextTarget();
    else this.target = null;
    return { hit, error, finished, counted: true };
  }

  export() {
    return {
      kind: 'ghost-light-trial-export',
      exportedAt: new Date().toISOString(),
      startedAt: this.startedAt ? new Date(this.startedAt).toISOString() : null,
      phone: null, // filled by the gun side meta if available
      shots: this.records.slice(),
    };
  }

  current() {
    return { block: this.block, shotIndex: this.shotIndex, shotTotal: this.quota, target: this.target };
  }
}

export { BLOCKS };
