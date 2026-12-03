// Renders the paired play screen at several ambient levels for a visual comparison.
// node test/helpers/ambient-shots.js  -> evidence/screens/ambient-<level>.png (UI screenshots, not evidence)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const PORT = 3462, DBG = 9336, VW = 1916, VH = 936;
const LEVELS = (process.env.LEVELS || '0.06,0.02,0.0066').split(',').map(Number);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdpFor(url) {
  const ws = new WebSocket(url, { maxPayload: 256 * 1024 * 1024 });
  await new Promise((r) => ws.once('open', r));
  let id = 0; const pend = new Map();
  ws.on('message', (d) => { const m = JSON.parse(d); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (e) => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
  return { send, ev, close: () => ws.close() };
}

const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-amb-'));
const chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ['--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${profile}`, `--window-size=${VW},${VH}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
try {
  await sleep(2500);
  const ver = await (await fetch(`http://127.0.0.1:${DBG}/json/version`)).json();
  const browser = await cdpFor(ver.webSocketDebuggerUrl);
  for (const level of LEVELS) {
    const t = (await browser.send('Target.createTarget', { url: 'about:blank' })).result;
    const list = await (await fetch(`http://127.0.0.1:${DBG}/json/list`)).json();
    const p = await cdpFor(list.find((e) => e.id === t.targetId).webSocketDebuggerUrl);
    await p.send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 1, mobile: false });
    await p.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?ambient=${level}` });
    let room = null;
    for (let i = 0; i < 80 && !room; i++) { await sleep(100); room = await p.ev(`(() => { const c = document.getElementById('room-code').textContent; return /^[A-Z0-9]{6}$/.test(c) ? c : null; })()`); }
    await p.ev(`sessionStorage.setItem('ghostlight-notice', 'seen'); document.getElementById('btn-light').click(); true`);
    // pair with a synthetic gun aiming left of centre, so the beam and the dark room both show
    const g = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room}&role=gun`);
    let seq = 0;
    const timer = setInterval(() => { if (g.readyState === 1) g.send(JSON.stringify({ type: 'relay', payload: { type: 'aim', t: performance.now(), x: 0.4, y: 0.42, seq: ++seq, fps: 30, ms: 8, markers: 4, lost: 0 } })); }, 33);
    for (let i = 0; i < 60; i++) { await sleep(100); if (await p.ev(`document.body.dataset.screen === 'play'`)) break; }
    await sleep(800);
    const meas = await p.ev(`(async () => { const { relativeLuminance } = await import('/shared/contrast.js');
      const c = document.getElementById('scene'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      // sample the right third (away from the beam at x=0.4) for the ambient look
      let s = 0, n = 0, v = 0; for (let y = 0; y < c.height; y += 7) for (let x = Math.floor(c.width * 0.66); x < c.width; x += 7) { const i = (y * c.width + x) * 4;
        s += relativeLuminance([d[i], d[i+1], d[i+2]]); v += (d[i] * 0.2126 + d[i+1] * 0.7152 + d[i+2] * 0.0722) / 255; n++; }
      return { meanLinear: s / n, meanEncoded: v / n }; })()`);
    const shot = await p.send('Page.captureScreenshot', { format: 'png' });
    const file = `ambient-${level}.png`;
    fs.writeFileSync(path.join(ROOT, 'evidence', 'screens', file), Buffer.from(shot.result.data, 'base64'));
    console.log(`${file}: ambient region mean relative luminance ${meas.meanLinear.toFixed(4)}, mean encoded (perceived-ish) value ${(meas.meanEncoded * 100).toFixed(1)}%`);
    clearInterval(timer); g.close(); p.close();
  }
  browser.close();
} finally {
  chrome.kill(); server.kill();
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
