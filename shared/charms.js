// Ghost Light — charms: run-only upgrades chosen at Dawn (pure). Original names and text.
// Each charm has a stack limit; an offer never includes a maxed charm and never repeats.

export const CHARMS = Object.freeze({
  wide_wick: { name: 'Wide Wick', text: 'The beam is 12% wider.', max: 3 },
  frugal_flame: { name: 'Frugal Flame', text: 'The lantern burns 18% less oil.', max: 3 },
  blessed_oil: { name: 'Blessed Oil', text: 'Banished souls return 50% more oil.', max: 2 },
  iron_nails: { name: 'Iron Nails', text: 'Lurkers creep 35% slower.', max: 1 },
  salt_circle: { name: 'Salt Circle', text: 'A Lurker that reaches you steals half as much oil.', max: 1 },
  keen_eye: { name: 'Keen Eye', text: 'Souls appear 12% larger.', max: 2 },
  long_breath: { name: 'Long Breath', text: 'The chain lasts 1.5 s longer between strikes.', max: 2 },
  mercy: { name: 'Mercy', text: 'Your first miss each night does not break the chain.', max: 1 },
  grave_bell: { name: 'Grave Bell', text: 'Shades fall to a single strike.', max: 1 },
  moth_lure: { name: 'Moth Lure', text: 'Wisps flee the light 40% slower.', max: 1 },
  ember_tithe: { name: 'Ember Tithe', text: 'Earn 25% more embers this run.', max: 2 },
});

export const CHARM_IDS = Object.freeze(Object.keys(CHARMS));

export function countOf(owned, id) {
  let n = 0;
  for (const c of owned || []) if (c === id) n++;
  return n;
}

export function canTake(owned, id) {
  return Object.prototype.hasOwnProperty.call(CHARMS, id) && countOf(owned, id) < CHARMS[id].max;
}

// Pick up to `count` distinct charms that are not maxed. rng() in [0,1).
export function offerCharms(rng, owned = [], count = 3) {
  const pool = CHARM_IDS.filter((id) => canTake(owned, id));
  const out = [];
  while (out.length < count && pool.length) {
    const r = Number(rng());
    const i = Math.min(pool.length - 1, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0) * pool.length)));
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}

// Apply owned charms to a modifier object (returns a new object).
export function applyCharms(mods, owned = []) {
  const m = { ...mods };
  const n = (id) => countOf(owned, id);
  m.beam *= 1 + 0.12 * n('wide_wick');
  m.drain *= Math.pow(0.82, n('frugal_flame'));
  m.banishOil *= 1 + 0.5 * n('blessed_oil');
  m.lurkerSpeed *= n('iron_nails') ? 0.65 : 1;
  m.snuff *= n('salt_circle') ? 0.5 : 1;
  m.size *= 1 + 0.12 * n('keen_eye');
  m.comboWindow += 1.5 * n('long_breath');
  m.mercy = m.mercy || n('mercy') > 0;
  m.shadeHp = n('grave_bell') ? 1 : m.shadeHp;
  m.flee *= n('moth_lure') ? 0.6 : 1;
  m.emberMul *= 1 + 0.25 * n('ember_tithe');
  return m;
}
