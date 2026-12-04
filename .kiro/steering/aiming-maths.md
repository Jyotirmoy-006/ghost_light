---
inclusion: fileMatch
fileMatchPattern: "shared/**"
---

# Ghost Light — Aiming Maths (inclusion: shared/**)

## Coordinate systems
- **Screen (normalised):** x, y in [0,1], origin top-left of the laptop screen.
  A "corner" here is a 2-vector in this space.
- **Camera (processing) pixels:** coordinates in the phone's worker-side processing canvas
  (the upright, portrait camera image at the configured processing resolution).
- The laptop measures the screen position of every marker corner from the real layout and
  sends it; the phone detects the same corners in camera pixels. Only these numbers cross
  the link; no images do.

## Dictionary (configurable, chosen by measurement)
- The installed js-aruco2 offers exactly two dictionaries: `ARUCO` (25-bit, 5x5 inner grid,
  1023 codes — the nearest available to ARUCO_4X4_1000) and `ARUCO_MIP_36h12` (36-bit).
  The production default is the one with the best reliability at 1 m and 30 deg in the
  synthetic integration comparison (same poses, blur, noise, 720p and 1080p). The choice
  stays configurable end to end (worker detection, host code generation, tests).
- Acceptance (all dictionaries): only known seal ids, dedupe per id (lowest hamming),
  at least 2 full markers, RMS reprojection below 0.02. For the 25-bit `ARUCO` dictionary
  require hamming 0 (at most 2 only if the comparison test shows a clear benefit). A wrong
  id never contributes correspondences and never produces aim.

## Seals
- Marker side: about 22% of viewport height, white quiet zone 25% of the side per side
  (measured: 15% failed from 1.25 m at 720p, 25% reliable to 1.5 m at 30 deg), always on
  the top layer, kept clear of the play/trial area and of every HUD element.
- Layout is defined once in shared/seals.js and used by the host drawing, the coordinates
  sent to the phone, and the synthetic tests. Horizontal positions are computed in height
  units across the full aspect width, so the right-hand seals sit at the right edge.
- Production default dictionary: ARUCO_MIP_36h12, acceptance hamming <= 4 (chosen by the
  synthetic comparison; ARUCO 25-bit available with hamming 0).

## Homography (camera → screen)
- A planar target (the laptop screen) under a pinhole camera gives an exact projective map
  between the two planes: a 3x3 homography H. We estimate H by normalised DLT over ALL
  detected corner correspondences (up to 16 points, 4 per marker), least squares.
- Normalise the camera points (translate/scale so centroid 0, mean distance sqrt(2)) and the
  screen points likewise; solve the 8-unknown linear system on the normalised points via the
  8x8 normal equations (Gaussian elimination with partial pivoting), then denormalise.
  This mirrors Hartley's normalisation and keeps conditioning acceptable.
- Degeneracy guards: fewer than 2 markers, non-finite inputs, rank-deficient system (pivot
  below epsilon), or a non-invertible H all return null. After solving, reproject every input
  correspondence; if the RMS reprojection error exceeds the reliability threshold, return
  null (unreliable), never a bad map.
- Aim = H applied to the centre of the camera frame. Any resize is a uniform similarity on
  the camera side; a homography composed with a similarity is the same map on the overlap,
  so screen aim is scale-invariant (property P3).
- 90° rotation of the camera image is handled by rotating the image before detection; the
  homography is then computed in the rotated frame, so no coordinate remapping is needed.
- One optional zeroing step stores an additive offset (screen units) applied after H.
  Zeroing is invalidated (must be redone) when the camera device or capture resolution
  changes.

## Smoothing and shots
- One Euro filter on the screen-space aim: min cutoff ~1.0 Hz, beta ~0.007 tuned for hand
  motion; both configurable.
- Trigger pulls jerk the phone, so a shot NEVER uses the aim at the moment of the pull. The
  shot uses the latest valid aim sample at or before (touch time − 80 ms). At lookup, that
  sample must be no older than 200 ms, else the shot is rejected (treated as AIM LOST miss
  in the trial, never a hit).
- The shot message carries the aim coordinates actually used.

## Hit testing
- Targets are circles with diameter 15% of viewport height. The visible circle IS the hit
  area; no aim assist; never change size or hit radius after testing begins.
- Aspect-correct test: convert normalised x by the viewport aspect into "height units"
  (x_norm * aspect, y_norm), target centre likewise; hit iff Euclidean distance ≤ radius
  (7.5% of viewport height, in height units). Radius never depends on width.

## Render smoothing, reticle, lag compensation (game mode)
- The laptop renders the beam and reticle from a critically damped spring toward the latest
  valid aim (smoothing time 60–90 ms) with ≤ 50 ms velocity extrapolation clamped to the
  viewport; reset on AIM LOST, stale (> 250 ms) or jumps > 0.25. Render-only.
- The reticle is the player's pointer (visible outside the beam) but never reveals a ghost:
  it changes colour only for a LIT, hittable ghost. AIM LOST = no reticle.
- Lag compensation applies to GAME shots only. The rewind must cover the real age of what the
  player saw: the shot is tested against each ghost now AND at every recorded frame from
  (now − near) back to (now − far). near = the shot's own one-way delay (phone→host clock offset
  from a sliding minimum over aim packets, plus the peer one-way estimate); far = near + 80 ms
  shot look-back + detection time + camera capture estimate (60 ms) + laptop display estimate
  (25 ms) + 40 ms band. Both clamped to [0, 250] ms. Without aim packets: one-way (median of last
  10 peer RTTs / 2) + render display delay, as in Step 6. The calibration trial is never
  compensated and keeps its fixed targets, hit radius and exports.

## Privacy mask (phone display)
- The phone must never display raw camera frames. The only renderable camera-derived pixels
  are those inside the detected screen quadrilateral from the SAME frame's solution,
  inset ~2%; everything else is opaque black, plus a fixed centre crosshair.
- Fail closed: null, invalid or non-convex quadrilateral → fully black view with AIM LOST.
  A previous quadrilateral is never reused. Nothing is sent, saved or uploaded.
