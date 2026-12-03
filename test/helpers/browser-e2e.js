// Ghost Light — browser end-to-end check in REAL headless Chrome via the DevTools protocol.
// No extra dependency: uses the `ws` package already in the stack. Not part of `npm test`
// (needs a local Chrome). Run: node test/helpers/browser-e2e.js
// Covers: both pages load with no console errors; host seals drawn on the top layer at 22%;
// mouse mode end to end (aim -> lantern, click, scored trial block, JSON export);
// gun page with Chrome's FAKE camera: real worker pipeline, AIM LOST, fail-closed black
// phone view, no <video> in the DOM, debug shows resolution + dictionary.
// Headless Chrome is NOT a phone; nothing here is a real-phone result.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const PORT = 3459, DEBUG_PORT = 9333;
const BASE = `http://127.0.0.1:${PORT}`;
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail = '') { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); }

async function waitHttp(url, tries = 100) {
  for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return r; } catch {} await sleep(150); }
  throw new Error(`not reachable: ${url}`);
}

class Cdp {
  constructor(wsUrl) { this.ws = new WebSocket(wsUrl, { perMessageDeflate: false }); this.id = 0; this.pending = new Map(); this.handlers = []; }
  async open() {
    await new Promise((res, rej) => { this.ws.once('open', res); this.ws.once('error', rej); });
    this.ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id);
        if (m.error) rej(new Error(`${m.error.message}`)); else res(m.result);
      } else if (m.method) for (const h of this.handlers) h(m);
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => { this.pending.set(id, { res, rej }); setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error(`timeout ${method}`)); } }, 20000); });
  }
  on(h) { this.handlers.push(h); }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`eval failed: ${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description || ''}`);
    return r.result.value;
  }
  async waitFor(expr, ms = 10000, step = 100) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { try { const v = await this.eval(expr); if (v) return v; } catch {} await sleep(step); }
    return null;
  }
  async click(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }
  async move(x, y) { await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }
  async clickSelector(sel) {
    const r = await this.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width }; })()`);
    if (!r || !r.w) throw new Error(`not clickable: ${sel}`);
    await this.click(r.x, r.y);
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

async function newPage(browser) {
  const t = await browser.send('Target.createTarget', { url: 'about:blank' });
  const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
  const entry = list.find((e) => e.id === t.targetId);
  const cdp = new Cdp(entry.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send('Runtime.enable'); await cdp.send('Log.enable'); await cdp.send('Page.enable');
  return cdp;
}

async function main() {
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-chrome-'));
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-dl-'));
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--window-size=1366,768',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required', 'about:blank',
  ], { stdio: 'ignore' });
  const errors = [];
  try {
    await waitHttp(`${BASE}/health`);
    const ver = await (await waitHttp(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json();
    console.log(`browser: ${ver.Browser}`);
    const browser = new Cdp(ver.webSocketDebuggerUrl);
    await browser.open();
    await browser.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true });

    // ================= HOST (laptop) =================
    const host = await newPage(browser);
    collectErrors(host, 'host', errors);
    await host.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await host.send('Page.navigate', { url: `${BASE}/` });
    const room = await host.waitFor(`(() => { const t = document.getElementById('room-code').textContent; return /^[A-Z0-9]{6}$/.test(t) ? t : null; })()`, 15000);
    check('host: page loads, room code issued', room, room || 'no room');
    check('host: QR code rendered', await host.waitFor(`!!document.querySelector('#qr canvas')`, 5000));

    // seals: top layer and 22% of viewport height, drawn white/black
    const seal = await host.eval(`(() => {
      const c = document.getElementById('seals'); const s = getComputedStyle(c);
      const scene = getComputedStyle(document.getElementById('scene'));
      const ctx = c.getContext('2d'); const H = c.height, W = c.width;
      // scan row through the TL marker's top border to measure its width in px
      const y = Math.round(H * (0.04 + 0.22 * 0.25) + 2);
      const row = ctx.getImageData(0, y, Math.round(W / 2), 1).data;
      let first = -1, last = -1;
      for (let x = 0; x < row.length / 4; x++) { const v = row[x * 4], a = row[x * 4 + 3]; if (a > 0 && v < 40) { if (first < 0) first = x; last = x; } }
      return { z: Number(s.zIndex), sceneZ: Number(scene.zIndex) || 0, markerPx: last - first + 1, H, pe: s.pointerEvents };
    })()`);
    check('host: seals canvas is above the scene (top layer)', seal.z > seal.sceneZ, `z ${seal.z} > ${seal.sceneZ}`);
    check('host: seal side ~22% of viewport height', Math.abs(seal.markerPx / seal.H - 0.22) < 0.01, `${seal.markerPx}px / ${seal.H}px = ${(seal.markerPx / seal.H * 100).toFixed(1)}%`);
    const hudZ = await host.eval(`Number(getComputedStyle(document.getElementById('hud')).zIndex)`);
    const warnZ = await host.eval(`Number(getComputedStyle(document.getElementById('warning')).zIndex)`);
    check('host: seals are above the HUD layer (z order)', hudZ < seal.z, `hud z ${hudZ}, seals z ${seal.z}`);
    console.log(`info: pre-play warning overlay z ${warnZ} (covers the seals only before play starts)`);

    // enter the house (warning before play, explicit audio start)
    await host.clickSelector('#begin');
    check('host: warning dismissed by explicit button, HUD shown', await host.waitFor(`!document.getElementById('warning').classList.contains('visible') && !document.getElementById('hud').hidden`, 3000));

    // geometric check: no visible HUD box intersects any seal (incl. quiet zone) during play
    const sealOverlap = async () => host.eval(`(async () => {
      const { sealLayout } = await import('/shared/seals.js');
      const W = innerWidth, H = innerHeight;
      const seals = sealLayout(W / H).map((s) => ({ x: s.outer.x * W, y: s.outer.y * H, w: s.outer.w * W, h: s.outer.h * H }));
      const hits = [];
      const els = [...document.querySelectorAll('#hud, #hud *')].filter((e) => { const st = getComputedStyle(e); const r = e.getBoundingClientRect();
        return st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0 && e.id !== 'hud'; });
      for (const e of els) { const r = e.getBoundingClientRect();
        for (const s of seals) if (r.left < s.x + s.w && r.right > s.x && r.top < s.y + s.h && r.bottom > s.y) hits.push((e.id || e.tagName) + '@' + Math.round(r.left) + ',' + Math.round(r.top)); }
      return { n: els.length, hits };
    })()`);
    const ov = await sealOverlap();
    check('host: no visible HUD element overlaps any seal or its quiet zone', ov.n > 0 && ov.hits.length === 0, `${ov.n} visible HUD elements, overlaps: ${ov.hits.join(' ') || 'none'}`);

    // ---- mouse mode: lantern follows the mouse ----
    await host.move(683, 384);
    await sleep(400);
    const lit = await host.eval(`(() => { const c = document.getElementById('scene'), x = c.getContext('2d');
      const at = (px, py) => Array.from(x.getImageData(px, py, 1, 1).data);
      return { centre: at(683, 384), far: at(683 + 330, 384 + 250) }; })()`);
    const warm = (p) => p[0] > 60 && p[0] > p[2] + 20;
    check('mouse mode: lantern beam lit at the cursor (warm), dark far away', warm(lit.centre) && lit.far[0] < 20, `centre rgb ${lit.centre.slice(0, 3)}, far rgb ${lit.far.slice(0, 3)}`);
    await host.move(300, 500); await sleep(300);
    const moved = await host.eval(`Array.from(document.getElementById('scene').getContext('2d').getImageData(300, 500, 1, 1).data)`);
    check('mouse mode: beam follows the mouse', warm(moved), `rgb ${moved.slice(0, 3)} at new cursor`);
    // shoot in the lantern room (no crash; click is handled)
    await host.click(300, 500); await sleep(200);

    // render FPS (headless, measured — not a laptop measurement)
    await sleep(2200);
    const fpsText = await host.eval(`document.getElementById('fps').textContent`);
    console.log(`info: host render loop in HEADLESS Chrome: "${fpsText}" (headless throttles rAF; not a real-laptop figure)`);

    // ---- scored trial, front block (7 shots), every click counts ----
    await host.clickSelector('#btn-trial');
    await host.waitFor(`!document.getElementById('trial-blocks').hidden`, 2000);
    await host.clickSelector('#trial-blocks button[data-block="front"]');
    await sleep(300);
    check('trial: HUD hidden while the block runs (nothing covers or eats a target)', await host.eval(`document.getElementById('hud').hidden`));
    const findTarget = `(() => { const c = document.getElementById('scene'), x = c.getContext('2d');
      const d = x.getImageData(0, 0, c.width, c.height).data; let sx = 0, sy = 0, n = 0;
      for (let y = 0; y < c.height; y += 2) for (let xx = 0; xx < c.width; xx += 2) { const i = (y * c.width + xx) * 4;
        if (d[i] > 215 && d[i + 1] > 215 && d[i + 2] > 205) { sx += xx; sy += y; n++; } }
      return n > 50 ? { x: sx / n, y: sy / n, n } : null; })()`;
    let plannedHits = 0, plannedMisses = 0;
    for (let s = 0; s < 7; s++) {
      const t = await host.waitFor(findTarget, 3000, 50);
      if (!t) { check(`trial: target ${s + 1} visible`, false); break; }
      // deliberate miss: 150 px toward the centre (radius is 7.5% of 768 = ~58 px), away from the HUD
      if (s === 3) { await host.click(t.x < 683 ? t.x + 150 : t.x - 150, t.y); plannedMisses++; }
      else { await host.click(t.x, t.y); plannedHits++; }
      await sleep(150);
      if (process.env.E2E_VERBOSE) console.log(`  shot ${s + 1}: target (${t.x.toFixed(0)},${t.y.toFixed(0)}) n=${t.n}; room-line: ${await host.eval(`document.getElementById('room-line').textContent`)}`);
    }
    check('trial: export button appears after the block', await host.waitFor(`!document.getElementById('btn-export').hidden`, 3000));
    await host.clickSelector('#btn-export');
    let file = null;
    for (let i = 0; i < 50 && !file; i++) { file = fs.readdirSync(downloads).find((f) => f.endsWith('.json')); if (!file) await sleep(100); }
    check('trial: JSON export downloaded', file, file || 'none');
    if (file) {
      const data = JSON.parse(fs.readFileSync(path.join(downloads, file), 'utf8'));
      const shots = data.shots || [];
      const hits = shots.filter((x) => x.hit).length;
      const fields = ['timestamp', 'block', 'hit', 'errorPercentViewportHeight', 'markersSeen', 'trackingFps', 'roundTripMs', 'transport'];
      check('trial export: 7 shots in block "front"', shots.length === 7 && shots.every((x) => x.block === 'front'), `${shots.length} shots`);
      check('trial export: hits match the planned clicks (6 hit, 1 miss)', hits === plannedHits && shots.length - hits === plannedMisses, `${hits} hits / ${shots.length - hits} misses`);
      check('trial export: required fields present on every shot', shots.every((x) => fields.every((f) => f in x)), fields.join(', '));
      console.log(`info: export file ${file}, first shot: ${JSON.stringify(shots[0])}`);
    }

    // ================= GUN (phone) — Chrome fake camera =================
    const gun = await newPage(browser);
    collectErrors(gun, 'gun', errors);
    await gun.send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2.6, mobile: true });
    await gun.send('Browser.grantPermissions', { permissions: ['videoCapture'], origin: BASE }).catch(() => {});
    await gun.send('Page.navigate', { url: `${BASE}/gun?room=${room}` });
    check('gun: /gun?room=CODE loads', await gun.waitFor(`!!document.getElementById('trigger')`, 8000));
    check('gun: no <video> in the DOM before start', (await gun.eval(`document.querySelectorAll('video').length`)) === 0);
    await gun.clickSelector('#begin');
    await sleep(300);
    // every control must be the topmost element at its own centre (i.e. actually tappable)
    const tappable = async (label) => {
      const hitTest = await gun.eval(`(() => { const out = {};
        for (const id of ['btn-hires', 'btn-phoneview', 'btn-debug', 'btn-rot', 'camera-select', 'trigger']) {
          const el = document.getElementById(id); const b = el.getBoundingClientRect();
          const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          out[id] = top === el || el.contains(top) ? 'ok' : 'covered by ' + (top ? (top.id || top.className || top.tagName) : 'nothing');
        } return out; })()`);
      const covered = Object.entries(hitTest).filter(([, v]) => v !== 'ok');
      check(`gun: every control is tappable (${label})`, covered.length === 0, covered.length ? covered.map(([k, v]) => `${k}: ${v}`).join('; ') : 'all ok');
    };
    await tappable('phone view off');
    await sleep(2500);
    await gun.clickSelector('#btn-debug');
    await sleep(800);
    const dbg = await gun.eval(`document.getElementById('debug').innerText`);
    check('gun: debug shows actual camera resolution', /camera: \d+x\d+/.test(dbg), (dbg.match(/camera:[^\n]*/) || [''])[0]);
    check('gun: debug shows active dictionary', /dictionary: ARUCO_MIP_36h12/.test(dbg), (dbg.match(/dictionary:[^\n]*/) || [''])[0]);
    check('gun: worker ran on real frames (detection time reported)', /detection ms: \d/.test(dbg) && !/detection ms: 0\.0/.test(dbg), (dbg.match(/detection ms:[^\n]*/) || [''])[0]);
    check('gun: fake camera has no seals -> AIM LOST', (await gun.eval(`document.getElementById('aim-lost').textContent`)) === 'AIM LOST');
    check('gun: still no <video> in the DOM while capturing', (await gun.eval(`document.querySelectorAll('video').length`)) === 0);
    const hdLabel = await gun.eval(`document.getElementById('btn-hires').textContent`);
    check('gun: HD toggle visible, default 1280x720', /HD OFF \(1280x720\)/.test(hdLabel), hdLabel);

    // phone view: no reliable solution -> fully black (+ fixed crosshair) with AIM LOST
    await gun.clickSelector('#btn-phoneview');
    await sleep(1200);
    const pv = await gun.eval(`(() => { const c = document.getElementById('phone-view'), x = c.getContext('2d');
      const d = x.getImageData(0, 0, c.width, c.height).data; let nonBlack = 0, amber = 0;
      for (let i = 0; i < d.length; i += 4) { const blk = d[i] === 0 && d[i+1] === 0 && d[i+2] === 0;
        if (!blk) { if (d[i] === 232 && d[i+1] === 169 && d[i+2] === 75) amber++; else nonBlack++; } }
      return { w: c.width, h: c.height, nonBlack, amber, lost: !document.getElementById('phone-view-lost').hidden }; })()`);
    check('privacy: phone view fails closed (only black + crosshair, AIM LOST shown)', pv.nonBlack === 0 && pv.amber > 0 && pv.lost, `${pv.w}x${pv.h}, non-black non-crosshair px: ${pv.nonBlack}, crosshair px: ${pv.amber}`);
    await tappable('phone view on');

    // remembered HD toggle + re-zero requirement
    await gun.clickSelector('#btn-hires');
    await sleep(2500);
    const hd2 = await gun.eval(`({ label: document.getElementById('btn-hires').textContent, stored: localStorage.getItem('ghostlight-highres'), zero: document.getElementById('zero-line').textContent })`);
    check('gun: HD toggle switches to 1920x1080 and is remembered', /HD ON \(1920x1080\)/.test(hd2.label) && hd2.stored === '1', `${hd2.label}, stored=${hd2.stored}`);
    check('gun: capture change requires re-zero', /re-zero/i.test(hd2.zero), hd2.zero);
    await gun.send('Page.reload');
    // the static HTML label is "HD OFF"; gun.js rewrites it from localStorage once it runs,
    // so wait (bounded) for the remembered state rather than racing module execution
    const hd3 = await gun.waitFor(`(() => { const t = document.getElementById('btn-hires')?.textContent || ''; return /HD ON/.test(t) ? t : null; })()`, 5000);
    check('gun: HD choice survives reload', hd3, hd3 || await gun.eval(`document.getElementById('btn-hires').textContent`));
    await gun.eval(`localStorage.removeItem('ghostlight-highres'); true`);
    const camOpts = await gun.eval(`document.getElementById('camera-select').options.length`);
    check('gun: camera selector present', camOpts >= 1, `${camOpts} option(s) before start`);

    check('no console errors or exceptions on either page', errors.length === 0, errors.length ? errors.join(' | ') : 'none');
    host.close(); gun.close(); browser.close();
  } catch (e) {
    check('e2e harness completed', false, String(e && e.stack || e));
  } finally {
    chrome.kill(); server.kill();
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\nE2E: ${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}

main();
