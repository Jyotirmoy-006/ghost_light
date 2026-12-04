// Ghost Light — gun (phone). Rear camera, marker detection in a worker, homography,
// One Euro filter, aim history, shot timing, trigger, zeroing, debug overlay, masked phone view.
// PRIVACY: the capture <video> is created in JS and NEVER attached to the DOM. The only
// camera-derived pixels ever shown are masked by shared/privacy-mask.js (same-frame quad).
// No image data is sent, saved or uploaded; only aim coordinates and events cross the network.

import { Transport } from './transport.js';
import { solveFrame, invertHomography } from '../shared/homography.js';
import { OneEuro2D, GUN_FILTER } from '../shared/filter.js';
import { AimHistory } from '../shared/aim-history.js';
import { acceptMarkers, DEFAULT_DICTIONARY, isDictionary } from '../shared/seals.js';
import { maskFrame, screenQuadInCamera } from '../shared/privacy-mask.js';
import { trackingHints, sealSidePx } from '../shared/tracking-hints.js';

const $ = (id) => document.getElementById(id);

// ---- remembered settings ----
const store = {
  get(k, d) { try { const v = localStorage.getItem(`ghostlight-${k}`); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`ghostlight-${k}`, String(v)); } catch {} },
};

const state = {
  room: null,
  transport: null,
  mode: 'lantern',       // 'lantern' | 'trial' | 'zero'
  seals: new Map(),      // id -> [4 corners screen-normalised]
  dictionary: DEFAULT_DICTIONARY, // set by the host's seals message
  worker: null,
  video: null,
  stream: null,
  procCanvas: null,
  procCtx: null,
  lastFrame: null,       // {data, w, h} of the frame currently in the worker (same-frame mask)
  highRes: store.get('highres', '0') === '1',  // default capture 1280x720
  deviceId: store.get('camera', ''),            // '' = default rear camera
  rotation: 'auto',
  zeroOffset: { x: 0, y: 0 },
  zeroed: false,
  zeroInvalidated: false, // camera/capture changed: re-zero required
  filter: new OneEuro2D(GUN_FILTER),   // retuned in Step 4 (time in seconds!)
  workerReadback: false,  // set when the worker reports OffscreenCanvas support
  frameScheduler: '—',
  loopStarted: false,
  frameGen: 0,           // bumps on every camera (re)start
  history: new AimHistory(),
  aim: null,
  aimLive: false,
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
  phoneView: store.get('phoneview', '0') === '1',  // Step 7: remembered, default off (R115)
  actualRes: '—',
  // Step 6: measurements behind the hints and the debug text
  accepted: [],          // [{id, hd, side}] of the last frame
  rawDetections: 0,
  hintText: '',
  shotSentAt: [],        // FIFO of send times of shots awaiting a result (ms)
  lastShotRtt: null,
  audio: null,
};
// processing width follows the capture: 720 (portrait of 1280x720) or 1080 (of 1920x1080)
function procW() { return state.highRes ? 1080 : 720; }
function captureSize() { return state.highRes ? { w: 1920, h: 1080 } : { w: 1280, h: 720 }; }

// ---- boot ----
const params = new URLSearchParams(location.search);
state.room = params.get('room');
const roomOk = !!state.room && /^[A-Z0-9]{6}$/.test(state.room);
if (!roomOk) {
  $('warning').innerHTML = '<div class="gun-msg"><h1>No room</h1><p>Scan the QR code on the laptop screen.</p></div>';
} else if (!window.isSecureContext) {
  $('secure-warning').hidden = false;
  $('begin').disabled = true;
}
updateToggleLabels();

$('begin').onclick = async () => {
  $('warning').classList.remove('visible');
  try { const AC = window.AudioContext || window.webkitAudioContext; if (AC) state.audio = new AC(); } catch {}
  state.started = true;
  connectTransport();
  try {
    await startCamera();
    await populateCameras();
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
    retryJoin: true,
    onJoined: () => { setConnMsg(''); },
    onJoinError: (reason, n) => {
      // R113: say why on the phone; the transport keeps retrying with backoff
      setConnMsg(reason === 'room-has-gun'
        ? `Another lantern is still bound to this room (an old tab or a locked phone). Close other Ghost Light tabs; retrying... (${n})`
        : reason === 'no-such-room'
          ? `Room ${state.room} not found: the laptop may have restarted. Retrying... (${n}). If this stays, scan the new QR code.`
          : `Could not join (${reason}). Retrying... (${n})`);
    },
    log: (...a) => console.info('[transport]', ...a),
  });
  state.transport.connect();
}

function onHostMessage(msg) {
  if (msg.type === 'seals') {
    state.seals.clear();
    for (const s of msg.seals) state.seals.set(s.id, s.corners);
    if (msg.dict && isDictionary(msg.dict) && msg.dict !== state.dictionary) {
      state.dictionary = msg.dict;
      if (state.worker) state.worker.postMessage({ config: { dictionary: state.dictionary } });
    }
  } else if (msg.type === 'mode') {
    state.mode = msg.mode;
    $('zero-line').textContent = msg.mode === 'zero' ? 'ZEROING: aim at the centre ring, tap' : zeroHint();
  } else if (msg.type === 'result') {
    // round trip of the oldest shot still waiting for its result (shots are reliable + ordered)
    const now = performance.now();
    while (state.shotSentAt.length && now - state.shotSentAt[0] > 3000) state.shotSentAt.shift();
    const sentAt = state.shotSentAt.shift();
    state.lastShotRtt = sentAt != null ? now - sentAt : null;
    flashResult(msg.hit);
    tone(msg.hit);
    updateDebug();
  } else if (msg.type === 'trialState') {
    $('mode-line').textContent = `${msg.block}: shot ${msg.shotIndex}/${msg.shotTotal}`;
  }
}

// Short tone for the host's verdict (Web Audio, synthesised): a soft high ping for a hit,
// a low dull tick for a miss.
function tone(hit) {
  const ac = state.audio;
  if (!ac) return;
  try {
    if (ac.state === 'suspended') ac.resume();
    const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = hit ? 'sine' : 'square';
    o.frequency.setValueAtTime(hit ? 880 : 150, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(hit ? 0.12 : 0.05, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (hit ? 0.18 : 0.08));
    o.connect(g).connect(ac.destination);
    o.start(t); o.stop(t + 0.2);
  } catch {}
}

// Connection message (R113): shown in the hint line, ahead of any tracking hint.
function setConnMsg(text) {
  state.connMsg = text;
  state.hintText = '';            // force the hint line to refresh
  const el = $('track-hint');
  if (text) { el.textContent = text; el.hidden = false; state.hintText = text; }
  else { el.textContent = ''; el.hidden = true; }
  updateDebug();
}

function zeroHint() { return state.zeroInvalidated ? 'Camera changed: re-zero (laptop: Zero aim)' : ''; }

// The verdict holds the status line for VERDICT_MS; per-frame tracking updates (which would
// overwrite it ~30 times a second) wait until it has been seen (Step 6 fix, R108).
const VERDICT_MS = 700;
function flashResult(hit) {
  const el = $('aim-lost');
  state.verdictUntil = performance.now() + VERDICT_MS;
  el.textContent = hit ? 'HIT' : 'MISS';
  el.classList.remove('live');
  el.classList.toggle('hit', hit);       // lantern amber on dark
  el.classList.toggle('danger', !hit);   // bone on a blood plate (contrast >= 4.5:1)
  setTimeout(() => { state.verdictUntil = 0; updateTrackingGlow(); }, VERDICT_MS);
}

// ---- camera ----
async function startCamera() {
  stopCamera();
  const { w, h } = captureSize();
  const video = { width: { ideal: w }, height: { ideal: h } };
  if (state.deviceId) video.deviceId = { exact: state.deviceId };
  else video.facingMode = 'environment';
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
  } catch (e) {
    if (e && e.name === 'OverconstrainedError' && state.deviceId) {
      // remembered camera no longer available: fall back to the default rear camera
      state.deviceId = ''; store.set('camera', '');
      return startCamera();
    }
    if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError'))
      throw new Error('CAMERA DENIED — allow camera access and reload');
    if (e && e.name === 'NotFoundError') throw new Error('NO REAR CAMERA on this device');
    throw new Error(`camera error: ${e && e.name ? e.name : e}`);
  }
  // Hidden capture element: created here, NEVER inserted into the document.
  const capture = document.createElement('video');
  capture.muted = true;
  capture.playsInline = true;
  capture.srcObject = stream;
  await capture.play();
  state.stream = stream;
  state.video = capture;
  const settings = stream.getVideoTracks()[0]?.getSettings?.() || {};
  state.actualRes = `${settings.width || capture.videoWidth}x${settings.height || capture.videoHeight}`;
  if (!state.worker) {
    state.worker = new Worker('/tracker-worker.js');
    state.worker.onmessage = onWorkerResult;
  }
  state.worker.postMessage({ config: { dictionary: state.dictionary } });
  state.procCanvas = document.createElement('canvas'); // hidden, never attached
  state.procCtx = state.procCanvas.getContext('2d', { willReadFrequently: true });
  state.busy = false;
}

function stopCamera() {
  if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
  state.stream = null;
  state.video = null;
}

async function populateCameras() {
  const sel = $('camera-select');
  if (!sel || !navigator.mediaDevices?.enumerateDevices) return;
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  sel.innerHTML = '';
  const def = document.createElement('option');
  def.value = ''; def.textContent = 'Rear camera (default)';
  sel.appendChild(def);
  devices.forEach((d, i) => {
    const o = document.createElement('option');
    o.value = d.deviceId;
    o.textContent = d.label || `Camera ${i + 1}`;
    sel.appendChild(o);
  });
  sel.value = devices.some((d) => d.deviceId === state.deviceId) ? state.deviceId : '';
}

// Camera or capture changed: zeroing is no longer valid.
function invalidateZero() {
  state.zeroOffset = { x: 0, y: 0 };
  state.zeroed = false;
  state.zeroInvalidated = true;
  state.filter.reset();
  $('zero-line').textContent = zeroHint();
}

async function restartCamera() {
  invalidateZero();
  try { await startCamera(); if (state.loopStarted) startLoop(); } catch (e) { $('aim-lost').textContent = e.message; }
  updateToggleLabels();
}

// ---- per-frame pipeline ----
function effectiveRotation() {
  if (state.rotation !== 'auto') return Number(state.rotation);
  const v = state.video;
  if (!v) return 0;
  return v.videoWidth > v.videoHeight ? 90 : 0; // portrait phone: rotate landscape streams
}

function drawFrame() {
  const v = state.video, c = state.procCanvas, procCtx = state.procCtx;
  const rot = effectiveRotation();
  const vw = v.videoWidth, vh = v.videoHeight;
  if (!vw || !vh) return null;
  // upright portrait processing canvas, uniform scale, no crop
  const long = Math.max(vw, vh), short = Math.min(vw, vh);
  const pw = procW(), ph = Math.round(procW() * long / short);
  if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
  procCtx.save();
  if (rot === 90) { procCtx.translate(pw, 0); procCtx.rotate(Math.PI / 2); procCtx.drawImage(v, 0, 0, ph, pw); }
  else if (rot === 270) { procCtx.translate(0, ph); procCtx.rotate(-Math.PI / 2); procCtx.drawImage(v, 0, 0, ph, pw); }
  else { procCtx.drawImage(v, 0, 0, pw, ph); }
  procCtx.restore();
  return { pw, ph };
}

// Frame scheduling: one detection per NEW camera frame (requestVideoFrameCallback), rAF as
// a fallback. Frames are dropped, never queued: a frame arriving while the worker is busy
// is skipped.
// state.frameGen changes on every camera (re)start so callbacks armed on an old video die.
// Watchdog: our capture video is never attached to the page (privacy); if rVFC does not fire
// for it within 500 ms we fall back to rAF for the rest of the session.
let rvfcUsable = true;
function scheduleFrame() {
  const v = state.video, gen = state.frameGen;
  if (v && rvfcUsable && typeof v.requestVideoFrameCallback === 'function') {
    state.frameScheduler = 'rVFC';
    let fired = false;
    v.requestVideoFrameCallback(() => { fired = true; onCameraFrame(gen); });
    setTimeout(() => {
      if (!fired && gen === state.frameGen && state.frameScheduler === 'rVFC') { rvfcUsable = false; scheduleFrame(); }
    }, 500);
  } else {
    state.frameScheduler = 'rAF';
    requestAnimationFrame(() => onCameraFrame(gen));
  }
}

function onCameraFrame(gen) {
  if (gen !== state.frameGen) return; // armed on a previous camera: let it die
  const v = state.video;
  if (v && state.worker && !state.busy) processFrame(v);
  scheduleFrame();
}

function processFrame(v) {
  const vw = v.videoWidth, vh = v.videoHeight;
  if (!vw || !vh) return;
  const long = Math.max(vw, vh), short = Math.min(vw, vh);
  const pw = procW(), ph = Math.round(procW() * long / short), rot = effectiveRotation();
  // Fast path: hand the frame to the worker as an ImageBitmap; it rotates, scales and reads
  // the pixels on an OffscreenCanvas, so the main thread does no getImageData readback.
  // The phone view needs the same frame's pixels here, so it uses the classic path.
  if (state.workerReadback && !state.phoneView && typeof createImageBitmap === 'function') {
    state.busy = true;
    state.lastFrame = null;
    createImageBitmap(v).then((bitmap) => {
      state.worker.postMessage({ bitmap, rot, pw, ph }, [bitmap]);
    }).catch(() => { state.workerReadback = false; state.busy = false; });
    return;
  }
  const d = drawFrame();
  if (!d) return;
  state.busy = true;
  const img = state.procCtx.getImageData(0, 0, d.pw, d.ph);
  // keep a private copy ONLY when the phone view is on (needed for the same-frame mask)
  state.lastFrame = state.phoneView ? { data: new Uint8ClampedArray(img.data), w: d.pw, h: d.ph } : null;
  state.worker.postMessage({ width: d.pw, height: d.ph, buffer: img.data.buffer }, [img.data.buffer]);
}

function startLoop() {
  state.loopStarted = true;
  state.frameGen++;   // one live loop, bound to the current camera
  scheduleFrame();
}

// Tracking FPS = detections completed per second (not screen frames).
function updateFps() {
  state.frames++;
  const now = performance.now();
  if (now - state.fpsT >= 1000) {
    state.trackingFps = state.frames * 1000 / (now - state.fpsT);
    state.frames = 0; state.fpsT = now;
  }
}

function onWorkerResult(ev) {
  const { markers, ms, error, width, height, config, caps } = ev.data || {};
  if (caps) { state.workerReadback = !!caps.offscreen; return; }
  if (config) return; // config acknowledgement: no frame was in flight for it
  state.busy = false;
  if (error || !markers) { state.lastFrame = null; renderPhoneView(null, width, height); updateDebug(); return; }
  state.detectionMs = ms;
  updateFps();

  // production acceptance policy: known ids, hamming per dictionary, dedupe, >= 2 markers
  const { accepted, pairs } = acceptMarkers(markers, state.seals, state.dictionary);
  state.markersSeen = accepted.length;
  state.rawDetections = markers.length;
  state.accepted = accepted.map((a) => ({ id: a.id, hd: a.hd, side: sealSidePx(a.corners) }));
  updateTrackHint(accepted, markers.length - accepted.length);
  const t = performance.now();
  const centre = { x: width / 2, y: height / 2 };
  const sol = pairs.length >= 8 ? solveFrame(pairs, centre) : null; // RMS < 0.02 inside
  if (sol) {
    const x = sol.aim.x + state.zeroOffset.x, y = sol.aim.y + state.zeroOffset.y;
    const smoothed = state.filter.filter(t / 1000, x, y); // One Euro takes SECONDS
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
  renderPhoneView(sol, width, height);
  updateTrackingGlow();
  updateDebug();
}

// Masked phone view: ONLY pixels inside this frame's screen quad (2% inset); else black.
function renderPhoneView(sol, w, h) {
  const cv = $('phone-view');
  if (!state.phoneView) { state.lastFrame = null; return; }
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const frame = state.lastFrame;
  state.lastFrame = null; // never reuse a frame (or its quad) for a later paint
  // same frame only: the quad comes from this frame's H; mismatched sizes fail closed
  const sameFrame = frame && frame.w === w && frame.h === h;
  const quad = sol && sameFrame ? screenQuadInCamera(invertHomography(sol.H)) : null;
  const src = sameFrame ? frame.data : null;
  const { data } = maskFrame(src, w, h, quad);
  cv.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
  $('phone-view-lost').hidden = !!quad;
}

function sendAim(t) {
  const now = performance.now();
  if (now - state.lastAimSentAt < 15) return; // up to ~60 Hz (the laptop interpolates)
  state.lastAimSentAt = now;
  state.transport && state.transport.send({
    type: 'aim', t, x: state.aim.x, y: state.aim.y, seq: ++state.seq,
    fps: state.trackingFps, ms: state.detectionMs, markers: state.markersSeen, lost: state.aimLostCount,
  }, { unreliable: true });
}

function sendAimLost(t) {
  const now = performance.now();
  if (now - state.lastAimSentAt < 200) return;
  state.lastAimSentAt = now;
  state.transport && state.transport.send({
    type: 'aim', t, x: -1, y: -1, seq: ++state.seq,
    fps: state.trackingFps, ms: state.detectionMs, markers: state.markersSeen, lost: state.aimLostCount,
  });
}

// Live plain-language hint from this frame's real measurements (R103). Text only; the
// element never takes pointer events (it cannot block the trigger).
function updateTrackHint(accepted, rejected) {
  const { hints } = trackingHints({ accepted, rejected, detectionMs: state.detectionMs, highRes: state.highRes, aimLive: state.aimLive });
  const text = state.connMsg || (hints.length ? hints[0].text : '');
  if (text !== state.hintText) {
    state.hintText = text;
    const el = $('track-hint');
    el.textContent = text;
    el.hidden = !text;
  }
}

function updateTrackingGlow() {
  const glow = $('tracking-glow');
  glow.classList.toggle('ok', state.aimLive);
  glow.classList.toggle('lost', !state.aimLive);
  if (state.verdictUntil && performance.now() < state.verdictUntil) return; // HIT/MISS still showing
  const lostEl = $('aim-lost');
  lostEl.textContent = state.aimLive ? 'TRACKING' : 'AIM LOST';   // one status pill (R114)
  lostEl.classList.remove('hit');
  lostEl.classList.toggle('live', state.aimLive);
  lostEl.classList.toggle('danger', !state.aimLive);
}

// ---- trigger ----
// Step 6 (R108): fire on pointerdown (touch, pen or mouse): no click delay, no double fire.
$('trigger').addEventListener('pointerdown', (e) => { e.preventDefault(); pulseTrigger(); fire(); }, { passive: false });
$('trigger').addEventListener('contextmenu', (e) => e.preventDefault());

let pulseT = null;
function pulseTrigger() {
  const t = $('trigger');
  t.classList.remove('pulse');
  void t.offsetWidth;            // restart the CSS animation
  t.classList.add('pulse');
  clearTimeout(pulseT);
  pulseT = setTimeout(() => t.classList.remove('pulse'), 160);
}

function fire() {
  if (!state.started) return;
  const touchTime = performance.now();
  const sample = state.history.lookupShot(touchTime, performance.now());
  if (state.mode === 'zero') {
    if (sample) {
      // remove the current offset to find the raw aim, then zero it to the centre
      const rawX = sample.x - state.zeroOffset.x, rawY = sample.y - state.zeroOffset.y;
      state.zeroOffset = { x: 0.5 - rawX, y: 0.5 - rawY };
      state.zeroed = true;
      state.zeroInvalidated = false;
      state.filter.reset();
      state.transport && state.transport.send({ type: 'zero', x: state.zeroOffset.x, y: state.zeroOffset.y });
      $('zero-line').textContent = 'Zeroed';
    } else {
      $('zero-line').textContent = 'Zeroing failed — no fresh aim';
    }
    return;
  }
  if (state.vibrate) { try { navigator.vibrate(15); } catch {} }
  if (!sample) {
    // AIM LOST: the pull still counts (a miss)
    if (state.transport && state.transport.send({ type: 'shot', t: touchTime, x: -1, y: -1, lost: true })) state.shotSentAt.push(performance.now());
    return;
  }
  if (state.transport && state.transport.send({ type: 'shot', t: touchTime, x: sample.x, y: sample.y, lost: false })) state.shotSentAt.push(performance.now());
}

// ---- toggles / settings ----
function updateToggleLabels() {
  const { w, h } = captureSize();
  $('btn-hires').textContent = `HD ${state.highRes ? 'ON' : 'OFF'} (${w}x${h})`;
  $('btn-hires').setAttribute('aria-pressed', String(state.highRes));
  $('btn-phoneview').textContent = `Phone view ${state.phoneView ? 'ON' : 'OFF'}`;
  $('btn-phoneview').setAttribute('aria-pressed', String(state.phoneView));
  $('phone-view-wrap').hidden = !state.phoneView;
  $('btn-debug').setAttribute('aria-pressed', String(!$('debug').hidden));
}

// ---- settings sheet (Step 7, R117): Done, a tap outside the card, or Escape closes it ----
function setSheet(open) {
  $('settings').hidden = !open;
  $('btn-settings').setAttribute('aria-expanded', String(open));
  if (open) $('btn-hires').focus(); else $('btn-settings').focus();
}
$('btn-settings').onclick = () => setSheet($('settings').hidden);
$('btn-settings-done').onclick = () => setSheet(false);
$('settings').addEventListener('pointerdown', (e) => { if (e.target === $('settings')) { e.preventDefault(); setSheet(false); } });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('settings').hidden) setSheet(false); });

$('btn-hires').onclick = async () => {
  state.highRes = !state.highRes;
  store.set('highres', state.highRes ? '1' : '0');
  updateToggleLabels();
  if (state.started) await restartCamera();
};

$('camera-select').onchange = async (e) => {
  state.deviceId = e.target.value;
  store.set('camera', state.deviceId);
  if (state.started) await restartCamera();
};

$('btn-phoneview').onclick = () => {
  state.phoneView = !state.phoneView;
  store.set('phoneview', state.phoneView ? '1' : '0');
  if (!state.phoneView) {
    state.lastFrame = null;
    const cv = $('phone-view');
    cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
  }
  updateToggleLabels();
};

$('btn-debug').onclick = () => {
  const d = $('debug');
  d.hidden = !d.hidden;
  updateToggleLabels();
  updateDebug();
};

$('btn-rot').onclick = () => {
  const order = ['auto', '0', '90', '270'];
  const cur = state.rotation === 'auto' ? 'auto' : String(state.rotation);
  const next = order[(order.indexOf(cur) + 1) % order.length];
  state.rotation = next === 'auto' ? 'auto' : Number(next);
  $('btn-rot').textContent = `Rot: ${next}`;
  if (state.started) invalidateZero(); // geometry changed
};

// Plain-text debug lines (also what "Copy debug text" copies).
function debugLines() {
  const tr = state.transport;
  const seals = state.accepted.length
    ? state.accepted.map((a) => `#${a.id} ${Number.isFinite(a.side) ? Math.round(a.side) : '?'}px h${a.hd}`).join(', ')
    : 'none';
  const sides = state.accepted.map((a) => a.side).filter(Number.isFinite);
  return [
    `markers seen: ${state.markersSeen} of ${state.rawDetections} detected`,
    `seals: ${seals}`,
    `smallest seal: ${sides.length ? Math.round(Math.min(...sides)) + ' px' : '—'}`,
    `hint: ${state.hintText || 'none'}`,
    `tracking fps: ${state.trackingFps.toFixed(1)}`,
    `detection ms: ${state.detectionMs.toFixed(1)}`,
    `transport: ${tr ? tr.mode : '—'}${state.connMsg ? ' (NOT JOINED: ' + state.connMsg + ')' : ''}`,
    `peer rtt (median of last ${tr ? tr.peerRtts.length : 0}): ${tr && tr.peerRtt != null ? tr.peerRtt.toFixed(1) + ' ms' : 'NOT MEASURED'}`,
    `server rtt: ${tr && tr.rtt != null ? tr.rtt.toFixed(1) : '?'} ms`,
    `last shot round trip: ${state.lastShotRtt != null ? state.lastShotRtt.toFixed(1) + ' ms' : 'none yet'}`,
    `AIM LOST count: ${state.aimLostCount}`,
    `camera: ${state.actualRes} (requested ${captureSize().w}x${captureSize().h})`,
    `processing: ${procW()} px wide, scheduler ${state.frameScheduler}, readback ${state.workerReadback && !state.phoneView ? 'worker' : 'main'}`,
    `dictionary: ${state.dictionary}`,
    `aim: ${state.aimLive ? `${state.aim.x.toFixed(3)},${state.aim.y.toFixed(3)}` : 'null'}`,
    `zero: ${state.zeroed ? `${state.zeroOffset.x.toFixed(3)},${state.zeroOffset.y.toFixed(3)}` : state.zeroInvalidated ? 'INVALID (re-zero)' : 'none'}`,
    `page: ${navigator.userAgent}`,
  ];
}

function updateDebug() {
  const d = $('debug');
  if (d.hidden) return;
  d.textContent = debugLines().join('\n');
}

// One tap: copy the debug text as plain text (Clipboard API, with a legacy fallback).
$('btn-copy').onclick = async () => {
  const text = `Ghost Light debug ${new Date().toISOString()}\n` + debugLines().join('\n');
  let ok = false;
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); ok = true; } } catch {}
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
    } catch {}
  }
  state.lastCopied = ok ? text : null;
  $('btn-copy').textContent = ok ? 'Copied' : 'Copy failed';
  setTimeout(() => { $('btn-copy').textContent = 'Copy debug text'; }, 1500);
};
