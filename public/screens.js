// Ghost Light — screen switching and placement (DOM only, no game logic).
// Every screen element is placed with px rects from shared/ui-layout.js, so what the tests
// check (no overlap with the seals at any aspect) is exactly what is shown.

import { uiRects } from '../shared/ui-layout.js';

export const SCREENS = ['title', 'notice', 'pairing', 'play', 'dawn', 'workshop', 'journal', 'gameover', 'calibrate'];

const $ = (id) => document.getElementById(id);

// element id -> ui-layout rect name
const PLACEMENT = {
  'screen-title': 'card', 'screen-notice': 'card', 'screen-pairing': 'card', 'screen-gameover': 'card',
  'screen-dawn': 'card', 'screen-workshop': 'card', 'screen-journal': 'card',
  'screen-calibrate': 'calibPanel', 'hud-top': 'topBar', 'aim-lost': 'aimLost', 'a11y-bar': 'a11yBar',
  ledger: 'ledger', debug: 'debug', toast: 'toast', hint: 'hint',
};

// Bars get a fixed height; panels may be shorter than their rect (max-height) but never larger.
const FIXED_HEIGHT = new Set(['topBar', 'aimLost', 'a11yBar', 'toast', 'hint']);

export function placeAll(W, H) {
  const rects = uiRects(W / H);
  for (const [id, name] of Object.entries(PLACEMENT)) {
    const el = $(id), r = rects[name];
    if (!el || !r) continue;
    el.style.left = `${Math.round(r.x * H)}px`;
    el.style.top = `${Math.round(r.y * H)}px`;
    el.style.width = `${Math.floor(r.w * H)}px`;
    if (FIXED_HEIGHT.has(name)) { el.style.height = `${Math.floor(r.h * H)}px`; el.style.maxHeight = ''; }
    else { el.style.maxHeight = `${Math.floor(r.h * H)}px`; el.style.height = ''; }
  }
}

export function showScreen(name) {
  for (const s of SCREENS) {
    const el = $(`screen-${s}`);
    if (el) el.hidden = s !== name;
  }
  document.body.dataset.screen = name;
  $('hud').hidden = name !== 'play';
  // move keyboard focus to the first control of the new screen
  const first = document.querySelector(`#screen-${name} button:not([hidden]), #screen-${name} input`);
  if (first) first.focus({ preventScroll: true });
}
