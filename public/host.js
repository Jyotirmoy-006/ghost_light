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
const interp = new AimInterp();      // smooth phone aim on the laptop (visual only)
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
    interp.push(msg.t, msg.x, msg.y, now);
    phoneStats = { markers: msg.markers, fps: Math.round(msg.fps), lost: msg.lost, transport: transport.mode, rtt: transport.rtt };
  } else if (msg.type === 'shot') {
    processShot({ x: msg.x, y: msg.y, lost: msg.lost === true }, 'phone');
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
    // paired: the phone's aim, drawn through the interpolation buffer (null = AIM LOST)
    return interp.sample(now);
  }
  return mouseShutter ? null : mouseAim;
}
function aimLostNow(now) { return vis.paired && !interp.sample(now); }

function processShot(shot, source) {
  if (mode === 'zero') {
    mode = prevMode === 'zero' ? 'lantern' : prevMode;
    sendMode();
    return;
  }
  let aim, lost = shot.lost;
  if (source === 'mouse') { aim = mouseAim; lost = !aim; }
  else aim = (shot.x >= 0 && Number.isFinite(shot.x)) ? { x: shot.x, y: shot.y } : null;

  if (screen === 'play' && !menuOpen) {
    game.shots++;
    const r = lantern.shoot(aim);
    if (r.type !== 'miss') souls.onEvent(r, aim);
    if (r.type === 'banish') {
      game.souls++;
      oil = addOil(oil, r.oil);                     // a banished soul feeds the flame
      if (glints.allow(performance.now())) glintUntil = performance.now() + 140;
      updateHudText();
    }
    const hit = r.type !== 'miss';
    if (transport) transport.send({ type: 'result', hit, error: hit ? 0 : 100 });
  } else if (screen === 'calibrate' && mode === 'trial') {
    // ---- calibration test: the existing scored trial, unchanged ----
    const r = trial.record({ x: aim ? aim.x : NaN, y: aim ? aim.y : NaN, lost }, aspect, phoneStats);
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
  setScreen('play');
}

function startGame() {
  oil = createOil(1);
  game = { souls: 0, litSeconds: 0, shots: 0, snuffed: 0 };
  lantern.reset(aspect);
  for (const p of souls.parts) p.live = false;
  updateHudText();
  if (vis.paired) goPlay(); else setScreen('pairing');
}

function gameOver() {
  const f = lantern.field;
  const score = f.score;
  let best = 0;
  try { best = Number(localStorage.getItem('ghostlight-best')) || 0; } catch {}
  const isBest = score > best;
  if (isBest) { best = score; try { localStorage.setItem('ghostlight-best', String(best)); } catch {} }
  $('stat-souls').textContent = `${game.souls}  (${f.counts.wisp} wisp · ${f.counts.shade} shade · ${f.counts.lurker} lurker)`;
  $('stat-score').textContent = String(score);
  $('stat-best').textContent = isBest && score > 0 ? `${best} — a new best` : String(best);
  $('stat-time').textContent = `${Math.round(game.litSeconds)} s`;
  $('stat-shots').textContent = String(game.shots);
  $('stat-snuffed').textContent = String(game.snuffed);
  setScreen('gameover');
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
function toast(text) {
  const t = $('toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 1800);
}

function bindControls() {
  $('btn-light').onclick = () => { ensureAudio(); throughNotice(startGame); };
  $('btn-calibrate').onclick = () => { ensureAudio(); throughNotice(() => setScreen('calibrate')); };
  $('btn-settings').onclick = () => openMenu(true);
  $('btn-notice-ok').onclick = () => {
    sessionStorage.setItem('ghostlight-notice', 'seen');
    const next = afterNotice; afterNotice = null;
    (next || (() => setScreen('title')))();
  };
  $('btn-mouse').onclick = () => goPlay();
  $('btn-again').onclick = () => startGame();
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
    if (screen !== 'play' && screen !== 'calibrate') { ensureAudio(); throughNotice(startGame); }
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
function updateHudText() { $('souls').textContent = String(game.souls); }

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
    const beamRh = BEAM_RADIUS_H * lantern.flicker * beamScale(oil.level);
    if (!paused) {
      const beamOn = !!aim;
      oil = stepOil(oil, dt * (beamOn ? OIL_RATE : 1), beamOn);
      if (beamOn) game.litSeconds += dt;
      for (const e of lantern.update(dt, aim, aspect, beamRh)) {
        souls.onEvent(e, aim);
        if (e.type === 'snuff') { oil = addOil(oil, -e.amount); game.snuffed++; toast('A Lurker snuffed your flame'); }
      }
      souls.update(dt, lantern.field);
      if (oil.gameOver) gameOver();
    }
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
    effects.draw(sctx, paused ? 0 : dt, { reduce: reduceEffects, proximity: lantern.proximity });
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
    effects.draw(sctx, dt, { reduce: reduceEffects, proximity: 0, pulse: false });
  }

  // measured performance (reported in the debug overlay; never assumed)
  perf.workMs = perf.workMs * 0.95 + (performance.now() - t0) * 0.05;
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
    if (aim) {
      sctx.beginPath();
      sctx.arc(aim.x * W, aim.y * H, 4, 0, Math.PI * 2);
      sctx.fillStyle = '#f0b45a';
      sctx.fill();
    }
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
    score: () => lantern.field.score, oil: () => oil.level, setOil: (v) => { oil = createOil(v); },
    spawn: (type) => { const s = lantern.field.spawn(type); return s && { x: s.x, y: s.y }; },
  };
}
// ---------------------------------------------------------------- boot
async function boot() {
  setReduce(reduceEffects);
  setMuted(false);
  bindControls();
  bindInput();
  resize();
  setScreen('title');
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
