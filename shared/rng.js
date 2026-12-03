// Ghost Light — seeded randomness (pure). mulberry32: tiny, fast, good enough for gameplay.
// The daily haunting uses one seed per UTC date so every player meets the same night.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// FNV-1a 32-bit hash of a string.
export function hashString(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

// 'YYYY-MM-DD' in UTC for a Date (or epoch ms).
export function utcDateKey(d = new Date()) {
  const x = d instanceof Date ? d : new Date(d);
  if (!Number.isFinite(x.getTime())) return '1970-01-01';
  return x.toISOString().slice(0, 10);
}

export function dailySeed(dateKey) { return hashString(`ghost-light:${dateKey}`); }
