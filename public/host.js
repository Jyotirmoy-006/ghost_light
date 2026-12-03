// Ghost Light — host (laptop). Room, QR pairing, corner seals, lantern room, trial, mouse mode.

import { Transport } from './transport.js';
import { LanternRoom } from './lantern.js';
import { Trial, BLOCKS } from './trial.js';
import { GhostAudio } from './audio.js';
import { SEAL_IDS, DEFAULT_DICTIONARY, isDictionary, sealLayout as computeSealLayout, sealExtentH } from '../shared/seals.js';

// Dictionary: default chosen by the synthetic comparison; ?dict=ARUCO overrides (configurable).
const DICTIONARY = (() => {
  const d = new URLSearchParams(location.search).get('dict');
  return d && isDictionary(d) ? d : DEFAULT_DICTIONARY;
})();

const $ = (id) => document.getElementById(id);

const sceneCanvas = $('scene');
const sealCanvas = $('seals');
const sctx = sceneCanvas.getContext('2d');
const zctx = sealCanvas.getContext('2d');

const audio = new GhostAudio();
const lantern = new LanternRoom(audio);
const trial = new Trial();
let mode = 'lantern'; // 'lantern' | 'trial' | 'zero'
let prevMode = 'lantern';
let reduceEffects = false;
let muted = false;

let W = 0, H = 0, aspect = 1;
let mouseAim = null;
let lastPhoneAim = null; // {x, y, at, markers, fps, lost, transport, rtt}
let phoneStats = { markers: 0, fps: 0, lost: 0, transport: 'CONNECTING', rtt: null };
let markerCodes = null;
let sealBrightness = 1;

let roomCode = null;
let transport = null;
let fpsCounter = { frames: 0, t: performance.now(), value: 0 };

function sealBandPx() { return sealExtentH() * H; }

function resize() {
  W = innerWidth; H = innerHeight; aspect = W / H;
  // keep the HUD's CSS band in sync with the real seal layout
  document.documentElement.style.setProperty('--seal-band', `${(sealExtentH() * 100).toFixed(3)}vh`);
  for (const c of [sceneCanvas, sealCanvas]) { c.width = W; c.height = H; }
  drawSeals();
  sendSeals();
}

// ---- seals (top layer, never covered) ----
// Layout comes from shared/seals.js: marker side 22% of viewport height, quiet zone 25% of
// the side, kept clear of the trial targets (tested). The same numbers are sent to the gun.
function sealLayout() { return computeSealLayout(aspect); }

function drawSeals() {
  zctx.clearRect(0, 0, W, H);
  if (!markerCodes) return;
  // brightness slider dims both the white quiet zone and the white modules (glare control)
  const b = sealBrightness;
  const white = `rgb(${255 * b | 0},${255 * b | 0},${255 * b | 0})`;
  for (const seal of sealLayout()) {
    const { corners, outer } = seal;
    const code = markerCodes[seal.id];
    const n = Math.round(Math.sqrt(code.length)); // inner grid: 6 (MIP 36h12) or 5 (ARUCO)
    const modules = n + 2;                         // + 1-module black border each side
    // snap to whole pixels so module edges are crisp for the camera
    const ox = Math.round(corners[0].x * W), oy = Math.round(corners[0].y * H);
    const side = Math.round((corners[1].x - corners[0].x) * W);
    const mod = side / modules;
    zctx.fillStyle = white;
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
}

function sendSeals() {
  if (!transport) return;
  const seals = sealLayout().map(({ id, corners }) => ({ id, corners }));
  transport.send({ type: 'seals', seals, dict: DICTIONARY });
}

// ---- pairing ----
async function setupRoom() {
  let code = localStorage.getItem('ghostlight-room');
  if (code) {
    // keep it; if the server lost the room, fall back to creating one below
  }
  const res = await fetch(code ? `/api/room?reuse=${code}` : '/api/room');
  if (!res.ok) throw new Error('room api failed');
  const data = await res.json();
  roomCode = data.room;
  localStorage.setItem('ghostlight-room', roomCode);
  $('room-code').textContent = roomCode;
  $('room-line').textContent = `Room ${roomCode} — open your phone camera and scan`;
  await makeQr(`${location.origin}/gun?room=${roomCode}`);
  transport = new Transport({
    room: roomCode, role: 'host',
    onMessage: onGunMessage,
    onModeChange: (m) => { phoneStats.transport = m; updateHud(); },
    log: (...a) => console.info('[transport]', ...a),
  });
  transport.connect();
  // The server does not announce when a gun joins, so resend the seal layout every second
  // (also on resize and fullscreen change). This covers late joins and reconnects.
  sendSeals();
  setInterval(sendSeals, 1000);
  setInterval(() => { if (transport) { phoneStats.rtt = transport.rtt; updateHud(); } }, 1000);
}

async function makeQr(text) {
  const { default: qrcode } = await import('/vendor/qrcode/qrcode.mjs');
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const cell = 4;
  const count = qr.getModuleCount();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = count * cell;
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#000';
  for (let r = 0; r < count; r++)
    for (let ccol = 0; ccol < count; ccol++)
      if (qr.isDark(r, ccol)) c.fillRect(ccol * cell, r * cell, cell, cell);
  $('qr').appendChild(canvas);
}

// ---- messages from gun ----
function onGunMessage(msg) {
  if (msg.type === 'aim') {
    lastPhoneAim = { x: msg.x, y: msg.y, at: performance.now(), markers: msg.markers, fps: msg.fps, lost: msg.lost, transport: transport.mode, rtt: transport.rtt };
    phoneStats = { markers: msg.markers, fps: Math.round(msg.fps), lost: msg.lost, transport: transport.mode, rtt: transport.rtt };
  } else if (msg.type === 'shot') {
    processShot({ x: msg.x, y: msg.y, lost: msg.lost === true }, 'phone');
  } else if (msg.type === 'zero') {
    mode = prevMode === 'zero' ? 'lantern' : prevMode;
    $('room-line').textContent = `Zeroed: offset (${msg.x.toFixed(3)}, ${msg.y.toFixed(3)})`;
    sendMode();
  }
}

function sendMode() {
  if (transport) transport.send({ type: 'mode', mode });
  $('trial-blocks').hidden = mode !== 'trial';
  $('btn-export').hidden = !(mode === 'trial' && trial.records.length);
}

// ---- shots ----
function activeAim() {
  const now = performance.now();
  if (lastPhoneAim) {
    // a gun has connected at least once: only its fresh aim counts (AIM LOST = beam off)
    if (now - lastPhoneAim.at < 600 && lastPhoneAim.x >= 0) return { x: lastPhoneAim.x, y: lastPhoneAim.y };
    return null;
  }
  return mouseAim;
}

function processShot(shot, source) {
  if (mode === 'zero') {
    // gun applies its own offset from the shot it sent; host just returns to previous mode.
    mode = prevMode === 'zero' ? 'lantern' : prevMode;
    sendMode();
    return;
  }
  let aim, lost = shot.lost;
  if (source === 'mouse') {
    aim = mouseAim;
    lost = !aim;
  } else {
    aim = (shot.x >= 0 && Number.isFinite(shot.x)) ? { x: shot.x, y: shot.y } : null;
  }
  if (mode === 'lantern') {
    const hit = lantern.shoot(aim, aspect);
    if (transport) transport.send({ type: 'result', hit, error: hit ? 0 : 100 });
  } else if (mode === 'trial') {
    const r = trial.record(
      { x: aim ? aim.x : NaN, y: aim ? aim.y : NaN, lost },
      aspect,
      phoneStats,
    );
    if (r.counted) {
      if (transport) {
        const c = trial.current();
        transport.send({ type: 'trialState', block: c.block, shotIndex: c.shotIndex, shotTotal: c.shotTotal });
        transport.send({ type: 'result', hit: r.hit, error: Math.round(r.error) });
      }
      if (r.finished) {
        $('room-line').textContent = `Block "${trial.block}" finished — export your JSON`;
        $('btn-export').hidden = false;
        blockActive = false;
        applyHud();
      }
    }
  }
}

// ---- trial / zero / mode buttons ----
function bindControls() {
  $('btn-lantern').onclick = () => { mode = 'lantern'; sendMode(); };
  $('btn-trial').onclick = () => { prevMode = 'trial'; mode = 'trial'; sendMode(); };
  $('btn-zero').onclick = () => { prevMode = mode; mode = 'zero'; sendMode(); };
  $('btn-export').onclick = exportTrial;
  for (const b of document.querySelectorAll('#trial-blocks button')) {
    b.onclick = (e) => {
      e.stopPropagation();
      trial.startBlock(b.dataset.block);
      const c = trial.current();
      if (transport) transport.send({ type: 'trialState', block: c.block, shotIndex: c.shotIndex, shotTotal: c.shotTotal });
      $('room-line').textContent = `Trial block "${b.dataset.block}" — ${c.shotTotal} shots, every pull counts`;
      // hide the whole HUD for the block so nothing can cover or intercept a target
      blockActive = true;
      applyHud();
    };
  }
  $('btn-hide-panel').onclick = () => { panelHidden = true; applyHud(); };
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && blockActive) {
      // abandon the running block (shots already fired stay recorded and exportable)
      trial.abandon();
      blockActive = false;
      $('room-line').textContent = 'Block abandoned (Esc) — fired shots are kept; pick a block to restart';
      $('btn-export').hidden = !trial.records.length;
      applyHud();
    } else if ((e.key === 'h' || e.key === 'H') && started && !blockActive) {
      panelHidden = !panelHidden;
      applyHud();
    }
  });
  $('seal-brightness').oninput = (e) => {
    sealBrightness = Number(e.target.value) / 100;
    drawSeals();
  };
  for (const [a, b] of [['opt-mute', 'opt-mute2'], ['opt-reduce', 'opt-reduce2']]) {
    const pair = [$(a), $(b)];
    pair[0].onchange = pair[1].onchange = (e) => {
      pair[0].checked = pair[1].checked = e.target.checked;
      if (a === 'opt-mute') { muted = e.target.checked; audio.setMuted(muted); }
      else { reduceEffects = e.target.checked; lantern.setReduceEffects(reduceEffects); }
    };
  }
  $('begin').onclick = () => {
    audio.start();
    $('warning').classList.remove('visible');
    started = true;
    applyHud();
  };
}

// HUD visibility: shown after the warning, hidden while a trial block runs or when the user
// hides it (H). Its geometry is confined between the top seals by CSS (--seal-band).
let started = false, blockActive = false, panelHidden = false;
function applyHud() {
  $('hud').hidden = !started || blockActive || panelHidden;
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

// ---- render loop ----
let lastFrame = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - lastFrame) / 1000);
  lastFrame = t;
  fpsCounter.frames++;
  if (t - fpsCounter.t >= 1000) {
    fpsCounter.value = fpsCounter.frames * 1000 / (t - fpsCounter.t);
    fpsCounter.frames = 0; fpsCounter.t = t;
    updateHud();
  }
  const aim = activeAim();
  if (mode === 'lantern' || mode === 'zero') {
    lantern.update(dt, mode === 'lantern' ? aim : { x: 0.5, y: 0.5 }, aspect);
    lantern.render(sctx, W, H, mode === 'lantern' ? aim : null);
    if (mode === 'zero') renderZero();
  } else if (mode === 'trial') {
    renderTrial(aim);
  }
  requestAnimationFrame(frame);
}

function renderZero() {
  // centre target ring for zeroing
  sctx.strokeStyle = '#e8a94b';
  sctx.lineWidth = 3;
  sctx.beginPath();
  sctx.arc(W / 2, H / 2, 0.08 * H, 0, Math.PI * 2);
  sctx.stroke();
  sctx.fillStyle = '#cdd2c8';
  sctx.font = `${0.02 * H}px Georgia`;
  sctx.textAlign = 'center';
  sctx.fillText('Aim here, then tap the trigger on the phone', W / 2, H / 2 + 0.14 * H);
}

function renderTrial(aim) {
  sctx.fillStyle = '#0a0b0e';
  sctx.fillRect(0, 0, W, H);
  const c = trial.current();
  // status text is drawn FIRST so targets are always drawn over it (never covered)
  sctx.fillStyle = '#9aa08f';
  sctx.font = `${Math.max(13, 0.018 * H)}px Georgia`;
  sctx.textAlign = 'center';
  if (c.target) {
    sctx.fillText(`${c.block} — shot ${c.shotIndex + 1} / ${c.shotTotal} — Esc to abandon`, W / 2, H - 0.012 * H);
    sctx.textAlign = 'left';
    sctx.fillText(`render ${fpsCounter.value | 0} fps`, sealBandPx() + 0.02 * H, H - 0.012 * H);
    sctx.textAlign = 'center';
  }
  if (c.target) {
    const rPx = 0.075 * H;
    const tx = c.target.x * W, ty = c.target.y * H;
    // fully visible target: the visible circle IS the hit area
    sctx.beginPath();
    sctx.arc(tx, ty, rPx, 0, Math.PI * 2);
    sctx.fillStyle = '#e6e8e2';
    sctx.fill();
    sctx.strokeStyle = '#7a0e14';
    sctx.lineWidth = 2;
    sctx.stroke();
    sctx.beginPath();
    sctx.arc(tx, ty, rPx * 0.12, 0, Math.PI * 2);
    sctx.fillStyle = '#7a0e14';
    sctx.fill();
    if (aim) {
      sctx.beginPath();
      sctx.arc(aim.x * W, aim.y * H, 4, 0, Math.PI * 2);
      sctx.fillStyle = '#e8a94b';
      sctx.fill();
    }
  } else {
    sctx.fillStyle = '#9aa08f';
    sctx.font = `${Math.max(14, 0.024 * H)}px Georgia`;
    sctx.textAlign = 'center';
    sctx.fillText('Select a trial block', W / 2, H / 2);
  }
}

function updateHud() {
  $('fps').textContent = `render ${fpsCounter.value | 0} fps`;
  const now = performance.now();
  const phoneLive = lastPhoneAim && now - lastPhoneAim.at < 600;
  $('aim-status').textContent = phoneLive
    ? `phone ${phoneStats.transport} ${phoneStats.fps | 0}fps m${phoneStats.markers} lost:${phoneStats.lost} rtt${phoneStats.rtt != null ? (phoneStats.rtt | 0) : '?'}ms`
    : 'mouse mode';
  $('pair-status').textContent = phoneLive ? 'gun connected' : 'waiting for gun (or use mouse)';
}

// ---- input ----
function bindInput() {
  addEventListener('mousemove', (e) => {
    mouseAim = { x: e.clientX / W, y: e.clientY / H };
  });
  addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest && e.target.closest('#hud-panel, #warning, .overlay')) return;
    if (!started) return;
    processShot({ lost: false }, 'mouse');
  });
  addEventListener('resize', resize);
  document.addEventListener('fullscreenchange', () => { resize(); });
}

// ---- boot ----
async function boot() {
  bindControls();
  bindInput();
  resize();
  const params = new URLSearchParams([['dict', DICTIONARY], ...SEAL_IDS.map((id) => ['id', id])]);
  const mod = await import(`/api/marker-codes.js?${params}`);
  markerCodes = mod.default;
  drawSeals();
  await setupRoom();
  requestAnimationFrame(frame);
}

boot().catch((e) => {
  console.error(e);
  $('room-line').textContent = `Setup failed: ${e.message}`;
});
