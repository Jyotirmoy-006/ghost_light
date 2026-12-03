// Ghost Light — aspect-correct circular hit test.
// All positions are screen-normalised [0,1] (top-left origin). Radius/size is expressed in
// "height units": a fraction of viewport height. Converting x by the aspect ratio makes the
// metric isotropic regardless of viewport shape.

export const TARGET_DIAMETER_H = 0.15; // 15% of viewport height
export const TARGET_RADIUS_H = TARGET_DIAMETER_H / 2;

// distance in height units between two normalised points on a viewport of aspect (w/h)
export function distanceH(p1, p2, aspect) {
  const dx = (p1.x - p2.x) * aspect;
  const dy = p1.y - p2.y;
  return Math.hypot(dx, dy);
}

// aim: {x, y} normalised; target: {x, y} normalised centre.
// radiusH: circle radius as fraction of viewport height. Default: trial target.
export function hitTest(aim, target, aspect, radiusH = TARGET_RADIUS_H) {
  if (!aim || !target || !Number.isFinite(aspect) || aspect <= 0) return false;
  for (const p of [aim, target])
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
  return distanceH(aim, target, aspect) <= radiusH;
}

// Error magnitude for the trial export: % of viewport height from aim to target centre.
export function errorPercentOfHeight(aim, target, aspect) {
  if (!aim || !target) return 100;
  return distanceH(aim, target, aspect) * 100;
}
