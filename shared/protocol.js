// Ghost Light — message validation shared by server and clients.
// Only valid messages pass; arbitrary garbage must never crash parsing and must be rejected.

export const MAX_MESSAGE_BYTES = 8192;
export const ROOM_CODE_RE = /^[A-Z0-9]{6}$/;

const COORD_RANGE = 5; // allow mild overshoot outside [0,1]; finite check is the hard gate

function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function finiteNumber(v) { return typeof v === 'number' && Number.isFinite(v); }
function intIn(v, lo, hi) { return Number.isInteger(v) && v >= lo && v <= hi; }

function coord(v) {
  return finiteNumber(v) && v >= -COORD_RANGE && v <= COORD_RANGE;
}

function checkSeal(s) {
  if (!isObj(s) || !intIn(s.id, 0, 1022)) return null; // ARUCO has 1023 codes, MIP 250
  if (!Array.isArray(s.corners) || s.corners.length !== 4) return null;
  for (const c of s.corners) if (!isObj(c) || !coord(c.x) || !coord(c.y)) return null;
  return s;
}

// Validate a client-to-client payload. dir: 'host->gun' | 'gun->host'.
export function validatePayload(msg, dir) {
  if (!isObj(msg) || typeof msg.type !== 'string' || msg.type.length > 32) return null;
  switch (msg.type) {
    case 'seals': {
      if (!Array.isArray(msg.seals) || msg.seals.length < 1 || msg.seals.length > 4) return null;
      for (const s of msg.seals) if (!checkSeal(s)) return null;
      const out = { type: 'seals', seals: msg.seals };
      if (msg.dict !== undefined) {
        if (msg.dict !== 'ARUCO_MIP_36h12' && msg.dict !== 'ARUCO') return null;
        out.dict = msg.dict;
      }
      return out;
    }
    case 'aim': {
      if (dir !== 'gun->host') return null;
      if (!finiteNumber(msg.t) || !coord(msg.x) || !coord(msg.y)) return null;
      if (!intIn(msg.seq, 0, Number.MAX_SAFE_INTEGER)) return null;
      const fps = finiteNumber(msg.fps) ? msg.fps : 0;
      const ms = finiteNumber(msg.ms) ? msg.ms : 0;
      const markers = intIn(msg.markers, 0, 4) ? msg.markers : 0;
      const lost = intIn(msg.lost, 0, 1e9) ? msg.lost : 0;
      return { type: 'aim', t: msg.t, x: msg.x, y: msg.y, seq: msg.seq, fps, ms, markers, lost };
    }
    case 'shot': {
      if (dir !== 'gun->host') return null;
      if (!finiteNumber(msg.t) || !coord(msg.x) || !coord(msg.y)) return null;
      const lost = msg.lost === true;
      return { type: 'shot', t: msg.t, x: msg.x, y: msg.y, lost };
    }
    case 'mode': {
      if (dir !== 'host->gun') return null;
      if (msg.mode !== 'lantern' && msg.mode !== 'trial' && msg.mode !== 'zero') return null;
      return { type: 'mode', mode: msg.mode };
    }
    case 'trialState': {
      if (dir !== 'host->gun') return null;
      if (typeof msg.block !== 'string' || msg.block.length > 16) return null;
      if (!intIn(msg.shotIndex, 0, 999) || !intIn(msg.shotTotal, 0, 999)) return null;
      return { type: 'trialState', block: msg.block, shotIndex: msg.shotIndex, shotTotal: msg.shotTotal };
    }
    case 'result': {
      if (dir !== 'host->gun') return null;
      if (typeof msg.hit !== 'boolean') return null;
      const err = finiteNumber(msg.error) ? msg.error : 100;
      return { type: 'result', hit: msg.hit, error: err };
    }
    case 'rtc': {
      if (!isObj(msg.data)) return null;
      if (typeof msg.data.kind !== 'string' || msg.data.kind.length > 16) return null;
      return { type: 'rtc', data: msg.data };
    }
    case 'ping':
    case 'pong': {
      if (!finiteNumber(msg.t)) return null;
      return { type: msg.type, t: msg.t };
    }
    case 'zero': {
      if (dir !== 'gun->host') return null;
      if (!coord(msg.x) || !coord(msg.y)) return null;
      return { type: 'zero', x: msg.x, y: msg.y };
    }
    case 'bye': return { type: 'bye' };
    default: return null;
  }
}

// Validate a client-to-server envelope on the WebSocket.
// {type:'join', role, room} | {type:'relay', payload} | {type:'ping', t}
export function validateEnvelope(msg) {
  if (!isObj(msg) || typeof msg.type !== 'string' || msg.type.length > 16) return null;
  switch (msg.type) {
    case 'join':
      if (msg.role !== 'host' && msg.role !== 'gun') return null;
      if (typeof msg.room !== 'string' || !ROOM_CODE_RE.test(msg.room)) return null;
      return { type: 'join', role: msg.role, room: msg.room };
    case 'relay':
      if (msg.payload === undefined || msg.payload === null) return null;
      if (typeof msg.payload === 'object' && Object.keys(msg.payload).length > 16) return null;
      return { type: 'relay', payload: msg.payload };
    case 'ping':
      if (!finiteNumber(msg.t)) return null;
      return { type: 'ping', t: msg.t };
    default: return null;
  }
}

export function makeRoomCode(rng = Math.random) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += alphabet[Math.floor(rng() * alphabet.length)];
  return code;
}
