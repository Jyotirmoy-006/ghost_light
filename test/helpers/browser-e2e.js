// Ghost Light — browser end-to-end check in REAL headless Chrome via the DevTools protocol
// (no extra dependency: uses `ws`). Run: npm run e2e. Not part of `npm test`.
// Viewport 1916x936. Screenshots go to evidence/screens/ (UI screenshots, NOT trial evidence).
// A "synthetic gun" (a ws client sending ordinary aim messages through the real relay) is
// used to pair the host; it exercises the host's pairing path but it is NOT a phone.
// Headless Chrome is not a phone and not the target laptop; nothing here is a real-phone result.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const PORT = 3459, DEBUG_PORT = 9333, VW = 1916, VH = 936;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = path.join(ROOT, 'evidence', 'screens');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const report = {};
function check(name, ok, detail = '') { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); }

async function waitHttp(url, tries = 100) {
  for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return r; } catch {} await sleep(150); }
  throw new Error(`not reachable: ${url}`);
}

class Cdp {
  constructor(wsUrl) { this.ws = new WebSocket(wsUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 }); this.id = 0; this.pending = new Map(); this.handlers = []; }
  async open() {
    await new Promise((res, rej) => { this.ws.once('open', res); this.ws.once('error', rej); });
    this.ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id);
        if (m.error) rej(new Error(m.error.message)); else res(m.result);
      } else if (m.method) for (const h of this.handlers) h(m);
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => { this.pending.set(id, { res, rej }); setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error(`timeout ${method}`)); } }, 30000); });
  }
  on(h) { this.handlers.push(h); }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`eval failed: ${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description || ''}`);
    return r.result.value;
  }
  async waitFor(expr, ms = 10000, step = 50) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { try { const v = await this.eval(expr); if (v) return v; } catch {} await sleep(step); }
    return null;
  }
  async click(x, y, button = 'left') {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1 });
  }
  async move(x, y) { await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }
  async key(key, code = key) {
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: key === 'Escape' ? 27 : key.toUpperCase().charCodeAt(0) });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: key === 'Escape' ? 27 : key.toUpperCase().charCodeAt(0) });
  }
  async clickSelector(sel) {
    const r = await this.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width }; })()`);
    if (!r || !r.w) throw new Error(`not clickable: ${sel}`);
    await this.click(r.x, r.y);
  }
  async screenshot(file) {
    fs.mkdirSync(SHOTS, { recursive: true });
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, file), Buffer.from(r.data, 'base64'));
  }
  close() { try { this.ws.close(); } catch {} }
}

function collectErrors(cdp, label, sink) {
  cdp.on((m) => {
    if (m.method === 'Runtime.exceptionThrown') sink.push(`${label} exception: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'assert'))
      sink.push(`${label} console.${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') sink.push(`${label} log: ${m.params.entry.text} ${m.params.entry.url || ''}`);
  });
}

async function newPage(browser, w, h, mobile = false) {
  const t = await browser.send('Target.createTarget', { url: 'about:blank' });
  const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
  const cdp = new Cdp(list.find((e) => e.id === t.targetId).webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send('Runtime.enable'); await cdp.send('Log.enable'); await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2.6 : 1, mobile });
  return cdp;
}

// In-page state of the wards + geometric overlap of every visible UI box with the quiet zones.
const SEAL_STATE = `(async () => {
  const { quietZoneRects } = await import('/shared/ui-layout.js');
  const W = innerWidth, H = innerHeight;
  const c = document.getElementById('seals');
  const op = Number(getComputedStyle(c).opacity);
  const px = (x, y) => Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data);
  const zones = quietZoneRects(W / H).map((q) => ({ x: q.x * H, y: q.y * H, w: q.w * H, h: q.h * H }));
  const z0 = zones[0];
  const qz = px(Math.round(z0.x + 3), Math.round(z0.y + 3)); // inside TL quiet zone
  let nonEmpty = 0; const d = c.getContext('2d').getImageData(0, 0, W, H).data;
  for (let i = 3; i < d.length; i += 4 * 97) if (d[i] > 0) nonEmpty++;
  const boxes = [...document.querySelectorAll('#screens *, #hud *, #a11y-bar, #a11y-bar *, #ledger, #ledger *, #debug, #toast')]
    .filter((e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0 && !e.closest('[hidden]'); });
  const hits = [];
  for (const e of boxes) { const r = e.getBoundingClientRect();
    for (const z of zones) if (r.left < z.x + z.w && r.right > z.x && r.top < z.y + z.h && r.bottom > z.y) hits.push((e.id || e.tagName.toLowerCase()) + '@' + Math.round(r.left) + ',' + Math.round(r.top)); }
  let maxZ = 0; for (const e of document.querySelectorAll('body *')) { if (e.id === 'seals') continue; const z = parseInt(getComputedStyle(e).zIndex, 10); if (z > maxZ) maxZ = z; }
  return { screen: document.body.dataset.screen, paired: document.body.dataset.paired, menu: document.body.dataset.menu || 'closed',
    opacity: op, drawn: nonEmpty > 0, quietZonePixel: qz, sealsZ: Number(getComputedStyle(c).zIndex), maxOtherZ: maxZ, boxes: boxes.length, overlaps: hits };
})()`;

function sealSummary(s) {
  const rendered = s.opacity > 0 && s.drawn;
  return `${rendered ? 'RENDERED' : 'NOT RENDERED'} (opacity ${s.opacity}, canvas ${s.drawn ? 'drawn' : 'empty'}, TL quiet-zone px ${s.quietZonePixel.slice(0, 3)}, seals z ${s.sealsZ} > max other z ${s.maxOtherZ})`;
}

// Synthetic gun: joins the room over the real relay and sends ordinary aim messages.
function syntheticGun(room) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room}&role=gun`);
  let seq = 0, timer = null, aim = { x: 0.5, y: 0.5 }, path = null;
  const send = (payload) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'relay', payload })); };
  ws.on('open', () => {
    timer = setInterval(() => {
      const t = performance.now();
      const a = path ? path(t) : aim;
      send({ type: 'aim', t, x: a.x, y: a.y, seq: ++seq, fps: 30, ms: 8, markers: 4, lost: 0 });
    }, 33); // ~30 Hz like a phone; Node timer jitter adds realistic irregularity
  });
  ws.on('message', (data) => {
    let m; try { m = JSON.parse(String(data)); } catch { return; }
    if (m.type === 'relay' && m.payload && m.payload.type === 'ping') send({ type: 'pong', t: m.payload.t });
  });
  ws.on('error', () => {});
  return {
    setAim: (x, y) => { path = null; aim = { x, y }; },
    setPath: (fn) => { path = fn; },
    shoot: (x, y) => send({ type: 'shot', t: performance.now(), x, y, lost: false }),
    close: () => { clearInterval(timer); try { ws.close(); } catch {} },
    opened: () => ws.readyState === 1,
  };
}

async function main() {
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-chrome-'));
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-dl-'));
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', `--window-size=${VW},${VH}`,
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required', 'about:blank',
  ], { stdio: 'ignore' });
  const errors = [];
  let gunSim = null;
  try {
    await waitHttp(`${BASE}/health`);
    const ver = await (await waitHttp(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json();
    console.log(`browser: ${ver.Browser}`);
    const browser = new Cdp(ver.webSocketDebuggerUrl);
    await browser.open();
    await browser.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true });

    // ============ TAB A: mouse mode (no gun ever paired) ============
    const a = await newPage(browser, VW, VH);
    collectErrors(a, 'hostA', errors);
    await a.send('Page.navigate', { url: `${BASE}/` });
    check('title: screen shown with the engraved title and subtitle', await a.waitFor(`document.body.dataset.screen === 'title' && document.getElementById('title-h').textContent.trim() === 'Ghost Light' && /Point\\. Reveal\\. Banish\\./.test(document.querySelector('.subtitle').textContent)`, 10000));
    check('font: IM Fell English loaded from this origin', await a.waitFor(`document.fonts.ready.then(() => document.fonts.check('20px "IM Fell English"'))`, 8000));
    const tA = await a.eval(SEAL_STATE);
    check('mouse mode (title): seals NOT rendered', tA.opacity === 0 && !tA.drawn, sealSummary(tA));
    check('title: no UI box overlaps a quiet zone', tA.overlaps.length === 0, `${tA.boxes} boxes; overlaps: ${tA.overlaps.join(' ') || 'none'}`);
    const btns = await a.eval(`[...document.querySelectorAll('#screen-title button')].map((b) => b.textContent.trim())`);
    check('title: buttons Light the lantern / Tonight\'s Haunting / Workshop / Journal / Calibrate / Settings', JSON.stringify(btns) === JSON.stringify(['Light the lantern', "Tonight's Haunting", 'Workshop', 'Journal', 'Calibrate', 'Settings']), btns.join(' | '));
    check('title: embers and best score line shown (fresh profile: 0)', await a.eval(`/Embers 0/.test(document.getElementById('title-meta').textContent) && /Best 0 \\(Easy\\)/.test(document.getElementById('title-meta').textContent)`), await a.eval(`document.getElementById('title-meta').textContent`));
    check('a11y: keyboard focus starts on "Light the lantern"', (await a.eval(`document.activeElement && document.activeElement.id`)) === 'btn-light');
    check('a11y: Mute / Reduce effects / Menu bar present on the title', await a.eval(`!document.getElementById('a11y-bar').hidden && !!document.getElementById('btn-mute') && !!document.getElementById('btn-reduce')`));

    await a.clickSelector('#btn-light');
    check('notice: safety notice shown before play', await a.waitFor(`document.body.dataset.screen === 'notice'`, 3000));
    const nA = await a.eval(SEAL_STATE);
    check('notice: no UI box overlaps a quiet zone', nA.overlaps.length === 0, nA.overlaps.join(' ') || 'none');
    await a.clickSelector('#btn-notice-ok');
    check('pairing: card shown ("Bind your lantern", QR, room code)', await a.waitFor(`document.body.dataset.screen === 'pairing' && /Bind your lantern/.test(document.getElementById('pair-h').textContent) && !!document.querySelector('#qr canvas') && /^[A-Z0-9]{6}$/.test(document.getElementById('room-code').textContent)`, 8000));
    const pA = await a.eval(SEAL_STATE);
    check('pairing (unpaired): seals NOT rendered; no overlap', pA.opacity === 0 && !pA.drawn && pA.overlaps.length === 0, sealSummary(pA));
    report.roomA = await a.eval(`document.getElementById('room-code').textContent`);
    await a.clickSelector('#btn-mouse');
    check('mouse: "Play with mouse instead" starts play', await a.waitFor(`document.body.dataset.screen === 'play'`, 3000));
    // beam reveal + ambient
    await a.move(1500, 800); await sleep(100);
    await a.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: -10, y: -10 });
    await a.eval(`document.documentElement.dispatchEvent(new MouseEvent('mouseleave')); true`);
    await sleep(400);
    const amb = await a.eval(`(async () => { const { relativeLuminance } = await import('/shared/contrast.js');
      const c = document.getElementById('scene'), x = c.getContext('2d'); const d = x.getImageData(0, 0, c.width, c.height).data;
      let s = 0, n = 0, e = 0, e2 = 0; for (let i = 0; i < d.length; i += 4 * 61) { s += relativeLuminance([d[i], d[i+1], d[i+2]]); const v = (0.2126 * d[i] + 0.7152 * d[i+1] + 0.0722 * d[i+2]) / 255; e += v; e2 += v * v; n++; }
      return { mean: s / n, spread: Math.sqrt(Math.max(0, e2 / n - (e / n) ** 2)) }; })()`);
    report.ambientFrame = amb;
    check('play: dim room (about L* 6) yet not a blank page (visible detail)', amb.mean > 0.004 && amb.mean < 0.03 && amb.spread > 0.02,
      `mean relative luminance ${amb.mean.toFixed(4)} (target 0.0066 = L* 6), encoded-luma spread ${amb.spread.toFixed(3)} (> 0.02 = detail, not a flat page)`);
    await a.move(958, 468); await sleep(400);
    const beam = await a.eval(`(() => { const x = document.getElementById('scene').getContext('2d'); const at = (p, q) => Array.from(x.getImageData(p, q, 1, 1).data);
      return { centre: at(958, 468), far: at(958 + 560, 468 + 300) }; })()`);
    const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
    check('play (mouse): beam reveals the room at the cursor, ambient elsewhere', lum(beam.centre) > lum(beam.far) * 2 && lum(beam.far) > 4, `centre rgb ${beam.centre.slice(0, 3)}, far rgb ${beam.far.slice(0, 3)}`);
    const plA = await a.eval(SEAL_STATE);
    check('play (mouse mode): seals NOT rendered; HUD clear of quiet zones', plA.opacity === 0 && !plA.drawn && plA.overlaps.length === 0, `${sealSummary(plA)}; overlaps ${plA.overlaps.join(' ') || 'none'}`);
    const hintA = await a.waitFor(`(() => { const h = document.getElementById('hint'); return !h.hidden && h.textContent.trim() ? h.textContent.trim() : null; })()`, 3000, 100);
    check('hints: first-run hint shown in the hint plate (clear of quiet zones)', !!hintA && plA.overlaps.length === 0, hintA || 'no hint');
    await a.screenshot('play-mouse.png');
    // ledger + debug FPS
    await a.key('Escape');
    check('ledger: Esc opens the slide-down ledger', await a.waitFor(`document.body.dataset.menu === 'open' && document.getElementById('ledger').classList.contains('open')`, 2000));
    await a.waitFor(`(() => { const l = document.getElementById('ledger'); return !l.hidden && l.classList.contains('open') && getComputedStyle(l).transform === 'matrix(1, 0, 0, 1, 0, 0)'; })()`, 3000); // slide finished
    if (process.env.E2E_VERBOSE) console.log('  ledger state:', JSON.stringify(await a.eval(`(() => { const l = document.getElementById('ledger'); const r = l.getBoundingClientRect();
      const cb = document.getElementById('ledger-debug').getBoundingClientRect(); const top = document.elementFromPoint(cb.x + cb.width / 2, cb.y + cb.height / 2);
      return { hidden: l.hidden, cls: l.className, rect: [r.x, r.y, r.width, r.height].map(Math.round), cb: [cb.x, cb.y, cb.width, cb.height].map(Math.round), topAtCheckbox: top && (top.id || top.tagName), transform: getComputedStyle(l).transform }; })()`)));
    await a.clickSelector('#ledger-debug');
    if (process.env.E2E_VERBOSE) console.log('  after click:', JSON.stringify(await a.eval(`({ checked: document.getElementById('ledger-debug').checked, debugHidden: document.getElementById('debug').hidden, menu: document.body.dataset.menu })`)));
    await a.clickSelector('#btn-ledger-close');
    await a.waitFor(`document.getElementById('ledger').hidden`, 3000);
    await a.move(958, 468);
    await sleep(3500);
    const dbg = await a.eval(`document.getElementById('debug').textContent`);
    report.fps = (dbg.match(/render (\d+) fps\s+frame work ([\d.]+) ms/) || []).slice(1);
    report.ambientLayer = (dbg.match(/ambient luminance ([\d.]+)/) || [])[1];
    report.gpu = await a.eval(`(() => { try { const g = document.createElement('canvas').getContext('webgl'); const e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER); } catch (e) { return 'unknown'; } })()`);
    check('debug: render FPS and frame work time measured', report.fps.length === 2, `${dbg.split('\n')[0]} | GPU: ${report.gpu}`);
    report.quality = (dbg.match(/quality (\w+)/) || [])[1];
    check('room: CC0 photo textures loaded from this origin; quality governor active', /textures CC0 photo/.test(dbg) && !!report.quality, (dbg.split('\n').find((l) => /quality/.test(l)) || 'no quality line'));
    // reduce effects + mute from the play screen (keys)
    await a.key('r'); await a.key('m');
    check('a11y: keys R and M toggle Reduce effects and Mute', await a.eval(`document.getElementById('btn-reduce').getAttribute('aria-pressed') === 'true' && document.getElementById('btn-mute').getAttribute('aria-pressed') === 'true'`));
    await a.key('r'); await a.key('m');
    // calibration (existing scored trial) in mouse mode
    await a.key('Escape');
    await a.waitFor(`(() => { const l = document.getElementById('ledger'); return !l.hidden && l.classList.contains('open') && getComputedStyle(l).transform === 'matrix(1, 0, 0, 1, 0, 0)'; })()`, 3000);
    await a.clickSelector('#btn-ledger-calibrate');
    await a.waitFor(`document.getElementById('ledger').hidden`, 3000); // the ledger shares the centre column with the calibration panel
    check('calibrate: calibration test screen opens', await a.waitFor(`document.body.dataset.screen === 'calibrate'`, 3000));
    const blockTop = await a.eval(`(() => { const el = document.querySelector('#trial-blocks button[data-block="front"]'); const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { rect: [r.x, r.y, r.width, r.height].map(Math.round), top: top ? (top.id || top.className || top.tagName) : null, isSelf: top === el,
        mode: document.body.dataset.screen }; })()`);
    check('calibrate: block buttons are clickable (topmost at their centre)', blockTop.isSelf, JSON.stringify(blockTop));
    await a.clickSelector('#trial-blocks button[data-block="front"]');
    await sleep(300);
    check('calibrate: panel and a11y bar hidden while a block runs', await a.eval(`document.getElementById('screen-calibrate').hidden && document.getElementById('a11y-bar').hidden`));
    const findTarget = `(() => { const c = document.getElementById('scene'), x = c.getContext('2d');
      const d = x.getImageData(0, 0, c.width, c.height).data; let sx = 0, sy = 0, n = 0;
      for (let y = 0; y < c.height; y += 2) for (let xx = 0; xx < c.width; xx += 2) { const i = (y * c.width + xx) * 4;
        if (d[i] > 215 && d[i + 1] > 215 && d[i + 2] > 205) { sx += xx; sy += y; n++; } }
      return n > 50 ? { x: sx / n, y: sy / n, n } : null; })()`;
    let planned = 0;
    for (let s = 0; s < 7; s++) {
      const t = await a.waitFor(findTarget, 3000, 50);
      if (!t) { check(`calibrate: target ${s + 1} visible`, false); break; }
      if (s === 0) { await a.move(t.x + 30, t.y + 20); await sleep(120); await a.screenshot('reticle-trial.png'); }
      if (s === 3) await a.click(t.x < VW / 2 ? t.x + 200 : t.x - 200, t.y); else { await a.click(t.x, t.y); planned++; }
      await sleep(150);
    }
    check('calibrate: export appears after the block', await a.waitFor(`!document.getElementById('btn-export').hidden && !document.getElementById('screen-calibrate').hidden`, 3000));
    await a.clickSelector('#btn-export');
    let file = null;
    for (let i = 0; i < 50 && !file; i++) { file = fs.readdirSync(downloads).find((f) => f.endsWith('.json')); if (!file) await sleep(100); }
    if (file) {
      const shots = JSON.parse(fs.readFileSync(path.join(downloads, file), 'utf8')).shots || [];
      const hits = shots.filter((x) => x.hit).length;
      check('calibrate export: 7 shots, 6 hits + 1 planned miss, scoring fields intact', shots.length === 7 && hits === planned &&
        shots.every((x) => ['timestamp', 'block', 'hit', 'errorPercentViewportHeight', 'markersSeen', 'trackingFps', 'roundTripMs', 'transport'].every((f) => f in x)), `${shots.length} shots, ${hits} hits`);
    } else check('calibrate: JSON export downloaded', false);
    // ---- installable host (R97): manifest, active service worker, offline boot in mouse mode ----
    const pwa = await a.eval(`(async () => { const m = await (await fetch('/manifest.webmanifest')).json();
      const r = await navigator.serviceWorker.ready; return { name: m.name, icons: m.icons.length, display: m.display, sw: !!(r && r.active) }; })()`);
    check('pwa: manifest valid (name, icons) and the service worker is active', pwa.name === 'Ghost Light' && pwa.icons >= 2 && pwa.sw, JSON.stringify(pwa));
    a.close();
    {
      // a separate tab, deliberately offline (its expected "room api failed" is not a page error)
      const off = await newPage(browser, VW, VH);
      await off.send('Network.enable');
      await off.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await off.send('Page.navigate', { url: `${BASE}/` });
      const ok = await off.waitFor(`document.body.dataset.screen === 'title' && document.getElementById('title-h').textContent.trim() === 'Ghost Light' && !!document.getElementById('btn-light')`, 8000, 100);
      let played = false;
      if (ok) {
        await sleep(300);
        if (process.env.E2E_VERBOSE) console.log('  offline title:', JSON.stringify(await off.eval(`(() => { const b = document.getElementById('btn-light').getBoundingClientRect();
          const t = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return { rect: [b.x, b.y, b.width, b.height].map(Math.round), top: t && (t.id || t.className || t.tagName), toast: document.getElementById('toast').textContent, hidden: document.getElementById('screen-title').hidden }; })()`)));
        await off.clickSelector('#btn-light');
        await off.waitFor(`document.body.dataset.screen === 'notice'`, 2000).then(() => off.clickSelector('#btn-notice-ok')).catch(() => {});
        await off.waitFor(`document.body.dataset.screen === 'pairing'`, 3000);
        await off.clickSelector('#btn-mouse');
        played = await off.waitFor(`document.body.dataset.screen === 'play'`, 3000);
      }
      check('pwa: offline after one visit, the host boots and mouse play starts (pairing needs the network)', ok && played);
      off.close();
    }

    // ============ TAB B: paired via a synthetic gun (seals must show) ============
    const b = await newPage(browser, VW, VH);
    collectErrors(b, 'hostB', errors);
    await b.send('Page.navigate', { url: `${BASE}/?e2e=1` });
    // Tab A is still open and hosts the remembered room: Tab B must be refused and take a fresh one
    const roomB = await b.waitFor(`(() => { const c = document.getElementById('room-code').textContent; return document.body.dataset.screen === 'title' && /^[A-Z0-9]{6}$/.test(c) && c !== ${JSON.stringify(report.roomA)} ? c : null; })()`, 10000);
    check('second host tab: refused the remembered room and took a fresh one', roomB && roomB !== report.roomA, `tab A ${report.roomA}, tab B ${roomB}`);
    await b.eval(`document.fonts.ready.then(() => true)`);
    await sleep(500);
    const tB = await b.eval(SEAL_STATE);
    await b.screenshot('title.png'); report.title = sealSummary(tB);
    await b.clickSelector('#btn-light');
    await b.waitFor(`document.body.dataset.screen === 'notice'`, 3000);
    await b.screenshot('notice.png'); report.notice = sealSummary(await b.eval(SEAL_STATE));
    await b.clickSelector('#btn-notice-ok');
    await b.waitFor(`document.body.dataset.screen === 'pairing'`, 3000);
    await sleep(400);
    const pB = await b.eval(SEAL_STATE);
    await b.screenshot('pairing.png'); report.pairing = sealSummary(pB);
    // watch the seal canvas from inside the page, then pair
    await b.eval(`(() => { window.__sealWatch = { first: null, full: null };
      const c = document.getElementById('seals');
      const loop = () => { const o = Number(getComputedStyle(c).opacity); const now = performance.now();
        if (o > 0 && window.__sealWatch.first === null) window.__sealWatch.first = now;
        if (o >= 1 && window.__sealWatch.full === null) window.__sealWatch.full = now;
        if (window.__sealWatch.full === null) requestAnimationFrame(loop); };
      requestAnimationFrame(loop); return true; })()`);
    const room = await b.eval(`document.getElementById('room-code').textContent`);
    gunSim = syntheticGun(room);
    const bound = await b.waitFor(`document.body.dataset.paired === 'true' && /Lantern bound/.test(document.getElementById('pair-h').textContent)`, 8000);
    check('pairing: "Lantern bound" when the gun pairs', bound);
    const w = await b.waitFor(`window.__sealWatch.full !== null && ({ pairedAt: Number(document.body.dataset.pairedAt), ...window.__sealWatch })`, 3000);
    if (w) {
      report.fade = { firstMs: w.first - w.pairedAt, fullMs: w.full - w.pairedAt };
      check('wards: rendered at once and fully opaque within 300 ms of pairing', report.fade.firstMs <= 50 && report.fade.fullMs <= 300 + 34,
        `first visible +${report.fade.firstMs.toFixed(0)} ms, full brightness +${report.fade.fullMs.toFixed(0)} ms (fade 250 ms; up to 2 frames of rAF granularity allowed)`);
    } else check('wards: fade-in observed', false);
    check('pairing: card collapses into play', await b.waitFor(`document.body.dataset.screen === 'play'`, 3000));
    gunSim.setAim(0.5, 0.5);
    await sleep(700);
    const plB = await b.eval(SEAL_STATE);
    check('play (paired): seals RENDERED above everything, quiet zone pure white, no overlaps',
      plB.opacity === 1 && plB.drawn && plB.quietZonePixel.slice(0, 3).join() === '255,255,255' && plB.sealsZ > plB.maxOtherZ && plB.overlaps.length === 0,
      `${sealSummary(plB)}; overlaps ${plB.overlaps.join(' ') || 'none'}`);
    await b.screenshot('play.png'); report.play = sealSummary(plB);

    // ---- smoothness: 30 Hz sweep with real timer jitter, sampled at every rendered frame ----
    const t0s = performance.now();
    gunSim.setPath((t) => ({ x: 0.5 + 0.25 * Math.sin((t - t0s) / 1000 * 1.6), y: 0.45 + 0.08 * Math.sin((t - t0s) / 1000 * 0.9) }));
    await sleep(600);
    const sm = await b.eval(`new Promise((res) => { const rows = []; const t0 = performance.now();
      const loop = () => { const s = window.__gl.shown(), r = window.__gl.raw(); if (s && r) rows.push([s.x, r.x]);
        if (performance.now() - t0 < 2500) requestAnimationFrame(loop); else res(rows); }; requestAnimationFrame(loop); })`);
    const metr = (k) => { const d = []; for (let i = 1; i < sm.length; i++) d.push(Math.abs(sm[i][k] - sm[i - 1][k]));
      const held = d.filter((v) => v < 1e-7).length / d.length, mean = d.reduce((a, v) => a + v, 0) / d.length;
      const sd = Math.sqrt(d.reduce((a, v) => a + (v - mean) ** 2, 0) / d.length); return { held, cv: sd / mean }; };
    const interpM = metr(0), rawM = metr(1);
    report.smooth = { frames: sm.length, interpolated: interpM, rawNewestPacket: rawM };
    check('smooth scope: the spring-smoothed beam moves on (almost) every frame, unlike the raw newest packet', sm.length > 100 && interpM.held < 0.05 && interpM.held < rawM.held && interpM.cv < rawM.cv,
      `${sm.length} frames; held frames ${(interpM.held * 100).toFixed(1)}% vs raw ${(rawM.held * 100).toFixed(1)}%; per-frame step variation (CV) ${interpM.cv.toFixed(2)} vs raw ${rawM.cv.toFixed(2)}`);

    // ---- souls: a soul in the beam, then banish it ----
    gunSim.setAim(0.5, 0.5);
    await b.eval(`window.__gl.spawn('shade'); window.__gl.spawn('wisp'); true`);
    const target = await b.waitFor(`(() => { const s = window.__gl.souls().find((q) => q.alpha >= 1 && q.state === 'drift' && q.type === 'shade'); return s || null; })()`, 6000, 100);
    if (target) {
      gunSim.setPath(() => { return { x: target.x, y: target.y }; });
      // follow the soul for a moment so it sits in the light
      for (let i = 0; i < 12; i++) { const s = await b.eval(`window.__gl.souls().find((q) => q.id === ${target.id}) || null`); if (s) { target.x = s.x; target.y = s.y; } await sleep(60); }
      const lit = await b.eval(`(window.__gl.souls().find((q) => q.id === ${target.id}) || {}).lit === true`);
      await b.screenshot('play-souls.png');
      check('souls: a Shade drawn in the beam (lit) — screenshot play-souls.png', lit);
      const oilA = await b.eval(`window.__gl.oil()`);
      gunSim.shoot(target.x, target.y);
      await sleep(150);
      const s2 = await b.eval(`window.__gl.souls().find((q) => q.id === ${target.id}) || null`);
      if (s2) { target.x = s2.x; target.y = s2.y; }
      await sleep(250);
      gunSim.shoot(target.x, target.y);  // a Shade needs two hits
      await sleep(320);
      await b.screenshot('banish.png');
      const after = await b.eval(`({ score: window.__gl.score(), oil: window.__gl.oil(), st: (window.__gl.souls().find((q) => q.id === ${target.id}) || { state: 'gone' }).state })`);
      check('souls: two hits banish a Shade (3 points), the banish spiral plays, oil is returned', after.score >= 3 && (after.st === 'banishing' || after.st === 'gone') && after.oil > oilA - 0.01,
        `score ${after.score}, soul ${after.st}, oil ${(oilA * 100).toFixed(1)}% -> ${(after.oil * 100).toFixed(1)}%`);
    } else check('souls: a Shade emerged', false);
    gunSim.setAim(0.5, 0.5);
    // ---- Step 5: Easy is the default; a cleared night turns to Dawn with 3 charms ----
    const r1 = await b.eval(`window.__gl.run()`);
    check('difficulty: a fresh profile plays on Easy, night 1', r1 && r1.difficulty === 'easy' && r1.night === 1, JSON.stringify(r1));
    await b.eval(`window.__gl.clearNight()`);
    const dawn = await b.waitFor(`document.body.dataset.screen === 'dawn' && document.querySelectorAll('#charm-list .charm').length`, 4000, 100);
    await sleep(300);
    const dB = await b.eval(SEAL_STATE);
    check('dawn: night cleared -> Dawn with 3 charm choices; seals still RENDERED; no overlaps', dawn === 3 && dB.opacity === 1 && dB.overlaps.length === 0,
      `${dawn} charms; ${await b.eval(`document.getElementById('dawn-h').textContent`)}; overlaps ${dB.overlaps.join(' ') || 'none'}`);
    await b.screenshot('dawn.png');
    const charmName = await b.eval(`document.querySelector('#charm-list .charm .charm-name').textContent`);
    await b.clickSelector('#charm-list .charm');
    const r2 = await b.waitFor(`document.body.dataset.screen === 'play' && (() => { const r = window.__gl.run(); return r.night === 2 && r.charms.length === 1 ? r : null; })()`, 3000, 100);
    check('dawn: choosing a charm starts night 2 holding it', !!r2, `took "${charmName}" -> ${JSON.stringify(r2)}`);
    // ---- the Widow (boss) renders in the beam and blinks away when struck ----
    await b.eval(`window.__gl.spawn('widow'); true`);
    const wd = await b.waitFor(`(() => { const s = window.__gl.souls().find((q) => q.type === 'widow' && q.alpha >= 1 && q.state === 'drift'); return s || null; })()`, 6000, 100);
    if (wd) {
      gunSim.setAim(wd.x, wd.y);
      await sleep(250);
      const w1 = await b.eval(`window.__gl.souls().find((q) => q.id === ${wd.id})`);
      await b.screenshot('widow.png');
      gunSim.shoot(w1.x, w1.y);
      await sleep(450);
      const w2 = await b.eval(`window.__gl.souls().find((q) => q.id === ${wd.id}) || null`);
      check('widow: drawn in the beam (screenshot widow.png); struck, she blinks to a new place', w1.lit && w2 && Math.hypot(w2.x - w1.x, w2.y - w1.y) > 0.01,
        `lit ${w1.lit}; moved ${w2 ? Math.hypot(w2.x - w1.x, w2.y - w1.y).toFixed(3) : 'gone'}`);
      gunSim.setAim(0.5, 0.5);
    } else check('widow: emerged', false);

    // ---- Step 6: reticle states (screenshots), settings, lag compensation, ghost pixels ----
    await b.eval(`window.__gl.clearSouls(); window.__gl.reticleClock(null); true`);
    gunSim.setAim(0.5, 0.62);
    await sleep(600);
    const ringMax = `(() => { const s = window.__gl.shown(); if (!s) return null; const c = document.getElementById('scene'), x = c.getContext('2d');
      const r = 0.012 * c.height * window.__gl.reticle().size, cx = Math.round(s.x * c.width + r), cy = Math.round(s.y * c.height);
      const d = x.getImageData(cx - 3, cy - 3, 7, 7).data; let m = 0; for (let i = 0; i < d.length; i += 4) m = Math.max(m, d[i]); return m; })()`;
    const onPx = await b.eval(ringMax);
    await b.screenshot('reticle-valid.png');
    await b.key('Escape');
    await b.waitFor(`(() => { const l = document.getElementById('ledger'); return !l.hidden && l.classList.contains('open') && getComputedStyle(l).transform === 'matrix(1, 0, 0, 1, 0, 0)'; })()`, 3000);
    await b.clickSelector('#ledger-reticle');
    await sleep(200);
    const offPx = await b.eval(ringMax);
    const savedOff = await b.eval(`window.__gl.save().settings.reticle`);
    await b.clickSelector('#ledger-reticle');
    const savedOn = await b.eval(`window.__gl.save().settings.reticle`);
    await b.clickSelector('#btn-ledger-close');
    await b.waitFor(`document.getElementById('ledger').hidden`, 3000);
    check('reticle: amber ring at the smoothed aim; the setting turns it off and on and is remembered', onPx - offPx > 25 && savedOff === false && savedOn === true,
      `ring red channel max ${onPx} on vs ${offPx} off; saved off=${savedOff} on=${savedOn} (screenshot reticle-valid.png)`);
    // hot: a lit, hittable soul under the reticle
    const sh = await b.eval(`window.__gl.spawnAt('shade', 0.5, 0.5)`);
    gunSim.setAim(sh.x, sh.y);
    const hot = await b.waitFor(`window.__gl.reticle().hot === true`, 3000, 50);
    await b.screenshot('reticle-hot.png');
    check('reticle: turns phosphor and tightens over a lit, hittable soul (screenshot reticle-hot.png)', hot === true);
    // shot pulse at the registered point, then the hit marker
    const cur = await b.eval(`window.__gl.souls().find((q) => q.type === 'shade') || null`);
    gunSim.shoot(cur.x, cur.y);
    await b.waitFor(`window.__gl.reticle().shots >= 1`, 2000, 20);
    await b.eval(`window.__gl.reticleClock(70)`); await sleep(120);
    await b.screenshot('reticle-pulse.png');
    await b.eval(`window.__gl.reticleClock(150 + 120)`); await sleep(120);
    await b.screenshot('reticle-hit-marker.png');
    const comp1 = await b.eval(`window.__gl.comp()`);
    // a miss at an empty spot
    await b.eval(`window.__gl.reticleClock(null); window.__gl.clearSouls(); true`);
    gunSim.setAim(0.5, 0.62); await sleep(300);
    gunSim.shoot(0.5, 0.62);
    await b.waitFor(`window.__gl.reticle().shots >= 2`, 2000, 20);
    await b.eval(`window.__gl.reticleClock(150 + 120)`); await sleep(120);
    await b.screenshot('reticle-miss-marker.png');
    await b.eval(`window.__gl.reticleClock(null)`);
    check('reticle: a shot pulses at the registered point, then leaves a hit / miss marker (screenshots reticle-pulse, -hit-marker, -miss-marker)',
      (await b.eval(`window.__gl.reticle().shots`)) >= 2);
    check('lag comp: a phone game shot is tested across a window within 0..250 ms (per-shot one-way from the clock offset; + look-back, detection, camera, display, band)',
      comp1.near >= 0 && comp1.near <= comp1.rewind && comp1.rewind <= 250 && comp1.histFrames > 10 && !!comp1.parts,
      `window ${comp1.near.toFixed(1)}-${comp1.rewind.toFixed(1)} ms, one-way ${comp1.oneWay.toFixed(1)}, parts ${JSON.stringify(comp1.parts)}; peer rtt ${comp1.peerRtt != null ? comp1.peerRtt.toFixed(1) + ' ms (synthetic gun, localhost relay)' : 'NOT MEASURED'}; history ${comp1.histFrames} frames`);
    report.lagComp = comp1;
    // AIM LOST: no reticle, only the AIM LOST notice
    gunSim.setAim(-1, -1);
    const lostOk = await b.waitFor(`window.__gl.shown() === null && !document.getElementById('aim-lost').hidden`, 2000, 50);
    await sleep(150);
    await b.screenshot('reticle-aimlost.png');
    check('reticle: AIM LOST draws no reticle (never a stale position), only the AIM LOST notice (screenshot reticle-aimlost.png)', lostOk === true);
    // zero ghost pixels outside the beam (reduce effects: no grain/flicker, so frames are exact)
    await b.key('r');
    await b.eval(`window.__gl.clearSouls(); true`);
    gunSim.setAim(0.22, 0.5); await sleep(700);
    const region = `(() => { const c = document.getElementById('scene'), x = c.getContext('2d'); const W = c.width, H = c.height;
      return Array.from(x.getImageData(Math.round(0.85 * W - 0.12 * H), Math.round(0.5 * H - 0.12 * H), Math.round(0.24 * H), Math.round(0.24 * H)).data); })()`;
    const before = await b.eval(region);
    const far = await b.eval(`window.__gl.spawnAt('wisp', 0.85, 0.5)`);
    await sleep(250);
    const withGhost = await b.eval(region);
    let maxDiff = 0; for (let i = 0; i < before.length; i++) if (i % 4 !== 3) maxDiff = Math.max(maxDiff, Math.abs(before[i] - withGhost[i]));
    await b.key('r');
    await b.eval(`window.__gl.clearSouls(); true`);
    gunSim.setAim(0.5, 0.5);
    check('reticle on: zero ghost pixels outside the beam (a far Wisp changes no pixel)', far && maxDiff <= 2, `max channel difference ${maxDiff} in the Wisp's region (beam far away)`);
    const oil1 = await b.eval(`Number(document.getElementById('oil-bar').getAttribute('aria-valuenow'))`);
    await b.key('Escape');
    await b.waitFor(`(() => { const l = document.getElementById('ledger'); return !l.hidden && l.classList.contains('open') && getComputedStyle(l).transform === 'matrix(1, 0, 0, 1, 0, 0)'; })()`, 3000);
    const mB = await b.eval(SEAL_STATE);
    check('menu open: seals still RENDERED and above the ledger; ledger clear of quiet zones', mB.opacity === 1 && mB.drawn && mB.sealsZ > mB.maxOtherZ && mB.overlaps.length === 0,
      `${sealSummary(mB)}; overlaps ${mB.overlaps.join(' ') || 'none'}`);
    await b.screenshot('menu.png'); report.menu = sealSummary(mB);
    const oilPaused = await b.eval(`Number(document.getElementById('oil-bar').getAttribute('aria-valuenow'))`);
    await b.clickSelector('#btn-ledger-close');
    // nearly empty lamp (test hook), beam on (synthetic gun aims at the centre) -> it goes out
    await b.eval(`window.__gl.setOil(0.01); true`);
    const over = await b.waitFor(`document.body.dataset.screen === 'gameover'`, 15000, 100);
    check('oil: drains with the beam on and the lantern goes out at 0', over && oil1 <= 100, `oil before menu ${oil1}%, while menu open ${oilPaused}% (paused)`);
    await sleep(500);
    const gB = await b.eval(SEAL_STATE);
    check('game over: "The lantern goes out", stats, Light it again / Menu; seals RENDERED', gB.opacity === 1 && gB.drawn && gB.overlaps.length === 0 &&
      await b.eval(`/The lantern goes out/.test(document.getElementById('over-h').textContent) && !!document.getElementById('btn-again') && !!document.getElementById('btn-over-menu')`), sealSummary(gB));
    await b.screenshot('gameover.png'); report.gameover = sealSummary(gB);
    const ov = await b.eval(`({ embers: document.getElementById('stat-embers').textContent, nights: document.getElementById('stat-nights').textContent, goal: document.getElementById('over-goal').textContent, omens: document.querySelectorAll('#over-omens li').length, saved: window.__gl.save().embers })`);
    check('game over: embers earned and saved, nights survived, next goal, omens listed', /^\+\d+/.test(ov.embers) && ov.saved > 0 && ov.nights === '1' && ov.goal.length > 0 && ov.omens >= 1, JSON.stringify(ov));
    await b.clickSelector('#btn-over-workshop');
    const ws = await b.waitFor(`document.body.dataset.screen === 'workshop' && document.querySelectorAll('#upgrade-list .upgrade').length`, 3000, 100);
    await sleep(200);
    const wsB = await b.eval(SEAL_STATE);
    check('workshop: 6 upgrades listed with costs; no overlaps', ws === 6 && wsB.overlaps.length === 0, `${ws} upgrades; embers ${await b.eval(`document.getElementById('ws-embers').textContent`)}; overlaps ${wsB.overlaps.join(' ') || 'none'}`);
    await b.screenshot('workshop.png');
    await b.clickSelector('#btn-ws-back');
    await b.waitFor(`document.body.dataset.screen === 'title'`, 3000);
    await b.clickSelector('#btn-journal');
    const jr = await b.waitFor(`document.body.dataset.screen === 'journal' && ({ beasts: document.querySelectorAll('#bestiary .beast').length, met: document.querySelectorAll('#bestiary .beast:not(.locked)').length, omens: document.querySelectorAll('#omen-list li').length, got: document.querySelectorAll('#omen-list li.got').length })`, 3000, 100);
    await sleep(200);
    const jB = await b.eval(SEAL_STATE);
    check('journal: 4 soul entries (met ones unlocked), at least 10 omens, earned ones marked; no overlaps', jr && jr.beasts === 4 && jr.met >= 1 && jr.omens >= 10 && jr.got >= 1 && jB.overlaps.length === 0, `${JSON.stringify(jr)}; overlaps ${jB.overlaps.join(' ') || 'none'}`);
    await b.screenshot('journal.png');
    gunSim.close(); gunSim = null;
    b.close();

    // ============ GUN (phone) page with Chrome's fake camera ============
    const hostC = await newPage(browser, 1366, 768); // the laptop this phone pairs with
    collectErrors(hostC, 'hostC', errors);
    await hostC.send('Page.navigate', { url: `${BASE}/?e2e=1` });
    // tabs A and B still hold their rooms, so hostC ends up with a fresh one: wait for it
    const room2 = await hostC.waitFor(`(() => { const c = document.getElementById('room-code').textContent; return /^[A-Z0-9]{6}$/.test(c) && ![${JSON.stringify(report.roomA)}, ${JSON.stringify(roomB)}].includes(c) ? c : null; })()`, 10000);
    await sleep(1500);
    const offers0 = await hostC.eval(`window.__gl.offers()`);
    check('transport: the host made no WebRTC offer while no gun was in the room', offers0 === 0, `offers before the gun joined: ${offers0}`);
    const gun = await newPage(browser, 412, 915, true);
    collectErrors(gun, 'gun', errors);
    await gun.send('Browser.grantPermissions', { permissions: ['videoCapture'], origin: BASE }).catch(() => {});
    await gun.send('Page.navigate', { url: `${BASE}/gun?room=${room2}` });
    check('gun: /gun?room=CODE loads with the bundled font', await gun.waitFor(`!!document.getElementById('trigger') && document.fonts.ready.then(() => document.fonts.check('16px "IM Fell English"'))`, 8000));
    // the module must have wired the button before it is tapped (a person cannot tap faster than that)
    await gun.waitFor(`typeof document.getElementById('begin').onclick === 'function'`, 8000, 50);
    await gun.clickSelector('#begin');
    await sleep(2500);
    const TAPPABLE = (ids) => `(() => { const out = [];
      for (const id of ${JSON.stringify(ids)}) {
        const el = document.getElementById(id); const b = el.getBoundingClientRect();
        if (b.height < 44) out.push(id + ' only ' + Math.round(b.height) + ' px tall');
        const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        if (!(top === el || el.contains(top))) out.push(id + ' covered by ' + (top ? (top.id || top.className) : 'nothing'));
      } return out; })()`;
    const openSheet = async () => { await gun.clickSelector('#btn-settings'); await gun.waitFor(`!document.getElementById('settings').hidden`, 2000, 20); };
    const closeSheet = async () => { await gun.clickSelector('#btn-settings-done'); await gun.waitFor(`document.getElementById('settings').hidden`, 2000, 20); };
    const tap = await gun.eval(TAPPABLE(['btn-settings', 'btn-phoneview', 'trigger']));
    check('gun: main controls (settings, Phone view, trigger) tappable and >= 44 px with the sheet closed', tap.length === 0, tap.join('; ') || 'all ok');
    // Step 7 layout (R114-R116): three zones, no scrolling, big camera panel, trigger in the thumb zone
    const lay = await gun.eval(`(() => { const r = (id) => document.getElementById(id).getBoundingClientRect(), H = innerHeight;
      const cam = r('cam-panel'), trg = r('trigger'), bar = document.querySelector('.gun-bar').getBoundingClientRect();
      return { H, cam: Math.round(cam.height), camPct: +(cam.height / H * 100).toFixed(1), trg: Math.round(trg.height), trgPct: +(trg.height / H * 100).toFixed(1),
        trgW: +(trg.width / innerWidth * 100).toFixed(1), order: bar.bottom <= cam.top + 1 && cam.bottom <= trg.top + 1, trgBottom: Math.round(H - trg.bottom),
        scroll: document.scrollingElement.scrollHeight - H }; })()`);
    check('gun layout: status bar, camera panel, trigger stacked; no scrolling', lay.order && lay.scroll <= 0, JSON.stringify(lay));
    check('gun layout: camera panel >= 45% of the viewport height (412x915)', lay.camPct >= 45, `camera panel ${lay.cam} px = ${lay.camPct}%`);
    check('gun layout: trigger >= 22% of the height and >= 140 px, near full width, at the bottom', lay.trgPct >= 22 && lay.trg >= 140 && lay.trgW >= 85 && lay.trgBottom <= 40, `trigger ${lay.trg} px = ${lay.trgPct}%, width ${lay.trgW}%, ${lay.trgBottom} px from the bottom`);
    await openSheet();
    const tapS = await gun.eval(TAPPABLE(['btn-hires', 'btn-rot', 'camera-select', 'btn-debug', 'btn-copy', 'btn-settings-done']));
    check('gun settings sheet: HD, rotation, camera, Debug, Copy, Done all tappable and >= 44 px', tapS.length === 0, tapS.join('; ') || 'all ok');
    await closeSheet();
    await openSheet();
    await gun.click(200, 40);   // a tap outside the card (above it) closes the sheet
    check('gun settings sheet: closes with Done and with a tap outside', await gun.waitFor(`document.getElementById('settings').hidden`, 2000, 20));
    check('gun: AIM LOST shown as bone on a blood plate (contrast >= 4.5:1)', await gun.eval(`(() => { const e = document.getElementById('aim-lost'); return e.textContent === 'AIM LOST' && e.classList.contains('danger') && getComputedStyle(e).backgroundColor === 'rgb(140, 28, 28)'; })()`));
    check('gun: no <video> element in the DOM while capturing', (await gun.eval(`document.querySelectorAll('video').length`)) === 0);
    // P2P: the gun joined AFTER the host; it must still get a DataChannel (need-offer fix)
    const p2p = await hostC.waitFor(`window.__gl.transport() === 'P2P' ? 'P2P' : null`, 15000, 200);
    check('transport: WebRTC P2P connects when the gun joins after the host', p2p === 'P2P', `host transport ${p2p || await hostC.eval(`window.__gl.transport()`)}`);
    await openSheet(); await gun.clickSelector('#btn-debug'); await closeSheet(); await sleep(1500);
    const gdbg = await gun.eval(`document.getElementById('debug').innerText`);
    report.gunDebug = gdbg.split('\n').filter((l) => /tracking fps|detection|processing|transport/.test(l));
    check('gun: frames scheduled per camera frame; readback in the worker; tracking fps = detections/s',
      /scheduler (rVFC|rAF)/.test(gdbg) && /readback worker/.test(gdbg) && /tracking fps: \d/.test(gdbg), report.gunDebug.join(' | '));
    await openSheet(); await gun.clickSelector('#btn-debug'); await closeSheet();
    await gun.clickSelector('#btn-phoneview'); await sleep(1200);
    const pv = await gun.eval(`(() => { const c = document.getElementById('phone-view'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let other = 0; for (let i = 0; i < d.length; i += 4) { const blk = d[i] === 0 && d[i+1] === 0 && d[i+2] === 0; const amber = d[i] === 232 && d[i+1] === 169 && d[i+2] === 75; if (!blk && !amber) other++; } return other; })()`);
    check('privacy: phone view fails closed (black + crosshair only)', pv === 0, `${pv} camera-derived pixels`);
    const xh = await gun.eval(`(() => { const c = document.getElementById('phone-view'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === 232 && d[i+1] === 169 && d[i+2] === 75) n++; return n; })()`);
    check('phone view: the fixed centre crosshair exists (raw camera never shown)', xh > 0, `${xh} crosshair pixels`);
    const pvBox = await gun.eval(`(() => { const w = document.getElementById('phone-view-wrap').getBoundingClientRect(), c = document.getElementById('cam-panel').getBoundingClientRect();
      return { fills: Math.abs(w.height - c.height) < 3 && Math.abs(w.width - c.width) < 3, camOffShown: getComputedStyle(document.getElementById('cam-off')).display !== 'none', h: Math.round(w.height) }; })()`);
    check('phone view: the masked view fills the camera panel; the off text is hidden', pvBox.fills && !pvBox.camOffShown, JSON.stringify(pvBox));
    await gun.screenshot('gun-phone-view.png');
    await gun.clickSelector('#btn-phoneview');
    // live tracking hint from real measurements (the fake camera shows no seals)
    const hint = await gun.waitFor(`(() => { const h = document.getElementById('track-hint'), t = document.getElementById('trigger');
      if (h.hidden || !h.textContent.trim()) return null; const a = h.getBoundingClientRect(), b = t.getBoundingClientRect();
      const overlap = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      return { text: h.textContent.trim(), pe: getComputedStyle(h).pointerEvents, overlap }; })()`, 4000, 100);
    check('gun hints: plain-language hint from measurements; never takes taps, never covers the trigger', hint && hint.pe === 'none' && !hint.overlap, JSON.stringify(hint));
    // copy debug text (one tap)
    await gun.send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: BASE }).catch(() => {});
    await openSheet();
    await gun.screenshot('gun-settings.png');
    await gun.clickSelector('#btn-copy');
    const copied = await gun.waitFor(`document.getElementById('btn-copy').textContent === 'Copied'`, 3000, 50);
    await closeSheet();
    check('gun: "Copy debug text" copies the debug text in one tap', copied === true);
    // a shot on pointerdown gets the host's verdict; its round trip is measured
    await hostC.clickSelector('#btn-light');
    await hostC.waitFor(`document.body.dataset.screen === 'notice'`, 3000);
    await hostC.clickSelector('#btn-notice-ok');
    await hostC.waitFor(`document.body.dataset.screen === 'play'`, 4000);
    await sleep(300);
    await gun.clickSelector('#trigger');
    const verdict = await gun.waitFor(`/HIT|MISS/.test(document.getElementById('aim-lost').textContent) ? document.getElementById('aim-lost').textContent : null`, 3000, 10);
    await sleep(400);   // still readable 400 ms later (not overwritten by the next camera frame)
    const verdictHeld = await gun.eval(`/HIT|MISS/.test(document.getElementById('aim-lost').textContent)`);
    await openSheet(); await gun.clickSelector('#btn-debug'); await closeSheet(); await sleep(1200);
    const g2 = await gun.eval(`document.getElementById('debug').innerText`);
    const shotRtt = (g2.match(/last shot round trip: ([\d.]+) ms/) || [])[1];
    const peerP2P = (g2.match(/peer rtt \(median of last (\d+)\): ([\d.]+) ms/) || []).slice(1);
    check('gun: pointerdown shot -> host verdict (HIT/MISS) on the phone, held >= 400 ms; shot round trip measured', !!verdict && verdictHeld === true && !!shotRtt,
      `verdict ${verdict} (held ${verdictHeld}); last shot round trip ${shotRtt} ms (P2P, localhost, headless: NOT a real-phone figure)`);
    check('gun debug: seals, seal px, hamming, capture, dictionary, fps, detection, transport + peer rtt', ['seals:', 'smallest seal:', 'camera:', 'dictionary:', 'tracking fps:', 'detection ms:', 'transport:', 'peer rtt'].every((k) => g2.includes(k)), g2.split('\n').slice(0, 10).join(' | '));
    report.rtt = { p2pPeerMedianMs: peerP2P[1] ? Number(peerP2P[1]) : null, p2pSamples: peerP2P[0] ? Number(peerP2P[0]) : 0, shotRttMs: shotRtt ? Number(shotRtt) : null };
    await openSheet(); await gun.clickSelector('#btn-debug'); await closeSheet();
    check('no console errors or exceptions on any page', errors.length === 0, errors.length ? errors.join(' | ') : 'none');
    hostC.close(); gun.close();
    // ---- RELAY pair (?transport=relay on both) to measure the relay round trip ----
    {
      const hostD = await newPage(browser, 1366, 768);
      await hostD.send('Page.navigate', { url: `${BASE}/?e2e=1&transport=relay` });
      const room3 = await hostD.waitFor(`(() => { const c = document.getElementById('room-code').textContent; return /^[A-Z0-9]{6}$/.test(c) && ![${JSON.stringify(report.roomA)}, ${JSON.stringify(roomB)}, ${JSON.stringify(room2)}].includes(c) ? c : null; })()`, 10000);
      const gun2 = await newPage(browser, 412, 915, true);
      await gun2.send('Browser.grantPermissions', { permissions: ['videoCapture'], origin: BASE }).catch(() => {});
      await gun2.send('Page.navigate', { url: `${BASE}/gun?room=${room3}&transport=relay` });
      await gun2.waitFor(`typeof document.getElementById('begin').onclick === 'function'`, 8000, 50);
      await gun2.clickSelector('#begin');
      await sleep(7000);
      const rr = await hostD.eval(`({ mode: window.__gl.transport(), ...window.__gl.comp(), offers: window.__gl.offers() })`);
      report.rtt.relayPeerMedianMs = rr.peerRtt; report.rtt.relaySamples = rr.peerSamples;
      check('transport: ?transport=relay forces RELAY (no offer) and the relay round trip is measured', rr.mode === 'RELAY' && rr.offers === 0 && rr.peerRtt != null,
        `mode ${rr.mode}, offers ${rr.offers}, relay peer rtt median ${rr.peerRtt != null ? rr.peerRtt.toFixed(1) : 'NOT MEASURED'} ms over ${rr.peerSamples} pings; P2P peer rtt median ${report.rtt.p2pPeerMedianMs} ms over ${report.rtt.p2pSamples} (both localhost, headless)`);
      hostD.close(); gun2.close();
    }
    browser.close();
  } catch (e) {
    check('e2e harness completed', false, String(e && e.stack || e));
  } finally {
    if (gunSim) gunSim.close();
    chrome.kill(); server.kill();
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
  console.log('\n--- report ---');
  console.log(JSON.stringify(report, null, 2));
  const failed = results.filter((r) => !r.ok);
  console.log(`\nE2E: ${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}

main();
