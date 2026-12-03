// Ghost Light — pure room logic. No socket library imports; connections are objects
// { id, role, send(msg), close() }. Everything here is directly unit-testable.

import { makeRoomCode } from '../shared/protocol.js';

const MAX_AGE_EMPTY_MS = 5 * 60 * 1000;  // empty room lives 5 minutes
const MAX_AGE_HARD_MS = 12 * 60 * 60 * 1000; // room dies after 12h regardless
const RATE_WINDOW_MS = 1000;
const RATE_MAX = 150; // messages per window per connection

export class Rooms {
  constructor(now = () => Date.now(), rng = Math.random) {
    this.rooms = new Map(); // code -> {host, gun, emptySince, createdAt}
    this.connections = new Map(); // id -> {conn, room, role, timestamps:[]}
    this.now = now;
    this.rng = rng;
  }

  createRoom() {
    let code;
    do { code = makeRoomCode(this.rng); } while (this.rooms.has(code));
    this.rooms.set(code, { host: null, gun: null, emptySince: this.now(), createdAt: this.now() });
    return code;
  }

  hasRoom(code) { return this.rooms.has(code); }

  getRoomPeers(code, role) {
    const room = this.rooms.get(code);
    if (!room) return null;
    return role === 'host' ? room.gun : room.host;
  }

  // Join with a connection. Returns {ok:true} or {ok:false, error}.
  join(conn, code, role) {
    if (typeof code !== 'string' || typeof role !== 'string') return { ok: false, error: 'bad-request' };
    let room = this.rooms.get(code);
    if (!room) {
      // Rooms are created by hosts; a gun joining a missing room is an error.
      if (role === 'gun') return { ok: false, error: 'no-such-room' };
      room = { host: null, gun: null, emptySince: this.now(), createdAt: this.now() };
      this.rooms.set(code, room);
    }
    if (role === 'host') {
      if (room.host) return { ok: false, error: 'room-has-host' };
      room.host = conn;
    } else {
      if (room.gun) return { ok: false, error: 'room-has-gun' };
      room.gun = conn;
    }
    room.emptySince = null;
    this.connections.set(conn.id, { conn, room: code, role, timestamps: [] });
    return { ok: true };
  }

  // Rate limit: sliding 1s window. Returns true if allowed.
  allowMessage(connId) {
    const entry = this.connections.get(connId);
    if (!entry) return false;
    const now = this.now();
    entry.timestamps = entry.timestamps.filter((t) => now - t < RATE_WINDOW_MS);
    if (entry.timestamps.length >= RATE_MAX) return false;
    entry.timestamps.push(now);
    return true;
  }

  // Relay a payload from a connection to its room peer. Returns true if delivered.
  relay(connId, payload) {
    const entry = this.connections.get(connId);
    if (!entry) return false;
    const peer = this.getRoomPeers(entry.room, entry.role);
    if (!peer) return false;
    try { peer.send(payload); } catch { return false; }
    return true;
  }

  leave(connId) {
    const entry = this.connections.get(connId);
    if (!entry) return;
    const room = this.rooms.get(entry.room);
    if (room) {
      if (entry.role === 'host' && room.host === entry.conn) room.host = null;
      if (entry.role === 'gun' && room.gun === entry.conn) room.gun = null;
      if (!room.host && !room.gun) room.emptySince = this.now();
    }
    this.connections.delete(connId);
  }

  // Cleanup: drop empty rooms older than MAX_AGE_EMPTY_MS, all rooms older than hard limit.
  // Returns number of rooms removed.
  sweep() {
    const now = this.now();
    let removed = 0;
    for (const [code, room] of this.rooms) {
      const emptyAge = room.host === null && room.gun === null
        ? now - (room.emptySince ?? room.createdAt) : -1;
      if (emptyAge >= MAX_AGE_EMPTY_MS || now - room.createdAt >= MAX_AGE_HARD_MS) {
        if (room.host) { try { room.host.send({ type: 'closed' }); } catch {} }
        if (room.gun) { try { room.gun.send({ type: 'closed' }); } catch {} }
        this.rooms.delete(code);
        removed++;
      }
    }
    return removed;
  }

  startSweepTimer(intervalMs = 60 * 1000, onTick = () => {}) {
    const timer = setInterval(() => onTick(this.sweep()), intervalMs);
    if (typeof timer.unref === 'function') timer.unref();
    return timer;
  }
}
