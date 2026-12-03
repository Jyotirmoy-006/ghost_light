// Ghost Light — transport. WebSocket relay + optional WebRTC DataChannel (P2P).
// Signalling flows over the WebSocket. If P2P does not connect within 5 s, fall back to
// relay automatically. ?transport=relay forces the fallback from the start.

import { validatePayload } from '../shared/protocol.js';

const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];
const P2P_TIMEOUT_MS = 5000;
const PEER_RTT_WINDOW = 10;

export class Transport {
  // onJoinError(reason): the server refused the join (e.g. 'room-has-host'); the transport
  // stops reconnecting so the caller can recover (the host takes a fresh room).
  // retryJoin (R113, the gun): a refused join is reported but retried with backoff (a stale
  // gun slot frees itself when the server drops the silent socket). onJoined: join accepted.
  constructor({ room, role, onMessage, onModeChange, onJoinError, onJoined, retryJoin = false, log = () => {} }) {
    this.onJoinError = onJoinError || null;
    this.onJoined = onJoined || null;
    this.retryJoin = retryJoin;
    this.refusals = 0;
    this.room = room;
    this.role = role; // 'host' | 'gun'
    this.onMessage = onMessage || (() => {});
    this.onModeChange = onModeChange || (() => {});
    this.log = log;
    this.mode = 'CONNECTING'; // 'CONNECTING' -> 'RELAY' | 'P2P'
    this.rtt = null;
    this.forceRelay = new URLSearchParams(location.search).get('transport') === 'relay';
    this.ws = null;
    this.pc = null;
    this.dcCtrl = null;
    this.dcAim = null;
    this.lastSeq = 0;
    this.closed = false;
    this._pingTimer = null;
    this._peerPingTimer = null;
    this.peerRtts = [];        // last PEER_RTT_WINDOW host<->gun round trips over the live path (ms)
    this.offersMade = 0;       // test/debug: offers this side created (host only)
  }

  // Median of the recent peer round trips (ms), or null when none were measured (R101).
  get peerRtt() {
    if (!this.peerRtts.length) return null;
    const v = this.peerRtts.slice().sort((a, b) => a - b);
    return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  }

  get otherDir() { return this.role === 'host' ? 'gun->host' : 'host->gun'; }
  get myDir() { return this.role === 'host' ? 'host->gun' : 'gun->host'; }

  wsUrl() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const p = new URLSearchParams({ room: this.room, role: this.role });
    return `${proto}://${location.host}/ws?${p}`;
  }

  connect() {
    this._openWs();
    if (!this.forceRelay) this._startP2pTimer();
  }

  _openWs() {
    const ws = new WebSocket(this.wsUrl());
    this.ws = ws;
    ws.onopen = () => {
      this.log('ws open');
      if (this.mode === 'CONNECTING') this._setMode('RELAY');
      this._startPing();
    };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'joined') { this.refusals = 0; this._startPeerPing(); if (this.onJoined) this.onJoined(); }
      if (msg.type === 'joined' && !this.forceRelay) {
        if (this.role === 'gun') {
          // fresh PC, then ask the host for an offer (existing `rtc` message, kind need-offer)
          this._teardownP2P();
          this._startP2P();
          this._sendSignal({ kind: 'need-offer' });
        } else {
          // Step 6 (R100): never offer into an empty room. Say hello; a gun that is already
          // here answers with need-offer, and only then is an offer created.
          this._sendSignal({ kind: 'hello' });
        }
      }
      if (msg.type === 'relay') this._handleRelay(msg.payload);
      if (msg.type === 'pong') this.rtt = performance.now() - msg.t;
      if (msg.type === 'error' && this.onJoinError) {
        if (this.retryJoin) {
          // the gun: report why, then let onclose reconnect with a growing delay
          this.refusals++;
          this.onJoinError(String(msg.reason || 'error'), this.refusals);
        } else {
          // the host: refused join: do not retry the same room forever
          this.closed = true;
          this._stopPing();
          this.onJoinError(String(msg.reason || 'error'));
        }
      }
    };
    ws.onclose = () => {
      this._stopPing();
      this._stopPeerPing();
      if (this.closed) return;
      // automatic reconnect with backoff
      const delay = Math.min(this.refusals ? 4000 : 8000, 500 * Math.pow(1.5, Math.min(this.refusals, 6)) + Math.random() * 1000);
      this.log(`ws closed, reconnecting in ${delay | 0}ms`);
      setTimeout(() => { if (!this.closed) this._openWs(); }, delay);
    };
    ws.onerror = () => { /* close handler reconnects */ };
  }

  _setMode(m) {
    if (this.mode === m) return;
    this.mode = m;
    this.onModeChange(m);
  }

  _startP2pTimer() {
    setTimeout(() => {
      if (this.mode !== 'P2P') this.log('P2P timeout, using relay');
    }, P2P_TIMEOUT_MS);
  }

  _startPing() {
    this._stopPing();
    this._pingTimer = setInterval(() => {
      const t = performance.now();
      this._sendRaw({ type: 'ping', t }, 'ws');
    }, 1000);
  }
  _stopPing() { if (this._pingTimer) clearInterval(this._pingTimer); this._pingTimer = null; }

  // Peer round trip (R101): the existing ping/pong payloads, sent to the OTHER client over
  // the live path (P2P control channel, else the relay envelope), once a second.
  _startPeerPing() {
    this._stopPeerPing();
    this._peerPingTimer = setInterval(() => this._sendPeer({ type: 'ping', t: performance.now() }), 1000);
  }
  _stopPeerPing() { if (this._peerPingTimer) clearInterval(this._peerPingTimer); this._peerPingTimer = null; }

  _sendPeer(obj) {
    const data = JSON.stringify(obj);
    if (this.dcCtrl && this.dcCtrl.readyState === 'open') { this.dcCtrl.send(data); return true; }
    if (this.ws && this.ws.readyState === 1) { this.ws.send(JSON.stringify({ type: 'relay', payload: obj })); return true; }
    return false;
  }

  _recordPeerRtt(ms) {
    if (!Number.isFinite(ms) || ms < 0 || ms > 10000) return;
    this.peerRtts.push(ms);
    if (this.peerRtts.length > PEER_RTT_WINDOW) this.peerRtts.shift();
  }

  // ---- WebRTC ----
  _startP2P() {
    if (this.pc) return;
    try {
      this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    } catch (e) {
      this.log(`RTCPeerConnection unavailable: ${e}`);
      return;
    }
    this.pc.onicecandidate = (e) => {
      if (e.candidate) this._sendSignal({ kind: 'ice', candidate: e.candidate });
    };
    this.pc.onconnectionstatechange = () => {
      if (this.pc && ['failed', 'disconnected', 'closed'].includes(this.pc.connectionState)) {
        this._setMode('RELAY');
        this._teardownP2P();
      }
    };
    if (this.role === 'host') {
      this.dcCtrl = this.pc.createDataChannel('ghostlight-ctrl');
      this.dcAim = this.pc.createDataChannel('ghostlight-aim', { ordered: false, maxRetransmits: 0 });
      this._wireChannels();
      this.offersMade++;
      this.pc.createOffer()
        .then((offer) => this.pc.setLocalDescription(offer))
        .then(() => this._sendSignal({ kind: 'offer', sdp: this.pc.localDescription }))
        .catch((e) => this.log(`offer failed: ${e}`));
    }
    // gun side: channels arrive via ondatachannel
    this.pc.ondatachannel = (e) => {
      if (e.channel.label === 'ghostlight-ctrl') { this.dcCtrl = e.channel; this._wireChannel(this.dcCtrl, 'ctrl'); }
      if (e.channel.label === 'ghostlight-aim') { this.dcAim = e.channel; this._wireChannel(this.dcAim, 'aim'); }
    };
  }

  _teardownP2P() {
    for (const dc of [this.dcCtrl, this.dcAim]) { try { dc && dc.close(); } catch {} }
    this.dcCtrl = this.dcAim = null;
    try { this.pc && this.pc.close(); } catch {}
    this.pc = null;
  }

  _wireChannels() {
    this._wireChannel(this.dcCtrl, 'ctrl');
    this._wireChannel(this.dcAim, 'aim');
  }
  _wireChannel(dc, kind) {
    if (!dc) return;
    dc.onopen = () => {
      if (this.dcCtrl && this.dcCtrl.readyState === 'open' && this.dcAim && this.dcAim.readyState === 'open') {
        this._setMode('P2P');
      }
    };
    dc.onmessage = (ev) => this._handleRelay(JSON.parse(ev.data), true);
  }

  _sendSignal(data) {
    // _sendRaw wraps payloads in the relay envelope itself. (Steps 1-3 wrapped twice here,
    // so the server dropped every offer/answer/ICE message and P2P could never connect.)
    this._sendRaw({ type: 'rtc', data }, 'ws');
  }

  _handleRelay(payload, fromP2P = false) {
    const dir = fromP2P
      ? (this.role === 'host' ? 'gun->host' : 'host->gun')
      : (this.role === 'host' ? 'gun->host' : 'host->gun');
    const valid = validatePayload(payload, dir);
    if (!valid) return;
    if (valid.type === 'rtc' && !fromP2P) { this._handleSignal(valid.data); return; }
    if (valid.type === 'ping') { this._sendPeer({ type: 'pong', t: valid.t }); return; }
    if (valid.type === 'pong') { this._recordPeerRtt(performance.now() - valid.t); return; }
    if (valid.type === 'aim') {
      // drop stale/reordered aim packets: only newer seq accepted. A much smaller seq means
      // the phone page restarted (its counter begins at 1 again): accept and resync, or every
      // packet after a re-pair would be dropped until the new counter caught up.
      if (valid.seq <= this.lastSeq && this.lastSeq - valid.seq < 300) return;
      this.lastSeq = valid.seq;
    }
    this.onMessage(valid);
  }

  _handleSignal(data) {
    // The gun asks for an offer when it joins (it usually joins AFTER the host, whose first
    // offer had no peer and was dropped by the server). Start a fresh connection.
    if (data.kind === 'hello') {
      // the host (re)joined: a gun that is here asks for a fresh offer
      if (this.role !== 'gun' || this.forceRelay) return;
      this._teardownP2P();
      this._startP2P();
      this._sendSignal({ kind: 'need-offer' });
      return;
    }
    if (data.kind === 'need-offer') {
      if (this.role !== 'host' || this.forceRelay) return;
      this._teardownP2P();
      this._setMode('RELAY');
      this._startP2P();
      return;
    }
    if (data.kind === 'offer' && this.role === 'gun') {
      // every offer starts a fresh connection (e.g. the laptop reloaded while we were paired)
      this._teardownP2P();
      this._startP2P();
      if (!this.pc) return;
    }
    if (!this.pc) return;
    if (data.kind === 'offer' && this.role === 'gun') {
      this.pc.setRemoteDescription(data.sdp)
        .then(() => this.pc.createAnswer())
        .then((answer) => this.pc.setLocalDescription(answer))
        .then(() => this._sendSignal({ kind: 'answer', sdp: this.pc.localDescription }))
        .catch((e) => this.log(`answer failed: ${e}`));
    } else if (data.kind === 'answer' && this.role === 'host') {
      this.pc.setRemoteDescription(data.sdp).catch((e) => this.log(`answer failed: ${e}`));
    } else if (data.kind === 'ice') {
      this.pc.addIceCandidate(data.candidate).catch(() => {});
    }
  }

  // ---- sending ----
  _sendRaw(obj, path) {
    const data = JSON.stringify(obj);
    if (path === 'p2p-ctrl' && this.dcCtrl && this.dcCtrl.readyState === 'open') {
      this.dcCtrl.send(data); return true;
    }
    if (path === 'p2p-aim' && this.dcAim && this.dcAim.readyState === 'open') {
      this.dcAim.send(data); return true;
    }
    if (this.ws && this.ws.readyState === 1) {
      if (obj.type === 'ping') { this.ws.send(data); return true; }
      this.ws.send(JSON.stringify({ type: 'relay', payload: obj }));
      return true;
    }
    return false;
  }

  // payload: message object per protocol. unreliable=true may be dropped (aim stream).
  send(payload, { unreliable = false } = {}) {
    const valid = validatePayload(payload, this.myDir);
    if (!valid) return false;
    const path = unreliable
      ? (this.dcAim && this.dcAim.readyState === 'open' ? 'p2p-aim' : 'ws')
      : (this.dcCtrl && this.dcCtrl.readyState === 'open' ? 'p2p-ctrl' : 'ws');
    return this._sendRaw(valid, path);
  }

  close() {
    this.closed = true;
    this._stopPing();
    this._stopPeerPing();
    this._teardownP2P();
    try { this.ws && this.ws.close(); } catch {}
  }
}
