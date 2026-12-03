// Ghost Light — reconnection (R112, R113): a silent (frozen) gun socket is dropped so the
// re-opened phone can join; P9 still holds while the first gun is alive.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import WebSocket from 'ws';

const PORT = 3462;
const BASE = `http://127.0.0.1:${PORT}`;
const WSB = `ws://127.0.0.1:${PORT}`;
const IDLE_MS = 1200;   // test-only (production: 15 s)
const STEP_TIMEOUT_MS = 20000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client(url) {
  const ws = new WebSocket(url);
  const queue = [], waiters = [];
  let closed = false; const closeWaiters = [];
  ws.on('message', (d) => { const m = JSON.parse(d.toString()); const w = waiters.shift(); if (w) w(m); else queue.push(m); });
  ws.on('close', () => { closed = true; closeWaiters.splice(0).forEach((f) => f()); });
  ws.on('error', () => {});
  return {
    ws, queue, isClosed: () => closed,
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
    send: (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); },
    close: () => ws.close(),
  };
}

test('R112: a silent gun is dropped after the idle timeout and a new gun can join; a live socket stays', async () => {
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: new URL('..', import.meta.url).pathname.replace(/^\//, '').replace(/\//g, path.sep),
    env: { ...process.env, PORT: String(PORT), GL_IDLE_MS: String(IDLE_MS) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let exited = false; child.once('exit', () => { exited = true; });
  try {
    let room = null;
    for (let i = 0; i < 100 && !room; i++) { try { room = (await (await fetch(`${BASE}/api/room`)).json()).room; } catch { await sleep(100); } }
    assert.ok(room, 'server up');
    const host = client(`${WSB}/ws?room=${room}&role=host`);
    assert.equal((await host.next('host joined')).type, 'joined');
    const keepAlive = setInterval(() => host.send({ type: 'ping', t: Date.now() }), 250); // a live client
    try {
      const gunA = client(`${WSB}/ws?room=${room}&role=gun`);
      assert.equal((await gunA.next('gun A joined')).type, 'joined');
      // gun A now goes silent (a frozen phone page). While it is still within the timeout,
      // a second gun is rejected exactly as before (P9).
      const early = client(`${WSB}/ws?room=${room}&role=gun`);
      const err = await early.next('second gun refused');
      assert.equal(err.type, 'error'); assert.equal(err.reason, 'room-has-gun');
      await early.closed('second gun closed');
      // after the idle timeout the server drops gun A ...
      await gunA.closed('silent gun dropped');
      // ... and the re-opened phone joins
      const gunB = client(`${WSB}/ws?room=${room}&role=gun`);
      assert.equal((await gunB.next('gun B joined')).type, 'joined');
      gunB.send({ type: 'relay', payload: { type: 'shot', t: 1, x: 0.5, y: 0.5, lost: false } });
      let got = null;
      for (let i = 0; i < 20 && !got; i++) { const m = await host.next('relay to host'); if (m.type === 'relay') got = m; }
      assert.equal(got.payload.type, 'shot', 'the new gun reaches the host');
      assert.equal(host.isClosed(), false, 'a pinging client is never dropped');
      gunB.close();
    } finally { clearInterval(keepAlive); host.close(); }
  } finally {
    child.kill();
    if (!exited) await new Promise((r) => child.once('exit', r));
    child.stdout.destroy(); child.stderr.destroy();
  }
});

// ---- client side (R113) ----
globalThis.location = globalThis.location || { search: '', protocol: 'http:', host: 'test.local' };
const { Transport } = await import('../public/transport.js');

test('R113: the gun reports a refused join and keeps retrying; the host stops (takes a fresh room)', () => {
  const seen = [];
  const gun = new Transport({ room: 'ABC234', role: 'gun', retryJoin: true, onJoinError: (r, n) => seen.push([r, n]) });
  const fake = { readyState: 1, send() {} };
  globalThis.WebSocket = function () { return fake; };
  gun._openWs();
  fake.onmessage({ data: JSON.stringify({ type: 'error', reason: 'room-has-gun' }) });
  fake.onmessage({ data: JSON.stringify({ type: 'error', reason: 'room-has-gun' }) });
  assert.deepEqual(seen, [['room-has-gun', 1], ['room-has-gun', 2]]);
  assert.equal(gun.closed, false, 'the gun keeps reconnecting');
  let joined = 0; gun.onJoined = () => joined++;
  gun._startPeerPing = () => {};
  fake.onmessage({ data: JSON.stringify({ type: 'joined', room: 'ABC234', role: 'gun' }) });
  assert.equal(joined, 1); assert.equal(gun.refusals, 0);
  gun.close();
  const host = new Transport({ room: 'ABC234', role: 'host', onJoinError: () => {} });
  const fh = { readyState: 1, send() {} };
  globalThis.WebSocket = function () { return fh; };
  host._openWs();
  fh.onmessage({ data: JSON.stringify({ type: 'error', reason: 'room-has-host' }) });
  assert.equal(host.closed, true, 'the host does not retry the same room');
});
