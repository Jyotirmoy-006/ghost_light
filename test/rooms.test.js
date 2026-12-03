// Ghost Light — room logic property test P9: second gun rejected, no cross-room leakage.

import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { Rooms } from '../server/rooms.js';

function fakeConn(id, received) {
  return { id, role: null, send: (m) => received.push({ id, m }), close() {} };
}

test('P9: one host and one gun per room; second gun rejected; no cross-room relay', () => {
  fc.assert(fc.property(
    fc.array(fc.stringMatching(/^[A-Z0-9]{6}$/), { minLength: 2, maxLength: 2 }),
    (codes) => {
      const [c1, c2] = codes[0] === codes[1] ? ['ABC123', 'XYZ789'] : codes;
      const now = { v: 0 };
      const rooms = new Rooms(() => now.v, () => 0.5);
      const a = [], b = [], c = [], d = [];
      const host1 = fakeConn(1, a), gun1 = fakeConn(2, b), gun2 = fakeConn(3, c), host2 = fakeConn(4, d);
      assert.ok(rooms.join(host1, c1, 'host').ok);
      assert.ok(rooms.join(gun1, c1, 'gun').ok);
      // second gun in the same room is rejected
      assert.equal(rooms.join(gun2, c1, 'gun').ok, false);
      // second host also rejected
      assert.equal(rooms.join(fakeConn(5, []), c1, 'host').ok, false);
      // another room is independent
      assert.ok(rooms.join(host2, c2, 'host').ok);
      const gunOther = fakeConn(6, []);
      assert.ok(rooms.join(gunOther, c2, 'gun').ok);
      // messages never cross rooms
      assert.ok(rooms.relay(1, { hello: 1 })); // host1 -> gun1 (room 1)
      assert.equal(a.length, 0);
      assert.equal(b.length, 1);
      assert.equal(c.length, 0);
      assert.equal(d.length, 0);
      assert.ok(rooms.relay(6, { hello: 2 })); // gunOther -> host2
      assert.equal(d.length, 1);
      assert.equal(b.length, 1);
      // gun may join an empty room before its host connects (by design), but has no peer
      const empty = rooms.createRoom();
      const lonely = rooms.join(fakeConn(7, []), empty, 'gun');
      assert.equal(lonely.ok, true);
      assert.equal(rooms.relay(7, { hello: 3 }), false);
      return true;
    }), { numRuns: 50 });
});

test('P9b: rate limit kicks in', () => {
  const rooms = new Rooms(() => 1000, () => 0.5);
  const rcvd = [];
  const host = fakeConn(1, []);
  const gun = fakeConn(2, rcvd);
  rooms.join(host, 'AAAAAA', 'host');
  rooms.join(gun, 'AAAAAA', 'gun');
  let allowed = 0;
  for (let i = 0; i < 200; i++) if (rooms.allowMessage(2)) allowed++;
  assert.ok(allowed <= 150 && allowed >= 1);
});

test('P9c: rooms are cleaned up when empty for 5 minutes', () => {
  let t = 0;
  const rooms = new Rooms(() => t, () => 0.5);
  const code = rooms.createRoom();
  t = 6 * 60 * 1000;
  rooms.sweep();
  assert.equal(rooms.hasRoom(code), false);
});

test('P9d: host can rejoin after leaving', () => {
  const rooms = new Rooms(() => 0, () => 0.5);
  const host = fakeConn(1, []);
  const gun = fakeConn(2, []);
  rooms.join(host, 'AAAAAA', 'host');
  rooms.join(gun, 'AAAAAA', 'gun');
  rooms.leave(1);
  assert.ok(rooms.join(fakeConn(3, []), 'AAAAAA', 'host').ok);
});
