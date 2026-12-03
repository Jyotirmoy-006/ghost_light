// Ghost Light — server smoke test: start, health, pages, host+gun join, relayed message.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import WebSocket from 'ws';

const PORT = 3457;
const BASE = `http://127.0.0.1:${PORT}`;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function once(emitter, event) {
  return new Promise((resolve) => emitter.once(event, (...a) => resolve(...a)));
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

  // wait for listen
  let up = false;
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) { up = true; break; }
    } catch {}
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
  const proto = await fetch(`${BASE}/shared/protocol.js`);
  assert.equal(proto.status, 200);
  const worker = await fetch(`${BASE}/tracker-worker.js`);
  assert.equal(worker.status, 200);
  const aruco = await fetch(`${BASE}/vendor/js-aruco2/aruco.js`);
  assert.equal(aruco.status, 200);
  const codes = await (await fetch(`${BASE}/api/marker-codes.js?id=10&id=40`)).text();
  assert.ok(codes.includes('export default'));
  const roomApi = await (await fetch(`${BASE}/api/room`)).json();
  assert.ok(/^[A-Z0-9]{6}$/.test(roomApi.room));

  const room = roomApi.room;

  // host + gun join
  const host = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room}&role=host`);
  await once(host, 'open');
  const joinedHost = JSON.parse(await once(host, 'message'));
  assert.equal(joinedHost.type, 'joined');
  assert.equal(joinedHost.role, 'host');

  const gun2 = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room}&role=gun`);
  await once(gun2, 'open');
  const joinedGun = JSON.parse(await once(gun2, 'message'));
  assert.equal(joinedGun.type, 'joined');
  assert.equal(joinedGun.role, 'gun');

  // relayed message: gun -> host
  const got = [];
  host.on('message', (d) => got.push(d.toString()));
  gun2.send(JSON.stringify({
    type: 'relay',
    payload: { type: 'aim', t: 1, x: 0.5, y: 0.5, seq: 1, fps: 30, ms: 5, markers: 4, lost: 0 },
  }));
  await sleep(300);
  assert.equal(got.length, 1, `host should receive one relayed message, got ${got.length}`);
  const relayed = JSON.parse(got[0]);
  assert.equal(relayed.from, 'gun');
  assert.equal(relayed.payload.type, 'aim');
  assert.equal(relayed.payload.x, 0.5);

  // invalid payload: not relayed
  gun2.send(JSON.stringify({ type: 'relay', payload: { type: 'aim', t: 1, x: 'evil', y: 0.5, seq: 2 } }));
  gun2.send(JSON.stringify({ type: 'relay', payload: { type: 'destroy', everything: true } }));
  gun2.send('this is not json');
  await sleep(300);
  assert.equal(got.length, 1, 'invalid payloads must never be relayed');

  // shot relayed reliably
  gun2.send(JSON.stringify({ type: 'relay', payload: { type: 'shot', t: 2, x: 0.4, y: 0.4, lost: false } }));
  await sleep(300);
  assert.equal(got.length, 2);
  assert.equal(JSON.parse(got[1]).payload.type, 'shot');

  // ping/pong
  gun2.send(JSON.stringify({ type: 'ping', t: 42 }));
  const pong = JSON.parse(await once(gun2, 'message'));
  assert.equal(pong.type, 'pong');
  assert.equal(pong.t, 42);

  // second gun rejected
  const secondGun = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room}&role=gun`);
  const secondGunMsgs = [];
  let secondGunClosed = false;
  secondGun.on('message', (d) => secondGunMsgs.push(d.toString()));
  secondGun.on('close', () => { secondGunClosed = true; });
  await sleep(500);
  assert.ok(secondGunMsgs.length >= 1, 'second gun must receive an error message');
  const err2 = JSON.parse(secondGunMsgs[0]);
  assert.equal(err2.type, 'error');
  assert.equal(err2.reason, 'room-has-gun');
  assert.ok(secondGunClosed, 'second gun must be closed by the server');

  // oversized message closes the socket
  const big = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room}&role=host`);
  await new Promise((r) => { big.on('open', r); });
  const bigClosed = new Promise((r) => big.on('close', r));
  big.send('x'.repeat(64 * 1024));
  await bigClosed;

  host.close();
  gun2.close();
  child.kill();
  child.stdout.destroy();
  child.stderr.destroy();
  await new Promise((r) => child.once('exit', r));
  await sleep(200);
});
