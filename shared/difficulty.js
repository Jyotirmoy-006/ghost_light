// Ghost Light — difficulty tuning (pure). Nightmare = the Step 4 tuning exactly.
// Easy is the default and is deliberately gentle (R82).

export const DIFFICULTIES = Object.freeze({
  easy: Object.freeze({
    id: 'easy', label: 'Easy',
    size: 1.75, speed: 0.55, flee: 0.5, drain: 0.55, refill: 1.4,
    snuff: 0.05, banishOil: 0.12, comboWindow: 4.5, spawnGap: 1.3,
    quotaBase: 4, lurkerNight: 3, widowHp: 4,
  }),
  normal: Object.freeze({
    id: 'normal', label: 'Normal',
    size: 1.3, speed: 0.8, flee: 0.75, drain: 0.8, refill: 1.15,
    snuff: 0.1, banishOil: 0.1, comboWindow: 3.5, spawnGap: 1.1,
    quotaBase: 5, lurkerNight: 3, widowHp: 5,
  }),
  hard: Object.freeze({
    id: 'hard', label: 'Nightmare',
    size: 1, speed: 1, flee: 1, drain: 1, refill: 1,
    snuff: 0.15, banishOil: 0.08, comboWindow: 2.5, spawnGap: 1,
    quotaBase: 6, lurkerNight: 2, widowHp: 6,
  }),
});

export const DEFAULT_DIFFICULTY = 'easy';

export function getDifficulty(id) {
  return Object.prototype.hasOwnProperty.call(DIFFICULTIES, id) ? DIFFICULTIES[id] : DIFFICULTIES[DEFAULT_DIFFICULTY];
}
