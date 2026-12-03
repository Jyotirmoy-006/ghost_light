# Ghost Light

A browser-based light-gun experience for Kiroween 2026 (Resurrection category). A phone is the
gun; a laptop shows a haunted room that is almost black. The phone's rear camera tracks four
ArUco "corner seals" on the laptop screen and aims a lantern beam. Ghosts are visible only
inside the beam.

**Tracking method:** phone-camera tracking with ArUco markers. This is NOT the original CRT
light-gun sensing method (no photodiode/CRT flash detection) and never claims to be.

All ghosts are original and drawn in code; all audio is synthesised with Web Audio; no
third-party game names, characters, logos, fonts or copyrighted audio.

> Development of Ghost Light started during the hackathon with AI assistance.

## Stack

Node 20+, plain JavaScript ES modules, no framework, no build step, no TypeScript.
Dependencies: `ws`, `js-aruco2`, `qrcode-generator` (all MIT; see THIRD_PARTY_NOTICES.md);
dev: `fast-check`. Tests: `node:test`.

```bash
npm install
npm test        # all tests once (no watch)
npm start       # server on process.env.PORT or 3000
```

Open `http://localhost:3000` on the laptop (host) and `http://localhost:3000/gun?room=CODE`
on the phone (or scan the on-screen QR code). Camera access requires a secure context:
use HTTPS (see deployment below) or `localhost`.

## How to play (go/no-go session)

1. Laptop: open the deployed HTTPS URL, click **Enter the house**, note the room code + QR.
2. Phone: scan the QR (opens `/gun?room=CODE`), allow the camera, tap **Take the gun**.
3. Stand about 1 metre from the laptop. Keep the phone upright (portrait), pointed at the
   screen. Use **Zero aim** (laptop button, then aim at the centre ring and tap the trigger)
   if the beam is offset.
4. Run the **Scored trial** blocks (front 7 / ~30° left 7 / ~30° right 6 / restart 10),
   then **Export JSON** and save the file into `/evidence`.

### Modes
- **Lantern room**: the haunted-room experience (darkness, ghost, whispers, heartbeat).
- **Scored trial**: fully visible circular targets (15% of viewport height), no aim assist,
  every trigger pull counts (AIM LOST = miss).
- **Mouse mode**: the full laptop experience works with mouse aim and click, no phone.
- Transport: WebRTC DataChannel preferred, automatic WebSocket-relay fallback after 5 s.
  `?transport=relay` forces the fallback (visible in the phone's debug overlay).
- Debug overlay (phone, **Debug** button): markers seen, tracking FPS, detection time,
  round-trip time, transport (P2P/RELAY), AIM LOST count, actual camera resolution,
  processing width, active dictionary, zero state.
- Laptop HUD: sits between the two top seals and never covers a seal. It hides itself while
  a trial block runs (so nothing covers a target); **Esc** abandons a running block (shots
  already fired stay in the export); **H** hides/shows the panel in the lantern room.

### Phone controls (Nothing Phone (3a), Android Chrome — target device)
- **HD OFF/ON**: default capture 1280x720; HD requests 1920x1080 (processed 1080 px wide).
  The choice is remembered on the phone. Try HD if tracking is marginal at 1 m.
- **Camera**: pick a specific rear camera (the 3a has several); remembered. If the
  remembered camera disappears, the default rear camera is used.
- Changing camera, HD or rotation **invalidates zeroing**: the phone shows "re-zero";
  press **Zero aim** on the laptop and tap the trigger at the centre ring.
- **Phone view**: optional privacy-masked view (see Privacy below). **Debug**: overlay.
- Nothing on the phone has been tested on a real Nothing Phone (3a) yet. Chrome's camera
  settings on a given device can differ from the request: check "camera:" in Debug.

### Seals and dictionary (measured on synthetic images, not real phones)
Seals are 22% of viewport height with a white quiet zone of 25% of the side (the brightness
slider dims them against glare). js-aruco2 2.0.0 ships exactly two dictionaries:
`ARUCO_MIP_36h12` (36-bit) and `ARUCO` (25-bit, 5x5 inner grid, 1023 codes). There is **no
ARUCO_4X4_1000** in this library; `ARUCO` is the nearest available. Same poses, blur and
noise, real js-aruco2 detector and real solver (`node test/helpers/dictionary-report.js`):

| Dictionary / acceptance | Res | 1 m front | 1 m +30° | 1 m −30° | 1.25 m | 1.5 m +30° | All (48) | Mean err |
|---|---|---|---|---|---|---|---|---|
| MIP_36h12, hamming ≤ 4 | 720p | 8/8, 3.75 seals | 7/8, 3.50 | 7/8, 3.63 | 8/8, 3.75 | 8/8, 3.63 | **45/48** | 0.31 %H |
| ARUCO 25-bit, hamming 0 | 720p | 7/8, 3.63 | 7/8, 3.25 | 7/8, 3.25 | 6/8, 2.88 | 6/8, 2.88 | 40/48 | 0.32 %H |
| ARUCO 25-bit, hamming ≤ 2 | 720p | 7/8, 3.63 | 7/8, 3.38 | 7/8, 3.50 | 7/8, 3.25 | 7/8, 3.13 | 42/48 | 0.32 %H |
| MIP_36h12, hamming ≤ 4 | 1080p | 7/8, 3.50 | 7/8, 3.50 | 7/8, 3.50 | 7/8, 3.50 | 7/8, 3.63 | **42/48** | 0.20 %H |
| ARUCO 25-bit, hamming 0 | 1080p | 7/8, 3.50 | 7/8, 3.50 | 7/8, 3.50 | 7/8, 3.50 | 7/8, 3.50 | 42/48 | 0.20 %H |

Each cell: views solved / 8 conditions (clean, blur 1, noise 8, blur 1 + noise 6, blur 3,
noise 30, blur 2 + noise 20, low contrast + blur 2), then mean accepted seals out of 4.
"All (48)" also includes a sixth pose (0.75 m with roll). Mean hamming of accepted
MIP_36h12 seals: 0.12 over all 720p views (0.59 at 1.5 m / 30°), 0.01 at 1080p; always 0
for ARUCO h=0 by construction. Across all four configurations every failure was a stress
case (low contrast + blur 2: 41 of 44 failed views; blur 3: 3 of 44), and every failure
was AIM LOST, never a wrong aim. Aim error is in % of viewport height (target radius 7.5%).

**Choice:** `ARUCO_MIP_36h12` (default), equal or better than `ARUCO` in every cell at
1 m / 30°. `ARUCO` stays available with hamming 0 (hamming ≤ 2 gave +2/48 at 720p, not a
clear enough benefit to loosen it). Switch with `/?dict=ARUCO` on the laptop; the host
sends the dictionary to the phone. Acceptance (both): known seal ids only, one marker per
id (lowest hamming), at least 2 full markers, RMS reprojection below 0.02.

Measured quiet-zone effect (720p, 22% seals): a 15% quiet zone failed from 1.25 m (0/4
conditions), 20% failed at 1.5 m, 25% was reliable to 1.5 m at 30°; hence 25%.

Smallest reliably detected marker at 720p: ~31.5 px side (1.5 m); unreliable at ~27 px
(1.75 m). Assumption for all synthetic numbers: 15.6" 16:9 laptop, portrait phone camera
with ~60° vertical field of view (not measured on the Nothing Phone (3a)).

## Privacy (phone camera)
- The capture `<video>` element is created in JavaScript and never attached to the page;
  the raw camera image is never displayed in any mode (checked by tests and in Chrome).
- **Phone view** (off by default) draws only the pixels inside the screen quadrilateral
  detected in the same frame, inset by about 2%. Everything else is opaque black, with a
  fixed centre crosshair. No reliable solution, or an invalid or non-convex quadrilateral,
  turns the whole view black with AIM LOST. An old quadrilateral is never reused.
- Camera images are processed on the phone only. Nothing is sent, saved or uploaded; only
  aim coordinates and events cross the network.
- **Limits, read before recording a demo:** the mask cannot hide reflections or anything
  that is shown *on* the laptop screen itself (inside the quadrilateral you see the
  screen as the camera sees it, including glare and reflections of people or rooms). An
  inaccurate solution could expose a thin edge just outside the screen. **Review every
  recording before sharing it.**

## Deploy (GitHub + Render free plan)

1. **Push to GitHub.** Create an empty public repo (no README/licence, so nothing to merge),
   e.g. `https://github.com/Jyotirmoy-006/ghost_light`, then in this folder:
   ```bash
   git remote add origin https://github.com/Jyotirmoy-006/ghost_light.git
   git push -u origin main
   ```
   GitHub asks you to sign in (browser prompt or a personal access token as the password).
2. **Create the service on Render.** Sign in at <https://dashboard.render.com> with GitHub.
   Choose **New → Blueprint**, pick the `ghost_light` repo; Render reads `render.yaml`
   (one Node web service, `plan: free`, build `npm ci`, start `npm start`, health `/health`).
   Confirm the plan shows **Free** before you click Apply; do not choose a paid plan.
   (Alternative: **New → Web Service**, same repo, build `npm ci`, start `npm start`,
   instance type **Free**.)
3. **Wait for "Live"**, then open the `https://<name>.onrender.com` URL on the laptop and
   check `https://<name>.onrender.com/health` returns `{"ok":true,...}`.
4. **Free-plan behaviour (Render docs, checked for this step):** a free web service spins
   down after 15 minutes without inbound traffic (HTTP or WebSocket messages) and takes
   about one minute to spin back up (Render shows a loading page). Open the laptop page a
   minute before the session. The filesystem is ephemeral (no effect here: exports are
   saved on the laptop).
5. **Run it.** Laptop: open the HTTPS URL, **Enter the house**. Phone: scan the QR (HTTPS is
   required for the camera), **Take the gun**, allow the camera. Zero once, then run the
   trial blocks and export the JSON into `/evidence`.
6. For the trial over the 5G hotspot: record whether the gun phone is also the hotspot,
   and the transport (P2P/RELAY) shown in the phone's Debug overlay.

## Testing

`npm test` runs property-based tests (fast-check: P1–P11), a synthetic-camera integration
test (real js-aruco2 detector + real solver + production acceptance policy), and a server
smoke test. `npm run e2e` drives a locally installed Chrome over the DevTools protocol (no
extra dependency) through both pages: mouse mode, a trial block with JSON export, and the
gun page with Chrome's fake camera (fail-closed phone view, no `<video>` in the page).
Headless Chrome is not a phone. Synthetic and headless results are NOT proof that real
phones work. Evidence from real sessions (user-saved trial exports) belongs
in `/evidence`; nothing there is generated or edited.

The 4-hour go/no-go gate and thresholds are in `.kiro/specs/ghost-light/requirements.md`
and `/evidence/README.md`. The result stays PENDING until real exports are supplied.

## Repo layout

See `.kiro/steering/structure.md`. Pure logic: `/shared`, `/server/rooms.js`. Client:
`/public`. Tests: `/test`. The `.kiro` folder (steering, specs, hooks) is committed and is
never git-ignored.
