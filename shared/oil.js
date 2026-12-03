// Ghost Light — lantern-oil state machine (pure). The only new mechanic in Step 3.
// Oil drains at a constant rate while the beam is on and refills while it is off.
// Low oil narrows the beam; the game is over exactly when oil reaches 0 (latched).

export const OIL_DEFAULTS = Object.freeze({
  drainPerSec: 1 / 75,   // 75 s of continuous light from full
  refillPerSec: 1 / 40,  // 40 s from empty to full with the lantern shuttered
  low: 0.2,              // below this the bar turns blood-red
});

export function createOil(level = 1) {
  const l = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 1;
  return { level: l, gameOver: l === 0 };
}

// Advance by dt seconds. Never mutates. Invalid/negative dt is treated as 0.
export function stepOil(state, dt, beamOn, opts = OIL_DEFAULTS) {
  const s = state && Number.isFinite(state.level) ? state : createOil(1);
  if (s.gameOver) return { level: 0, gameOver: true };
  const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 1) : 0; // clamp long frames
  const rate = beamOn ? -opts.drainPerSec : opts.refillPerSec;
  let level = s.level + rate * d;
  level = Math.min(1, Math.max(0, level));
  return { level, gameOver: level === 0 };
}

export function isLow(state, opts = OIL_DEFAULTS) { return !!state && state.level < opts.low; }

// One-off change (banish refill +, Lurker snuff -). Clamped; game over latches at exactly 0.
export function addOil(state, delta) {
  const s = state && Number.isFinite(state.level) ? state : createOil(1);
  if (s.gameOver || !Number.isFinite(delta)) return { level: s.gameOver ? 0 : s.level, gameOver: s.gameOver };
  const level = Math.min(1, Math.max(0, s.level + delta));
  return { level, gameOver: level === 0 };
}

function smoothstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

// Beam radius multiplier: monotonic non-decreasing in oil level, 0.35 at empty, 1 from 0.5 up.
export function beamScale(level) {
  const l = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
  return 0.35 + 0.65 * smoothstep(0, 0.5, l);
}
