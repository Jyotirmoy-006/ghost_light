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

## Current scope (this step)
Foundations, the full tracking pipeline, a lantern test room and a scored accuracy trial.
No levels, story, menus or extra enemies yet. The step must support a 4-hour go/no-go test, so
tracking correctness and reliability come before content.

## Users
Two people at a hackathon demo: one holds the phone (gun), one watches the laptop (host), or a
single person at a desk in mouse mode. Non-gamer friendly; pairing must be scan-QR-and-go.

## Success criteria
The 4-hour go/no-go thresholds in `/.kiro/specs/ghost-light/requirements.md` (section GATE).
Do not lower them. Never fake, weaken or edit evidence; exports come only from the user.
