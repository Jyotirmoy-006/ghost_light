// Ghost Light — server smoke test: start, health, pages, host+gun join, relay, rejection.
// Every socket buffers its messages from creation (no listener races) and every wait has a
// timeout naming the step, so a failure says where it happened.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import WebSocket from 'ws';

const PORT = 3457;
const BASE = `http://127.0.0.1:${PORT}`;
const WSB = `ws://127.0.0.1:${PORT}`;
// generous: the suite runs CPU-heavy synthetic-camera tests in parallel; this is a wait, not a latency claim
const STEP_TIMEOUT_MS = 20000;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// Socket wrapper: queue messages, await the next one with a timeout.
function client(url) {
  const ws = new WebSocket(url);
  const queue = [];
  const waiters = [];
  let closed = false;
  const closeWaiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    const w = waiters.shift();
    if (w) w(m); else queue.push(m);
  });
  ws.on('close', () => { closed = true; closeWaiters.splice(0).forEach((f) => f()); });
  ws.on('error', () => {});
  return {
    ws,
    queue,
    open: (step) => new Promise((res, rej) => {
      if (ws.readyState === 1) return res();
      const t = setTimeout(() => rej(new Error(`timeout: ${step}`)), STEP_TIMEOUT_MS);
      ws.once('open', () => { clearTimeout(t); res(); });
    }),
    next: (step) => new Promise((res, rej) => {
      if (queue.length) return res(queue.shift());
      const t = setTimeout(() => rej(new Error(`timeout: ${step}`)), STEP_TIMEOUT_MS);
      waiters.push((m) => { clearTimeout(t); res(m); });
    }),
    closed: (step) => new Promise((res, rej) => {
      if (closed) return res();
      const t = setTimeout(() => rej(new Error(`timeout: ${step}`)), STEP_TIMEOUT_MS);
      closeWaiters.push(() => { clearTimeout(t); res(); });
    }),
    send: (o) => ws.send(typeof o === 'string' ? o : JSON.stringify(o)),
    close: () => ws.close(),
  };
}

test('server smoke: health, pages, join, relay', async () => {
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: new URL('..', import.meta.url).pathname.replace(/^\//, '').replace(/\//g, path.sep),
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  let exited = false;
  child.on('exit', () => { exited = true; });

  try {
    let up = false;
    for (let i = 0; i < 75 && !exited; i++) {
      try { const r = await fetch(`${BASE}/health`); if (r.ok) { up = true; break; } } catch {}
      await sleep(200);
    }
    assert.ok(up, `server did not come up. log: ${log}`);

    const health = await (await fetch(`${BASE}/health`)).json();
    assert.equal(health.ok, true);

    const index = await fetch(`${BASE}/`);
    assert.equal(index.status, 200);
    assert.ok((await index.text()).includes('Ghost Light'));
    const gun = await fetch(`${BASE}/gun.html`);
    assert.equal(gun.status, 200);
    assert.ok((await gun.text()).includes('GHOST LIGHT'));
    // the pairing QR links to /gun?room=CODE (no extension)
    const gunPretty = await fetch(`${BASE}/gun?room=ABC234`);
    assert.equal(gunPretty.status, 200);
    assert.ok((await gunPretty.text()).includes('GHOST LIGHT'));
    for (const p of ['/shared/protocol.js', '/shared/seals.js', '/shared/privacy-mask.js', '/shared/homography.js',
      '/host.js', '/gun.js', '/tracker-worker.js', '/vendor/js-aruco2/aruco.js', '/vendor/js-aruco2/cv.js']) {
      const r = await fetch(`${BASE}${p}`);
      assert.equal(r.status, 200, `${p} must be served`);
    }
    const mip = await (await fetch(`${BASE}/api/marker-codes.js?dict=ARUCO_MIP_36h12&id=10`)).text();
    assert.ok(mip.includes('"ARUCO_MIP_36h12"') && /"10": "[01]{36}"/.test(mip));
    const a25 = await (await fetch(`${BASE}/api/marker-codes.js?dict=ARUCO&id=10`)).text();
    assert.ok(a25.includes('"ARUCO"') && /"10": "[01]{25}"/.test(a25));
    const roomApi = await (await fetch(`${BASE}/api/room`)).json();
    assert.ok(/^[A-Z0-9]{6}$/.test(roomApi.room));
    const room = roomApi.room;

    const host = client(`${WSB}/ws?room=${room}&role=host`);
    await host.open('host open');
    const jh = await host.next('host joined');
    assert.equal(jh.type, 'joined');
    assert.equal(jh.role, 'host');

    const gun2 = client(`${WSB}/ws?room=${room}&role=gun`);
    await gun2.open('gun open');
    const jg = await gun2.next('gun joined');
    assert.equal(jg.type, 'joined');
    assert.equal(jg.role, 'gun');

    // gun -> host relay
    gun2.send({ type: 'relay', payload: { type: 'aim', t: 1, x: 0.5, y: 0.5, seq: 1, fps: 30, ms: 5, markers: 4, lost: 0 } });
    const relayed = await host.next('relayed aim');
    assert.equal(relayed.from, 'gun');
    assert.equal(relayed.payload.type, 'aim');
    assert.equal(relayed.payload.x, 0.5);

    // host -> gun relay of seals with dictionary
    host.send({ type: 'relay', payload: { type: 'seals', dict: 'ARUCO_MIP_36h12', seals: [{ id: 10, corners: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.1 }, { x: 0.2, y: 0.2 }, { x: 0.1, y: 0.2 }] }] } });
    const sealsMsg = await gun2.next('relayed seals');
    assert.equal(sealsMsg.payload.type, 'seals');
    assert.equal(sealsMsg.payload.dict, 'ARUCO_MIP_36h12');

    // invalid payloads are dropped, never relayed
    gun2.send({ type: 'relay', payload: { type: 'aim', t: 1, x: 'evil', y: 0.5, seq: 2 } });
    gun2.send({ type: 'relay', payload: { type: 'destroy', everything: true } });
    gun2.send('this is not json');
    // a reliable shot sent afterwards must be the very next thing the host receives
    gun2.send({ type: 'relay', payload: { type: 'shot', t: 2, x: 0.4, y: 0.4, lost: false } });
    const shot = await host.next('relayed shot');
    assert.equal(shot.payload.type, 'shot', 'invalid payloads must never be relayed');
    await sleep(200);
    assert.equal(host.queue.length, 0, 'nothing else may have been relayed');

    // ping/pong
    gun2.send({ type: 'ping', t: 42 });
    const pong = await gun2.next('pong');
    assert.equal(pong.type, 'pong');
    assert.equal(pong.t, 42);

    // second gun rejected and closed
    const second = client(`${WSB}/ws?room=${room}&role=gun`);
    const err = await second.next('second gun error');
    assert.equal(err.type, 'error');
    assert.equal(err.reason, 'room-has-gun');
    await second.closed('second gun closed');

    // oversized message closes the socket
    const big = client(`${WSB}/ws?room=${room}&role=host`);
    await big.open('big open');
    big.send('x'.repeat(64 * 1024));
    await big.closed('oversized closes');

    host.close();
    gun2.close();
  } finally {
    child.kill();
    if (!exited) await new Promise((r) => child.once('exit', r));
    child.stdout.destroy();
    child.stderr.destroy();
  }
});
