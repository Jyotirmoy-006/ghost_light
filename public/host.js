// Ghost Light — host (laptop). Screens, wards (seals), room, lantern oil, calibration
// (the existing scored trial, unchanged), mouse mode, and pairing with the phone gun.
// Tracking maths, aim history, protocol and trial scoring are untouched in this file.

import { Transport } from './transport.js';
import { LanternRoom, BEAM_RADIUS_H } from './lantern.js';
import { Trial } from './trial.js';
import { GhostAudio } from './audio.js';
import { Room, drawCandle } from './room.js';
import { Effects } from './effects.js';
import { showScreen, placeAll } from './screens.js';
import { SEAL_IDS, DEFAULT_DICTIONARY, isDictionary, sealLayout as computeSealLayout } from '../shared/seals.js';
import { plaqueRects } from '../shared/plaque.js';
import { createSealVisibility, onGunMessage as visOnGun, tick as visTick, sealOpacity } from '../shared/seal-visibility.js';
import { createOil, stepOil, beamScale, isLow, addOil } from '../shared/oil.js';
import { AimInterp } from '../shared/aim-interp.js';
import { FlashLimiter } from '../shared/flash-limit.js';
import { SoulRenderer } from './souls-render.js';
import { loadTextures } from './room.js';
import { AimSmoother } from './aim-smoother.js';
import { Reticle } from './reticle.js';
import { GhostHistory, oneWayFromRtts, ClockOffset, shotWindow, windowTimes } from '../shared/lag-comp.js';
import { RETICLE_SIZE_MIN, RETICLE_SIZE_MAX } from '../shared/progress.js';
import { Hints } from './hints.js';
import { OIL_DEFAULTS } from '../shared/oil.js';
import { GameRun, DAWN_OIL, WICK_OIL } from '../shared/run.js';
import { CHARMS } from '../shared/charms.js';
import { DIFFICULTIES } from '../shared/difficulty.js';
import { mulberry32, dailySeed, utcDateKey } from '../shared/rng.js';
import { QualityGovernor } from '../shared/quality.js';
import {
  loadSave, storeSave, defaultSave, recordRun, buyUpgrade, upgradeCost, nextGoal, newOmens, grantOmens, markHint,
  UPGRADES, UPGRADE_IDS, OMENS, OMEN_IDS, SOUL_KINDS,
} from '../shared/progress.js';

// Original lore for the Journal (R91).
const LORE = {
  wisp: ['Wisp', "What is left of a child's laugh. It cannot bear to be seen, and darts from the light."],
  shade: ['Shade', 'A grown sorrow, heavy as wet wool. It stares into the lantern because it remembers faces. Two strikes.'],
  lurker: ['Lurker', 'It learned that light means harm. It will not move while you watch it; in the dark it comes for the flame.'],
  widow: ['The Widow', 'She still waits at the window for a carriage that never came, and calls the small ones to her. Every fourth night.'],
};

// Dictionary: default chosen by the synthetic comparison; ?dict=ARUCO overrides (configurable).
const DICTIONARY = (() => {
  const d = new URLSearchParams(location.search).get('dict');
  return d && isDictionary(d) ? d : DEFAULT_DICTIONARY;
})();
// Test-only: ?oilrate=N speeds up the oil drain (used by the browser check to reach game over).
const OIL_RATE = (() => { const v = Number(new URLSearchParams(location.search).get('oilrate')); return v > 0 && v <= 200 ? v : 1; })();

const $ = (id) => document.getElementById(id);
const sceneCanvas = $('scene'), sealCanvas = $('seals');
const sctx = sceneCanvas.getContext('2d');
const zctx = sealCanvas.getContext('2d');

const audio = new GhostAudio();
const lantern = new LanternRoom(audio);
const trial = new Trial();
const room = new Room();
const effects = new Effects();
const souls = new SoulRenderer();
const interp = new AimInterp();      // Step 4 interpolation: kept for diagnostics, no longer the beam's source
const smoother = new AimSmoother();  // Step 6 (R98): the beam + reticle render from this (visual only)
const reticle = new Reticle();       // Step 6 (R105–R107)
const ghostHist = new GhostHistory(); // Step 6 (R110): ~600 ms of per-frame ghost positions
let lastComp = { rewind: 0, near: 0, oneWay: 0, display: 0, rewound: false, parts: null };
const phoneClock = new ClockOffset();  // Step 7b (R121): phone->host clock offset from aim packets
let lastDetectionMs = 0;
const glints = new FlashLimiter();   // <= 3 bright glints per second
let glintUntil = 0;
let candleRect = null;

// ---- state ----
let screen = 'title';
let menuOpen = false;
let mode = 'lantern';           // sent to the gun: 'lantern' | 'trial' | 'zero'
let prevMode = 'lantern';
let reduceEffects = matchMedia('(prefers-reduced-motion: reduce)').matches;
let muted = false;
let debugOn = false;
let audioStarted = false;
let afterNotice = null;         // screen to go to once the safety notice is acknowledged

let W = 0, H = 0, aspect = 1;
let mouseAim = null;
let mouseShutter = false;       // hold Space or the right button to shutter the lantern (refill oil)
let lastPhoneAim = null;
let phoneStats = { markers: 0, fps: 0, lost: 0, transport: 'CONNECTING', rtt: null };
let markerCodes = null;
let sealBrightness = 1;
let vis = createSealVisibility();
let sealsDrawn = false;

let oil = createOil(1);
let game = { souls: 0, litSeconds: 0, shots: 0, snuffed: 0 };
let blockActive = false;

// ---- Step 5: run, progression, feel, quality ----
let save = loadSave(localStorage);
let run = null;                 // GameRun while a run is live
let oilOpts = OIL_DEFAULTS;     // per-night (difficulty x workshop x charms)
let beamMul = 1;
let pendingDawn = 0;            // time at which the cleared night turns to Dawn
let hitStopUntil = 0;
let shakeAmp = 0;
let firstLit = false;
let runOmens = [], runOmenEmbers = 0;   // omens unlocked during this run (shown at game over)
const governor = new QualityGovernor();
const persist = () => storeSave(localStorage, save);
const hints = new Hints($('hint'), { seen: (id) => !!save.hints[id], mark: (id) => { save = markHint(save, id); persist(); } });
const inputMode = () => (vis.paired ? 'phone' : 'mouse');

let roomCode = null;
let transport = null;
const perf = { frames: 0, t: performance.now(), fps: 0, workMs: 0 };

// ---------------------------------------------------------------- layout
function resize() {
  W = innerWidth; H = innerHeight; aspect = W / H;
  for (const c of [sceneCanvas, sealCanvas]) { c.width = W; c.height = H; }
  effects.resize(sctx, W, H);
  room.resize(W, H, (c) => effects.drawStatic(c)); // calibrate ambient against the displayed frame
  souls.resize(W, H);
  candleRect = null;
  placeAll(W, H);
  sealsDrawn = false;
  sendSeals();
}

// ---------------------------------------------------------------- wards (seals)
function sealLayout() { return computeSealLayout(aspect); }

// Draw plaques + quiet zones + markers at full configured brightness. Visibility (fade and
// mouse-mode hiding) is the canvas opacity, driven by shared/seal-visibility.js.
function drawSeals() {
  zctx.clearRect(0, 0, W, H);
  if (!markerCodes) return;
  // plaques first, strictly outside the quiet zone (shared/plaque.js, tested)
  for (const p of plaqueRects(aspect)) {
    for (const r of p.rects) {
      zctx.fillStyle = `rgb(${r.rgb[0]},${r.rgb[1]},${r.rgb[2]})`;
      zctx.fillRect(r.x * W, r.y * H, r.w * W, r.h * H);
    }
  }
  const b = sealBrightness;
  const white = `rgb(${255 * b | 0},${255 * b | 0},${255 * b | 0})`;
  for (const seal of sealLayout()) {
    const { corners, outer } = seal;
    const code = markerCodes[seal.id];
    const n = Math.round(Math.sqrt(code.length));
    const modules = n + 2;
    const ox = Math.round(corners[0].x * W), oy = Math.round(corners[0].y * H);
    const side = Math.round((corners[1].x - corners[0].x) * W);
    const mod = side / modules;
    zctx.fillStyle = white;                                   // quiet zone: pure, unmodified
    zctx.fillRect(outer.x * W, outer.y * H, outer.w * W, outer.h * H);
    zctx.fillStyle = '#000';
    zctx.fillRect(ox, oy, side, side);
    zctx.fillStyle = white;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (code[r * n + c] !== '1') continue;
        const x0 = Math.round(ox + (c + 1) * mod), y0 = Math.round(oy + (r + 1) * mod);
        const x1 = Math.round(ox + (c + 2) * mod), y1 = Math.round(oy + (r + 2) * mod);
        zctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
    }
  }
  sealsDrawn = true;
}

function updateSeals(now) {
  vis = visTick(vis, now);
  const o = sealOpacity(vis, now);
  if (o > 0 && !sealsDrawn) drawSeals();
  if (o === 0 && sealsDrawn) { zctx.clearRect(0, 0, W, H); sealsDrawn = false; }
  const s = String(o === 0 ? 0 : o >= 1 ? 1 : o.toFixed(3));
  if (sealCanvas.style.opacity !== s) sealCanvas.style.opacity = s;
  document.body.dataset.paired = vis.paired ? 'true' : 'false';
}

function sendSeals() {
  if (!transport) return;
  const seals = sealLayout().map(({ id, corners }) => ({ id, corners }));
  transport.send({ type: 'seals', seals, dict: DICTIONARY });
}

// ---------------------------------------------------------------- pairing
async function setupRoom(fresh = false) {
  const code = fresh ? null : localStorage.getItem('ghostlight-room');
  const res = await fetch(code ? `/api/room?reuse=${code}` : '/api/room');
  if (!res.ok) throw new Error('room api failed');
  const data = await res.json();
  roomCode = data.room;
  localStorage.setItem('ghostlight-room', roomCode);
  $('room-code').textContent = roomCode;
  await makeQr(`${location.origin}/gun?room=${roomCode}`);
  transport = new Transport({
    room: roomCode, role: 'host',
    onMessage: onGunMessage,
    onModeChange: (m) => { phoneStats.transport = m; },
    // e.g. another tab already hosts the remembered room: take a fresh room instead
    onJoinError: (reason) => {
      console.info('[transport] join refused:', reason, '- taking a fresh room');
      if (!fresh) setupRoom(true).catch((e) => toast(`Setup failed: ${e.message}`));
      else toast('Could not open a room — reload the page');
    },
    log: (...a) => console.info('[transport]', ...a),
  });
  transport.connect();
  sendSeals();
}

// The server does not announce when a gun joins, so resend the seal layout every second.
setInterval(sendSeals, 1000);
setInterval(() => { if (transport) phoneStats.rtt = transport.rtt; }, 1000);

async function makeQr(text) {
  const { default: qrcode } = await import('/vendor/qrcode/qrcode.mjs');
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const cell = 6, count = qr.getModuleCount(), quiet = 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = (count + quiet * 2) * cell;
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#000';
  for (let r = 0; r < count; r++)
    for (let col = 0; col < count; col++)
      if (qr.isDark(r, col)) c.fillRect((col + quiet) * cell, (r + quiet) * cell, cell, cell);
  $('qr').replaceChildren(canvas);
}

function onPaired() {
  document.body.dataset.pairedAt = String(performance.now());
  phoneClock.clear();   // a newly bound phone has its own clock
  if (screen === 'pairing') {
    $('pair-h').textContent = 'Lantern bound';
    $('pair-h').classList.add('bound');
    $('pair-status').textContent = 'The wards are raised.';
    const card = $('screen-pairing');
    card.classList.add('collapsing');
    setTimeout(() => { card.classList.remove('collapsing'); goPlay(); }, 650);
  } else {
    toast('Lantern bound');
  }
}

// ---------------------------------------------------------------- messages from the gun
function onGunMessage(msg) {
  const now = performance.now();
  const wasPaired = vis.paired;
  vis = visOnGun(vis, now);
  if (!wasPaired && vis.paired) onPaired();
  if (msg.type === 'aim') {
    lastPhoneAim = { x: msg.x, y: msg.y, at: now };
    phoneClock.push(msg.t, now);
    if (Number.isFinite(msg.ms)) lastDetectionMs = msg.ms;
    interp.push(msg.t, msg.x, msg.y, now);
    if (msg.x < 0 || msg.y < 0) smoother.lost(); else smoother.push(msg.x, msg.y, now);
    phoneStats = { markers: msg.markers, fps: Math.round(msg.fps), lost: msg.lost, transport: transport.mode, rtt: transport.rtt };
  } else if (msg.type === 'shot') {
    processShot({ x: msg.x, y: msg.y, lost: msg.lost === true, t: msg.t }, 'phone');
  } else if (msg.type === 'zero') {
    mode = prevMode === 'zero' ? 'lantern' : prevMode;
    toast(`Zeroed (${msg.x.toFixed(3)}, ${msg.y.toFixed(3)})`);
    sendMode();
  }
}

function sendMode() {
  if (transport) transport.send({ type: 'mode', mode });
  $('btn-export').hidden = !trial.records.length;
}

// ---------------------------------------------------------------- aim + shots
function activeAim(now = performance.now()) {
  if (vis.paired) {
    // paired: the phone's aim through the render-only spring smoother (null = AIM LOST)
    return smoother.sample(now);
  }
  return mouseShutter ? null : mouseAim;
}
function aimLostNow(now) { return vis.paired && !smoother.sample(now); }

// Lag compensation for a GAME shot (R110, Step 7b R120/R121): the shot is tested against every
// recorded ghost position across the window of what the player could have seen, from the
// laptop reticle at tap time (near) back to the laptop as the phone camera captured it (far).
// Mouse shots have no network or smoothing delay: no rewind (= the uncompensated result).
function compensatedPast(source, now, shotT) {
  if (source !== 'phone') { lastComp = { rewind: 0, near: 0, oneWay: 0, display: 0, rewound: false, parts: null }; return null; }
  const peerOneWay = oneWayFromRtts(transport ? transport.peerRtts : []);
  const display = smoother.displayDelayMs();
  const w = shotWindow({ hostNow: now, shotT, offset: phoneClock.value(), peerOneWay, detectionMs: lastDetectionMs, display });
  lastComp = { rewind: w.far, near: w.near, oneWay: w.oneWay, display, rewound: false, parts: w.parts };
  if (w.far <= 0) return null;
  return windowTimes(now, w.near, w.far).map((t) => ghostHist.positionsAt(t));
}
// A lit, hittable soul under the reticle (never reveals an unlit ghost).
function hotUnder(aim) {
  if (!aim) return false;
  for (const s of lantern.field.souls) {
    if (!s.lit || s.state === 'banishing' || s.state === 'gone' || s.alpha < 0.5 || s.blink > 0) continue;
    if (Math.hypot((aim.x - s.x) * aspect, aim.y - s.y) <= s.r) return true;
  }
  return false;
}

function processShot(shot, source) {
  if (mode === 'zero') {
    mode = prevMode === 'zero' ? 'lantern' : prevMode;
    sendMode();
    return;
  }
  let aim, lost = shot.lost;
  if (source === 'mouse') { aim = mouseAim; lost = !aim; }
  else aim = (shot.x >= 0 && Number.isFinite(shot.x)) ? { x: shot.x, y: shot.y } : null;

  if (screen === 'play' && !menuOpen && run && run.phase === 'night') {
    game.shots++;
    const now = performance.now();
    const r = lantern.shoot(aim, compensatedPast(source, now, shot.t));
    lastComp.rewound = !!r.rewound;
    reticle.shot(aim, r.type !== 'miss', now);
    if (r.type === 'miss') {
      const m = run.miss();
      if (m.broken && aim) souls.popText(aim.x, aim.y, 'chain lost', 'lost');
      else if (m.mercy && aim) souls.popText(aim.x, aim.y, 'mercy', 'lost');
    } else {
      const st = run.strike(r);
      souls.onEvent(r, aim);
      audio.chime(st.mult);
      if (st.mult >= 2) { hints.offer('chain', inputMode()); bumpChain(); }
      if (r.type === 'banish') {
        game.souls++;
        oil = addOil(oil, r.oil);                     // a banished soul feeds the flame
        if (glints.allow(now)) glintUntil = now + 140;
        souls.popText(r.soul.x, r.soul.y - r.soul.r * 1.2, st.mult > 1 ? `+${st.points}  x${st.mult}` : `+${st.points}`, r.soul.type === 'widow' ? 'big' : 'score');
        hitStopUntil = now + 50;
        shake(r.soul.type === 'widow' ? 10 : 5);
        hints.done('strike');
        hints.offer('shutter', inputMode(), 7000);
        if (run.nightComplete() && !pendingDawn) pendingDawn = now + 1100; // let the spiral finish
      } else {
        shake(2.5);
        if (r.soul.type === 'widow') audio.wail();
      }
      updateHudText();
    }
    const hit = r.type !== 'miss';
    if (transport) transport.send({ type: 'result', hit, error: hit ? 0 : 100 });
  } else if (screen === 'calibrate' && mode === 'trial') {
    // ---- calibration test: the existing scored trial, unchanged ----
    const r = trial.record({ x: aim ? aim.x : NaN, y: aim ? aim.y : NaN, lost }, aspect, phoneStats);
    if (r.counted) reticle.shot(lost ? null : aim, r.hit, performance.now()); // visual only
    if (r.counted) {
      if (transport) {
        const c = trial.current();
        transport.send({ type: 'trialState', block: c.block, shotIndex: c.shotIndex, shotTotal: c.shotTotal });
        transport.send({ type: 'result', hit: r.hit, error: Math.round(r.error) });
      }
      if (r.finished) {
        $('room-line').textContent = `Block "${trial.block}" finished — export your JSON`;
        $('btn-export').hidden = false;
        setBlockActive(false);
      }
    }
  }
}

function exportTrial() {
  const data = trial.export();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ghost-light-trial-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  $('room-line').textContent = 'Export downloaded — save it into /evidence';
}

// ---------------------------------------------------------------- screens + flow
function setScreen(name) {
  screen = name;
  if (name === 'title') renderTitleMeta();
  else if (name === 'workshop') renderWorkshop();
  else if (name === 'journal') renderJournal();
  if (name !== 'play') hints.clear();
  showScreen(name);
  if (name === 'calibrate') { prevMode = 'trial'; mode = 'trial'; }
  else if (mode !== 'zero') mode = 'lantern';
  sendMode();
  updateA11yVisibility();
}

function ensureAudio() {
  if (audioStarted) return;
  audio.start(); audio.setMuted(muted); audioStarted = true;
}

// Safety notice once per session, before any play (game or calibration).
function throughNotice(next) {
  if (sessionStorage.getItem('ghostlight-notice') === 'seen') { next(); return; }
  afterNotice = next;
  setScreen('notice');
}

function goPlay() {
  $('pair-h').textContent = 'Bind your lantern';
  $('pair-h').classList.remove('bound');
  if (!run) { startGame(false); return; }            // e.g. paired from the title: start a run
  setScreen('play');
  hints.offer('find', inputMode(), 6000);
}

// A new run (R84). daily: Tonight's Haunting, seeded by the UTC date (R92).
function startGame(daily = false) {
  const seed = daily ? dailySeed(utcDateKey()) : (Math.random() * 4294967296) >>> 0;
  run = new GameRun({ difficulty: save.settings.difficulty, rng: mulberry32(seed), workshop: save.workshop, daily });
  lantern.field.rng = mulberry32((seed ^ 0x9e3779b9) >>> 0); // souls on their own stream: same night for everyone
  oil = createOil(1);
  game = { souls: 0, litSeconds: 0, shots: 0, snuffed: 0 };
  lantern.reset(aspect);
  for (const p of souls.parts) p.live = false;
  pendingDawn = 0; firstLit = false; runOmens = []; runOmenEmbers = 0;
  hints.clear();
  beginNight();
  if (vis.paired) goPlay(); else setScreen('pairing');
}

// Apply the run's modifiers for the coming night and empty the room.
function beginNight() {
  const m = run.mods();
  oilOpts = { ...OIL_DEFAULTS, drainPerSec: OIL_DEFAULTS.drainPerSec * m.drain, refillPerSec: OIL_DEFAULTS.refillPerSec * m.refill };
  beamMul = m.beam;
  ghostHist.clear();
  lantern.field.startNight(run.plan, {
    size: m.size, speed: m.speed, flee: m.flee, snuff: m.snuff, banishOil: m.banishOil,
    spawnGap: m.spawnGap, lurkerSpeed: m.lurkerSpeed, shadeHp: m.shadeHp, widowHp: m.widowHp,
  });
  audio.bell();
  toast(run.plan.widow ? `Night ${run.night}. The Widow walks tonight.` : `Night ${run.night}`);
  updateHudText();
}

function enterDawn() {
  pendingDawn = 0;
  const rep = run.clearNight(oil.level);
  oil = addOil(oil, DAWN_OIL);
  audio.dawn();
  hints.clear();
  // omens earned so far are granted at once (they also count in the final summary)
  const ids = newOmens(save, run.summary());
  if (ids.length) { runOmenEmbers += grantOmens(save, ids); runOmens.push(...ids); persist(); audio.omen(); }
  // shown inside the Dawn card (a toast would cover its heading)
  $('dawn-omens').textContent = ids.map((id) => `Omen: ${OMENS[id].name} (+${OMENS[id].reward} embers)`).join('  ·  ');
  $('dawn-h').textContent = `Dawn. Night ${rep.night} survived`;
  $('dawn-sub').textContent = rep.perfect ? 'Not one strike wasted.' : run.plan.widow ? 'The Widow is at rest, for now.' : 'The dead withdraw until dusk.';
  $('dawn-bonus').textContent = `+${rep.bonus}`;
  $('dawn-score').textContent = String(run.score);
  $('dawn-oil').textContent = `+${Math.round(DAWN_OIL * 100)}%  (now ${Math.round(oil.level * 100)}%)`;
  const list = $('charm-list');
  list.replaceChildren(...rep.offers.map((id) => {
    const b = document.createElement('button');
    b.className = 'charm'; b.dataset.charm = id;
    const n = document.createElement('span'); n.className = 'charm-name'; n.textContent = CHARMS[id].name;
    const t = document.createElement('span'); t.className = 'charm-text'; t.textContent = CHARMS[id].text;
    b.append(n, t);
    b.onclick = () => chooseCharm(id);
    return b;
  }));
  if (!rep.offers.length) {
    const b = document.createElement('button'); b.className = 'btn primary'; b.textContent = 'Into the night';
    b.onclick = () => chooseCharm(null); list.append(b);
  }
  $('dawn-owned').textContent = run.charms.length ? `Carried: ${run.charms.map((c) => CHARMS[c].name).join(', ')}` : '';
  setScreen('dawn');
}

function chooseCharm(id) {
  if (!run || run.phase !== 'dawn') return;
  run.chooseCharm(id);
  beginNight();
  setScreen('play');
}

function gameOver() {
  const summary = run ? run.end() : null;
  if (!summary) { setScreen('gameover'); return; }
  const res = recordRun(save, summary, Date.now(), utcDateKey());
  save = res.save; persist();
  const c = summary.counts;
  const best = summary.daily ? save.daily.best : save.best[summary.difficulty];
  const isBest = summary.daily ? res.dailyBest : res.newBest;
  $('over-sub').textContent = `${summary.daily ? "Tonight's Haunting" : DIFFICULTIES[summary.difficulty].label}. ` +
    (summary.nightsCleared ? `You saw ${summary.nightsCleared} dawn${summary.nightsCleared === 1 ? '' : 's'}.` : 'The first night took you.');
  $('stat-score').textContent = String(summary.score);
  $('stat-best').textContent = isBest && summary.score > 0 ? `${best} (a new best)` : String(best);
  $('stat-nights').textContent = String(summary.nightsCleared);
  $('stat-souls').textContent = `${summary.banished}  (${c.wisp} wisp · ${c.shade} shade · ${c.lurker} lurker${c.widow ? ` · ${c.widow} widow` : ''})`;
  $('stat-chain').textContent = String(summary.bestChain);
  $('stat-acc').textContent = `${Math.round(summary.accuracy * 100)}%`;
  $('stat-time').textContent = `${Math.round(game.litSeconds)} s`;
  $('stat-shots').textContent = String(summary.shots);
  $('stat-snuffed').textContent = String(summary.snuffed);
  const allOmens = [...runOmens, ...res.omens], omenEmbers = runOmenEmbers + res.omenEmbers;
  $('stat-embers').textContent = `+${res.embers + omenEmbers}  (${res.embers} from the run, ${omenEmbers} from omens; total ${save.embers})`;
  $('over-omens').replaceChildren(...allOmens.map((id) => {
    const li = document.createElement('li'); li.className = 'got';
    li.innerHTML = '<span class="o-name"></span> <span class="o-text"></span>';
    li.querySelector('.o-name').textContent = `New omen: ${OMENS[id].name}`;
    li.querySelector('.o-text').textContent = `+${OMENS[id].reward} embers`;
    return li;
  }));
  if (res.omens.length) audio.omen();
  runOmens = []; runOmenEmbers = 0;
  const g = nextGoal(save);
  $('over-goal').textContent = !g ? 'Every upgrade is yours.' : g.need === 0
    ? `You can afford ${g.name} (${g.cost} embers) in the Workshop.`
    : `${g.need} more embers for ${g.name}.`;
  setScreen('gameover');
}

function announceOmens(ids) {
  audio.omen();
  toast(ids.map((id) => `Omen: ${OMENS[id].name} (+${OMENS[id].reward} embers)`).join(' · '), 3200);
}

// ---------------------------------------------------------------- title, workshop, journal
function renderTitleMeta() {
  const d = save.settings.difficulty;
  const parts = [`Embers ${save.embers}`, `Best ${save.best[d]} (${DIFFICULTIES[d].label})`];
  if (save.bestNight) parts.push(`Deepest dawn ${save.bestNight}`);
  $('title-meta').textContent = parts.join('  ·  ');
  const today = utcDateKey();
  $('btn-daily').textContent = save.daily.date === today && save.daily.best > 0
    ? `Tonight's Haunting (best ${save.daily.best})` : "Tonight's Haunting";
}

function renderWorkshop() {
  $('ws-embers').textContent = String(save.embers);
  $('upgrade-list').replaceChildren(...UPGRADE_IDS.map((id) => {
    const u = UPGRADES[id], lvl = save.workshop[id], cost = upgradeCost(id, lvl);
    const row = document.createElement('div'); row.className = 'upgrade';
    const n = document.createElement('span'); n.className = 'u-name'; n.textContent = u.name;
    const t = document.createElement('span'); t.className = 'u-text'; t.textContent = u.text;
    const l = document.createElement('span'); l.className = 'u-level'; l.textContent = `Level ${lvl} / ${u.costs.length}`;
    const b = document.createElement('button'); b.className = 'btn'; b.dataset.upgrade = id;
    if (cost == null) { b.textContent = 'Owned'; b.disabled = true; }
    else { b.textContent = `${cost} embers`; b.disabled = save.embers < cost; }
    b.onclick = () => {
      const r = buyUpgrade(save, id);
      if (!r.ok) return;
      save = r.save; persist();
      toast(`${u.name} improved`);
      if (r.omens.length) announceOmens(r.omens);
      renderWorkshop();
      const next = document.querySelector(`[data-upgrade="${id}"]`);
      if (next) next.focus();
    };
    row.append(n, b, t, l);
    return row;
  }));
}

function renderJournal() {
  $('bestiary').replaceChildren(...SOUL_KINDS.map((k) => {
    const met = save.bestiary[k] > 0;
    const d = document.createElement('div'); d.className = met ? 'beast' : 'beast locked';
    const h = document.createElement('h4'); h.textContent = met ? `${LORE[k][0]} (${save.bestiary[k]} banished)` : 'Not yet met';
    const p = document.createElement('p'); p.textContent = met ? LORE[k][1] : 'Survive longer to meet what walks here.';
    d.append(h, p);
    return d;
  }));
  const got = OMEN_IDS.filter((id) => save.omens[id]).length;
  $('omen-count').textContent = `${got} / ${OMEN_IDS.length}`;
  $('omen-list').replaceChildren(...OMEN_IDS.map((id) => {
    const li = document.createElement('li'); li.className = save.omens[id] ? 'got' : 'locked';
    const n = document.createElement('span'); n.className = 'o-name'; n.textContent = OMENS[id].name;
    li.append(n, document.createTextNode(` · ${OMENS[id].text} (${OMENS[id].reward} embers)`));
    return li;
  }));
}

// ---------------------------------------------------------------- feel
function shake(px) { if (!reduceEffects) shakeAmp = Math.max(shakeAmp, px); }
function applyShake(dt) {
  if (shakeAmp < 0.3) { if (sceneCanvas.style.transform) sceneCanvas.style.transform = ''; shakeAmp = 0; return; }
  const a = shakeAmp;
  sceneCanvas.style.transform = `translate(${((Math.random() - 0.5) * 2 * a).toFixed(1)}px, ${((Math.random() - 0.5) * 2 * a).toFixed(1)}px)`;
  shakeAmp *= Math.exp(-dt * 18);
}
let chainBumpT = null;
function bumpChain() {
  const el = $('hud-chain');
  el.classList.add('bump');
  clearTimeout(chainBumpT);
  chainBumpT = setTimeout(() => el.classList.remove('bump'), 130);
}

function setBlockActive(v) {
  blockActive = v;
  // the calibration panel and the a11y bar are hidden while a block runs, so nothing can
  // cover or intercept a target (keys M / R / Esc still work)
  $('screen-calibrate').hidden = v || screen !== 'calibrate';
  updateA11yVisibility();
}

function updateA11yVisibility() { $('a11y-bar').hidden = blockActive && screen === 'calibrate'; }

function openMenu(v) {
  menuOpen = v;
  const l = $('ledger');
  if (v) { l.hidden = false; requestAnimationFrame(() => l.classList.add('open')); $('seal-brightness').focus(); }
  else { l.classList.remove('open'); setTimeout(() => { if (!menuOpen) l.hidden = true; }, 280); }
  $('btn-menu').setAttribute('aria-expanded', String(v));
  document.body.dataset.menu = v ? 'open' : 'closed';
}

function setMuted(v) {
  muted = v; audio.setMuted(v);
  for (const id of ['notice-mute', 'ledger-mute']) $(id).checked = v;
  $('btn-mute').setAttribute('aria-pressed', String(v));
}
function setReduce(v) {
  reduceEffects = v; lantern.setReduceEffects(v);
  for (const id of ['notice-reduce', 'ledger-reduce']) $(id).checked = v;
  $('btn-reduce').setAttribute('aria-pressed', String(v));
}

let toastTimer = null;
function toast(text, ms = 1800) {
  const t = $('toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function bindControls() {
  $('btn-light').onclick = () => { ensureAudio(); throughNotice(() => startGame(false)); };
  $('btn-daily').onclick = () => { ensureAudio(); throughNotice(() => startGame(true)); };
  $('btn-workshop').onclick = () => setScreen('workshop');
  $('btn-journal').onclick = () => setScreen('journal');
  $('btn-ws-back').onclick = () => setScreen('title');
  $('btn-journal-back').onclick = () => setScreen('title');
  $('btn-over-workshop').onclick = () => setScreen('workshop');
  $('difficulty').value = save.settings.difficulty;
  $('difficulty').onchange = (e) => {
    if (!DIFFICULTIES[e.target.value]) return;
    save.settings.difficulty = e.target.value; persist();
    toast(`${DIFFICULTIES[e.target.value].label} from the next run`);
    if (screen === 'title') renderTitleMeta();
  };
  $('volume').value = String(Math.round(save.settings.volume * 100));
  $('volume').oninput = (e) => { save.settings.volume = Number(e.target.value) / 100; audio.setVolume(save.settings.volume); };
  $('volume').onchange = () => persist();
  // reticle (R107): on/off + size, remembered
  reticle.enabled = save.settings.reticle;
  reticle.size = save.settings.reticleSize;
  $('ledger-reticle').checked = reticle.enabled;
  $('reticle-size').value = String(Math.round(reticle.size * 100));
  $('ledger-reticle').onchange = (e) => { reticle.enabled = e.target.checked; save.settings.reticle = reticle.enabled; persist(); };
  $('reticle-size').oninput = (e) => {
    reticle.size = Math.min(RETICLE_SIZE_MAX, Math.max(RETICLE_SIZE_MIN, Number(e.target.value) / 100));
    save.settings.reticleSize = reticle.size;
  };
  $('reticle-size').onchange = () => persist();
  $('btn-reset').onclick = () => {
    if (!confirm('Erase all embers, upgrades, omens, the Journal and best scores? Settings are kept.')) return;
    const settings = save.settings;
    save = defaultSave(); save.settings = settings; persist();
    toast('Progress erased');
    if (screen === 'title') renderTitleMeta();
  };
  $('btn-calibrate').onclick = () => { ensureAudio(); throughNotice(() => setScreen('calibrate')); };
  $('btn-settings').onclick = () => openMenu(true);
  $('btn-notice-ok').onclick = () => {
    sessionStorage.setItem('ghostlight-notice', 'seen');
    const next = afterNotice; afterNotice = null;
    (next || (() => setScreen('title')))();
  };
  $('btn-mouse').onclick = () => goPlay();
  $('btn-again').onclick = () => startGame(!!(run && run.daily));
  $('btn-over-menu').onclick = () => setScreen('title');
  $('btn-calib-back').onclick = () => { setBlockActive(false); setScreen('title'); };
  $('btn-zero').onclick = () => { prevMode = mode === 'zero' ? prevMode : mode; mode = 'zero'; sendMode(); };
  $('btn-export').onclick = exportTrial;
  for (const b of document.querySelectorAll('#trial-blocks button')) {
    b.onclick = (e) => {
      e.stopPropagation();
      trial.startBlock(b.dataset.block);
      const c = trial.current();
      if (transport) transport.send({ type: 'trialState', block: c.block, shotIndex: c.shotIndex, shotTotal: c.shotTotal });
      $('room-line').textContent = `Block "${b.dataset.block}" — ${c.shotTotal} shots, every pull counts`;
      setBlockActive(true);
    };
  }
  // ledger
  $('btn-menu').onclick = () => openMenu(!menuOpen);
  $('btn-ledger-close').onclick = () => openMenu(false);
  $('btn-ledger-title').onclick = () => { openMenu(false); setBlockActive(false); setScreen('title'); };
  $('btn-ledger-calibrate').onclick = () => { openMenu(false); ensureAudio(); throughNotice(() => setScreen('calibrate')); };
  $('btn-ledger-zero').onclick = () => {
    openMenu(false);
    if (screen !== 'play' && screen !== 'calibrate') { ensureAudio(); throughNotice(() => startGame(false)); }
    prevMode = mode === 'zero' ? prevMode : mode; mode = 'zero'; sendMode();
  };
  $('seal-brightness').oninput = (e) => { sealBrightness = Number(e.target.value) / 100; sealsDrawn = false; };
  $('ledger-debug').onchange = (e) => { debugOn = e.target.checked; $('debug').hidden = !debugOn; };
  // mute / reduce from every screen
  $('btn-mute').onclick = () => setMuted(!muted);
  $('btn-reduce').onclick = () => setReduce(!reduceEffects);
  for (const id of ['notice-mute', 'ledger-mute']) $(id).onchange = (e) => setMuted(e.target.checked);
  for (const id of ['notice-reduce', 'ledger-reduce']) $(id).onchange = (e) => setReduce(e.target.checked);

  addEventListener('keydown', (e) => {
    const typing = e.target && (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && e.target.type !== 'range');
    if (e.key === 'Escape') {
      if (blockActive) {
        trial.abandon();
        setBlockActive(false);
        $('room-line').textContent = 'Block abandoned (Esc) — fired shots are kept; pick a block to restart';
        $('btn-export').hidden = !trial.records.length;
      } else openMenu(!menuOpen);
    } else if (!typing && (e.key === 'm' || e.key === 'M')) setMuted(!muted);
    else if (!typing && (e.key === 'r' || e.key === 'R')) setReduce(!reduceEffects);
    else if (e.code === 'Space' && screen === 'play') { mouseShutter = true; e.preventDefault(); }
  });
  addEventListener('keyup', (e) => { if (e.code === 'Space') mouseShutter = false; });
}

// ---------------------------------------------------------------- HUD
function updateHudText() {
  if (!run) return;
  const p = run.plan;
  $('hud-night').textContent = p.widow ? `Night ${run.night} · The Widow` : `Night ${run.night} · ${Math.min(run.nightBanished, p.quota)}/${p.quota}`;
  $('hud-score').textContent = String(run.score);
  const m = run.multiplier();
  $('hud-chain').textContent = run.chain > 0 ? `Chain ${run.chain}${m > 1 ? `  x${m}` : ''}` : '';
}

function updateHud(now) {
  const pct = Math.round(oil.level * 100);
  $('oil-fill').style.transform = `scaleX(${oil.level.toFixed(3)})`;
  const bar = $('oil-bar');
  bar.setAttribute('aria-valuenow', String(pct));
  bar.classList.toggle('low', isLow(oil));
  $('oil-label').textContent = isLow(oil) ? 'Low oil' : 'Oil';
  $('oil-label').className = isLow(oil) ? 'hud-label danger-plate' : 'hud-label';
  $('aim-lost').hidden = !(screen === 'play' && aimLostNow(now));
}

function updateDebug() {
  if (!debugOn) return;
  $('debug').textContent = [
    `render ${perf.fps.toFixed(0)} fps  frame work ${perf.workMs.toFixed(2)} ms`,
    `screen ${screen}${menuOpen ? ' + menu' : ''}  paired ${vis.paired}  seals opacity ${sealCanvas.style.opacity || 0}`,
    `ambient luminance ${room.ambientLuminance != null ? room.ambientLuminance.toFixed(3) : '?'}`,
    `oil ${(oil.level * 100).toFixed(1)}%  souls ${game.souls}`,
    `quality ${governor.settings.label} (auto)  textures ${room.textures ? 'CC0 photo' : 'code-drawn'}`,
    `peer rtt ${transport && transport.peerRtt != null ? transport.peerRtt.toFixed(1) + ' ms (median of ' + transport.peerRtts.length + ')' : 'NOT MEASURED'}  last shot window ${lastComp.near.toFixed(0)}-${lastComp.rewind.toFixed(0)} ms (one-way ${lastComp.oneWay.toFixed(0)}${lastComp.parts ? ` + look-back ${lastComp.parts.lookback} + detection ${lastComp.parts.detection.toFixed(0)} + camera ~${lastComp.parts.capture} + display ~${lastComp.parts.display} + band ${lastComp.parts.band}` : ` + display ${lastComp.display.toFixed(0)}`})${lastComp.rewound ? ' hit via rewind' : ''}`,
    run ? `run ${run.diff.label}${run.daily ? ' daily' : ''}  night ${run.night} ${run.phase}  chain ${run.chain} x${run.multiplier()}  charms ${run.charms.length}` : 'no run',
    vis.paired ? `phone ${phoneStats.transport} ${phoneStats.fps}fps markers ${phoneStats.markers} lost ${phoneStats.lost} rtt ${phoneStats.rtt != null ? phoneStats.rtt | 0 : '?'}ms` : 'mouse mode (no gun paired)',
    `dictionary ${DICTIONARY}`,
  ].join('\n');
}

// ---------------------------------------------------------------- render loop
let lastFrame = performance.now();
function frame(t) {
  const t0 = performance.now();
  const dt = Math.min(0.05, (t - lastFrame) / 1000);
  lastFrame = t;
  updateSeals(t0);
  const paused = menuOpen;

  if (screen === 'calibrate') {
    renderTrial(activeAim(t0));
  } else if (screen === 'play') {
    const aim = activeAim(t0);
    const beamRh = BEAM_RADIUS_H * lantern.flicker * beamScale(oil.level) * beamMul;
    if (!paused && run && run.phase === 'night') {
      const beamOn = !!aim;
      oil = stepOil(oil, dt * (beamOn ? OIL_RATE : 1), beamOn, oilOpts);
      if (beamOn) game.litSeconds += dt;
      const simDt = t0 < hitStopUntil ? 0 : dt;        // 50 ms hit-stop on a banish (souls only)
      if (run.tick(dt).lapsed) updateHudText();
      for (const e of lantern.update(simDt, aim, aspect, beamRh)) {
        souls.onEvent(e, aim);
        if (e.type === 'snuff') {
          oil = addOil(oil, -e.amount); game.snuffed++; run.snuff();
          toast(`A Lurker stole ${Math.round(e.amount * 100)}% of your oil`);
          shake(6);
        } else if (e.type === 'spawn') {
          const k = e.soul.type;
          if (k === 'shade' || k === 'lurker' || k === 'widow') hints.offer(k, inputMode(), 6000);
          if (k === 'widow') audio.wail();
        } else if (e.type === 'summon') {
          audio.whisper(Math.max(-1, Math.min(1, (e.soul.x - 0.5) * 2.5)));
        }
      }
      if (!firstLit && lantern.field.souls.some((s) => s.lit && s.alpha > 0.5)) {
        firstLit = true; hints.done('find'); hints.offer('strike', inputMode(), 6000);
      }
      souls.update(simDt, lantern.field);
      ghostHist.record(t0, lantern.field.souls);        // R110: per-frame positions for the rewind
      if (oil.gameOver) {
        if (run.useSecondWick()) { oil = createOil(WICK_OIL); toast('The second wick catches'); audio.bell(); }
        else gameOver();
      }
      if (pendingDawn && t0 >= pendingDawn && screen === 'play') enterDawn();
    }
    hints.tick(t0);
    const beamR = beamRh * H;
    const shown = mode === 'zero' ? null : aim;
    lastShown = shown;
    const tSec = t0 / 1000;
    room.render(sctx, shown, beamR, (bc, sx, sy) => {
      room.drawPortraitEyes(bc, sx, sy, shown, tSec);
      souls.drawInBeam(bc, sx, sy, lantern.field, shown, tSec);
    });
    souls.drawOverlay(sctx, lantern.field, shown, beamR, tSec, reduceEffects);
    if (shown && t0 < glintUntil) {
      // a brief warm glint at the lantern on a banish (rate-limited to <= 3 per second)
      sctx.globalCompositeOperation = 'lighter';
      sctx.globalAlpha = 0.35 * (glintUntil - t0) / 140;
      sctx.drawImage(room.glow, shown.x * W - beamR * 0.5, shown.y * H - beamR * 0.5, beamR, beamR);
      sctx.globalAlpha = 1;
      sctx.globalCompositeOperation = 'source-over';
    }
    if (mode === 'zero') renderZero();
    effects.draw(sctx, paused ? 0 : dt, { reduce: reduceEffects, proximity: lantern.proximity, grain: governor.settings.grain });
    reticle.draw(sctx, W, H, shown, { hot: hotUnder(shown), reduce: reduceEffects, t: t0 }); // above effects, under the seals
    updateHud(t0);
  } else {
    // title / notice / pairing / game over: the dim room, a candle on the title card
    const flicker = reduceEffects ? 1 : 0.95 + 0.04 * Math.sin(t / 110) * Math.sin(t / 47) + 0.015 * (Math.random() - 0.5);
    let cx = null, cy = null;
    if (screen === 'title') {
      if (!candleRect) candleRect = $('candle').getBoundingClientRect(); // layout read once, not per frame
      cx = candleRect.left + candleRect.width / 2; cy = candleRect.top + candleRect.height * 0.4;
      drawCandle($('candle'), t / 1000, flicker);
    }
    room.renderCandleLit(sctx, cx, cy, flicker);
    effects.draw(sctx, dt, { reduce: reduceEffects, proximity: 0, pulse: false, grain: governor.settings.grain });
  }
  applyShake(dt);

  // measured performance (reported in the debug overlay; never assumed)
  const work = performance.now() - t0;
  perf.workMs = perf.workMs * 0.95 + work * 0.05;
  if (governor.sample(dt * 1000, work)) souls.setQuality(governor.settings);   // R96
  perf.frames++;
  if (t - perf.t >= 1000) { perf.fps = perf.frames * 1000 / (t - perf.t); perf.frames = 0; perf.t = t; updateDebug(); }
  requestAnimationFrame(frame);
}

function renderZero() {
  sctx.strokeStyle = '#f0b45a';
  sctx.lineWidth = 3;
  sctx.beginPath();
  sctx.arc(W / 2, H / 2, 0.08 * H, 0, Math.PI * 2);
  sctx.stroke();
  sctx.fillStyle = '#d8d0b8';
  sctx.font = `${Math.round(0.024 * H)}px 'IM Fell English', Georgia, serif`;
  sctx.textAlign = 'center';
  sctx.fillText('Aim here, then tap the trigger on the phone', W / 2, H / 2 + 0.14 * H);
}

function renderTrial(aim) {
  sctx.fillStyle = '#0a0b0e';
  sctx.fillRect(0, 0, W, H);
  const c = trial.current();
  sctx.fillStyle = '#d8d0b8';
  sctx.font = `${Math.max(14, Math.round(0.02 * H))}px 'IM Fell English', Georgia, serif`;
  sctx.textAlign = 'center';
  if (c.target) {
    sctx.fillText(`${c.block} — shot ${c.shotIndex + 1} / ${c.shotTotal} — Esc to abandon`, W / 2, H - 0.012 * H);
    const rPx = 0.075 * H;
    const tx = c.target.x * W, ty = c.target.y * H;
    // fully visible target: the visible circle IS the hit area
    sctx.beginPath();
    sctx.arc(tx, ty, rPx, 0, Math.PI * 2);
    sctx.fillStyle = '#e6e8e2';
    sctx.fill();
    sctx.strokeStyle = '#8c1c1c';
    sctx.lineWidth = 2;
    sctx.stroke();
    sctx.beginPath();
    sctx.arc(tx, ty, rPx * 0.12, 0, Math.PI * 2);
    sctx.fillStyle = '#8c1c1c';
    sctx.fill();
    // the player's reticle (visual only: the visible target is still the hit area, no assist)
    reticle.draw(sctx, W, H, aim, { hot: false, reduce: reduceEffects });
  } else {
    sctx.fillText('Calibration test: select a block', W / 2, H / 2);
  }
  if (mode === 'zero') renderZero();
}

// ---------------------------------------------------------------- input
function uiTarget(el) {
  return el && el.closest && el.closest('.screen:not(#screen-play), #ledger, #a11y-bar, #toast, button, input, select, label, a');
}
function bindInput() {
  addEventListener('mousemove', (e) => { mouseAim = { x: e.clientX / W, y: e.clientY / H }; });
  document.documentElement.addEventListener('mouseleave', () => { mouseAim = null; });
  addEventListener('contextmenu', (e) => { if (screen === 'play') e.preventDefault(); });
  addEventListener('mousedown', (e) => {
    if (e.button === 2 && screen === 'play') { mouseShutter = true; return; }
    if (e.button !== 0 || uiTarget(e.target) || menuOpen) return;
    if (vis.paired) return; // the phone is the gun while paired
    if (screen === 'play' || screen === 'calibrate') processShot({ lost: false }, 'mouse');
  });
  addEventListener('mouseup', (e) => { if (e.button === 2) mouseShutter = false; });
  let rt = null;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(resize, 120); });
  document.addEventListener('fullscreenchange', () => resize());
}

// ---------------------------------------------------------------- test hook (?e2e=1 only)
// Read-only view for the browser check (smoothness, P2P, souls). Absent in normal use.
let lastShown = null;
if (new URLSearchParams(location.search).has('e2e')) {
  window.__gl = {
    shown: () => lastShown, raw: () => lastPhoneAim, transport: () => transport && transport.mode,
    souls: () => lantern.field.souls.map((s) => ({ id: s.id, type: s.type, x: s.x, y: s.y, state: s.state, alpha: s.alpha, lit: s.lit })),
    score: () => (run ? run.score : 0), oil: () => oil.level, setOil: (v) => { oil = createOil(v); },
    run: () => run && { night: run.night, phase: run.phase, chain: run.chain, mult: run.multiplier(), quota: run.plan.quota, banished: run.nightBanished, difficulty: run.diff.id, charms: run.charms.slice() },
    clearNight: () => { if (run && run.phase === 'night') { run.nightBanished = run.plan.quota; run.widowDown = true; pendingDawn = performance.now(); } return true; },
    save: () => JSON.parse(JSON.stringify(save)),
    textures: () => !!room.textures, quality: () => governor.settings.label,
    // Step 6: reticle + lag compensation (read-only, plus a frozen fx clock for screenshots)
    // freeze the reticle fx at `ageMs` after the last registered shot (null = live)
    reticleClock: (ageMs) => { const s = reticle.shots.at(-1); reticle.clock = ageMs == null || !s ? null : s.at + ageMs; return reticle.clock; },
    reticle: () => ({ enabled: reticle.enabled, size: reticle.size, shots: reticle.shots.length, hot: hotUnder(lastShown) }),
    comp: () => ({ ...lastComp, peerRtt: transport ? transport.peerRtt : null, peerSamples: transport ? transport.peerRtts.length : 0, histFrames: ghostHist.size }),
    offers: () => (transport ? transport.offersMade : 0),
    spawn: (type) => { const s = lantern.field.spawn(type); return s && { x: s.x, y: s.y }; },
    clearSouls: () => { lantern.field.souls = []; lantern.field.spawnTimer = 1e9; return true; },   // no new spawns until the next night
    spawnAt: (type, x, y) => { const s = lantern.field.spawn(type); if (!s) return null; s.x = x; s.y = y; s.alpha = 1; s.state = 'drift'; s.t = 0; return { id: s.id, x: s.x, y: s.y }; },
  };
}
// ---------------------------------------------------------------- boot
async function boot() {
  setReduce(reduceEffects);
  setMuted(false);
  audio.setVolume(save.settings.volume);
  bindControls();
  bindInput();
  resize();
  setScreen('title');
  persist();                                  // writes the migrated / repaired save once
  // CC0 photo textures (R95): the code-drawn room shows until they arrive; failure is harmless
  loadTextures().then((t) => { room.setTextures(t); resize(); }).catch((e) => console.info('[room] textures unavailable, code-drawn room kept:', e && e.message));
  // installable + offline in mouse mode (R97); never in the e2e run (keeps it hermetic)
  if ('serviceWorker' in navigator && !new URLSearchParams(location.search).has('e2e')) {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.info('[sw] not registered:', e && e.message));
  }
  const params = new URLSearchParams([['dict', DICTIONARY], ...SEAL_IDS.map((id) => ['id', id])]);
  const mod = await import(`/api/marker-codes.js?${params}`);
  markerCodes = mod.default;
  requestAnimationFrame(frame);
  await setupRoom();
}

boot().catch((e) => {
  console.error(e);
  toast(`Setup failed: ${e.message}`);
});
