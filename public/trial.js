// Ghost Light — scored accuracy trial. Fully visible targets, separate from the scary room.

import { TARGET_RADIUS_H, hitTest, errorPercentOfHeight } from '../shared/hit-test.js';

const BLOCKS = {
  front: 7,
  left: 7,
  right: 6,
  restart: 10,
};

// Preset positions (normalised, x scaled by aspect when used). They cover centre, edges and
// areas near the corners, kept clear of the seals (seals occupy the outer ~12% ring).
const PRESETS = [
  { x: 0.50, y: 0.50 }, // centre
  { x: 0.30, y: 0.50 }, { x: 0.70, y: 0.50 }, // left/right middle
  { x: 0.50, y: 0.28 }, { x: 0.50, y: 0.72 }, // top/bottom middle
  { x: 0.20, y: 0.25 }, { x: 0.80, y: 0.25 }, // near corners
  { x: 0.20, y: 0.75 }, { x: 0.80, y: 0.75 },
  { x: 0.35, y: 0.35 }, { x: 0.65, y: 0.35 }, { x: 0.35, y: 0.65 }, { x: 0.65, y: 0.65 },
  { x: 0.12, y: 0.50 }, { x: 0.88, y: 0.50 }, // edges
  { x: 0.50, y: 0.16 }, { x: 0.50, y: 0.84 },
  { x: 0.26, y: 0.16 }, { x: 0.74, y: 0.16 },
  { x: 0.26, y: 0.84 }, { x: 0.74, y: 0.84 },
  { x: 0.40, y: 0.50 }, { x: 0.60, y: 0.50 },
  { x: 0.50, y: 0.40 }, { x: 0.50, y: 0.60 },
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
