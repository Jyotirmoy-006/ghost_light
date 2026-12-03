// Ghost Light — transport regressions (R76): signalling envelope and aim seq resync.
// Runs transport.js under Node with minimal browser stubs (no network).

import test from 'node:test';
import assert from 'node:assert/strict';
import { validateEnvelope, validatePayload } from '../shared/protocol.js';

globalThis.location = { search: '', protocol: 'http:', host: 'test.local' };
const { Transport } = await import('../public/transport.js');

function make(role, onMessage = () => {}) {
  const t = new Transport({ room: 'ABC234', role, onMessage });
  const sent = [];
  t.ws = { readyState: 1, send: (s) => sent.push(JSON.parse(s)) };
  return { t, sent };
}

test('signalling goes out in ONE relay envelope that the server accepts (was double-wrapped)', () => {
  const { t, sent } = make('gun');
  t._sendSignal({ kind: 'need-offer' });
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { type: 'relay', payload: { type: 'rtc', data: { kind: 'need-offer' } } });
  // exactly what server/index.js does with it:
  const env = validateEnvelope(sent[0]);
  assert.ok(env, 'envelope must validate');
  assert.ok(validatePayload(env.payload, 'gun->host'), 'payload must validate and be relayed');
});

test('aim seq: newer accepted, stale dropped, a restarted phone (seq back to 1) resyncs', () => {
  const got = [];
  const { t } = make('host', (m) => got.push(m.seq));
  const aim = (seq) => ({ type: 'aim', t: seq, x: 0.5, y: 0.5, seq, fps: 30, ms: 5, markers: 4, lost: 0 });
  for (const s of [1, 2, 3, 5000]) t._handleRelay(aim(s));
  t._handleRelay(aim(4999));            // reordered / stale: dropped
  t._handleRelay(aim(1));               // phone reloaded: counter restarted -> accepted
  t._handleRelay(aim(2));
  assert.deepEqual(got, [1, 2, 3, 5000, 1, 2]);
});

test('need-offer is only acted on by the host', () => {
  const { t } = make('gun');
  let started = 0;
  t._startP2P = () => { started++; };
  t._handleSignal({ kind: 'need-offer' });
  assert.equal(started, 0);
  const h = make('host').t;
  let hs = 0; h._startP2P = () => { hs++; };
  h._handleSignal({ kind: 'need-offer' });
  assert.equal(hs, 1);
});
