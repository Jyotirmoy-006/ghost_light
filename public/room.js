// Ghost Light — the dead house's parlour. Layout, furniture, lighting and every detail are
// drawn in code; since Step 5 the wall, panelling and floor surfaces use three bundled CC0
// photo textures (Poly Haven) when they load, with the code-drawn surfaces as fallback.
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

// ----------------------------------------------------------------- textures (Step 5, R95)
// CC0 photo textures from Poly Haven (credits in THIRD_PARTY_NOTICES.md), resized to 512 px
// and served from this origin. If any fails to load, the code-drawn surfaces are used.
export const TEXTURES = Object.freeze({ wallpaper: '/textures/wallpaper.jpg', panel: '/textures/panel.jpg', floor: '/textures/floor.jpg' });

export async function loadTextures() {
  const out = {};
  await Promise.all(Object.entries(TEXTURES).map(async ([k, url]) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    out[k] = img;
  }));
  return out;
}

// Fill a rect with a texture tiled at `tile` px, multiplied by a tint (rgb string).
function texFill(c, img, x, y, w, h, tile, tint, ox = 0, oy = 0) {
  const p = c.createPattern(img, 'repeat');
  const k = tile / img.width;
  p.setTransform(new DOMMatrix().translateSelf(ox, oy).scaleSelf(k, k));
  c.fillStyle = p; c.fillRect(x, y, w, h);
  if (tint) {
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = tint; c.fillRect(x, y, w, h);
    c.globalCompositeOperation = 'source-over';
  }
}

// Floorboards in perspective: one horizontal strip per 2 px row, scaled by depth (built
// once per resize, never per frame).
function perspectiveFloor(c, img, W, H, y0) {
  const hy = H * 0.5;                       // horizon (eye height)
  const p = c.createPattern(img, 'repeat');
  for (let y = y0; y < H; y += 2) {
    const s = (y + 1 - hy) / (H - hy);      // 1 at the bottom edge, smaller toward the wall
    const k = (H * 0.5 * s) / img.width;    // one tile = half the screen height at the front
    const depth = (H * 0.5) / s;            // distance along the floor, in tile pixels
    p.setTransform(new DOMMatrix().translateSelf(W / 2, y - (depth % (H * 0.5)) * s).scaleSelf(k, k));
    c.fillStyle = p; c.fillRect(0, y, W, 2);
  }
}

// Soft dark band (ambient occlusion) along an edge: from (x0,y0) to (x1,y1), alpha a.
function aoBand(c, x0, y0, x1, y1, a, rect) {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.fillRect(rect[0], rect[1], rect[2], rect[3]);
}

// ----------------------------------------------------------------- room art (lit)
function drawRoom(c, W, H, tex = null) {
  const r = rng(7);
  if (tex) {
    // wall: decrepit wallpaper, cooled toward a faded grey-green
    texFill(c, tex.wallpaper, 0, 0, W, H * 0.62, H * 0.42, 'rgb(176,178,150)');
  } else {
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
  if (tex) {
    // the photo panelling is very dark: lift it (screen) before the warm tint so its carving
    // still reads in the dim ambient light
    texFill(c, tex.panel, 0, H * 0.62, W, H * 0.26, H * 0.78, null, 0, H * 0.62);
    c.globalCompositeOperation = 'screen';
    c.fillStyle = 'rgb(58,44,32)'; c.fillRect(0, H * 0.62, W, H * 0.26);
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#5a4430'; c.fillRect(0, H * 0.62, W, H * 0.01);
    c.fillStyle = 'rgba(255,220,170,0.10)'; c.fillRect(0, H * 0.62, W, H * 0.003); // rail highlight
  } else {
  c.fillStyle = '#3e2d20'; c.fillRect(0, H * 0.62, W, H * 0.26);
  c.fillStyle = '#5a4430'; c.fillRect(0, H * 0.62, W, H * 0.01);
  const pw = H * 0.24;
  for (let x = H * 0.03; x < W; x += pw) {
    c.strokeStyle = 'rgba(20,14,9,0.6)'; c.lineWidth = Math.max(1, H * 0.003);
    c.strokeRect(x, H * 0.66, pw - H * 0.05, H * 0.18);
    c.strokeStyle = 'rgba(110,84,58,0.35)'; c.lineWidth = Math.max(1, H * 0.0015);
    c.strokeRect(x + H * 0.004, H * 0.664, pw - H * 0.058, H * 0.172);
  }
  }
  // skirting + floorboards in perspective
  c.fillStyle = '#2c2018'; c.fillRect(0, H * 0.88, W, H * 0.015);
  if (tex) {
    perspectiveFloor(c, tex.floor, W, H, Math.floor(H * 0.895));
    // the floor darkens toward the wall (distance + occlusion)
    aoBand(c, 0, H * 0.895, 0, H * 0.96, 0.55, [0, H * 0.895, W, H * 0.105]);
  } else {
  const floor = c.createLinearGradient(0, H * 0.895, 0, H);
  floor.addColorStop(0, '#3a2a1c'); floor.addColorStop(1, '#2a1e14');
  c.fillStyle = floor; c.fillRect(0, H * 0.895, W, H * 0.105);
  c.strokeStyle = 'rgba(15,10,6,0.55)'; c.lineWidth = Math.max(1, H * 0.002);
  for (let i = -12; i <= 12; i++) {
    c.beginPath(); c.moveTo(W / 2 + i * W * 0.035, H * 0.895); c.lineTo(W / 2 + i * W * 0.11, H); c.stroke();
  }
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
  bakeLighting(c, W, H);
  drawChandelier(c, W, H);
}

// Baked lighting (R95): contact shadows and occlusion where surfaces meet, so the room reads
// as a space rather than a flat painting. Drawn once per resize.
function bakeLighting(c, W, H) {
  aoBand(c, 0, H * 0.051, 0, H * 0.14, 0.45, [0, H * 0.051, W, H * 0.09]);          // under the cornice
  aoBand(c, 0, H * 0.63, 0, H * 0.67, 0.35, [0, H * 0.63, W, H * 0.04]);           // under the dado rail
  aoBand(c, 0, H * 0.88, 0, H * 0.84, 0.4, [0, H * 0.84, W, H * 0.04]);            // above the skirting
  aoBand(c, 0, 0, W * 0.12, 0, 0.55, [0, 0, W * 0.12, H]);                         // left corner
  aoBand(c, W, 0, W * 0.88, 0, 0.55, [W * 0.88, 0, W * 0.12, H]);                  // right corner
  // contact shadow under the side table and the door
  const sh = (x, y, rx, ry, a) => {
    c.save(); c.translate(x, y); c.scale(1, ry / rx);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, rx, 0, Math.PI * 2); c.fill(); c.restore();
  };
  sh(W * 0.5, H * 0.83, H * 0.17, H * 0.03, 0.55);
  sh(W * 0.5, H * 0.62, H * 0.16, H * 0.05, 0.3);                                  // table top on the panelling
  sh(W * 0.695, H * 0.9, W * 0.08, H * 0.02, 0.5);                                 // door sill
  // the portrait casts a soft shadow down-right on the wallpaper
  sh(W * 0.5 + H * 0.012, H * 0.35 + H * 0.014, H * 0.12, H * 0.14, 0.28);
}

// A dead chandelier hangs from the cornice between the top wards (centre column).
function drawChandelier(c, W, H) {
  const cx = W * 0.5, top = H * 0.045, y = H * 0.135, rw = H * 0.075;
  c.strokeStyle = '#1e1710'; c.lineWidth = Math.max(1, H * 0.003);
  c.beginPath(); c.moveTo(cx, top); c.lineTo(cx, y - H * 0.02); c.stroke();               // chain
  for (let i = 0; i < 5; i++) {                                                            // links
    c.beginPath(); c.ellipse(cx, top + H * 0.012 + i * H * 0.013, H * 0.003, H * 0.006, 0, 0, Math.PI * 2); c.stroke();
  }
  c.fillStyle = '#2a2016';
  c.beginPath(); c.ellipse(cx, y, H * 0.02, H * 0.012, 0, 0, Math.PI * 2); c.fill();     // boss
  c.lineWidth = Math.max(1, H * 0.004);
  for (let i = 0; i < 6; i++) {                                                            // curled arms
    const a = (i / 6) * Math.PI * 2 + 0.3, ex = cx + Math.cos(a) * rw, ey = y + Math.sin(a) * rw * 0.22;
    c.beginPath(); c.moveTo(cx, y);
    c.quadraticCurveTo(cx + Math.cos(a) * rw * 0.6, y + H * 0.03, ex, ey);
    c.stroke();
    c.fillStyle = '#2a2016'; c.fillRect(ex - H * 0.006, ey - H * 0.004, H * 0.012, H * 0.005); // drip cup
    c.fillStyle = '#9a917a'; c.fillRect(ex - H * 0.003, ey - H * 0.018, H * 0.006, H * 0.014); // candle stub
  }
  // cobweb strands draped from the arms
  c.strokeStyle = 'rgba(200,196,180,0.13)'; c.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const a0 = (i / 6) * Math.PI * 2 + 0.3, a1 = ((i + 1) / 6) * Math.PI * 2 + 0.3;
    c.beginPath();
    c.moveTo(cx + Math.cos(a0) * rw, y + Math.sin(a0) * rw * 0.22);
    c.quadraticCurveTo(cx + Math.cos((a0 + a1) / 2) * rw * 0.9, y + H * 0.05, cx + Math.cos(a1) * rw, y + Math.sin(a1) * rw * 0.22);
    c.stroke();
  }
}

// Moonlight through the window (R95): a cool, soft shaft added on top of the AMBIENT layer
// (so it is seen in the dark). The ambient calibration includes it.
function drawMoonShaft(c, W, H) {
  const wx = W * 0.25, wy = H * 0.21, ww = W * 0.12, wh = H * 0.36;
  c.save();
  c.globalCompositeOperation = 'screen';
  const g = c.createLinearGradient(wx, wy, wx + W * 0.2, H);
  g.addColorStop(0, 'rgba(120,150,170,0.16)'); g.addColorStop(1, 'rgba(120,150,170,0)');
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(wx, wy); c.lineTo(wx + ww, wy);
  c.lineTo(wx + ww + W * 0.2, H); c.lineTo(wx + W * 0.06, H);
  c.closePath(); c.fill();
  // the glass itself glows faintly
  c.fillStyle = 'rgba(120,150,170,0.10)';
  c.fillRect(wx, wy, ww, wh);
  c.restore();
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
  // moonlight scales with the same factor (stays proportionate at any ambient target)
  c.globalAlpha = Math.min(1, factor * 6);
  drawMoonShaft(c, a.width, a.height);
  c.globalAlpha = 1;
  return a;
}

export class Room {
  constructor() {
    this.lit = null; this.ambient = null; this.ambientLuminance = null;
    this.beam = document.createElement('canvas');
    this.textures = null;   // set by setTextures() once loaded (R95)
  }

  setTextures(t) { this.textures = t || null; }

  // post(ctx): draws the static screen effects (vignette + scanlines) so the ambient level is
  // calibrated against the frame the player actually sees, not the bare room layer.
  resize(W, H, post = null) {
    this.W = W; this.H = H;
    const raw = document.createElement('canvas'); raw.width = W; raw.height = H;
    drawRoom(raw.getContext('2d'), W, H, this.textures);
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
    const maxR = Math.ceil(H * 0.5);                     // > 0.30 H x flicker x lens x Wide Wick (Step 5)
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
