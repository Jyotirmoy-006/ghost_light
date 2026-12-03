# Ghost Light — Design (Step 1)

## Architecture

```
Laptop (host)                          Phone (gun)
 index.html + host.js                  gun.html + gun.js
  - room create + QR (R1)               - join via ?room=CODE
  - seal layer (top) (R9)               - getUserMedia rear cam, portrait, 1280x720
  - layout → corner coords (R10)         - Web Worker: js-aruco2 detector (R11)
  - canvas scene: lantern / trial       - homography (R12), One Euro (R15)
  - mouse mode (R8)                     - aim history + shot timing (R16)
        |  transport.js (both sides)    - trigger UI, zeroing (R14), debug (R17)
        |   WebRTC DataChannel preferred, WS relay fallback (R3/R4)
        v
        ws://server  (server/index.js)
          - static files, /health
          - rooms (server/rooms.js): code, single host/gun, relay,
            size limit, validation (shared/protocol.js), rate limit, cleanup
```

## Data flow (aim)
1. host.js computes seal corner normalised coords from the same layout function it draws with
   and sends `seals` (on join, resize, fullscreenchange) — R10.
2. gun.js draws each video frame to a processing canvas (portrait, configurable width, default
   480), posts the ImageData (transferable) to tracker-worker.js.
3. Worker runs `AR.Detector` (ARUCO_MIP_36h12), returns `{id, corners[4]}` in processing px.
4. gun.js pairs detected markers with the seal list by id, builds correspondences
   (camera px ↔ screen normalised), calls `computeHomography` (shared/homography.js).
   Reliability: reprojection RMS must be < 0.02 (screen units); ≥ 2 markers required (R12, R13).
5. `applyHomography(H, frame centre)`, add zero offset (R14), One Euro filter (R15), push
   `{t, x, y}` into AimHistory. Latest filtered aim sent at ~30 Hz with `performance.now()`
   timestamp (unreliable link: a newer aim supersedes an older undelivered one).
6. Host renders the lantern at the aim point (R18) and stores the latest aim for mouse/phone
   parity.

## Data flow (shot)
1. `touchstart` records touch time T (phone clock).
2. AimHistory.lookup(T − 80) returns the latest sample at/before that instant; reject if the
   sample is older than 200 ms relative to lookup time (R16).
3. `shot` message {x, y, t} sent reliably (DataChannel ordered/reliable, or WS).
4. Host hit-tests (shared/hit-test.js, aspect-correct, R36/R24), runs scene reaction, and in
   trial mode records the shot (R27, R28).

## Coordinate systems
See steering/aiming-maths.md. Screen normalised [0,1] top-left; camera = upright portrait
processing canvas pixels. 90° rotation handled by rotating at draw time; aim uses the
processing-canvas centre, so no crop/rotation remapping leaks into the maths.

## Failure states
| Failure | Detection | Behaviour |
|---|---|---|
| < 2 markers / degenerate H | solver returns null | AIM LOST, no hits (R13) |
| camera denied / insecure | getUserMedia error, isSecureContext | clear message (R7) |
| P2P fails | 5 s timer | auto relay (R3); ?transport=relay forces |
| WS drop | close/error | client auto-reconnect with backoff |
| second gun joins | rooms logic | reject (R2, R37) |
| oversize/invalid/garbage message | protocol.js + size check | dropped, rate limited |
| stale shot sample | aim-history lookup | rejected, counts as miss |
| room idle | rooms cleanup | destroyed |

## Properties mapped to requirements
P1→R29, P2→R30, P3→R31, P4→R32, P5→R33, P6→R34, P7→R35, P8→R36, P9→R37, P10→R48, P11→R49;
each implemented as a fast-check property in /test and a numbered requirement above.

## Step 2 measurements and decisions
- Dictionaries in js-aruco2 2.0.0: ARUCO_MIP_36h12 and ARUCO (25-bit). No 4x4 dictionary.
  Synthetic comparison (README table): MIP_36h12 >= ARUCO in every cell; 720p all-pose
  45/48 vs 40/48. Default MIP_36h12, hamming <= 4; ARUCO hamming 0. Configurable via
  `?dict=` on the host; the dictionary travels in the `seals` message to the gun worker.
- Seals 22% of viewport height, quiet zone 25% of side (15% measured unreliable >= 1.25 m).
- Acceptance policy lives in shared/seals.js (`acceptMarkers`) and is used verbatim by the
  gun and the integration test; the worker returns raw detections with hamming.
- Host HUD confined to the top band between the top seals (CSS band derived from
  `sealExtentH()`), hidden for the duration of a trial block; Esc abandons a block.

## Privacy mask (Step 2)
`shared/privacy-mask.js` (pure): given the same-frame solution (screen-quad in camera
pixels), the processing image and an inset (~2%), produce the masked view: only pixels
inside the inset quad are kept, everything else opaque black, fixed centre crosshair.
Invalid/null/non-convex quad → all black. The gun wires this to the "Phone view" toggle;
the raw `<video>` element is never attached to the DOM. Nothing is uploaded.

## Trial mode design (R24–R28)
Separate mode, fully visible targets, no darkness. Diameter 15% of viewport height in height
units. Preset positions: centre, edge-mid, near-corner (offset from seals), computed once per
block sequence and frozen. Blocks front(7)/left(7)/right(6) + restart(10); user picks label.
Export via download of JSON (timestamp, block, hit, error % of viewport height, markers seen,
tracking FPS, RTT, transport) — saved by the user into /evidence.

## Audio (R20, R22)
audio.js synthesises: whisper = band-passed noise burst panned by ghost direction; heartbeat =
low sine kick, interval mapped to distance; dissolve cry = descending FM tone. All start only
after an explicit Start button.
