// Ghost Light — server: static files, health route, WebSocket rooms.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import jsAruco from 'js-aruco2';
import { Rooms } from './rooms.js';
import { MAX_MESSAGE_BYTES, validateEnvelope, validatePayload } from '../shared/protocol.js';

const AR = jsAruco.AR;
// Host code generation uses the same js-aruco2 dictionaries the worker detects with.
const DICTS = {
  ARUCO_MIP_36h12: new AR.Dictionary('ARUCO_MIP_36h12'),
  ARUCO: new AR.Dictionary('ARUCO'),
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const JSARUCO_DIR = path.join(__dirname, '..', 'node_modules', 'js-aruco2', 'src');
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(req, res) {
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch { res.writeHead(400); res.end('bad url'); return; }
  if (urlPath === '/') urlPath = '/index.html';
  if (urlPath === '/gun') urlPath = '/gun.html'; // the pairing QR links to /gun?room=CODE
  if (urlPath === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, uptime: process.uptime() }));
    return;
  }
  if (urlPath === '/api/room') {
    const q = new URL(req.url, 'http://x');
    const reuse = q.searchParams.get('reuse');
    let code = null;
    if (reuse && /^[A-Z0-9]{6}$/.test(reuse) && rooms.hasRoom(reuse)) code = reuse;
    if (!code) code = rooms.createRoom();
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ room: code }));
    return;
  }
  if (urlPath === '/api/marker-codes.js') {
    const q = new URL(req.url, 'http://x').searchParams;
    const dictName = Object.prototype.hasOwnProperty.call(DICTS, q.get('dict')) ? q.get('dict') : 'ARUCO_MIP_36h12';
    const dictionary = DICTS[dictName];
    const ids = q.getAll('id').slice(0, 16);
    const entries = ids
      .map((s) => parseInt(s, 10))
      .filter((n) => Number.isInteger(n) && n >= 0 && n < dictionary.codeList.length)
      .map((n) => [n, dictionary.codeList[n]]);
    const body = `// generated from js-aruco2 ${dictName}\n` +
      `export const DICTIONARY = ${JSON.stringify(dictName)};\n` +
      `export const MARK_SIZE = ${dictionary.markSize};\n` +
      `export default { ${entries.map(([n, c]) => `"${n}": ${JSON.stringify(c)}`).join(', ')} };\n`;
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
    res.end(body);
    return;
  }
  if (urlPath.startsWith('/vendor/qrcode/')) {
    const name = path.basename(urlPath);
    if (name !== 'qrcode.mjs') { res.writeHead(404); res.end(); return; }
    fs.readFile(path.join(__dirname, '..', 'node_modules', 'qrcode-generator', 'dist', name), (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
      res.end(data);
    });
    return;
  }
  if (urlPath.startsWith('/vendor/js-aruco2/')) {
    const name = path.basename(urlPath);
    if (name !== 'aruco.js' && name !== 'cv.js') { res.writeHead(404); res.end(); return; }
    fs.readFile(path.join(JSARUCO_DIR, name), (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
      res.end(data);
    });
    return;
  }
  let base = PUBLIC_DIR;
  let rel = urlPath;
  if (urlPath.startsWith('/shared/')) {
    base = path.join(__dirname, '..', 'shared');
    rel = urlPath.slice('/shared/'.length);
  }
  const filePath2 = path.normalize(path.join(base, rel));
  if (!filePath2.startsWith(base)) { res.writeHead(403); res.end('forbidden'); return; }
  fs.readFile(filePath2, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(filePath2)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(serveStatic);

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
const rooms = new Rooms();
let nextId = 1;

function envelope(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  const queryRole = url.searchParams.get('role');
  const queryRoom = url.searchParams.get('room');
  let joined = null; // {roomCode, role}
  const id = nextId++;
  ws.id = id;
  ws.lastSeen = Date.now();   // R112: refreshed by every message (clients ping every second)
  const conn = {
    id,
    role: null,
    send(msg) { envelope(ws, msg); },
    close() { try { ws.close(); } catch {} },
  };

  function tryJoin(role, room) {
    const result = rooms.join(conn, room, role);
    if (!result.ok) {
      envelope(ws, { type: 'error', reason: result.error });
      ws.close();
      return false;
    }
    conn.role = role;
    joined = { roomCode: room, role };
    envelope(ws, { type: 'joined', room, role });
    return true;
  }

  if (queryRole && queryRoom) {
    if (!tryJoin(queryRole, queryRoom.toUpperCase())) return;
  }

  ws.on('message', (data, isBinary) => {
    ws.lastSeen = Date.now();
    if (isBinary) return;
    if (data.length > MAX_MESSAGE_BYTES) { ws.close(1009); return; }
    if (!rooms.allowMessage(id)) return; // rate limited: drop
    let msg;
    try { msg = JSON.parse(data.toString('utf8')); } catch { return; }
    const env = validateEnvelope(msg);
    if (!env) return;
    if (env.type === 'join') {
      if (joined) return;
      tryJoin(env.role, env.room);
      return;
    }
    if (env.type === 'ping') {
      envelope(ws, { type: 'pong', t: env.t });
      return;
    }
    if (env.type === 'relay') {
      if (!joined) return;
      const dir = joined.role === 'host' ? 'host->gun' : 'gun->host';
      const payload = validatePayload(env.payload, dir);
      if (!payload) return; // invalid payload: dropped, never relayed
      rooms.relay(id, { type: 'relay', from: joined.role, payload });
    }
  });

  ws.on('close', () => rooms.leave(id));
  ws.on('error', () => rooms.leave(id));
});

server.on('upgrade', (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

rooms.startSweepTimer();

// R112: drop sockets that have gone silent. A phone that locks its screen or switches apps
// freezes the page; its TCP connection can stay open for minutes and would keep holding the
// room's gun slot, so the re-opened phone was refused ('room-has-gun') forever. Live
// clients ping once a second, so 15 s of silence means the page is gone or frozen.
const IDLE_MS = (() => { const v = Number(process.env.GL_IDLE_MS); return v >= 500 && v <= 600000 ? v : 15000; })();
const idleTimer = setInterval(() => {
  const now = Date.now();
  for (const ws of wss.clients) {
    if (now - (ws.lastSeen || 0) > IDLE_MS) {
      rooms.leave(ws.id);          // free the slot at once, even before the close completes
      try { ws.terminate(); } catch {}
    }
  }
}, Math.min(5000, Math.max(250, IDLE_MS / 3)));
if (typeof idleTimer.unref === 'function') idleTimer.unref();

server.listen(PORT, () => {
  console.log(`Ghost Light listening on http://localhost:${PORT}`);
});

export { server, rooms, wss };
