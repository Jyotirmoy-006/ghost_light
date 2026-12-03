// Ghost Light — host (laptop). Room, QR pairing, corner seals, lantern room, trial, mouse mode.

import { Transport } from './transport.js';
import { LanternRoom } from './lantern.js';
import { Trial, BLOCKS } from './trial.js';
import { GhostAudio } from './audio.js';

const SEAL_IDS = [10, 40, 70, 100]; // TL, TR, BL, BR
const SEAL_SIZE_H = 0.18;   // marker side: 18% of viewport height
const SEAL_QUIET_H = 0.03;  // white quiet zone each side (height units)
const SEAL_MARGIN_H = 0.05; // distance of quiet zone from screen edge (height units)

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

function resize() {
  W = innerWidth; H = innerHeight; aspect = W / H;
  for (const c of [sceneCanvas, sealCanvas]) { c.width = W; c.height = H; }
  drawSeals();
  sendSeals();
}

// ---- seals (top layer, never covered) ----
function sealLayout() {
  // All dimensions in height units; marker side 0.18, quiet zone 0.03 each side.
  const size = SEAL_SIZE_H, quiet = SEAL_QUIET_H, margin = SEAL_MARGIN_H;
  const x0 = margin + quiet, y0 = margin + quiet;
  const x1 = 1 - margin - quiet - size, y1 = 1 - margin - quiet - size;
  const anchors = [
    { id: SEAL_IDS[0], cx: x0, cy: y0 },          // TL
    { id: SEAL_IDS[1], cx: x1, cy: y0 },          // TR
    { id: SEAL_IDS[2], cx: x0, cy: y1 },          // BL
    { id: SEAL_IDS[3], cx: x1, cy: y1 },         // BR
  ];
  return anchors.map(({ id, cx, cy }) => {
    // corners of the black marker square, normalised screen coords, order TL TR BR BL
    const hx = (v) => v / aspect;
    return {
      id,
      corners: [
        { x: hx(cx), y: cy },
        { x: hx(cx + size), y: cy },
        { x: hx(cx + size), y: cy + size },
        { x: hx(cx), y: cy + size },
      ],
      // pixel geometry for drawing: quiet zone rect (top-left, size incl. quiet)
      quietRect: { x: (cx - quiet) / aspect, y: cy - quiet, w: (size + 2 * quiet) / aspect, h: size + 2 * quiet },
    };
  });
}

function drawSeals() {
  zctx.clearRect(0, 0, W, H);
  if (!markerCodes) return;
  const sizePx = SEAL_SIZE_H * H;
  const mod = sizePx / 8;
  const quietPx = SEAL_QUIET_H * H;
  for (const seal of sealLayout()) {
    const { corners, quietRect } = seal;
    // white quiet zone
    zctx.globalAlpha = sealBrightness;
    zctx.fillStyle = `rgb(${255 * sealBrightness | 0},${255 * sealBrightness | 0},${255 * sealBrightness | 0})`;
    zctx.fillRect(quietRect.x * W, quietRect.y * H, quietRect.w * W, quietRect.h * H);
    // marker: 8x8 modules, 1-module black border, inner 6x6 code bits (1 = white)
    const code = markerCodes[seal.id];
    const ox = corners[0].x * W, oy = corners[0].y * H;
    zctx.fillStyle = '#000';
    zctx.fillRect(ox, oy, sizePx, sizePx);
    zctx.fillStyle = `rgb(${240 * sealBrightness | 0},${240 * sealBrightness | 0},${235 * sealBrightness | 0})`;
    for (let r = 1; r <= 6; r++) {
      for (let c = 1; c <= 6; c++) {
        if (code[(r - 1) * 6 + (c - 1)] === '1') {
          zctx.fillRect(ox + c * mod, oy + r * mod, mod, mod);
        }
      }
    }
    zctx.globalAlpha = 1;
  }
}

function sendSeals() {
  if (!transport) return;
  const seals = sealLayout().map(({ id, corners }) => ({ id, corners }));
  transport.send({ type: 'seals', seals });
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
    b.onclick = () => {
      trial.startBlock(b.dataset.block);
      const c = trial.current();
      if (transport) transport.send({ type: 'trialState', block: c.block, shotIndex: c.shotIndex, shotTotal: c.shotTotal });
      $('room-line').textContent = `Trial block "${b.dataset.block}" — ${c.shotTotal} shots, every pull counts`;
    };
  }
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
    $('hud').hidden = false;
  };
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
    sctx.fillStyle = '#9aa08f';
    sctx.font = `${Math.max(14, 0.02 * H)}px Georgia`;
    sctx.textAlign = 'center';
    sctx.fillText(`${c.block} — shot ${c.shotIndex + 1} / ${c.shotTotal}`, W / 2, 0.06 * H);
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
    if (e.target.closest && e.target.closest('#controls, #pair-ui, #warning, .overlay')) return;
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
  const params = new URLSearchParams([['id', 10], ['id', 40], ['id', 70], ['id', 100]]);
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
