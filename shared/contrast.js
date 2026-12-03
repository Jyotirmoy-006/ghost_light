// Ghost Light — WCAG 2.x contrast for design-token text pairs (pure).

export const TOKENS = {
  void: '#040506',
  soot: '#0c0e10',
  bone: '#d8d0b8',
  lantern: '#f0b45a',
  phosphor: '#a8d8c8',
  blood: '#8c1c1c',
};

// Every text/background pair the UI actually uses (fg on bg). Kept in sync with styles.css.
export const TEXT_PAIRS = [
  ['bone', 'void'], ['bone', 'soot'],          // body text, headings, ledger
  ['lantern', 'void'], ['lantern', 'soot'],    // buttons, oil label, focus text
  ['phosphor', 'void'], ['phosphor', 'soot'],  // souls count, "Lantern bound"
  ['bone', 'blood'],                           // danger plates: AIM LOST, low oil, game over
  ['void', 'lantern'],                         // primary button (dark text on amber)
];

export function parseHex(hex) {
  if (typeof hex !== 'string') return null;
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function channel(c) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

// CIE relative luminance (sRGB, WCAG definition), 0..1.
export function relativeLuminance(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3 || !rgb.every((v) => Number.isFinite(v))) return null;
  const [r, g, b] = rgb.map((v) => channel(Math.min(255, Math.max(0, v))));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Contrast ratio 1..21 between two colours (hex strings or [r,g,b]); null if invalid.
export function contrastRatio(a, b) {
  const la = relativeLuminance(typeof a === 'string' ? parseHex(a) : a);
  const lb = relativeLuminance(typeof b === 'string' ? parseHex(b) : b);
  if (la === null || lb === null) return null;
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export function tokenContrast(fg, bg) { return contrastRatio(TOKENS[fg], TOKENS[bg]); }
