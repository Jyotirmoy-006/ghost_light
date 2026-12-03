// Ghost Light — Step 5: difficulty, nights, chain, charms, save/progression, Widow,
// quality governor (R82–R93, R96).

import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { DIFFICULTIES, getDifficulty, DEFAULT_DIFFICULTY } from '../shared/difficulty.js';
import { mulberry32, dailySeed, utcDateKey } from '../shared/rng.js';
import { CHARMS, CHARM_IDS, offerCharms, applyCharms, countOf } from '../shared/charms.js';
import {
  repairSave, defaultSave, loadSave, storeSave, recordRun, buyUpgrade, embersFor, nextGoal,
  UPGRADES, UPGRADE_IDS, OMEN_IDS, SAVE_KEY, LEGACY_BEST_KEY, workshopMods, markHint,
} from '../shared/progress.js';
import { GameRun, nightPlan, isWidowNight, MAX_MULT } from '../shared/run.js';
import { SoulField, SOUL_TYPES, DEFAULT_MODS, BLINK_SECONDS, MAX_BODY_R, EXTENT_FACTOR } from '../shared/souls.js';
import { quietZoneRects } from '../shared/ui-layout.js';
import { QualityGovernor } from '../shared/quality.js';

const ASPECTS = [16 / 9, 16 / 10, 4 / 3, 21 / 9];
const memStore = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };

// ---------------------------------------------------------------- difficulty
test('R82: Easy is the default and gentler than Normal, Normal gentler than Nightmare', () => {
  assert.equal(DEFAULT_DIFFICULTY, 'easy');
  const [e, n, h] = [DIFFICULTIES.easy, DIFFICULTIES.normal, DIFFICULTIES.hard];
  for (const [a, b] of [[e, n], [n, h]]) {
    assert.ok(a.size > b.size && a.speed < b.speed && a.flee < b.flee && a.drain < b.drain);
    assert.ok(a.snuff < b.snuff && a.banishOil > b.banishOil && a.comboWindow > b.comboWindow && a.quotaBase < b.quotaBase);
  }
  // Easy is at least as gentle as the proposal (1.6x size, half flee speed, 5% snuff)
  assert.ok(e.size >= 1.6 && e.flee <= 0.5 && e.snuff <= 0.05);
  // Nightmare = Step 4 tuning
  assert.deepEqual([h.size, h.speed, h.flee, h.drain, h.snuff, h.banishOil], [1, 1, 1, 1, SOUL_TYPES.lurker.snuff, DEFAULT_MODS.banishOil]);
  assert.equal(getDifficulty('nope').id, 'easy');
});

// ---------------------------------------------------------------- rng
test('R92: daily seed is the same for one UTC date and differs across dates', () => {
  assert.equal(utcDateKey(Date.UTC(2026, 9, 31, 23, 59)), '2026-10-31');
  assert.equal(dailySeed('2026-10-31'), dailySeed('2026-10-31'));
  assert.notEqual(dailySeed('2026-10-31'), dailySeed('2026-11-01'));
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 50; i++) { const x = a(); assert.equal(x, b()); assert.ok(x >= 0 && x < 1); }
  assert.equal(utcDateKey(NaN), '1970-01-01');
});

// ---------------------------------------------------------------- charms
test('R90: offers are distinct, never maxed, and at least 10 charms exist (property)', () => {
  assert.ok(CHARM_IDS.length >= 10);
  fc.assert(fc.property(fc.integer(), fc.array(fc.constantFrom(...CHARM_IDS), { maxLength: 30 }), fc.integer({ min: 1, max: 6 }), (seed, owned, n) => {
    const offer = offerCharms(mulberry32(seed), owned, n);
    if (new Set(offer).size !== offer.length || offer.length > n) return false;
    return offer.every((id) => countOf(owned, id) < CHARMS[id].max);
  }), { numRuns: 400 });
  // garbage rng output never throws or yields undefined
  assert.ok(offerCharms(() => NaN, [], 3).every((id) => CHARM_IDS.includes(id)));
});

test('R90: charms change the modifiers in the stated direction', () => {
  const base = { beam: 1, drain: 1, banishOil: 0.1, lurkerSpeed: 1, snuff: 0.1, size: 1, comboWindow: 3, mercy: false, shadeHp: 2, flee: 1, emberMul: 1 };
  const m = applyCharms(base, ['wide_wick', 'frugal_flame', 'blessed_oil', 'iron_nails', 'salt_circle', 'keen_eye', 'long_breath', 'mercy', 'grave_bell', 'moth_lure', 'ember_tithe']);
  assert.ok(m.beam > 1 && m.drain < 1 && m.banishOil > 0.1 && m.lurkerSpeed < 1 && m.snuff < 0.1);
  assert.ok(m.size > 1 && m.comboWindow > 3 && m.mercy && m.shadeHp === 1 && m.flee < 1 && m.emberMul > 1);
  assert.deepEqual(applyCharms(base, []), base);
});

// ---------------------------------------------------------------- nights + chain
test('R84: quotas grow by 2 per night, night 1 is Wisps only, every 4th night is a Widow night', () => {
  for (const d of Object.keys(DIFFICULTIES)) {
    const q = DIFFICULTIES[d].quotaBase;
    assert.equal(nightPlan(1, d).quota, q);
    assert.equal(nightPlan(3, d).quota, q + 4);
    assert.deepEqual(nightPlan(1, d).weights, { wisp: 1 });
    assert.ok(nightPlan(4, d).widow && !nightPlan(3, d).widow && nightPlan(8, d).widow);
    for (let n = 1; n < 30; n++) assert.ok(nightPlan(n, d).cap >= 1 && nightPlan(n, d).cap <= 3);
  }
  assert.equal(nightPlan(2, 'easy').weights.lurker, undefined, 'Easy: no Lurkers before night 3');
  assert.ok(nightPlan(3, 'easy').weights.lurker > 0);
  assert.ok(isWidowNight(12) && !isWidowNight(0));
});

test('R87: chain multiplier is 1 + floor(chain/3) capped at 5; a miss breaks it; it lapses after the window', () => {
  const run = new GameRun({ difficulty: 'normal', rng: mulberry32(1) });
  const banish = (type = 'wisp') => run.strike({ type: 'banish', soul: { type }, points: SOUL_TYPES[type].points });
  const mults = [];
  for (let i = 0; i < 16; i++) mults.push(banish().mult);
  assert.deepEqual(mults.slice(0, 7), [1, 1, 2, 2, 2, 3, 3]);
  assert.equal(Math.max(...mults), MAX_MULT);
  assert.equal(run.miss().broken, true);
  assert.equal(run.multiplier(), 1);
  banish(); banish();
  assert.equal(run.tick(DIFFICULTIES.normal.comboWindow + 0.01).lapsed, true);
  assert.equal(run.chain, 0);
});

test('R87: points = soul points x multiplier; Mercy forgives one miss per night', () => {
  const run = new GameRun({ difficulty: 'easy', rng: mulberry32(2) });
  run.charms.push('mercy');
  for (let i = 0; i < 3; i++) run.strike({ type: 'banish', soul: { type: 'shade' }, points: 3 });
  assert.equal(run.score, 3 + 3 + 3 * 2);
  assert.equal(run.miss().broken, false);
  assert.equal(run.chain, 3);
  assert.equal(run.miss().broken, true);
});

test('R85: clearing a night gives a bonus, offers charms, then the next night starts', () => {
  const run = new GameRun({ difficulty: 'easy', rng: mulberry32(3) });
  const q = run.plan.quota;
  for (let i = 0; i < q; i++) { assert.equal(run.nightComplete(), false); run.strike({ type: 'banish', soul: { type: 'wisp' }, points: 1 }); }
  assert.equal(run.nightComplete(), true);
  const before = run.score;
  const rep = run.clearNight(0.8);
  assert.equal(rep.bonus, Math.round(10 * 1 * 1.3));
  assert.equal(run.score, before + rep.bonus);
  assert.equal(rep.offers.length, 3);
  assert.equal(run.phase, 'dawn');
  assert.equal(run.strike({ type: 'banish', soul: { type: 'wisp' }, points: 1 }).points, 0, 'no scoring at dawn');
  assert.equal(run.chooseCharm(rep.offers[0]), true);
  assert.equal(run.night, 2); assert.equal(run.phase, 'night'); assert.deepEqual(run.charms, [rep.offers[0]]);
  assert.equal(run.frugalNights, 1);
});

test('R85: Widow nights end only when the Widow falls', () => {
  const run = new GameRun({ difficulty: 'easy', rng: mulberry32(4) });
  run.night = 4; run._newNight();
  for (let i = 0; i < 10; i++) run.strike({ type: 'banish', soul: { type: 'wisp' }, points: 1 });
  assert.equal(run.nightComplete(), false);
  run.strike({ type: 'banish', soul: { type: 'widow' }, points: 15 });
  assert.equal(run.nightComplete(), true);
});

test('R89: Second Wick relights once per run, only with the upgrade; Keeper\'s Luck offers 4', () => {
  const plain = new GameRun({ rng: mulberry32(5) });
  assert.equal(plain.useSecondWick(), false);
  const up = new GameRun({ rng: mulberry32(5), workshop: { second_wick: 1, luck: 1, start_charm: 1 } });
  assert.equal(up.useSecondWick(), true);
  assert.equal(up.useSecondWick(), false);
  assert.equal(up.charms.length, 1, 'Starting Charm');
  for (let i = 0; i < up.plan.quota; i++) up.strike({ type: 'banish', soul: { type: 'wisp' }, points: 1 });
  assert.equal(up.clearNight(0.5).offers.length, 4);
});

test('R92: a daily run is always Normal and its charm offers are reproducible', () => {
  const mk = () => new GameRun({ difficulty: 'easy', daily: true, rng: mulberry32(dailySeed('2026-10-31')) });
  const a = mk(), b = mk();
  assert.equal(a.diff.id, 'normal');
  for (const r of [a, b]) for (let i = 0; i < r.plan.quota; i++) r.strike({ type: 'banish', soul: { type: 'wisp' }, points: 1 });
  assert.deepEqual(a.clearNight(0.5).offers, b.clearNight(0.5).offers);
});

// ---------------------------------------------------------------- save + progression
test('R93: any garbage repairs to a valid save without throwing (property)', () => {
  fc.assert(fc.property(fc.anything(), (raw) => {
    const s = repairSave(raw);
    if (!(Number.isInteger(s.embers) && s.embers >= 0 && s.totalEmbers >= s.embers)) return false;
    if (!UPGRADE_IDS.every((id) => Number.isInteger(s.workshop[id]) && s.workshop[id] >= 0 && s.workshop[id] <= UPGRADES[id].costs.length)) return false;
    if (!Object.keys(s.omens).every((id) => OMEN_IDS.includes(id))) return false;
    return DIFFICULTIES[s.settings.difficulty] && s.settings.volume >= 0 && s.settings.volume <= 1;
  }), { numRuns: 500 });
  assert.deepEqual(repairSave('{not json'), defaultSave());
  const t = repairSave({ embers: -5, workshop: { lens: 99, bogus: 3 }, omens: { first_light: 'x', fake: 1 }, settings: { difficulty: 'god', volume: 7 } });
  assert.equal(t.embers, 0); assert.equal(t.workshop.lens, 3); assert.equal(t.workshop.bogus, undefined);
  assert.deepEqual(t.omens, {}); assert.equal(t.settings.difficulty, 'easy'); assert.equal(t.settings.volume, 1);
});

test('R93: the Step 4 best score migrates; save round-trips through storage', () => {
  const st = memStore({ [LEGACY_BEST_KEY]: '57' });
  const s = loadSave(st);
  assert.equal(s.best.hard, 57);
  s.embers = 12;
  assert.ok(storeSave(st, s));
  assert.equal(loadSave(st).embers, 12);
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  assert.deepEqual(loadSave(broken), defaultSave());
  assert.equal(storeSave(broken, s), false);
  assert.ok(SAVE_KEY);
});

test('R89/R91: recording a run earns embers, updates the journal and grants omens once', () => {
  const summary = { score: 100, nightsCleared: 3, banished: 20, counts: { wisp: 12, shade: 6, lurker: 2, widow: 0 }, bestChain: 13, perfectNights: 1, frugalNights: 0, snuffed: 0, charms: ['mercy'], daily: false, difficulty: 'easy', emberMul: 1 };
  assert.equal(embersFor(summary), 25 + 15);
  const r1 = recordRun(defaultSave(), summary, 1000, '2026-10-31');
  assert.equal(r1.embers, 40);
  assert.ok(r1.omens.includes('first_light') && r1.omens.includes('dawn_breaker') && r1.omens.includes('fivefold') && r1.omens.includes('steady_hand') && r1.omens.includes('unsnuffed'));
  assert.equal(r1.save.embers, 40 + r1.omenEmbers);
  assert.equal(r1.save.bestiary.shade, 6);
  assert.equal(r1.save.best.easy, 100); assert.ok(r1.newBest);
  const r2 = recordRun(r1.save, summary, 2000, '2026-10-31');
  assert.equal(r2.omens.length, 0, 'omens unlock once');
  assert.equal(r2.newBest, false);
  const d = recordRun(r2.save, { ...summary, daily: true, score: 30 }, 3000, '2026-10-31');
  assert.ok(d.dailyBest && d.save.daily.best === 30 && d.omens.includes('devotee'));
  assert.equal(d.embers, Math.floor((Math.floor(30 / 4) + 15) * 1.5));
});

test('R89: workshop purchases cost embers, respect max level and never go negative', () => {
  let s = defaultSave();
  assert.equal(buyUpgrade(s, 'lens').reason, 'embers');
  s.embers = 500;   // below the 1000-total Ember Hoarder omen, so no reward muddies the sum
  let total = 0;
  for (let i = 0; i < 5; i++) { const r = buyUpgrade(s, 'lens'); if (r.ok) { total++; s = r.save; } else assert.equal(r.reason, 'maxed'); }
  assert.equal(total, 3); assert.equal(s.embers, 500 - 40 - 90 - 160);
  assert.equal(buyUpgrade(s, 'bogus').reason, 'unknown');
  assert.deepEqual(workshopMods(s.workshop).beam, 1 + 0.04 * 3);
  const g = nextGoal(s);
  assert.ok(g && g.cost === 30 && g.id === 'reservoir');
  assert.equal(markHint(s, 'find').hints.find, true);
  assert.equal(markHint(s, 'nope').hints.nope, undefined);
});

// ---------------------------------------------------------------- souls with modifiers
function touchesQuietZone(s, aspect) {
  const cx = s.x * aspect, cy = s.y, r = s.ext;
  if (cx - r < 0 || cx + r > aspect || cy - r < 0 || cy + r > 1) return true;
  return quietZoneRects(aspect).some((q) => {
    const dx = Math.max(q.x, Math.min(cx, q.x + q.w)) - cx, dy = Math.max(q.y, Math.min(cy, q.y + q.h)) - cy;
    return dx * dx + dy * dy < r * r;
  });
}

test('R86/R82: at every difficulty (incl. Keen Eye x2) no soul or Widow ever touches a quiet zone (property)', () => {
  const sizes = Object.values(DIFFICULTIES).map((d) => d.size).concat([DIFFICULTIES.easy.size * 1.12 * 1.12]);
  fc.assert(fc.property(fc.integer(), fc.constantFrom(...ASPECTS), fc.constantFrom(...sizes), fc.integer({ min: 1, max: 9 }), fc.integer({ min: 60, max: 500 }), (seed, aspect, size, night, steps) => {
    const rng = mulberry32(seed);
    const f = new SoulField({ rng, aspect, mods: { ...DEFAULT_MODS, size } });
    f.startNight(nightPlan(night, 'easy'), { ...DEFAULT_MODS, size });
    for (const t of Object.keys(SOUL_TYPES)) f.spawn(t);
    for (let i = 0; i < steps; i++) {
      const aim = i % 5 === 0 ? null : { x: rng(), y: rng() };
      f.tick(1 / 30, aim, 0.28, aspect);
      if (i % 23 === 0 && aim) f.shoot(aim);
      for (const s of f.souls) {
        if (s.r > MAX_BODY_R + 1e-12 || Math.abs(s.ext - s.r * EXTENT_FACTOR) > 1e-12) return false;
        if (touchesQuietZone(s, aspect)) return false;
      }
    }
    return true;
  }), { numRuns: 150 });
});

test('R86: the Widow takes several strikes, blinks away when struck, and calls Wisps', () => {
  const f = new SoulField({ rng: mulberry32(9), mods: { ...DEFAULT_MODS, widowHp: 4 } });
  f.startNight(nightPlan(4, 'easy'), { ...DEFAULT_MODS, widowHp: 4 });
  const w = f.spawn('widow'); w.alpha = 1; w.state = 'drift';
  assert.equal(w.hp, 4);
  const at = { x: w.x, y: w.y };
  assert.equal(f.shoot(at).type, 'hurt');
  assert.ok(w.blink > 0);
  assert.equal(f.shoot({ x: w.x, y: w.y }).type, 'miss', 'cannot be struck while blinking');
  for (let t = 0; t < BLINK_SECONDS + 0.05; t += 1 / 30) f.tick(1 / 30, at, 0.01);
  assert.ok(Math.hypot(w.x - at.x, w.y - at.y) > 0.01, 'she moved');
  assert.equal(w.alpha, 1);
  let summoned = 0;
  for (let t = 0; t < 12; t += 1 / 30) for (const e of f.tick(1 / 30, null, 0.01)) if (e.type === 'summon') summoned++;
  assert.ok(summoned >= 1);
  for (let i = 0; i < 3; i++) { w.blink = 0; w.alpha = 1; f.shoot({ x: w.x, y: w.y }); }
  assert.equal(w.state, 'banishing');
  assert.equal(f.counts.widow, 1);
});

test('R82: easy souls are larger and slower; Shades keep 2 strikes unless Grave Bell', () => {
  const e = DIFFICULTIES.easy;
  const f = new SoulField({ rng: mulberry32(10), mods: { ...DEFAULT_MODS, size: e.size, speed: e.speed } });
  const s = f.spawn('shade');
  assert.ok(Math.abs(s.r - Math.min(MAX_BODY_R, SOUL_TYPES.shade.r * e.size)) < 1e-12);
  assert.equal(s.hp, 2);
  f.setMods({ ...DEFAULT_MODS, shadeHp: 1 });
  assert.equal(f.spawn('shade').hp, 1);
  // a shot just inside the larger radius hits
  const w = f.spawn('wisp'); w.alpha = 1; w.state = 'drift';
  f.setMods({ ...DEFAULT_MODS, size: e.size });
  const big = new SoulField({ rng: mulberry32(11), mods: { ...DEFAULT_MODS, size: e.size } });
  const bw = big.spawn('wisp'); bw.alpha = 1; bw.state = 'drift';
  assert.equal(big.shoot({ x: bw.x + (bw.r * 0.95) / big.aspect, y: bw.y }).type, 'banish');
});

// ---------------------------------------------------------------- quality governor
test('R96: the governor steps down under sustained load, up after sustained headroom, and ignores garbage', () => {
  const q = new QualityGovernor();
  assert.equal(q.tier, 2);
  for (let i = 0; i < 60; i++) q.sample(16.7, 1);        // fine
  assert.equal(q.tier, 2);
  for (let i = 0; i < 200; i++) q.sample(33, 12);        // ~30 fps for > 2 s
  assert.ok(q.tier < 2);
  const low = q.tier;
  for (let i = 0; i < 20; i++) q.sample(16.7, 1);        // brief recovery: no change (hysteresis)
  assert.equal(q.tier, low);
  for (let i = 0; i < 1200; i++) q.sample(16.7, 1);      // 20 s of headroom
  assert.ok(q.tier > low);
  const t = q.tier;
  for (const v of [NaN, -1, Infinity, 1e6]) q.sample(v, v);
  assert.equal(q.tier, t);
  const capped = new QualityGovernor({ maxTier: 1, tier: 2 });
  assert.equal(capped.tier, 1);
});
