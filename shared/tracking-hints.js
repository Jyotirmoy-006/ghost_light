// Ghost Light — plain-language tracking hints for the phone (pure, Step 6, R103).
// Computed only from real per-frame measurements: which seals were accepted, how big they
// are in camera pixels, and how long detection took. Never guesses beyond those numbers.

export const MIN_SEAL_PX = 31;     // below this the marker cells are too small to decode reliably
export const SLOW_DETECT_MS = 60;  // slower than this the aim updates under ~16 Hz

// Mean side length (camera px) of one marker's 4 corners.
export function sealSidePx(corners) {
  if (!Array.isArray(corners) || corners.length !== 4) return NaN;
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return NaN;
    s += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return s / 4;
}

// m: { accepted: [{id, hd, corners}], rejected (count of raw detections not accepted),
//      detectionMs, highRes, aimLive }
// Returns { hints: [{id, text}], minSidePx } ordered by priority (most useful first).
export function trackingHints(m = {}) {
  const accepted = Array.isArray(m.accepted) ? m.accepted : [];
  const sizes = accepted.map((a) => sealSidePx(a && a.corners)).filter(Number.isFinite);
  const minSidePx = sizes.length ? Math.min(...sizes) : null;
  const hints = [];
  const n = accepted.length;
  const rejected = Number.isFinite(m.rejected) && m.rejected > 0 ? m.rejected : 0;
  if (n === 0) {
    hints.push({ id: 'none', text: rejected ? 'Seals seen but not read: reduce glare (dim the seals) or hold steady' : 'No seals visible: point the phone at the laptop screen' });
  } else if (n === 1) {
    hints.push({ id: 'one', text: 'Only 1 seal visible: face the screen / reduce glare' });
  }
  if (minSidePx != null && minSidePx < MIN_SEAL_PX) hints.push({ id: 'small', text: `Move closer: seals are ${Math.round(minSidePx)} px (need ${MIN_SEAL_PX}+)` });
  if (Number.isFinite(m.detectionMs) && m.detectionMs > SLOW_DETECT_MS) {
    hints.push({ id: 'slow', text: m.highRes ? `Slow (${Math.round(m.detectionMs)} ms): try standard resolution (HD OFF)` : `Slow detection (${Math.round(m.detectionMs)} ms): close other apps` });
  }
  return { hints, minSidePx };
}
