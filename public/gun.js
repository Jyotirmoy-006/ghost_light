// Ghost Light — gun (phone). Rear camera, marker detection in a worker, homography,
// One Euro filter, aim history, shot timing, trigger, zeroing, debug overlay.

import { Transport } from './transport.js';
import { solveAim } from '../shared/homography.js';
import { OneEuro2D } from '../shared/filter.js';
import { AimHistory, SHOT_LATENCY_MS } from '../shared/aim-history.js';

const $ = (id) => document.getElementById(id);

const state = {
  room: null,
  transport: null,
  mode: 'lantern',       // 'lantern' | 'trial' | 'zero'
  seals: new Map(),      // id -> [corners screen-normalised]
  worker: null,
  video: null,
  procCanvas: null,
  procCtx: null,
  procW: 720,            // processing width (px). 720 = spec default; 960/1080 = high-res mode
  captureW: 1280,        // camera capture width request (spec: about 1280x720)
  highRes: false,        // documented deviation: 1920x1080 capture for reliable 1 m tracking
  rotation: 'auto',      // 'auto' | 0 | 90 | 270
  zeroOffset: { x: 0, y: 0 },
  filter: new OneEuro2D({ minCutoff: 1.0, beta: 0.007 }),
  history: new AimHistory(),
  aim: null,             // latest smoothed screen aim
  aimLive: false,        // tracking currently valid
  aimLostCount: 0,
  seq: 0,
  trackingFps: 0,
  detectionMs: 0,
  lastAimSentAt: 0,
  frames: 0, fpsT: 0,
  started: false,
  markersSeen: 0,
  busy: false,           // drop frames rather than queue
  vibrate: 'vibrate' in navigator,
  camPreview: false,
};

// ---- boot ----
const params = new URLSearchParams(location.search);
state.room = params.get('room');
if (!state.room || !/^[A-Z0-9]{6}$/.test(state.room)) {
  document.body.innerHTML = '<div class="gun-msg"><h1>No room</h1><p>Scan the QR code on the laptop screen.</p></div>';
} else if (!window.isSecureContext) {
  $('secure-warning').hidden = false;
  $('begin').disabled = true;
}

$('begin').onclick = async () => {
  $('warning').classList.remove('visible');
  state.started = true;
  connectTransport();
  try {
    await startCamera();
    startLoop();
  } catch (e) {
    $('aim-lost').textContent = e.message || 'camera failed';
  }
};

function connectTransport() {
  state.transport = new Transport({
    room: state.room, role: 'gun',
    onMessage: onHostMessage,
    onModeChange: () => updateDebug(),
    log: (...a) => console.info('[transport]', ...a),
  });
  state.transport.connect();
}

function onHostMessage(msg) {
  if (msg.type === 'seals') {
    state.seals.clear();
    for (const s of msg.seals) state.seals.set(s.id, s.corners);
  } else if (msg.type === 'mode') {
    state.mode = msg.mode;
    if (msg.mode !== 'zero') $('zero-line').textContent = '';
    else $('zero-line').textContent = 'ZEROING: aim at the centre ring, tap';
  } else if (msg.type === 'result') {
    const glow = $('tracking-glow');
    glow.classList.remove('ok', 'lost');
    flashResult(msg.hit);
  } else if (msg.type === 'trialState') {
    $('mode-line').textContent = `${msg.block}: shot ${msg.shotIndex}/${msg.shotTotal}`;
  }
}

function flashResult(hit) {
  const el = $('aim-lost');
  el.textContent = hit ? 'HIT' : 'MISS';
  el.style.color = hit ? '#e8a94b' : '#7a0e14';
  setTimeout(() => { if (state.aimLive) el.textContent = ''; }, 700);
}

// ---- camera ----
async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: 'environment',
      width: { ideal: state.captureW },
      height: { ideal: state.captureW * 720 / 1280 },
    },
    audio: false,
  }).catch((e) => {
    if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError'))
      throw new Error('CAMERA DENIED — allow camera access and reload');
    if (e && e.name === 'NotFoundError') throw new Error('NO REAR CAMERA on this device');
    throw new Error(`camera error: ${e && e.name ? e.name : e}`);
  });
  const video = document.createElement('video');
  video.srcObject = stream;
  video.playsInline = true;
  await video.play();
  state.video = video;
  if (!state.worker) {
    state.worker = new Worker('/tracker-worker.js');
    state.worker.onmessage = onWorkerResult;
  }
  state.procCanvas = document.createElement('canvas');
}

// ---- per-frame pipeline ----
function effectiveRotation() {
  if (state.rotation !== 'auto') return Number(state.rotation);
  const v = state.video;
  if (!v) return 0;
  // portrait phone, upright image wanted: landscape streams are rotated 90°
  return v.videoWidth > v.videoHeight ? 90 : 0;
}

function drawFrame() {
  const v = state.video, c = state.procCanvas;
  const rot = effectiveRotation();
  const vw = v.videoWidth, vh = v.videoHeight;
  if (!vw || !vh) return null;
  // target: portrait processing canvas, uniform scale, no crop
  let pw, ph;
  if (rot === 90 || rot === 270) { pw = state.procW; ph = Math.round(state.procW * vw / vh); }
  else { ph = state.procW; pw = Math.round(state.procW * vh / vw); }
  // keep portrait
  if (pw > ph) { const t = pw; pw = ph; ph = t; }
  c.width = pw; c.height = ph;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.save();
  if (rot === 90) { ctx.translate(pw, 0); ctx.rotate(Math.PI / 2); ctx.drawImage(v, 0, 0, ph, pw); }
  else if (rot === 270) { ctx.translate(0, ph); ctx.rotate(-Math.PI / 2); ctx.drawImage(v, 0, 0, ph, pw); }
  else { ctx.drawImage(v, 0, 0, pw, ph); }
  ctx.restore();
  return { pw, ph };
}

function startLoop() {
  const loop = () => {
    if (state.video && state.worker && !state.busy) {
      const d = drawFrame();
      if (d) {
        state.busy = true;
        const img = state.procCanvas.getContext('2d', { willReadFrequently: true })
          .getImageData(0, 0, d.pw, d.ph);
        state.worker.postMessage({ width: d.pw, height: d.ph, buffer: img.data.buffer }, [img.data.buffer]);
      }
    }
    if (state.camPreview) drawPreview();
    updateFps();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

function drawPreview() {
  const pv = $('cam-preview');
  pv.hidden = false;
  const pctx = pv.getContext('2d');
  pctx.drawImage(state.procCanvas, 0, 0, pv.width, pv.height);
}

function updateFps() {
  state.frames++;
  const now = performance.now();
  if (now - state.fpsT >= 1000) {
    state.trackingFps = state.frames * 1000 / (now - state.fpsT);
    state.frames = 0; state.fpsT = now;
  }
}

// Accept a detected marker only if it is one of our seal ids and the code match is close
// enough to trust the geometry (MIP 36h12 min intra-dictionary distance is 13).
const MAX_SEAL_HAMMING = 10;

function onWorkerResult(ev) {
  state.busy = false;
  const { markers, ms, error } = ev.data;
  if (error) { updateDebug(); return; }
  state.detectionMs = ms;

  const pairs = [];
  const seen = new Set();
  for (const m of markers) {
    const corners = state.seals.get(m.id);
    if (!corners) continue;              // not one of our seals
    if ((m.hd ?? 0) > MAX_SEAL_HAMMING) continue;
    if (seen.has(m.id)) continue;        // dedupe: first (worker-ordered) marker per id
    seen.add(m.id);
    for (let i = 0; i < 4; i++) {
      pairs.push({ cam: { x: m.corners[i].x, y: m.corners[i].y }, screen: { x: corners[i].x, y: corners[i].y } });
    }
  }
  state.markersSeen = seen.size;
  const t = performance.now();
  const centre = { x: state.procCanvas.width / 2, y: state.procCanvas.height / 2 };
  const raw = pairs.length >= 8 ? solveAim(pairs, centre) : null;
  if (raw) {
    const x = raw.x + state.zeroOffset.x, y = raw.y + state.zeroOffset.y;
    const smoothed = state.filter.filter(t, x, y);
    if (smoothed) {
      state.aim = smoothed;
      state.aimLive = true;
      state.history.push(t, smoothed.x, smoothed.y);
      sendAim(t);
    }
  } else {
    if (state.aimLive) { state.aimLostCount++; state.aimLive = false; }
    state.filter.reset();
    sendAimLost(t);
  }
  updateTrackingGlow();
  updateDebug();
}

function sendAim(t) {
  const now = performance.now();
  if (now - state.lastAimSentAt < 33) return; // ~30 Hz
  state.lastAimSentAt = now;
  state.transport && state.transport.send({
    type: 'aim', t, x: state.aim.x, y: state.aim.y, seq: ++state.seq,
    fps: state.trackingFps, ms: state.detectionMs, markers: state.markersSeen, lost: state.aimLostCount,
  }, { unreliable: true });
}

function sendAimLost(t) {
  // tell the host tracking is gone (reliable, low rate)
  const now = performance.now();
  if (now - state.lastAimSentAt < 200) return;
  state.lastAimSentAt = now;
  // null aim: x = -1 marks lost without a live position
  state.transport && state.transport.send({
    type: 'aim', t, x: -1, y: -1, seq: ++state.seq,
    fps: state.trackingFps, ms: state.detectionMs, markers: state.markersSeen, lost: state.aimLostCount,
  });
}

function updateTrackingGlow() {
  const glow = $('tracking-glow');
  glow.classList.toggle('ok', state.aimLive);
  glow.classList.toggle('lost', !state.aimLive);
  $('aim-lost').textContent = state.aimLive ? '' : 'AIM LOST';
  $('aim-lost').style.color = '#7a0e14';
}

// ---- trigger ----
$('trigger').addEventListener('touchstart', (e) => {
  e.preventDefault();
  fire();
}, { passive: false });
$('trigger').addEventListener('mousedown', (e) => { e.preventDefault(); fire(); });

function fire() {
  if (!state.started) return;
  const touchTime = performance.now();
  const now = performance.now();
  if (state.mode === 'zero') {
    const sample = state.history.lookupShot(touchTime, now);
    if (sample) {
      state.zeroOffset = { x: 0.5 - sample.x, y: 0.5 - sample.y };
      state.filter.reset();
      state.transport && state.transport.send({ type: 'zero', x: state.zeroOffset.x, y: state.zeroOffset.y });
      $('zero-line').textContent = 'Zeroed';
    } else {
      $('zero-line').textContent = 'Zeroing failed — no fresh aim';
    }
    return;
  }
  const sample = state.history.lookupShot(touchTime, now);
  if (state.vibrate) { try { navigator.vibrate(15); } catch {} }
  if (!sample) {
    // AIM LOST: the pull still counts (a miss)
    state.transport && state.transport.send({ type: 'shot', t: touchTime, x: -1, y: -1, lost: true });
    return;
  }
  state.transport && state.transport.send({ type: 'shot', t: touchTime, x: sample.x, y: sample.y, lost: false });
}

// ---- debug / settings ----
$('btn-debug').onclick = () => {
  const d = $('debug');
  d.hidden = !d.hidden;
  state.camPreview = !d.hidden;
  if (!d.hidden) drawPreview();
};
$('btn-rot').onclick = () => {
  const order = ['auto', '0', '90', '270'];
  const next = order[(order.indexOf(state.rotation === 'auto' ? 'auto' : String(state.rotation)) + 1) % order.length];
  state.rotation = next === 'auto' ? 'auto' : Number(next);
  $('btn-rot').textContent = `Rot: ${next}`;
};
$('btn-res').onclick = () => {
  const order = [360, 480, 640, 720, 960, 1080];
  state.procW = order[(order.indexOf(state.procW) + 1) % order.length];
  $('btn-res').textContent = `Res: ${state.procW}`;
};
$('btn-hires') && ($('btn-hires').onclick = async () => {
  // documented deviation from the "about 1280x720" capture: needed for reliable 1 m tracking
  state.highRes = !state.highRes;
  state.captureW = state.highRes ? 1920 : 1280;
  state.procW = state.highRes ? 1080 : 720;
  $('btn-hires').textContent = `Cam: ${state.captureW}`;
  // restart the camera with the new request
  if (state.video) {
    const stream = state.video.srcObject;
    stream && stream.getTracks().forEach((t) => t.stop());
    state.video = null;
    try { await startCamera(); } catch (e) { $('aim-lost').textContent = e.message; }
  }
});
$('opt-mute') && ($('opt-mute').onchange = (e) => { /* gun makes no audio; harmless */ });

function updateDebug() {
  const d = $('debug');
  if (d.hidden) return;
  const tr = state.transport;
  d.innerHTML = [
    `markers seen: ${state.markersSeen}`,
    `tracking fps: ${state.trackingFps.toFixed(1)}`,
    `detection ms: ${state.detectionMs.toFixed(1)}`,
    `rtt: ${tr && tr.rtt != null ? tr.rtt.toFixed(1) : '?'} ms`,
    `transport: ${tr ? tr.mode : '—'}`,
    `AIM LOST count: ${state.aimLostCount}`,
    `aim: ${state.aimLive ? `${state.aim.x.toFixed(3)},${state.aim.y.toFixed(3)}` : 'null'}`,
    `zero: ${state.zeroOffset.x.toFixed(3)},${state.zeroOffset.y.toFixed(3)}`,
  ].join('<br>');
}
