// Ghost Light — one run: nights, quotas, chain scoring, Dawn charm choices, Second Wick
// (pure). The host feeds it shot results and time; souls live in shared/souls.js.

import { getDifficulty } from './difficulty.js';
import { applyCharms, offerCharms, canTake, CHARM_IDS } from './charms.js';
import { workshopMods } from './progress.js';
import { SOUL_TYPES } from './souls.js';

export const WIDOW_EVERY = 4;
export const DAWN_OIL = 0.35;
export const WICK_OIL = 0.3;
export const MAX_MULT = 5;

export function isWidowNight(n) { return n > 0 && n % WIDOW_EVERY === 0; }

// What night n looks like for a difficulty (R84).
export function nightPlan(n, diffId) {
  const d = getDifficulty(diffId);
  const night = Math.max(1, Math.floor(n) || 1);
  const widow = isWidowNight(night);
  let weights;
  if (night === 1) weights = { wisp: 1 };
  else if (night < d.lurkerNight) weights = { wisp: 0.6, shade: 0.4 };
  else if (night < 5) weights = night === 2 ? { wisp: 0.55, shade: 0.3, lurker: 0.15 } : { wisp: 0.45, shade: 0.3, lurker: 0.25 };
  else weights = { wisp: 0.4, shade: 0.35, lurker: 0.25 };
  if (widow) weights = { wisp: 0.7, shade: 0.3 };    // escorts; the Widow herself is the goal
  return {
    night, widow, weights,
    quota: widow ? 1 : d.quotaBase + 2 * (night - 1),
    cap: widow ? 2 : Math.min(3, 1 + Math.floor(night / 2)),
    speedRamp: Math.min(1.3, 1 + 0.04 * (night - 1)),
  };
}

export class GameRun {
  // workshop: levels object from the save; startCharmRoll: rng used for the Starting Charm.
  constructor({ difficulty = 'easy', rng = Math.random, workshop = {}, daily = false } = {}) {
    this.diff = getDifficulty(daily ? 'normal' : difficulty);
    this.daily = daily;
    this.rng = rng;
    this.ws = workshopMods(workshop);
    this.charms = [];
    if (this.ws.startCharm) {
      const [c] = offerCharms(rng, [], 1);
      if (c) this.charms.push(c);
    }
    this.night = 1;
    this.phase = 'night';             // 'night' | 'dawn' | 'over'
    this.score = 0;
    this.chain = 0; this.chainTimer = 0; this.bestChain = 0;
    this.mercyUsed = false;
    this.wickUsed = false;
    this.offers = [];
    this.counts = { wisp: 0, shade: 0, lurker: 0, widow: 0 };
    this.banished = 0;
    this.shots = 0; this.hits = 0;
    this.snuffed = 0;
    this.nightsCleared = 0; this.perfectNights = 0; this.frugalNights = 0;
    this._newNight();
  }

  _newNight() {
    this.plan = nightPlan(this.night, this.diff.id);
    this.nightBanished = 0; this.nightShots = 0; this.nightMisses = 0;
    this.widowDown = false;
    this.mercyUsed = false;
  }

  // Effective modifiers: difficulty x workshop x charms.
  mods() {
    const d = this.diff;
    const base = {
      size: d.size, speed: d.speed, flee: d.flee, drain: d.drain * this.ws.drain, refill: d.refill,
      snuff: d.snuff, banishOil: d.banishOil, comboWindow: d.comboWindow, spawnGap: d.spawnGap,
      beam: this.ws.beam, lurkerSpeed: 1, shadeHp: SOUL_TYPES.shade.hp, widowHp: d.widowHp,
      mercy: false, emberMul: this.ws.emberMul,
    };
    return applyCharms(base, this.charms);
  }

  multiplier() { return Math.min(MAX_MULT, 1 + Math.floor(this.chain / 3)); }

  // A strike that hit a soul (hurt or banish). Returns { points, mult, chain }.
  strike(result) {
    if (this.phase !== 'night') return { points: 0, mult: 1, chain: this.chain };
    this.shots++; this.nightShots++; this.hits++;
    this.chain++;
    this.bestChain = Math.max(this.bestChain, this.chain);
    this.chainTimer = this.mods().comboWindow;
    const mult = this.multiplier();
    let points = 0;
    if (result && result.type === 'banish' && result.soul) {
      points = (Number.isFinite(result.points) ? result.points : 0) * mult;
      this.score += points;
      this.banished++;
      this.counts[result.soul.type] = (this.counts[result.soul.type] || 0) + 1;
      if (result.soul.type === 'widow') this.widowDown = true;
      if (!this.plan.widow || result.soul.type === 'widow') this.nightBanished++;
    }
    return { points, mult, chain: this.chain };
  }

  // A shot that hit nothing. Returns { broken }.
  miss() {
    if (this.phase !== 'night') return { broken: false };
    this.shots++; this.nightShots++; this.nightMisses++;
    if (this.chain > 0 && this.mods().mercy && !this.mercyUsed) { this.mercyUsed = true; return { broken: false, mercy: true }; }
    const broken = this.chain > 0;
    this.chain = 0; this.chainTimer = 0;
    return { broken };
  }

  snuff() { this.snuffed++; }

  // Advance time while the night is live. Returns { lapsed } when the chain times out.
  tick(dt) {
    if (this.phase !== 'night' || !(dt > 0)) return { lapsed: false };
    if (this.chain > 0) {
      this.chainTimer -= dt;
      if (this.chainTimer <= 0) { this.chain = 0; this.chainTimer = 0; return { lapsed: true }; }
    }
    return { lapsed: false };
  }

  nightComplete() {
    return this.phase === 'night' && (this.plan.widow ? this.widowDown : this.nightBanished >= this.plan.quota);
  }

  // Close the night at oil level `oil` (0..1). Returns the dawn report.
  clearNight(oil) {
    const o = Number.isFinite(oil) ? Math.min(1, Math.max(0, oil)) : 0;
    const bonus = Math.round(10 * this.night * (0.5 + o));
    this.score += bonus;
    this.nightsCleared++;
    const perfect = this.nightMisses === 0 && this.nightShots >= 5;
    if (perfect) this.perfectNights++;
    if (o > 0.7) this.frugalNights++;
    this.phase = 'dawn';
    this.chain = 0; this.chainTimer = 0;
    this.offers = offerCharms(this.rng, this.charms, this.ws.choices);
    return { night: this.night, bonus, perfect, oilGain: DAWN_OIL, offers: this.offers.slice() };
  }

  // Take one offered charm (or none) and begin the next night.
  chooseCharm(id) {
    if (this.phase !== 'dawn') return false;
    let took = false;
    if (id && this.offers.includes(id) && canTake(this.charms, id)) { this.charms.push(id); took = true; }
    this.offers = [];
    this.night++;
    this.phase = 'night';
    this._newNight();
    return took;
  }

  // The flame died. Returns true if the Second Wick relights it (once per run).
  useSecondWick() {
    if (this.ws.secondWick && !this.wickUsed && this.phase === 'night') { this.wickUsed = true; return true; }
    return false;
  }

  end() { this.phase = 'over'; return this.summary(); }

  summary() {
    return {
      score: this.score, nightsCleared: this.nightsCleared, night: this.night,
      banished: this.banished, counts: { ...this.counts }, bestChain: this.bestChain,
      shots: this.shots, hits: this.hits, accuracy: this.shots ? this.hits / this.shots : 0,
      perfectNights: this.perfectNights, frugalNights: this.frugalNights, snuffed: this.snuffed,
      charms: this.charms.slice(), daily: this.daily, difficulty: this.diff.id,
      emberMul: this.mods().emberMul, over: this.phase === 'over',
    };
  }
}

export { CHARM_IDS };
