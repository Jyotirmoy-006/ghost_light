---
inclusion: always
---

# Ghost Light — Product Steering

## What this is
Ghost Light is a browser-based light-gun experience for Kiroween 2026 (Resurrection category).
A phone is the gun; a laptop screen shows a haunted room that is almost black. The phone's rear
camera tracks ArUco "corner seals" shown on the laptop screen, and the aim point carries a soft
lantern beam. Ghosts are visible only inside the beam.

## Hard truths (never contradict)
- Tracking uses **phone-camera tracking with ArUco markers**, NOT the original CRT light-gun
  photodiode/CRT-sensing method. Never claim otherwise.
- No third-party game names, characters, logos, fonts (unless open licence) or copyrighted audio.
  Ghosts are original and drawn in code; all audio is synthesised with Web Audio.
- The result of the 4-hour go/no-go is PENDING until the user supplies real exports from a real
  phone. Synthetic tests are not proof that real phones work. Never claim a real-phone result.

## Scope history
- Step 1: foundations, the full tracking pipeline, a lantern test room, a scored trial.
- Step 2: dictionary comparison, 22% seals, tightened acceptance, privacy mask.
- Step 3 (current): presentation and one mechanic. Title, safety notice, pairing card,
  play, game over and a ledger menu; seals presented as wards (hidden in mouse mode,
  framed plaques in phone mode); a dim room revealed by the beam; design tokens and a
  bundled OFL font; cheap grain/scanline/vignette/pulse effects. The ONLY new mechanic
  is lantern oil (drains while the beam is on, refills while off, low oil narrows the
  beam, 0 oil = game over). Still no levels, story or extra enemy types.
- Untouchable in Step 3: tracking maths, aim history, protocol, trial scoring. The
  scored trial is presented as "Calibrate" (a calibration test), unchanged inside.
- Step 4 (current): feel and content. Smooth scope (host-side snapshot interpolation,
  One Euro retuned for normalised units, phone frame scheduling via
  requestVideoFrameCallback, P2P actually connecting), three original soul types (Wisp,
  Shade, Lurker) with procedural animation and a banish effect that returns oil,
  difficulty ramp, local best score, atmosphere (dust motes, portrait eyes). Still no
  story or levels. Untouchable: homography, acceptance, aim-history rules, protocol
  message formats, trial scoring.
- Step 5 (current): a complete, replayable game. Difficulty (Easy default, Normal,
  Nightmare), nights with quotas and Dawn charm choices, chain scoring, a boss soul (the
  Widow), Embers and a Workshop of permanent upgrades, omens and a Journal, a daily seeded
  run, first-run hints, a more realistic room (bundled CC0 Poly Haven textures plus baked
  lighting), an automatic quality governor, and an installable host (PWA). All progress
  is local (localStorage); no accounts, no payments, no analytics. Untouchable: the same
  list as Step 4; the Calibrate trial stays fixed-size with no aim assist.
- Selling: no payment code is added without the user's explicit approval.
- Step 6 (current): FEATURE FREEZE. Feel and feedback only, from real-phone user feedback
  ("choppy", "hard to land hits without a crosshair", "sometimes lag"): a render-only spring
  smoother, One Euro parameters chosen from a measured table, offers only when a gun
  exists, peer round-trip measurement, live tracking hints and a copyable debug text on the
  phone, a laptop reticle with shot markers, phone trigger feedback, and game-mode lag
  compensation (ghost rewind, clamped 0–250 ms). No new gameplay, screens, progression or
  art. Untouchable: tracking maths, aim-history rules, protocol validation, the trial's
  hit-testing and exports.
- Step 7 (current): phone UI cleanup only, from user feedback ("clean, more space for camera
  view"): slim status bar, a large masked camera-view panel, the trigger in the thumb zone, and
  the settings moved into a sheet. Layout only. Untouchable: the same list as Step 6, plus the
  privacy mask rules (the camera view is still the masked Phone view, never the raw camera).
- Step 7b: fair phone shots (bug report: a shot on the ghost misses, a shot where it is going
  hits). The lag-compensation window now covers the real age of the aim (camera, detection,
  look-back, network), still clamped to 250 ms. No new gameplay.

## Concept
The player is alone in a dead house with an oil lantern. The four corner seals are wards
that keep ghosts out. Point. Reveal. Banish.

## Users
Two people at a hackathon demo: one holds the phone (gun), one watches the laptop (host), or a
single person at a desk in mouse mode. Non-gamer friendly; pairing must be scan-QR-and-go.

## Success criteria
The 4-hour go/no-go thresholds in `/.kiro/specs/ghost-light/requirements.md` (section GATE).
Do not lower them. Never fake, weaken or edit evidence; exports come only from the user.
