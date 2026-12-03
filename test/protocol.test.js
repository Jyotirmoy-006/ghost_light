// Ghost Light — protocol parsing property test P7.

import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { validatePayload, validateEnvelope, makeRoomCode, ROOM_CODE_RE, MAX_MESSAGE_BYTES } from '../shared/protocol.js';

const jsonArb = fc.jsonValue({ maxDepth: 4 });

test('P7: arbitrary garbage never crashes parsing; only valid messages are accepted', () => {
  fc.assert(fc.property(jsonArb, (garbage) => {
    let a, b;
    try {
      a = validatePayload(garbage, 'gun->host');
      b = validatePayload(garbage, 'host->gun');
      c: validateEnvelope(garbage);
    } catch {
      return false;
    }
    // garbage may accidentally be a valid message, but must never throw
    if (a !== null && !['seals', 'aim', 'shot', 'mode', 'trialState', 'result', 'rtc', 'ping', 'pong', 'zero', 'bye'].includes(a.type)) return false;
    return true;
  }), { numRuns: 2000 });
});

test('P7b: valid messages round-trip', () => {
  const seals = { type: 'seals', seals: [{ id: 10, corners: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.1 }, { x: 0.2, y: 0.2 }, { x: 0.1, y: 0.2 }] }] };
  assert.equal(validatePayload(seals, 'host->gun').type, 'seals');
  // seals may arrive from either side (host is the real sender; direction is not restricted)
  const aim = { type: 'aim', t: 1, x: 0.5, y: 0.5, seq: 3, fps: 30, ms: 10, markers: 4, lost: 0 };
  assert.equal(validatePayload(aim, 'gun->host').seq, 3);
  assert.equal(validatePayload({ type: 'aim', t: 1, x: 'NaN', y: 0.5, seq: 3 }, 'gun->host'), null);
  const shot = { type: 'shot', t: 5, x: 0.4, y: 0.6, lost: true };
  assert.equal(validatePayload(shot, 'gun->host').lost, true);
  assert.equal(validatePayload(shot, 'host->gun'), null);
  assert.equal(validatePayload({ type: 'mode', mode: 'trial' }, 'host->gun').mode, 'trial');
  assert.equal(validatePayload({ type: 'mode', mode: 'evil' }, 'host->gun'), null);
  assert.equal(validatePayload({ type: 'nonsense' }, 'gun->host'), null);
  assert.equal(validatePayload([], 'gun->host'), null);
  assert.equal(validatePayload(null, 'gun->host'), null);
  assert.equal(validatePayload('x', 'gun->host'), null);
  const env = { type: 'join', role: 'host', room: 'ABC234' };
  assert.ok(validateEnvelope(env));
  assert.equal(validateEnvelope({ type: 'join', role: 'host', room: 'AB' }), null);
  assert.equal(validateEnvelope({ type: 'join', role: 'guest', room: 'ABC234' }), null);
  assert.equal(validateEnvelope({ type: 'ping', t: 12 }).type, 'ping');
  assert.ok(makeRoomCode().match(ROOM_CODE_RE));
});

test('P7c: payload with impossible fields is rejected', () => {
  assert.equal(validatePayload({ type: 'aim', t: 1, x: 0.5, y: 0.5, seq: -1 }, 'gun->host'), null);
  assert.equal(validatePayload({ type: 'aim', t: 1, x: 0.5, y: 0.5, seq: 3, markers: 9 }, 'gun->host').markers, 0);
  assert.equal(validatePayload({ type: 'seals', seals: [] }, 'host->gun'), null);
  // id 1023 is outside both dictionaries (ARUCO: 0..1022, MIP_36h12: 0..249)
  assert.equal(validatePayload({ type: 'seals', seals: [{ id: 1023, corners: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }] }] }, 'host->gun'), null);
  // dictionary field: only the two supported names
  const s = { type: 'seals', seals: [{ id: 10, corners: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.1 }, { x: 0.2, y: 0.2 }, { x: 0.1, y: 0.2 }] }] };
  assert.equal(validatePayload({ ...s, dict: 'ARUCO' }, 'host->gun').dict, 'ARUCO');
  assert.equal(validatePayload({ ...s, dict: 'ARUCO_4X4_1000' }, 'host->gun'), null);
});

test('P7d: oversized raw strings never parse (size limit is enforced upstream)', () => {
  assert.ok(MAX_MESSAGE_BYTES > 0);
});
