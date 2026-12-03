// Diagnose WebRTC between a host tab and a gun tab in headless Chrome: prints both pages'
// transport logs and the peer-connection states. node test/helpers/p2p-debug.js
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const PORT = 3463, DBG = 9337;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function page(browserWs, label, url, mobile) {
  const t = (await browserWs.send('Target.createTarget', { url: 'about:blank' })).result;
  const list = await (await fetch(`http://127.0.0.1:${DBG}/json/list`)).json();
  const ws = new WebSocket(list.find((e) => e.id === t.targetId).webSocketDebuggerUrl);
  await new Promise((r) => ws.once('open', r));
  let id = 0; const pend = new Map();
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.consoleAPICalled') console.log(`[${label}] ${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
  });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable');
  if (mobile) await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url });
  return { send, ev: async (e) => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value };
}

const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-p2p-'));
const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${profile}`,
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
try {
  await sleep(2500);
  const ver = await (await fetch(`http://127.0.0.1:${DBG}/json/version`)).json();
  const bws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => bws.once('open', r));
  let bid = 0; const bp = new Map(); bws.on('message', (d) => { const m = JSON.parse(d); if (bp.has(m.id)) { bp.get(m.id)(m); bp.delete(m.id); } });
  const browser = { send: (method, params = {}) => new Promise((r) => { const i = ++bid; bp.set(i, r); bws.send(JSON.stringify({ id: i, method, params })); }) };
  const host = await page(browser, 'host', `http://127.0.0.1:${PORT}/?e2e=1`);
  let room = null; for (let i = 0; i < 60 && !room; i++) { await sleep(100); room = await host.ev(`(() => { const c = document.getElementById('room-code').textContent; return /^[A-Z0-9]{6}$/.test(c) ? c : null; })()`); }
  console.log('room', room);
  const gun = await page(browser, 'gun', `http://127.0.0.1:${PORT}/gun?room=${room}`, true);
  await sleep(1500);
  await gun.ev(`document.getElementById('begin').click(); true`);
  for (let i = 0; i < 12; i++) {
    await sleep(1000);
    console.log(`t+${i + 1}s host mode`, await host.ev(`window.__gl.transport()`));
  }
} finally { chrome.kill(); server.kill(); await sleep(300); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }
