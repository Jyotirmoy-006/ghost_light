// Ghost Light — the dead house's parlour, drawn in code (original art, no assets).
// Two cached layers are built per resize:
//   lit     — the room as the lantern shows it (warm, detailed);
//   ambient — the same room, darkened and cooled so its mean CIE relative luminance is
//             about AMBIENT_TARGET (6%): dim, never a blank page.
// Each frame: draw ambient, then reveal `lit` (and the ghost) through the soft beam mask.

import { relativeLuminance } from '../shared/contrast.js';

// Target mean relative luminance of the displayed ambient frame (vignette + scanlines
// included). "About 6% luminance" is read PERCEPTUALLY: CIE lightness L* = 6, which is
// relative luminance Y = 0.0066. (The linear reading, Y = 0.06, was tried first and looked
// like a lit parlour; it stays available as ?ambient=0.06.) Override range 0.003..0.2.
export const AMBIENT_TARGET = (() => {
  const v = Number(new URLSearchParams(globalThis.location ? location.search : '').get('ambient'));
  return v >= 0.003 && v <= 0.2 ? v : 0.0066;
})();

function rng(seed) { let a = seed >>> 0; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }

// ----------------------------------------------------------------- room art (lit)
function drawRoom(c, W, H) {
  const r = rng(7);
  // wall: faded wallpaper, warm grey-green
  const wall = c.createLinearGradient(0, 0, 0, H * 0.62);
  wall.addColorStop(0, '#5d5a48'); wall.addColorStop(1, '#4e4b3b');
  c.fillStyle = wall; c.fillRect(0, 0, W, H * 0.62);
  // damask: soft lozenge pattern (low contrast)
  c.strokeStyle = 'rgba(30,28,20,0.18)'; c.lineWidth = Math.max(1, H * 0.0015);
  const s = H * 0.07;
  for (let y = H * 0.17; y < H * 0.62; y += s) {
    for (let x = (Math.floor(y / s) % 2) * s / 2; x < W; x += s) {
      c.beginPath();
      c.moveTo(x, y - s * 0.32); c.quadraticCurveTo(x + s * 0.2, y, x, y + s * 0.32);
      c.quadraticCurveTo(x - s * 0.2, y, x, y - s * 0.32); c.stroke();
    }
  }
  // water stains and peeling paper
  for (let i = 0; i < 9; i++) {
    const x = r() * W, y = H * (0.18 + r() * 0.4), rad = H * (0.04 + r() * 0.1);
    const g = c.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(36,32,22,0.35)'); g.addColorStop(1, 'rgba(36,32,22,0)');
    c.fillStyle = g; c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // cornice + picture rail
  c.fillStyle = '#3b3427'; c.fillRect(0, 0, W, H * 0.045);
  c.fillStyle = '#6b6350'; c.fillRect(0, H * 0.045, W, H * 0.006);
  c.fillStyle = '#433b2d'; c.fillRect(0, H * 0.16, W, H * 0.012);
  // wainscot
  c.fillStyle = '#3e2d20'; c.fillRect(0, H * 0.62, W, H * 0.26);
  c.fillStyle = '#5a4430'; c.fillRect(0, H * 0.62, W, H * 0.01);
  const pw = H * 0.24;
  for (let x = H * 0.03; x < W; x += pw) {
    c.strokeStyle = 'rgba(20,14,9,0.6)'; c.lineWidth = Math.max(1, H * 0.003);
    c.strokeRect(x, H * 0.66, pw - H * 0.05, H * 0.18);
    c.strokeStyle = 'rgba(110,84,58,0.35)'; c.lineWidth = Math.max(1, H * 0.0015);
    c.strokeRect(x + H * 0.004, H * 0.664, pw - H * 0.058, H * 0.172);
  }
  // skirting + floorboards in perspective
  c.fillStyle = '#2c2018'; c.fillRect(0, H * 0.88, W, H * 0.015);
  const floor = c.createLinearGradient(0, H * 0.895, 0, H);
  floor.addColorStop(0, '#3a2a1c'); floor.addColorStop(1, '#2a1e14');
  c.fillStyle = floor; c.fillRect(0, H * 0.895, W, H * 0.105);
  c.strokeStyle = 'rgba(15,10,6,0.55)'; c.lineWidth = Math.max(1, H * 0.002);
  for (let i = -12; i <= 12; i++) {
    c.beginPath(); c.moveTo(W / 2 + i * W * 0.035, H * 0.895); c.lineTo(W / 2 + i * W * 0.11, H); c.stroke();
  }

  // tall window (moonlight), left of centre
  const wx = W * 0.25, wy = H * 0.21, ww = W * 0.12, wh = H * 0.36;
  c.fillStyle = '#2b2219'; c.fillRect(wx - H * 0.02, wy - H * 0.02, ww + H * 0.04, wh + H * 0.05);
  const pane = c.createLinearGradient(wx, wy, wx + ww, wy + wh);
  pane.addColorStop(0, '#3e5058'); pane.addColorStop(0.6, '#26343a'); pane.addColorStop(1, '#1a2327');
  c.fillStyle = pane; c.fillRect(wx, wy, ww, wh);
  c.fillStyle = 'rgba(200,220,215,0.10)'; // the moon, behind dirty glass
  c.beginPath(); c.arc(wx + ww * 0.68, wy + wh * 0.25, H * 0.035, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#2b2219';
  c.fillRect(wx + ww / 2 - H * 0.006, wy, H * 0.012, wh);
  c.fillRect(wx, wy + wh * 0.45 - H * 0.006, ww, H * 0.012);
  // torn curtain
  c.fillStyle = '#4a1f1f';
  c.beginPath(); c.moveTo(wx - H * 0.03, wy - H * 0.03);
  c.quadraticCurveTo(wx + ww * 0.2, wy + wh * 0.4, wx + ww * 0.05, wy + wh + H * 0.04);
  c.lineTo(wx - H * 0.04, wy + wh + H * 0.04); c.closePath(); c.fill();

  // portrait in an oval frame, centre
  const px = W * 0.5, py = H * 0.34, prx = H * 0.085, pry = H * 0.11;
  c.fillStyle = '#5b4526'; c.beginPath(); c.ellipse(px, py, prx * 1.22, pry * 1.18, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#2a2218'; c.beginPath(); c.ellipse(px, py, prx, pry, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#3a3226'; // a sitter with no face
  c.beginPath(); c.ellipse(px, py - pry * 0.25, prx * 0.38, pry * 0.34, 0, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.ellipse(px, py + pry * 0.75, prx * 0.8, pry * 0.5, 0, Math.PI, 0); c.fill();
  // side table with an unlit candle stub under the portrait
  c.fillStyle = '#33251a'; c.fillRect(px - H * 0.12, H * 0.6, H * 0.24, H * 0.02);
  c.fillRect(px - H * 0.1, H * 0.62, H * 0.015, H * 0.2); c.fillRect(px + H * 0.085, H * 0.62, H * 0.015, H * 0.2);
  c.fillStyle = '#b8ad90'; c.fillRect(px - H * 0.008, H * 0.565, H * 0.016, H * 0.035);

  // door, right of centre, slightly ajar (a dark gap)
  const dx = W * 0.64, dy = H * 0.2, dw = W * 0.11, dh = H * 0.68;
  c.fillStyle = '#2a1f16'; c.fillRect(dx - H * 0.015, dy - H * 0.015, dw + H * 0.03, dh + H * 0.015);
  c.fillStyle = '#463324'; c.fillRect(dx, dy, dw, dh);
  c.fillStyle = '#070606'; c.fillRect(dx + dw - H * 0.012, dy, H * 0.012, dh);
  c.strokeStyle = 'rgba(20,14,9,0.55)'; c.lineWidth = Math.max(1, H * 0.003);
  for (const [fy, fh] of [[0.05, 0.25], [0.36, 0.27]]) {
    c.strokeRect(dx + dw * 0.14, dy + dh * fy, dw * 0.72 - H * 0.012, dh * fh);
  }
  c.fillStyle = '#8a7240'; c.beginPath(); c.arc(dx + dw * 0.18, dy + dh * 0.55, H * 0.008, 0, Math.PI * 2); c.fill();

  // cobwebs hanging from the cornice between the top seals
  c.strokeStyle = 'rgba(200,196,180,0.16)'; c.lineWidth = 1;
  for (const cx of [W * 0.42, W * 0.58]) {
    for (let i = 0; i < 6; i++) {
      c.beginPath(); c.moveTo(cx, H * 0.05);
      c.quadraticCurveTo(cx + (i - 2.5) * H * 0.02, H * 0.09, cx + (i - 2.5) * H * 0.035, H * 0.12); c.stroke();
    }
    for (let k = 1; k <= 3; k++) {
      c.beginPath(); c.moveTo(cx - k * H * 0.025, H * 0.05 + k * H * 0.018);
      c.quadraticCurveTo(cx, H * 0.06 + k * H * 0.025, cx + k * H * 0.025, H * 0.05 + k * H * 0.018); c.stroke();
    }
  }
  // cracks in the plaster
  c.strokeStyle = 'rgba(20,18,12,0.5)'; c.lineWidth = Math.max(1, H * 0.0015);
  for (let i = 0; i < 4; i++) {
    let x = W * (0.3 + r() * 0.4), y = H * (0.18 + r() * 0.1);
    c.beginPath(); c.moveTo(x, y);
    for (let k = 0; k < 7; k++) { x += (r() - 0.5) * H * 0.04; y += H * (0.01 + r() * 0.02); c.lineTo(x, y); }
    c.stroke();
  }
}

// mean relative luminance of a canvas, sampled on a small copy
function meanLuminance(src) {
  const sw = 96, sh = Math.max(1, Math.round(96 * src.height / src.width));
  const t = document.createElement('canvas'); t.width = sw; t.height = sh;
  const tc = t.getContext('2d', { willReadFrequently: true });
  tc.drawImage(src, 0, 0, sw, sh);
  const d = tc.getImageData(0, 0, sw, sh).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += relativeLuminance([d[i], d[i + 1], d[i + 2]]);
  return sum / (d.length / 4);
}

function buildAmbient(lit, factor) {
  const a = document.createElement('canvas'); a.width = lit.width; a.height = lit.height;
  const c = a.getContext('2d');
  c.drawImage(lit, 0, 0);
  c.globalCompositeOperation = 'multiply';
  const v = Math.round(255 * factor);
  c.fillStyle = `rgb(${Math.round(v * 0.86)},${Math.round(v * 0.94)},${v})`; // cool, moonlit
  c.fillRect(0, 0, a.width, a.height);
  c.globalCompositeOperation = 'source-over';
  return a;
}

export class Room {
  constructor() {
    this.lit = null; this.ambient = null; this.ambientLuminance = null;
    this.beam = document.createElement('canvas');
  }

  // post(ctx): draws the static screen effects (vignette + scanlines) so the ambient level is
  // calibrated against the frame the player actually sees, not the bare room layer.
  resize(W, H, post = null) {
    this.W = W; this.H = H;
    const raw = document.createElement('canvas'); raw.width = W; raw.height = H;
    drawRoom(raw.getContext('2d'), W, H);
    // lit layer: the room as the lantern shows it — brighter and warmer than the raw art
    const lit = document.createElement('canvas'); lit.width = W; lit.height = H;
    const lc = lit.getContext('2d');
    lc.filter = 'brightness(1.9) contrast(1.05)';
    lc.drawImage(raw, 0, 0);
    lc.filter = 'none';
    lc.globalCompositeOperation = 'multiply';
    lc.fillStyle = 'rgb(255,226,184)'; lc.fillRect(0, 0, W, H);
    lc.globalCompositeOperation = 'source-over';
    this.lit = lit;
    // composite as displayed: ambient + static effects
    const shown = (factor) => {
      const a = buildAmbient(lit, factor);
      if (post) post(a.getContext('2d'));
      return a;
    };
    // calibrate the ambient darkening to the luminance target (bisection)
    let lo = 0.005, hi = 1, best = 0.5;
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) / 2;
      best = mid;
      if (meanLuminance(shown(mid)) > AMBIENT_TARGET) hi = mid; else lo = mid;
    }
    this.ambientFactor = best;
    this.ambient = buildAmbient(lit, best);
    this.ambientLuminance = meanLuminance(shown(best)); // reported in the debug overlay
    this._buildBeamCache();
  }

  // Cached per resize (R81): one beam canvas at the MAXIMUM beam size (never resized per
  // frame), one soft mask and one warm glow sprite, drawn scaled to the current radius.
  _buildBeamCache() {
    const H = this.H;
    const maxR = Math.ceil(H * 0.36);                    // > 0.30 H * max flicker
    this.maxR = maxR;
    this.beam.width = this.beam.height = maxR * 2 + 4;
    const mk = (size, stops) => {
      const c = document.createElement('canvas'); c.width = c.height = size;
      const x = c.getContext('2d'), g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      for (const [o, col] of stops) g.addColorStop(o, col);
      x.fillStyle = g; x.fillRect(0, 0, size, size); return c;
    };
    this.mask = mk(256, [[0, 'rgba(0,0,0,1)'], [0.55, 'rgba(0,0,0,0.85)'], [1, 'rgba(0,0,0,0)']]);
    this.glow = mk(256, [[0, 'rgba(240,180,90,1)'], [1, 'rgba(240,180,90,0)']]);
  }

  // Reveal the lit room (and whatever drawInBeam paints) through a soft light at (cx, cy).
  _reveal(ctx, cx, cy, R, drawInBeam, warmth = 0.12) {
    R = Math.min(R, this.maxR);
    const size = Math.ceil(R * 2) + 2;
    const bc = this.beam.getContext('2d');
    const sx = Math.round(cx - R), sy = Math.round(cy - R);
    bc.globalCompositeOperation = 'source-over';
    bc.clearRect(0, 0, size + 2, size + 2);
    bc.drawImage(this.lit, sx, sy, size, size, 0, 0, size, size);
    if (drawInBeam) drawInBeam(bc, sx, sy);
    bc.globalCompositeOperation = 'destination-in';
    bc.drawImage(this.mask, cx - sx - R, cy - sy - R, R * 2, R * 2);
    // everything outside the mask square must also be cleared
    bc.clearRect(size, 0, this.beam.width - size, this.beam.height);
    bc.clearRect(0, size, size, this.beam.height - size);
    bc.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.beam, 0, 0, size, size, sx, sy, size, size);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = warmth;
    ctx.drawImage(this.glow, cx - R, cy - R, R * 2, R * 2);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // Portrait eyes: two faint glints on the faceless sitter, drawn in the beam layer only
  // (so they are seen only when the light is on the portrait); they follow the lantern.
  drawPortraitEyes(bc, ox, oy, aim, t) {
    const { W, H } = this;
    const px = W * 0.5, py = H * 0.34 - H * 0.11 * 0.25;
    if (!aim) return;
    const d = Math.hypot(aim.x * W - px, aim.y * H - py);
    if (d > H * 0.3) return;
    const lx = Math.max(-1, Math.min(1, (aim.x * W - px) / (H * 0.3))), ly = Math.max(-1, Math.min(1, (aim.y * H - py) / (H * 0.3)));
    bc.globalAlpha = 0.55 * (1 - d / (H * 0.3)) * (0.85 + 0.15 * Math.sin(t * 1.3));
    bc.fillStyle = '#e8f6ee';
    for (const s of [-1, 1]) {
      bc.beginPath();
      bc.arc(px + s * H * 0.012 + lx * H * 0.004 - ox, py + ly * H * 0.003 - oy, H * 0.0035, 0, Math.PI * 2);
      bc.fill();
    }
    bc.globalAlpha = 1;
  }

  // Play frame. aim: {x,y} normalised or null; beamRpx: beam radius in px.
  render(ctx, aim, beamRpx, drawInBeam) {
    const { W, H } = this;
    ctx.drawImage(this.ambient, 0, 0);
    if (!aim) return;
    this._reveal(ctx, aim.x * W, aim.y * H, beamRpx, drawInBeam);
  }

  // Title / pairing backdrop: ambient room + a small candle glow at (cx, cy) px.
  renderCandleLit(ctx, cx, cy, flicker) {
    ctx.drawImage(this.ambient, 0, 0);
    if (cx == null) return;
    this._reveal(ctx, cx, cy, this.H * 0.22 * flicker, null, 0.10);
  }
}

// Candle flame for the title card (its own small canvas). flicker in ~[0.9, 1.05].
export function drawCandle(canvas, t, flicker) {
  const c = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  c.clearRect(0, 0, w, h);
  const bx = w / 2, by = h * 0.62;
  c.fillStyle = '#b8ad90'; c.fillRect(bx - w * 0.08, by, w * 0.16, h * 0.34);          // wax
  c.fillStyle = '#2a2218'; c.fillRect(bx - 1, by - h * 0.04, 2, h * 0.05);           // wick
  const fh = h * 0.26 * flicker, sway = Math.sin(t * 3.1) * w * 0.015 * (flicker !== 1 ? 1 : 0);
  const glow = c.createRadialGradient(bx, by - fh * 0.5, 0, bx, by - fh * 0.5, h * 0.45);
  glow.addColorStop(0, 'rgba(240,180,90,0.28)'); glow.addColorStop(1, 'rgba(240,180,90,0)');
  c.fillStyle = glow; c.fillRect(0, 0, w, h);
  const fl = c.createLinearGradient(0, by - fh, 0, by);
  fl.addColorStop(0, 'rgba(255,240,200,0.0)'); fl.addColorStop(0.35, 'rgba(255,214,140,0.95)'); fl.addColorStop(1, 'rgba(240,150,60,0.9)');
  c.fillStyle = fl;
  c.beginPath(); c.moveTo(bx, by - fh);
  c.quadraticCurveTo(bx + w * 0.09 + sway, by - fh * 0.35, bx, by - h * 0.01);
  c.quadraticCurveTo(bx - w * 0.09 + sway, by - fh * 0.35, bx, by - fh); c.fill();
}
