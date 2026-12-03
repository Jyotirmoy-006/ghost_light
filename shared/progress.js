// Ghost Light — local progression (pure). One versioned save object, stored by the host in
// localStorage under SAVE_KEY. Everything here is repaired field by field (never throws):
// a tampered or half-written save falls back to defaults where it is invalid (R93).

import { DIFFICULTIES, DEFAULT_DIFFICULTY } from './difficulty.js';

export const SAVE_KEY = 'ghostlight-save';
export const LEGACY_BEST_KEY = 'ghostlight-best';   // Step 4 best score (Nightmare tuning)
export const SAVE_VERSION = 1;
const MAX_INT = 1e9;

export const SOUL_KINDS = Object.freeze(['wisp', 'shade', 'lurker', 'widow']);
export const HINT_IDS = Object.freeze(['find', 'strike', 'shutter', 'shade', 'lurker', 'chain', 'dawn', 'widow']);

// ---------------------------------------------------------------- workshop (permanent)
export const UPGRADES = Object.freeze({
  reservoir: { name: 'Deep Reservoir', text: 'The lantern burns 6% less oil per level.', costs: [30, 70, 130, 220] },
  lens: { name: 'Polished Lens', text: 'The beam is 4% wider per level.', costs: [40, 90, 160] },
  second_wick: { name: 'Second Wick', text: 'Once per run, the dead flame relights at 30% oil.', costs: [120] },
  luck: { name: "Keeper's Luck", text: 'Choose from 4 charms at Dawn instead of 3.', costs: [150] },
  hoard: { name: 'Ember Hoard', text: 'Earn 10% more embers per level.', costs: [50, 110, 200] },
  start_charm: { name: 'Starting Charm', text: 'Begin every run holding a random charm.', costs: [180] },
});
export const UPGRADE_IDS = Object.freeze(Object.keys(UPGRADES));

export function upgradeCost(id, level) {
  const u = UPGRADES[id];
  return u && level < u.costs.length ? u.costs[level] : null;
}

// Modifiers granted by workshop levels.
export function workshopMods(levels = {}) {
  const l = (id) => clampInt(levels[id], 0, UPGRADES[id].costs.length);
  return {
    drain: Math.pow(0.94, l('reservoir')),
    beam: 1 + 0.04 * l('lens'),
    secondWick: l('second_wick') > 0,
    choices: l('luck') > 0 ? 4 : 3,
    emberMul: 1 + 0.1 * l('hoard'),
    startCharm: l('start_charm') > 0,
  };
}

// ---------------------------------------------------------------- omens (achievements)
// test(summary, save) -> boolean. summary is a run summary from GameRun.summary().
export const OMENS = Object.freeze({
  first_light: { name: 'First Light', text: 'Banish your first soul.', reward: 10, test: (s) => s.banished >= 1 },
  dawn_breaker: { name: 'Dawn Breaker', text: 'Survive until the third dawn.', reward: 20, test: (s) => s.nightsCleared >= 3 },
  night_owl: { name: 'Night Owl', text: 'Survive until the eighth dawn.', reward: 50, test: (s) => s.nightsCleared >= 8 },
  widow_rest: { name: "The Widow's Rest", text: 'Banish the Widow.', reward: 40, test: (s) => (s.counts && s.counts.widow) >= 1 },
  fivefold: { name: 'Fivefold', text: 'Reach the x5 chain multiplier.', reward: 20, test: (s) => s.bestChain >= 12 },
  unbroken: { name: 'Unbroken', text: 'Strike 20 times without a miss or a lapse.', reward: 35, test: (s) => s.bestChain >= 20 },
  steady_hand: { name: 'Steady Hand', text: 'Clear a night without a single miss (5+ shots).', reward: 30, test: (s) => s.perfectNights >= 1 },
  thrift: { name: 'Thrift', text: 'Clear a night with more than 70% oil left.', reward: 15, test: (s) => s.frugalNights >= 1 },
  unsnuffed: { name: 'Unsnuffed', text: 'Clear three nights without a Lurker reaching you.', reward: 25, test: (s) => s.nightsCleared >= 3 && s.snuffed === 0 },
  charm_hoarder: { name: 'Charm Hoarder', text: 'Hold six charms in one run.', reward: 25, test: (s) => (s.charms || []).length >= 6 },
  devotee: { name: 'Devotee', text: "Finish Tonight's Haunting.", reward: 15, test: (s) => s.daily === true && s.over === true },
  sleepless: { name: 'Sleepless', text: 'Survive until the third dawn on Nightmare.', reward: 50, test: (s) => s.difficulty === 'hard' && s.nightsCleared >= 3 },
  ember_hoarder: { name: 'Ember Hoarder', text: 'Earn 1000 embers in total.', reward: 30, test: (s, save) => save.totalEmbers >= 1000 },
  keeper: { name: 'Keeper of the House', text: 'Buy every Workshop upgrade.', reward: 60, test: (s, save) => UPGRADE_IDS.every((id) => save.workshop[id] >= UPGRADES[id].costs.length) },
});
export const OMEN_IDS = Object.freeze(Object.keys(OMENS));

// ---------------------------------------------------------------- save shape + repair
export function defaultSave() {
  return {
    v: SAVE_VERSION,
    embers: 0, totalEmbers: 0, runs: 0,
    workshop: Object.fromEntries(UPGRADE_IDS.map((id) => [id, 0])),
    bestiary: Object.fromEntries(SOUL_KINDS.map((k) => [k, 0])),
    omens: {},
    best: Object.fromEntries(Object.keys(DIFFICULTIES).map((d) => [d, 0])),
    bestNight: 0,
    daily: { date: '', best: 0 },
    hints: {},
    settings: { difficulty: DEFAULT_DIFFICULTY, volume: 0.8, reticle: true, reticleSize: 1 },
  };
}
export const RETICLE_SIZE_MIN = 0.5;
export const RETICLE_SIZE_MAX = 2;

function clampInt(v, lo, hi) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;
}
const isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);

// Accepts anything (object, JSON string, garbage) and returns a valid save.
export function repairSave(raw) {
  let src = raw;
  if (typeof src === 'string') { try { src = JSON.parse(src); } catch { src = null; } }
  const s = defaultSave();
  if (!isObj(src)) return s;
  s.embers = clampInt(src.embers, 0, MAX_INT);
  s.totalEmbers = Math.max(s.embers, clampInt(src.totalEmbers, 0, MAX_INT));
  s.runs = clampInt(src.runs, 0, MAX_INT);
  if (isObj(src.workshop)) for (const id of UPGRADE_IDS) s.workshop[id] = clampInt(src.workshop[id], 0, UPGRADES[id].costs.length);
  if (isObj(src.bestiary)) for (const k of SOUL_KINDS) s.bestiary[k] = clampInt(src.bestiary[k], 0, MAX_INT);
  if (isObj(src.omens)) for (const id of OMEN_IDS) {
    const t = Number(src.omens[id]);
    if (Number.isFinite(t) && t > 0) s.omens[id] = Math.floor(t);
  }
  if (isObj(src.best)) for (const d of Object.keys(s.best)) s.best[d] = clampInt(src.best[d], 0, MAX_INT);
  s.bestNight = clampInt(src.bestNight, 0, 10000);
  if (isObj(src.daily) && typeof src.daily.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.daily.date)) {
    s.daily = { date: src.daily.date, best: clampInt(src.daily.best, 0, MAX_INT) };
  }
  if (isObj(src.hints)) for (const h of HINT_IDS) if (src.hints[h] === true) s.hints[h] = true;
  if (isObj(src.settings)) {
    if (Object.prototype.hasOwnProperty.call(DIFFICULTIES, src.settings.difficulty)) s.settings.difficulty = src.settings.difficulty;
    const v = Number(src.settings.volume);
    if (Number.isFinite(v)) s.settings.volume = Math.min(1, Math.max(0, v));
    if (typeof src.settings.reticle === 'boolean') s.settings.reticle = src.settings.reticle;
    const rs = Number(src.settings.reticleSize);
    if (src.settings.reticleSize != null && Number.isFinite(rs)) s.settings.reticleSize = Math.min(RETICLE_SIZE_MAX, Math.max(RETICLE_SIZE_MIN, rs));
  }
  return s;
}

// storage: { getItem(k), setItem(k, v) } (localStorage, or a stub in tests). Never throws.
export function loadSave(storage) {
  let raw = null, legacy = null;
  try { raw = storage.getItem(SAVE_KEY); legacy = storage.getItem(LEGACY_BEST_KEY); } catch { /* private mode */ }
  const s = repairSave(raw);
  if (raw == null && legacy != null) s.best.hard = Math.max(s.best.hard, clampInt(legacy, 0, MAX_INT));
  return s;
}

export function storeSave(storage, save) {
  try { storage.setItem(SAVE_KEY, JSON.stringify(repairSave(save))); return true; } catch { return false; }
}

// ---------------------------------------------------------------- operations (pure)
export function embersFor(summary) {
  const base = Math.floor(Math.max(0, summary.score || 0) / 4) + 5 * Math.max(0, summary.nightsCleared || 0);
  const mul = (Number.isFinite(summary.emberMul) ? summary.emberMul : 1) * (summary.daily ? 1.5 : 1);
  return Math.max(0, Math.floor(base * mul));
}

// Omens newly met by this summary (not yet owned).
export function newOmens(save, summary) {
  return OMEN_IDS.filter((id) => !save.omens[id] && OMENS[id].test(summary, save));
}

// Grant omens in place (mid-run unlocks at Dawn). Returns the ember reward.
export function grantOmens(save, ids, now = Date.now()) { return grant(save, ids.filter((id) => OMENS[id] && !save.omens[id]), now); }

function grant(save, ids, now) {
  let reward = 0;
  for (const id of ids) { save.omens[id] = now; reward += OMENS[id].reward; }
  save.embers = Math.min(MAX_INT, save.embers + reward);
  save.totalEmbers = Math.min(MAX_INT, save.totalEmbers + reward);
  return reward;
}

// Record a finished run. Returns { save, embers, omens, omenEmbers, newBest, dailyBest }.
export function recordRun(save0, summary, now = Date.now(), dateKey = '') {
  const save = repairSave(save0);
  const embers = embersFor(summary);
  save.embers = Math.min(MAX_INT, save.embers + embers);
  save.totalEmbers = Math.min(MAX_INT, save.totalEmbers + embers);
  save.runs += 1;
  for (const k of SOUL_KINDS) save.bestiary[k] = Math.min(MAX_INT, save.bestiary[k] + clampInt(summary.counts && summary.counts[k], 0, MAX_INT));
  save.bestNight = Math.max(save.bestNight, clampInt(summary.nightsCleared, 0, 10000));
  let newBest = false, dailyBest = false;
  const score = clampInt(summary.score, 0, MAX_INT);
  if (summary.daily) {
    if (save.daily.date !== dateKey) save.daily = { date: dateKey, best: 0 };
    if (score > save.daily.best) { save.daily.best = score; dailyBest = true; }
  } else if (Object.prototype.hasOwnProperty.call(save.best, summary.difficulty)) {
    if (score > save.best[summary.difficulty]) { save.best[summary.difficulty] = score; newBest = true; }
  }
  const omens = newOmens(save, { ...summary, over: true });
  const omenEmbers = grant(save, omens, now);
  // omens that depend on the updated save (ember totals) after the grant
  const late = newOmens(save, { ...summary, over: true });
  const lateEmbers = grant(save, late, now);
  return { save, embers, omens: [...omens, ...late], omenEmbers: omenEmbers + lateEmbers, newBest, dailyBest };
}

// Buy the next level of a workshop upgrade. Returns { ok, save, reason?, omens }.
export function buyUpgrade(save0, id, now = Date.now()) {
  const save = repairSave(save0);
  if (!Object.prototype.hasOwnProperty.call(UPGRADES, id)) return { ok: false, save, reason: 'unknown', omens: [] };
  const cost = upgradeCost(id, save.workshop[id]);
  if (cost == null) return { ok: false, save, reason: 'maxed', omens: [] };
  if (save.embers < cost) return { ok: false, save, reason: 'embers', omens: [] };
  save.embers -= cost;
  save.workshop[id] += 1;
  const omens = newOmens(save, { banished: 0, nightsCleared: 0, counts: {}, bestChain: 0 });
  grant(save, omens, now);
  return { ok: true, save, omens };
}

// The cheapest upgrade still to buy (for "next goal" on the game-over screen).
export function nextGoal(save) {
  let best = null;
  for (const id of UPGRADE_IDS) {
    const c = upgradeCost(id, save.workshop[id]);
    if (c != null && (!best || c < best.cost)) best = { id, name: UPGRADES[id].name, cost: c, need: Math.max(0, c - save.embers) };
  }
  return best;
}

export function markHint(save0, id) {
  const save = repairSave(save0);
  if (HINT_IDS.includes(id)) save.hints[id] = true;
  return save;
}
