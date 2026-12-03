---
inclusion: always
---

# Ghost Light — Tech Steering

## Stack (fixed)
- Node 20+, plain JavaScript ES modules. No framework, no build step, no TypeScript, no transpiler.
- Runtime dependencies ONLY: ws, js-aruco2, qrcode-generator. Dev dependency: fast-check.
  Pin exact versions; commit package-lock.json. No other dependencies without stopping and asking.
- No OpenCV, no model downloads, no runtime CDN scripts. Everything served from the origin.
- Tests: node:test via `npm test` (runs once, no watch). Property tests use fast-check; record
  the seed on failure.
- `npm start` runs the server on process.env.PORT or 3000.

## Architecture rules
- Pure, testable maths lives in `/shared` (homography, filter, aim-history, hit-test, protocol).
  No DOM or Node APIs there. The browser loads these same modules unmodified.
- `/server/rooms.js` is pure room logic (no socket library imports); `/server/index.js` wires
  http + ws + static files + /health.
- The phone processes every camera frame locally (Web Worker). No image ever leaves the phone;
  only aim coordinates and events cross the network.
- Transport: WebRTC DataChannel preferred (public STUN allowed), automatic fallback to WebSocket
  relay if P2P does not connect within 5 seconds. `?transport=relay` forces the fallback.
  Aim packets may be dropped when stale; shot events are reliable and processed once.
  Negotiation: the host never offers into an empty room. It sends `rtc` "hello" on join; a
  gun answers (or announces itself on join) with "need-offer", and only then does the host
  create an offer. Peer round trip is measured with the existing ping/pong payloads.
- Message size limit, validation and basic rate limiting at the server. One host and one gun
  per room; messages never cross rooms; rooms are cleaned up. A socket silent for 15 s is
  dropped (clients ping every second), so a frozen phone page never holds the gun slot.
- Camera access needs a secure context. Handle denied permission and non-HTTPS with clear
  messages. Vibration is optional and feature-detected.
- Mouse mode: the full laptop experience must also work with mouse aim and click, no phone.

## Tracking pipeline (canonical)
1. Laptop draws 4 corner-seal markers (dictionary configurable: ARUCO 25-bit or
   ARUCO_MIP_36h12 via js-aruco2), ~22% of viewport height each, white quiet zone, on the
   top layer. A brightness slider handles camera glare.
2. Laptop sends the exact normalised screen coordinates of every marker corner, measured from
   the real layout; resends on resize and fullscreen change.
3. Phone (rear camera, portrait; default capture 1280x720, remembered optional 1920x1080;
   camera selectable and remembered) detects markers in a Web Worker at a configurable
   processing resolution; frames are dropped rather than queued.
4. Homography camera→screen from all detected corners (least squares DLT), minimum 2 markers.
   Only known seal ids, dedupe per id, hamming policy per dictionary (0 for the 25-bit
   dictionary unless tests show clear benefit of 2), RMS reprojection < 0.02. Degenerate or
   unreliable solutions return null → AIM LOST; never show a stale position as live and
   never allow a hit while lost.
5. Optional one-time zeroing stores an offset; zeroing is invalidated by camera or capture
   changes. Aim is smoothed with a One Euro filter (parameters chosen from a measured
   table; the filter code is fixed). On the laptop the beam and reticle render from a
   critically damped spring (public/aim-smoother.js, 60–90 ms, extrapolation ≤ 50 ms);
   this is render-only and never used for hit-testing.
6. A shot uses the latest valid aim at or before (touch time − 80 ms); the sample is rejected if
   older than 200 ms at lookup. The shot message carries the aim coordinates.
7. Debug overlay (toggle): markers seen, tracking FPS, detection time, RTT, transport (P2P or
   RELAY), AIM LOST count, actual camera resolution, active dictionary.

## Privacy (phone camera)
- The capture video element is NEVER attached to the DOM and is never displayed.
- A "Phone view" toggle draws ONLY the pixels inside the detected screen quadrilateral
  (same-frame solution, ~2% inset) to a canvas; everything else is opaque black; a fixed
  centre crosshair is drawn. No reliable solution, invalid or non-convex quad → fully
  black with AIM LOST; old quadrilaterals are never reused.
- No camera-derived image data is ever sent, saved or uploaded (only aim/events cross).

## Error handling
If a dependency is missing, unsuitable or its licence is incompatible: STOP and report.
Do not fake results, weaken tests, or silently substitute a different design.
