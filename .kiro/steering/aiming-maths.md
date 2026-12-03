# Ghost Light — Aiming Maths (inclusion: shared/**)

## Coordinate systems
- **Screen (normalised):** x, y in [0,1], origin top-left of the laptop screen.
  A "corner" here is a 2-vector in this space.
- **Camera (processing) pixels:** coordinates in the phone's worker-side processing canvas
  (the upright, portrait camera image at the configured processing resolution).
- The laptop measures the screen position of every marker corner from the real layout and
  sends it; the phone detects the same corners in camera pixels. Only these numbers cross
  the link; no images do.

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
