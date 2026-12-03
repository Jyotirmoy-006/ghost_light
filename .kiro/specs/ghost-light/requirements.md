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
