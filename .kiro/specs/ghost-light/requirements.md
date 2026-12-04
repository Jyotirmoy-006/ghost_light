# Ghost Light — Requirements (Step 1: Foundations & Tracking)

Numbered EARS acceptance criteria. Each maps to tasks in tasks.md and to design.md sections.

## Pairing / transport
- R1: When the host page is opened, the system shall generate a random 6-character room code
  and display an on-screen QR link to /gun?room=CODE.
- R2: When a gun joins a room that already has a gun, the system shall reject the second gun
  and the joiner shall see a rejection message.
- R3: The system shall exchange WebRTC signalling over WebSocket, prefer a DataChannel for aim
  data, and fall back automatically to WebSocket relay if P2P does not connect within 5 s.
- R4: When the URL contains ?transport=relay, the system shall force the relay transport.
- R5: The server shall enforce one host and one gun per room, a message size limit, message
  validation, a basic rate limit, room cleanup, and automatic reconnect on the client.
- R6: Messages shall never cross rooms.
- R7: When camera permission is denied or the context is not secure (HTTPS/localhost), the gun
  page shall show a clear message and not attempt detection.
- R8: The full laptop experience shall also work with mouse aim and click, with no phone.

## Tracking
- R9: The host shall display 4 distinct ARUCO_MIP_36h12 corner seals, each ~18% of viewport
  height with a white quiet zone, always on the top layer, plus a seal brightness slider.
- R10: The host shall send the exact normalised screen coordinates of every marker corner,
  measured from the real layout, and resend on resize and fullscreen change.
- R11: The gun shall process all frames locally in a Web Worker; no image data shall leave the
  phone; only aim coordinates and events are sent.
- R12: Given at least 2 detected markers, the gun shall compute the camera-to-screen
  homography by least squares over all detected corners, apply it to the camera frame centre,
  and use correct coordinates after any resize, crop or rotation.
- R13: When the homography is degenerate or unreliable, or fewer than 2 markers are seen, the
  gun shall return null and show AIM LOST; a stale position shall never be shown as live and
  a hit shall never be allowed while lost.
- R14: The gun shall support one optional zeroing step (aim at centre target, tap) storing an
  offset.
- R15: The gun shall smooth aim with a One Euro filter and make processing resolution
  configurable; frames shall be dropped rather than queued.
- R16: A shot shall use the latest valid aim at or before (touch time − 80 ms) and reject that
  sample if older than 200 ms at lookup; the shot message shall carry the aim coordinates.
- R17: The gun debug overlay (toggle) shall show markers seen, tracking FPS, detection time,
  round-trip time, transport (P2P or RELAY) and AIM LOST count.

## Lantern test room
- R18: The laptop shall render an almost-black canvas scene where the aim point carries a
  soft, slightly flickering lantern beam.
- R19: One original ghost shall drift in the dark, be visible only inside the beam, and recoil
  when noticed (beam on it).
- R20: On a hit the ghost shall dissolve with a synthesised cry; panned whispers shall hint
  where it is and a heartbeat shall quicken as it gets closer. All audio is synthesised.
- R21: The phone screen shall be a dark gun-grip interface: large trigger area, tracking-state
  glow, AIM LOST warning; camera preview only in debug mode.
- R22: Audio shall start only after an explicit user action (browser autoplay rules).
- R23: The laptop render loop shall target 60 FPS; the measured value shall be reported, not
  assumed.

## Scored trial
- R24: The trial shall present circular targets, diameter fixed at 15% of viewport height,
  fully visible; the visible circle IS the hit area; no aim assist; size and hit radius shall
  not change after testing begins.
- R25: Preset target positions shall cover centre, edges and areas near corners without
  overlapping the seals.
- R26: Blocks: front 7 shots, ~30° left 7, ~30° right 6, with a user-selected label; a separate
  restart block of 10 shots.
- R27: Every trigger pull shall count, including AIM LOST (a miss).
- R28: The trial shall export JSON per shot: timestamp, block, hit/miss, error as % of
  viewport height, markers seen, tracking FPS, round-trip time, transport. The user saves
  exports into /evidence; the system shall never generate or edit evidence.

## Properties (property-based requirements)
- R29 (P1): Random valid camera views of the screen: project the corners, solve, recover the
  true aim within a justified tolerance.
- R30 (P2): On noise-free data, any 2 or more full markers give the same aim.
- R31 (P3): Uniformly rescaling camera coordinates does not change screen aim.
- R32 (P4): NaN, Infinity, collinear, duplicate or insufficient input returns null, never
  NaN, never throws.
- R33 (P5): One Euro output stays within the range of inputs seen; constant input stays
  constant.
- R34 (P6): Aim history never returns a sample later than (touch time − 80 ms) and rejects
  stale samples (> 200 ms at lookup).
- R35 (P7): Arbitrary garbage never crashes protocol parsing; only valid messages accepted.
- R36 (P8): Hit testing is correct across aspect ratios.
- R37 (P9): A second gun is rejected and messages never cross rooms.

## Integration & infra
- R38: An integration test shall render synthetic perspective camera images containing the
  real markers, feed pixels to the real js-aruco2 detector and the real solver, and report
  aim error across poses, including the equivalent of ~1 m from a 15.6" laptop with an assumed
  phone field of view (assumption stated), with blur and noise cases. It shall report the
  smallest marker size in pixels that detects reliably. The projection in the test helper is
  independent of the solver. Synthetic tests are not proof that real phones work.
- R39: A server smoke test shall start the server, hit /health, load the pages, join host and
  gun, and verify a relayed message arrives.
- R40: render.yaml shall define one free Node web service.

## Step 2 — tracking robustness and privacy mask
- R41: The system shall evaluate the ARUCO 25-bit dictionary (nearest available to
  ARUCO_4X4_1000 in js-aruco2) against ARUCO_MIP_36h12 with the same poses, blur and noise,
  at 720p and 1080p, reporting seals detected, hamming and aim error for both; the more
  reliable dictionary at 1 m and 30 deg shall be the default, and the choice shall stay
  configurable end to end.
- R42: The default seal size shall be about 22% of viewport height (quiet zone preserved,
  brightness slider kept) while keeping seals clear of the play/trial area.
- R43: Marker acceptance shall be known-id-only, deduped per id, minimum 2 full markers,
  RMS reprojection below 0.02; for the 25-bit dictionary the hamming threshold shall be 0
  (at most 2 only if the comparison shows a clear benefit).
- R44: A marker detected with a wrong (unknown) id shall never produce aim (tested).
- R45: The default capture shall remain 1280x720; a high-resolution (1920x1080) option shall
  be a visible, remembered toggle.
- R46: A camera selector shall be offered, remembered, and changing camera or capture shall
  invalidate the zero offset (re-zeroing required).
- R47: The debug overlay shall show the actual camera resolution and the active dictionary.
- R48 (P10): No output pixel outside the inset screen quadrilateral differs from black.
- R49 (P11): Null, invalid or non-convex quadrilateral input produces an all-black result;
  the phone view fails closed and never reuses an old quadrilateral.
- R50: The phone shall never display raw camera frames in any mode (video element never in
  the DOM); the only camera-derived display is the masked phone view.
- R51: During play no UI element shall overlap a seal or its quiet zone, and while a trial
  block runs no UI shall cover or intercept a target (found in the step-2 browser check).
- R52: Every phone control (HD, camera, phone view, debug, rotation, trigger) shall be the
  topmost element at its own position, i.e. actually tappable (found in the browser check).
- R53: The host shall resend the seal layout periodically (late joins/reconnects), and the
  pairing URL /gun?room=CODE shall resolve to the gun page.

## GATE (4-hour go/no-go — copy unchanged; do not lower thresholds)

Starts when this prompt is first run. All on the deployed HTTPS URL with the laptop on the 5G hotspot,
about 1 metre away:

a) At least 18/20 hits across the front, left and right blocks, with at least 5 hits in each block.
b) After reloading both devices and re-pairing, at least 9/10 hits.
c) Two people, asked separately, both say the lantern responds immediately.

Record phone model, browser, transport, tracking FPS and whether the gun phone is also the hotspot.
The result is PENDING until the user supplies real exports. Do not lower these thresholds.

## Step 3 — presentation, wards and lantern oil
(Tracking maths, aim history, protocol and trial scoring are unchanged in this step.)

### Design system
- R54: The UI shall use the design tokens --void, --soot, --bone, --lantern, --phosphor,
  --blood defined once as CSS variables; --blood shall be used only for danger (AIM LOST,
  low oil, game over).
- R55: Every text/background token pair used shall have contrast >= 4.5:1, verified by a
  contrast function test; danger text shall be --bone on a --blood plate.
- R56: Headings and body shall use IM Fell English (OFL 1.1) bundled from this origin as a
  latin-subset woff2, with fallback Georgia, 'Palatino Linotype', serif; licence listed in
  THIRD_PARTY_NOTICES.md; no CDN; debug text monospace.

### Seals as wards
- R57: While no gun is paired, the host shall not render the seals.
- R58: When a gun pairs, the host shall render the seals within 300 ms (fade in, full
  configured brightness) and keep them rendered on every screen while paired, above every
  overlay, menu, vignette and grain, including while the menu is open.
- R59: Each seal shall be framed as a low-contrast plaque outside the quiet zone; marker
  pixels and quiet zone shall be unmodified; the 22% size and brightness slider stay.
- R60: The synthetic detection integration test shall run with and without the plaque
  rendered; the decorated result shall not be worse (seals detected, views solved, aim
  error). If it is, the decoration shall be stripped back.
- R61: No HUD element, menu, screen card or ghost shall intersect any seal quiet zone at
  aspect ratios 16:9, 16:10, 4:3 and 21:9 (tested).

### Screens
- R62: Title screen: dim room, flickering candle, engraved "GHOST LIGHT", subtitle
  "Point. Reveal. Banish.", buttons "Light the lantern" (audio unlock), "Calibrate" (opens
  the existing scored trial, labelled as a calibration test) and "Settings".
- R63: A safety notice (flashing light, loud sound, headphones advised, Mute and Reduce
  effects toggles) shall be shown once per session before play.
- R64: Pairing card "Bind your lantern" with the QR and the spaced room code; on pairing
  "Lantern bound", the card collapses and the seals fade in; "Play with mouse instead".
- R65: Play: dim room with ambient about 6% lightness (CIE L* about 6, i.e. mean relative
  luminance about 0.0066 over the displayed frame; never a blank page: visible detail),
  the beam reveals detail, and a faint ghost cue appears just outside the beam.
- R66: HUD between the seals: lantern-oil bar (amber, blood-red below 20%), souls-banished
  count, AIM LOST warning; along the top-centre and bottom-centre edges.
- R67: Game over: "The lantern goes out", stats, "Light it again", "Menu".
- R68: Ledger menu sliding from the top edge inside the centre column, away from the
  seals: Seal brightness, Mute, Reduce effects, Debug overlay, Calibrate, Back to title.

### Lantern oil (the only new mechanic)
- R69: Oil shall stay within [0, 1]; it shall decrease monotonically while the beam is on
  and increase monotonically while it is off; low oil shall narrow the beam; game over
  shall occur only when oil reaches 0.

### Effects and accessibility
- R70: Grain (precomputed tile), faint scanlines, vignette and a heartbeat pulse that
  quickens as ghosts near, all drawn under the seals, with cached static layers; at most 3
  flashes per second; Reduce effects removes grain, pulse and flicker; prefers-reduced-
  motion respected. Measured FPS shall be reported (or NOT MEASURED).
- R71: Keyboard focus outlines, ARIA labels, selectable text, and Mute / Reduce effects
  reachable from every screen.

## Step 4 — smooth scope, souls, atmosphere, performance
(Homography, marker acceptance, aim-history rules, protocol message formats and trial
scoring are unchanged.)

### Smooth scope
- R72: The host shall render the phone aim through a snapshot-interpolation buffer: phone
  timestamps mapped to the host clock, an adaptive render delay of about two packet
  intervals (bounded 30–120 ms), linear interpolation between the bracketing samples and
  extrapolation capped at 60 ms; stale aim (no sample for > 250 ms) shall render as
  AIM LOST, never as a frozen live beam.
- R73 (P12): Interpolated output shall lie on the segment between the two bracketing
  samples; extrapolation shall never exceed the cap; garbage input shall never produce
  NaN or throw.
- R74: The One Euro filter shall be retuned for normalised screen units; on a synthetic
  noisy hand track the retuned filter shall reduce lag versus the Step 1 parameters
  without increasing jitter at rest by more than 25% (measured and reported).
- R75: The phone shall schedule detection with requestVideoFrameCallback when available
  (rAF fallback), move pixel readback into the worker when OffscreenCanvas and
  createImageBitmap exist (fallback otherwise), and send aim at up to 60 Hz.
- R76: WebRTC shall connect when the gun joins after the host: the gun requests an offer
  with the existing `rtc` message (kind "need-offer"); no new message type.

### Souls (original, drawn in code)
- R77: Three soul types: Wisp (small, fast, 1 hit), Shade (large, slow, 2 hits, writhes
  when struck), Lurker (moves only while unlit; reaching the lantern snuffs 15% oil).
- R78: Souls shall never overlap a seal keep-out (property-tested for every type,
  including banish growth), and are visible only in the beam (faint cue outside).
- R79: Banishing shall play a particle effect that spirals into the lantern and returns
  8% oil; concurrent souls ramp from 1 to 3 with souls banished; best score is kept
  locally (localStorage).

### Atmosphere and performance
- R80: Dust motes visible only inside the beam; the portrait's eyes catch the light when
  lit; hit glints rate-limited to at most 3 per second.
- R81: No per-frame allocation of gradients or canvases in the play loop (cached masks,
  pooled particles); frame work time measured before and after and reported.

## Step 5 — a complete game: difficulty, nights, progression, realism, performance
(Homography, marker acceptance, aim-history rules, protocol message formats and trial
scoring are unchanged. The Calibrate trial keeps its fixed 15% targets and no aim assist.)
### Difficulty
- R82: Three difficulties: Easy (the default), Normal and Nightmare. Nightmare equals the
  Step 4 tuning. Easy is gentler than the Step 5 proposal: souls 1.75x larger, soul
  speed x0.55, Wisp flee speed x0.5, oil drain x0.55, refill x1.4, Lurker snuff 5% oil,
  banish returns 12% oil, combo window 4.5 s, Lurkers first appear on night 3.
  Normal sits between. Shades always need 2 strikes (one charm can lower it to 1).
- R83: Difficulty is chosen in Settings, remembered, and applies from the next run.
### Nights (run structure)
- R84: A run is a sequence of nights. Night n has a banish quota (Easy 4 + 2(n−1),
  Normal 5 + 2(n−1), Nightmare 6 + 2(n−1)); the soul mix widens with n (night 1 Wisps
  only, night 2 adds Shades, then Lurkers); every 4th night is a Widow night.
- R85: Clearing a night pauses play at Dawn: night summary, +35% oil, and a choice of one
  of 3 charms (4 with the Keeper's Luck upgrade). The run ends when the oil reaches 0.
- R86: The Widow is an original boss soul: large, several strikes (Easy 4, Normal 5,
  Nightmare 6), blinks to a new place when struck, calls Wisps, 15 points. Like every
  soul it never overlaps a seal keep-out (property-tested, banish growth included).
### Scoring and feel
- R87: Chain: each strike within the combo window extends the chain; the multiplier is
  1 + floor(chain / 3), capped at 5; a miss breaks the chain. Points = soul points x
  multiplier; clearing a night adds 10 x night x (0.5 + oil).
- R88: Feedback on every strike: floating score text, rising chime with the chain, a
  small screen shake and a 50 ms hit-stop on a banish. Reduce effects disables shake.
  Still at most 3 flashes per second.
### Progression (local only, no account, no network)
- R89: Embers are earned per run (score / 4 + 5 per night cleared, upgrade multipliers)
  and spent in the Workshop on permanent upgrades (oil reservoir, lens, Second Wick,
  Keeper's Luck, Ember Hoard, Starting Charm). Costs rise per level.
- R90: Charms are run-only upgrades (at least 10), each with a stack limit; offers never
  include a maxed charm and never repeat within one offer.
- R91: Omens (achievements, at least 10) unlock once, award embers and show a toast.
  The Journal lists each soul type (with original lore, unlocked on first banish, count)
  and every omen (locked/unlocked).
- R92: Tonight's Haunting: a daily run seeded by the UTC date (same souls and charm offers
  for everyone on that date), Normal difficulty, its own best score, +50% embers.
- R93: The save lives in localStorage under one versioned key; invalid or tampered data
  is repaired to defaults field by field, never throws; the Step 4 best score is migrated.
  Settings has Reset progress (with a confirmation).
- R94: First run teaches by doing: short hints (find, strike, shutter, Shade, Lurker,
  chain), each shown once, placed in the centre column clear of every keep-out.
### Realism
- R95: The room uses bundled CC0 photo textures (Poly Haven: wallpaper, wood panelling,
  floorboards), resized to 512 px JPEG and served from the origin, with credits in
  THIRD_PARTY_NOTICES.md. Baked lighting: ambient occlusion in corners and under
  furniture, a cool moonlight shaft from the window, a chandelier. If the textures fail to
  load, the code-drawn room is used. The ambient level stays calibrated to L* about 6.
### Performance and install
- R96: An automatic quality governor measures frame time and lowers effects (dust count,
  particle density, grain) when frames run long, and raises them back when there is
  headroom; the tier and the frame work time show in the debug overlay. Measured, never
  assumed.
- R97: The host is installable (web app manifest, icons drawn in code, a network-first
  service worker that never caches /api/room, /health or WebSocket traffic) and works offline
  in mouse mode after one visit.

## Step 6: feel, feedback, transport (FEATURE FREEZE)
(No new gameplay, screens, progression or art. Tracking maths, aim-history rules, protocol
validation, and the calibration trial's hit-testing and exports are unchanged. No
real-phone result is claimed.)
### Smooth movement
- R98: `public/aim-smoother.js` (render-only): a critically damped spring toward the latest
  valid phone aim, smoothing time configurable in 60–90 ms (default 75 ms), plus bounded
  extrapolation from the filtered velocity (at most 50 ms, clamped to [0,1]). It resets on
  AIM LOST, on a stale stream (> 250 ms without a valid sample) and on jumps larger than
  0.25 screen units. The beam renders from the smoothed point at the display rate. It
  supersedes R72's snapshot interpolation as the render path (aim-interp stays for its
  tests and is no longer the beam's source). Shot hit-testing never uses it.
- R99: One Euro PARAMETERS (not code) are chosen from a table measured on synthetic paths
  (slow pan, fast flick, rest with noise): RMS jitter at rest and lag in motion, old vs
  candidates. Rule: the lowest total lag whose rest jitter does not exceed the Step 4 value.
### Transport
- R100: The host creates an offer only when a gun exists: on joining it sends `rtc`
  kind "hello" (no offer); a present gun answers with "need-offer"; a gun that joins sends
  "need-offer" itself. The 5 s relay fallback and `?transport=relay` are kept. No new
  message type; protocol validation is unchanged.
- R101: Peer round trip is measured over the live path (P2P or relay) with the existing
  `ping`/`pong` payloads (1 Hz); the median of the last 10 is exposed. A P2P vs RELAY
  figure is reported only if measured, otherwise NOT MEASURED.
- R102: render.yaml sets `region: singapore` (takes effect on the next deploy/recreate).
### Phone guidance and debug
- R103: Live plain-language hints on the gun page, computed by a pure function from real
  measurements: no seals; only 1 seal ("face the screen / reduce glare"); smallest
  accepted seal side under 31 camera px ("Move closer"); detection slower than 60 ms ("Slow:
  try standard resolution" when HD is on). Hints never intercept taps or cover the trigger.
- R104: The gun debug overlay shows seals seen with ids, seal pixel size, hamming, capture
  resolution, dictionary, tracking FPS, detection ms, transport and peer round trip, and
  the round trip of the last shot; a "Copy debug text" button copies it as plain text.
### Reticle (laptop)
- R105: While aim is valid a reticle (thin amber ring, ~1.2% of viewport height, four short
  ticks) is drawn at the smoothed aim, visible outside the beam, never revealing a ghost.
  A lit, hittable ghost under it turns it phosphor and tightens it. AIM LOST draws none.
- R106: A shot shows a 150 ms ring pulse at the REGISTERED shot point, then a marker there
  (phosphor hit, dim bone miss) fading over 400 ms. Reduce effects removes the pulse.
- R107: Settings: reticle on/off and size, remembered. The reticle is drawn on the scene
  canvas, under the seals layer. It also shows in the calibration trial (no assist).
### Phone feedback
- R108: The trigger fires on pointerdown (touch-action none, no tap delay), vibrates 15 ms
  where supported, pulses locally at once, and shows HIT/MISS with a short tone when the
  host replies; the measured round trip of that shot shows in debug.
- R109: Phone view keeps its fixed centre crosshair (already drawn by privacy-mask.js); the
  raw camera is never displayed.
### Lag compensation (game mode only; the trial is unchanged)
- R110: The host keeps ~600 ms of per-frame ghost positions (ring buffer). A game shot is
  tested against each ghost at (now − rewind) AND now; either hits. rewind = estimated
  one-way delay (median of the last 10 peer round trips / 2; 0 if none) + render display
  delay, clamped to [0, 250] ms. The hit radius is the existing game radius (there is no
  magnetism in this game; none is added).
- R111 (P18–P22): rewind always in [0, 250]; a null or stale aim never hits; zero delay =
  old behaviour; deterministic with a seed; a ghost that moved away after the shot time is
  still hit when the delay is within the clamp, and never beyond it.
### Reconnection (bug: "connected once, then never again")
- R112: The server drops a WebSocket that has sent nothing for 15 s (live clients ping every
  second; a frozen or killed phone page stops). Its room slot is freed, so a re-opened or
  re-scanned phone can join. P9 is unchanged: while the first gun is alive a second gun is
  still rejected.
- R113: The gun keeps retrying a refused join ('room-has-gun', 'no-such-room') with backoff
  and shows a plain message on the phone saying why and what to do; it clears once joined.
### Step 7 — phone UI cleanup (layout only; user request: "clean, more space for camera view")
- R114: The phone page is three zones that fit the screen with no scrolling (100dvh, safe-area
  insets, viewport-fit=cover): a slim status bar (title, ONE status pill showing TRACKING /
  AIM LOST / HIT / MISS, and a settings button), a camera-view panel filling the space between,
  and the trigger at the bottom in the thumb zone.
- R115: The camera-view panel IS the masked Phone view. Privacy rules are unchanged: only the
  same-frame screen-quad pixels are drawn, everything else is black, AIM LOST when there is no
  reliable solution, the capture video is never in the DOM. On a 412x915 phone the panel is at
  least 45% of the viewport height; the canvas keeps its aspect (object-fit: contain). The
  Phone view toggle is a button on the panel; the choice is remembered; default OFF (keeps the
  faster worker readback path). When off, the panel shows only text, never camera pixels.
- R116: The trigger is at least 22% of the viewport height and at least 140 px tall, nearly
  full width, and never covered while the settings sheet is closed.
- R117: HD, camera, rotation, Debug and Copy debug text live in a settings sheet opened by a
  settings button (>= 44 px). The sheet closes with Done, a tap outside it, or Escape. Every
  control in it is >= 44 px tall and tappable while it is open. Settings keep their behaviour.
- R118: The tracking hint / connection message is one line at the top of the camera panel and
  the debug text sits inside the panel; both are pointer-events: none and never cover the
  trigger.
- R119: No change to tracking maths, aim history, protocol, shot timing, the privacy mask or
  the trial. Element ids used by the code and tests are kept.
### Step 7b — fair phone shots (bug: "crosshair on the ghost, it doesn't die; aiming where it is going kills it")
- R120: The rewind must cover the real age of what the player saw. A phone game shot is tested
  against each ghost NOW and at every recorded frame in a window [now − far, now − near]:
  - near = the shot's own one-way delay (the player watching the laptop reticle sees the ghost
    at tap time);
  - far = near + the 80 ms shot look-back + the aim's detection time + a camera capture
    estimate (60 ms) + a laptop display estimate (25 ms) + a 40 ms band for estimate error
    (the player watching the phone view sees the laptop as the camera captured it).
  Both are clamped to [0, 250] ms. Mouse shots and the calibration trial are never
  compensated.
- R121: The shot's one-way delay is measured per shot, without protocol changes: the host
  keeps a sliding minimum of (host receive time − phone aim time) over recent aim packets as
  the phone→host clock offset; one-way = (receive − shot time − offset) + the peer one-way
  estimate. No aim packets yet → the Step 6 formula (peer one-way + display delay).
- R122 (P23–P26): every tested time is within [0, 250] ms; the clock offset ignores garbage
  and follows a restarted phone clock; a ghost moving at constant speed is hit when the aim
  is where it was at the scene time (within the band) and the Step 6 formula is shown to miss
  it; with zero delays the result equals the uncompensated behaviour.
