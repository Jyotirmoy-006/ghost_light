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

## Step 3 — presentation, wards and oil

### Layers (back to front)
1. `#scene` canvas: cached dim room (ambient layer), beam reveal of the lit room layer,
   ghost (clipped to the beam) and its faint cue, then effects (grain, scanlines, vignette,
   heartbeat pulse) from cached tiles. Calibration targets are drawn here too.
2. DOM screens (title, notice, pairing card, game over), HUD, ledger menu — z below seals.
3. `#seals` canvas (top): plaques + quiet zones + markers, ONLY while a gun is paired.
   Opacity from `shared/seal-visibility.js` (fade <= 300 ms). Nothing is ever above it
   during play except nothing: the safety notice and title also sit below it.

### Pairing signal (no protocol change)
The gun already sends an `aim` message (live or x=-1 "lost") at least every 200 ms once its
camera runs. The host treats the first valid gun message as "paired" and unpairs after
15 s of silence. This uses existing messages only.

### Pure modules (Node-testable)
- `shared/seal-visibility.js`: `{paired, pairedAt, lastMsgAt}`; `onGunMessage(now)`,
  `tick(now)`, `opacity(now)`, `shouldRender(state, now, ctx)` — independent of screen and
  menu state by construction.
- `shared/plaque.js`: rectangles (screen-normalised) + RGB for each seal's frame, outside
  the quiet zone. The host canvas and the synthetic renderer both draw these.
- `shared/oil.js`: `step(state, dt, beamOn)` clamps to [0,1], drains/refills at constant
  rates, latches `gameOver` exactly at 0; `beamScale(level)` monotonic in level.
- `shared/contrast.js`: WCAG 2.x relative luminance and contrast ratio.
- `shared/ui-layout.js`: rectangles (height units) for the oil/souls bar, AIM LOST plate,
  a11y bar, ledger, screen cards, and the ghost-safe region; all inside the centre column
  or the top/bottom bands between seals; `intersectsSeal(rect, aspect)` used by tests and
  by the ghost movement clamp.

### Oil
Drain 1/75 per second while the beam is on (75 s of continuous light), refill 1/40 per
second while off. Beam radius scale 0.35 + 0.65 * smoothstep(0, 0.5, oil). Beam "on" =
an aim is present and the lantern is not shuttered (mouse: hold Space or right button to
shutter; phone: pointing away = AIM LOST = off). Game over latches at 0.

### Ambient
"About 6% luminance" is read perceptually: CIE L* = 6, mean relative luminance 0.0066 over
the DISPLAYED frame (vignette + scanlines included; calibrated by bisection at resize).
The linear reading (Y = 0.06) was implemented first; screenshots showed a lit parlour that
contradicts the art direction, so it is kept only as the override ?ambient=0.06.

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
## Step 7 — phone layout (R114–R119)
`body.gun` is a CSS grid: rows `auto` (status bar), `auto` (zero / trial line, empty
collapses), `1fr` (camera panel), `auto` (trigger zone), height 100dvh with safe-area
padding. The camera panel is position: relative; inside it the masked canvas fills the panel
with object-fit: contain on black, the hint is pinned to the top, the debug text to the
bottom-left, and the Phone view toggle to the bottom-right. Settings are a bottom sheet
(fixed, with a dim backdrop) holding the existing buttons and select; gun.js only adds
open/close and remembers the Phone view choice. The status pill reuses #aim-lost (TRACKING in
lantern amber, AIM LOST / MISS bone on blood, HIT amber) and #tracking-glow as a dot.
## Step 7b — fair phone shots (R120–R122)
`shared/lag-comp.js` gains `ClockOffset` (sliding minimum of host − phone time over the last
120 aim packets) and `shotWindow()` (near/far rewinds, clamped) plus `windowTimes()` (one
time per ~16 ms across the window). `SoulField.shoot(aim, past)` accepts one Map (Step 6) or
an array of Maps; a soul is hit if the aim is within its radius now or at any listed time.
The host passes the shot's phone time `t` (already in the validated shot message) and the
last aim's detection time. The debug overlay prints the window and its parts.
