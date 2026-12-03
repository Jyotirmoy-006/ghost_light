// Ghost Light — seal render state (pure). Tracking safety rules:
//  - no gun paired  -> seals are not rendered (mouse mode needs no markers);
//  - gun pairs      -> seals fade in, fully opaque within FADE_MS (<= 300 ms);
//  - while paired   -> rendered on EVERY screen, whatever the menu/overlay state.
// "Paired" = a valid gun message arrived; the gun sends one at least every 200 ms once
// its camera runs. Unpaired after UNPAIR_MS of silence (gun page closed).

export const FADE_MS = 250;
export const UNPAIR_MS = 15000;

export function createSealVisibility() {
  return { paired: false, pairedAt: null, lastMsgAt: null };
}

export function onGunMessage(state, now) {
  if (!Number.isFinite(now)) return state;
  if (!state.paired) return { paired: true, pairedAt: now, lastMsgAt: now };
  return { ...state, lastMsgAt: now };
}

export function tick(state, now) {
  if (!state.paired || !Number.isFinite(now)) return state;
  if (now - state.lastMsgAt > UNPAIR_MS) return createSealVisibility();
  return state;
}

// 0 = not rendered, 1 = full configured brightness. Ignores screens and menus on purpose.
export function sealOpacity(state, now) {
  if (!state || !state.paired || !Number.isFinite(now)) return 0;
  const t = (now - state.pairedAt) / FADE_MS;
  return t >= 1 ? 1 : Math.max(0.0001, t); // > 0 from the pairing instant: rendering starts at once
}

// ctx ({screen, menuOpen}) is accepted only to make the guarantee explicit and testable:
// the answer never depends on it.
export function shouldRenderSeals(state, now, ctx = {}) { // eslint-disable-line no-unused-vars
  return sealOpacity(state, now) > 0;
}
