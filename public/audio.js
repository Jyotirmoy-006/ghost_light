// Ghost Light — all audio is synthesised with Web Audio (no samples).
// Audio only starts after an explicit user action (start button / Enter the house).

export class GhostAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this._master = null;
    this._whisperBus = null;
    this._heartTimer = 0;
    this._heartInterval = 1.1; // seconds between beats
  }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this._master = this.ctx.createGain();
    this._master.gain.value = this.muted ? 0 : 0.8;
    this._master.connect(this.ctx.destination);
    this._whisperBus = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : this.ctx.createGain();
    this._whisperBus.connect(this._master);
  }

  setMuted(m) { this.muted = m; if (this._master) this._master.gain.value = m ? 0 : 0.8; }

  now() { return this.ctx ? this.ctx.currentTime : 0; }

  _noiseBuffer(seconds = 1) {
    this._noise = this._noise || new Map();          // built once per duration, then reused
    if (this._noise.has(seconds)) return this._noise.get(seconds);
    const b = this._makeNoise(seconds);
    this._noise.set(seconds, b);
    return b;
  }

  _makeNoise(seconds) {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // Panned whisper: noise burst through a band-pass. pan in [-1, 1].
  whisper(pan = 0) {
    if (!this.ctx) return;
    const t = this.now();
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.6);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 900 + Math.random() * 700; bp.Q.value = 6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    src.connect(bp).connect(g);
    if (this._whisperBus.pan) this._whisperBus.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(this._whisperBus);
    src.start(t);
    src.stop(t + 0.6);
  }

  // Heartbeat: low kick pair (thump-thump). Called from the render loop with dt.
  // intensity 0..1 (closer ghost = quicker + louder).
  heartbeat(dt, intensity) {
    if (!this.ctx || this.muted) return;
    this._heartTimer += dt;
    const interval = 1.1 - 0.55 * Math.max(0, Math.min(1, intensity));
    if (this._heartTimer < interval) return;
    this._heartTimer = 0;
    const t = this.now();
    const vol = 0.12 + 0.3 * Math.max(0, Math.min(1, intensity));
    const beat = (delay, v) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(58, t + delay);
      o.frequency.exponentialRampToValueAtTime(40, t + delay + 0.09);
      g.gain.setValueAtTime(v, t + delay);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.14);
      o.connect(g).connect(this._master);
      o.start(t + delay);
      o.stop(t + delay + 0.2);
    };
    beat(0, vol);
    beat(0.16, vol * 0.6);
  }

  // Dissolve cry: descending FM tone.
  cry(type = 'wisp') {
    const base = type === 'shade' ? 330 : type === 'lurker' ? 470 : 660; // deeper for bigger souls
    if (!this.ctx) return;
    const t = this.now();
    const o = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(base, t);
    o.frequency.exponentialRampToValueAtTime(base * 0.14, t + 0.9);
    mod.frequency.value = 38;
    modGain.gain.setValueAtTime(180, t);
    modGain.gain.exponentialRampToValueAtTime(1, t + 0.9);
    mod.connect(modGain).connect(o.frequency);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.95);
    o.connect(g).connect(this._master);
    o.start(t); mod.start(t);
    o.stop(t + 1); mod.stop(t + 1);
  }

  // A struck Shade: a short, low, wavering moan.
  moan() {
    if (!this.ctx) return;
    const t = this.now();
    const o = this.ctx.createOscillator(), vib = this.ctx.createOscillator(), vg = this.ctx.createGain(), g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(95, t + 0.5);
    vib.frequency.value = 7; vg.gain.value = 9;
    vib.connect(vg).connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    o.connect(g).connect(this._master);
    o.start(t); vib.start(t); o.stop(t + 0.6); vib.stop(t + 0.6);
  }

  // A Lurker reached the flame: a breathy hiss as the wick gutters.
  snuff() {
    if (!this.ctx) return;
    const t = this.now();
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.9);
    const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
    src.connect(hp).connect(g).connect(this._master);
    src.start(t); src.stop(t + 0.9);
  }

  // Dry trigger click / miss feedback.
  click() {
    if (!this.ctx) return;
    const t = this.now();
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'square'; o.frequency.value = 220;
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g).connect(this._master);
    o.start(t); o.stop(t + 0.06);
  }
}
