// Ghost Light — corner-seal configuration, layout and marker acceptance policy.
// Pure logic shared by host (layout), gun (acceptance) and tests. No DOM, no Node APIs.

// Dictionaries available in the installed js-aruco2 (2.0.0). ARUCO is 25-bit (5x5 inner
// grid, 1023 codes): the nearest available to ARUCO_4X4_1000, which js-aruco2 does not ship.
// maxHamming: acceptance threshold chosen from the synthetic comparison (see README table).
export const DICTIONARIES = {
  ARUCO_MIP_36h12: { bits: 36, maxHamming: 4 },
  ARUCO: { bits: 25, maxHamming: 0 },
};
// Default chosen by measurement: MIP_36h12 solved >= ARUCO in every cell of the
// comparison at 1 m and 30 deg (720p and 1080p, clean/blur/noise/stress).
export const DEFAULT_DICTIONARY = 'ARUCO_MIP_36h12';

export function isDictionary(name) {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(DICTIONARIES, name);
}

export const SEAL_IDS = [10, 40, 70, 100]; // TL, TR, BL, BR (valid in both dictionaries)
export const SEAL_SIZE_H = 0.22;           // marker side: 22% of viewport height
export const SEAL_QUIET_FRAC = 0.25;       // white quiet zone each side, fraction of side
                                           // (0.25 measured: 720p reliable to 1.5 m @30deg;
                                           //  0.15 failed from 1.25 m — see README table)
export const SEAL_MARGIN_H = 0.04;         // gap from screen edge to the quiet zone

// Seal layout for a viewport aspect (w/h). All seal coordinates are screen-normalised.
// corners: black marker square TL, TR, BR, BL. outer: quiet-zone rectangle.
export function sealLayout(aspect, { size = SEAL_SIZE_H, quietFrac = SEAL_QUIET_FRAC,
  margin = SEAL_MARGIN_H, ids = SEAL_IDS } = {}) {
  const quiet = quietFrac * size;
  const x0 = margin + quiet, y0 = margin + quiet;
  const x1 = aspect - margin - quiet - size, y1 = 1 - margin - quiet - size;
  const anchors = [[ids[0], x0, y0], [ids[1], x1, y0], [ids[2], x0, y1], [ids[3], x1, y1]];
  return anchors.map(([id, hx, hy]) => ({
    id,
    corners: [
      { x: hx / aspect, y: hy }, { x: (hx + size) / aspect, y: hy },
      { x: (hx + size) / aspect, y: hy + size }, { x: hx / aspect, y: hy + size },
    ],
    outer: { x: (hx - quiet) / aspect, y: hy - quiet, w: (size + 2 * quiet) / aspect, h: size + 2 * quiet },
  }));
}

// Extent of the seal-occupied band from each edge, in viewport-height units.
export function sealExtentH({ size = SEAL_SIZE_H, quietFrac = SEAL_QUIET_FRAC, margin = SEAL_MARGIN_H } = {}) {
  return margin + size * (1 + 2 * quietFrac);
}

// Acceptance policy (gun + tests): known seal ids only, hamming within the dictionary's
// threshold, one marker per id (lowest hamming wins; ties keep the first). Returns
// correspondences {cam, screen} for the solver, plus the accepted markers.
// markers: [{id, hd|hammingDistance, corners:[4x{x,y}]}]; seals: Map|Array of {id, corners}.
function fourPoints(c) {
  if (!Array.isArray(c) || c.length !== 4) return null;
  for (const p of c) {
    if (!p || typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  }
  return c;
}

export function acceptMarkers(markers, seals, dictName = DEFAULT_DICTIONARY) {
  const none = { accepted: [], pairs: [] };
  const maxH = isDictionary(dictName) ? DICTIONARIES[dictName].maxHamming : -1;
  if (!Array.isArray(markers) || maxH < 0) return none;
  // known seal table: id -> 4 screen corners (Map of id->corners, or array of {id, corners})
  const known = new Map();
  if (seals instanceof Map) {
    for (const [id, c] of seals) { const pts = fourPoints(c); if (Number.isInteger(id) && pts) known.set(id, pts); }
  } else if (Array.isArray(seals)) {
    for (const s of seals) { const pts = s && fourPoints(s.corners); if (s && Number.isInteger(s.id) && pts) known.set(s.id, pts); }
  } else return none;
  const best = new Map();
  for (const m of markers) {
    if (!m || typeof m !== 'object' || !Number.isInteger(m.id) || !known.has(m.id)) continue;
    const hd = Number.isFinite(m.hd) ? m.hd : (Number.isFinite(m.hammingDistance) ? m.hammingDistance : Infinity);
    if (hd > maxH) continue;
    const corners = fourPoints(m.corners);
    if (!corners) continue;
    const prev = best.get(m.id);
    if (!prev || hd < prev.hd) best.set(m.id, { id: m.id, hd, corners });
  }
  const pairs = [];
  for (const m of best.values()) {
    const sc = known.get(m.id);
    for (let i = 0; i < 4; i++)
      pairs.push({ cam: { x: m.corners[i].x, y: m.corners[i].y }, screen: { x: sc[i].x, y: sc[i].y } });
  }
  return { accepted: [...best.values()], pairs };
}
