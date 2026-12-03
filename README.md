# Ghost Light

A browser-based light-gun experience for Kiroween 2026 (Resurrection category). You are
alone in a dead house with an oil lantern. A phone is the lantern; the laptop shows the dim
parlour. The phone's rear camera tracks four ArUco "corner seals" on the laptop screen, the
wards that keep the ghosts out, and aims the beam. Ghosts are seen only inside the beam.
Point. Reveal. Banish.

**Tracking method:** phone-camera tracking with ArUco markers. This is NOT the original CRT
light-gun sensing method (no photodiode/CRT flash detection) and never claims to be.

All ghosts are original and drawn in code; all audio is synthesised with Web Audio; no
third-party game names, characters, logos, fonts or copyrighted audio. The wall, panelling
and floor surfaces use three CC0 photo textures from Poly Haven, bundled and credited in
THIRD_PARTY_NOTICES.md; everything else in the room is drawn in code.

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

## How to play

1. Laptop: open the HTTPS URL. On the title screen choose **Light the lantern**
   (this also unlocks audio). A safety notice appears once per session.
2. The pairing card, **Bind your lantern**, shows a QR code and the room code. Phone: scan
   it (opens `/gun?room=CODE`), allow the camera, tap **Take the gun**. The card says
   **Lantern bound**, collapses, and the four wards fade in. (Or **Play with mouse instead**.)
3. Sweep the beam. Ghosts show only in the light, with a faint cue just outside it; whispers
   are panned toward them and the heartbeat quickens as they near. Pull the trigger
   (phone) or click (mouse) on a ghost to banish it.
4. **Lantern oil** drains slowly while the beam is lit and refills slowly while it is out
   (phone: point away; mouse: hold Space or the right button to shutter). Below 20% the bar
   turns red and the beam narrows. At 0: "The lantern goes out" → **Light it again** / **Menu**.

### Souls
Three kinds of soul haunt the parlour. All of them are drawn in code and visible only in the beam.

| Soul | Size | Hits | Points | Behaviour |
|---|---|---|---|---|
| Wisp | small | 1 | 1 | flees the light |
| Shade | large | 2 | 3 | stares, drifts closer, is knocked back when hit |
| Lurker | medium | 1 | 2 | freezes while lit, creeps toward the lantern when dark; if it reaches you it snuffs 15% oil |

| The Widow (boss) | large | 4 / 5 / 6 | 15 | every 4th night; blinks away when struck, calls Wisps |

Tip: a Lurker only moves while it is dark, so keep it in the beam or shutter only briefly.
Each banished soul returns oil (12% on Easy, 10% Normal, 8% Nightmare) and plays a spiral
of motes. Sizes above are Nightmare; Easy souls are 1.75x larger, Normal 1.3x.

### Runs, nights and progression
- **Difficulty** (Settings): **Easy** (default), Normal, Nightmare (= the Step 4 tuning).
  Easy: souls 1.75x larger, 45% slower, Wisps flee at half speed, oil drains at 55% and
  refills 1.4x faster, a Lurker steals 5% oil, chain window 4.5 s, no Lurkers before night 3.
  It applies from the next run.
- **Nights:** each night has a quota (Easy 4, +2 per night). Night 1 is Wisps only, Shades
  join on night 2, then Lurkers. Every 4th night the Widow comes; the night ends when she falls.
- **Chain:** strike again within the window and the chain grows; the multiplier is
  1 + chain/3 (max x5). A miss breaks it. A cleared night adds 10 x night x (0.5 + oil).
- **Dawn:** after each night, +35% oil and a choice of one of 3 **charms** (11 in all, such as
  Wide Wick, Frugal Flame, Blessed Oil, Mercy and Grave Bell) that last for the run.
- **Embers** come from every run (score / 4 + 5 per dawn) and buy permanent **Workshop**
  upgrades: Deep Reservoir, Polished Lens, Second Wick (relight once at 30%), Keeper's
  Luck (4 charm choices), Ember Hoard, Starting Charm.
- **Omens:** 14 achievements, each worth embers. The **Journal** shows each soul you have
  met (with its lore) and every omen.
- **Tonight's Haunting:** one daily run seeded by the UTC date (the same souls and charm
  offers for everyone that day), Normal difficulty, its own best, +50% embers.
- **First run:** short hints teach sweeping, striking, shuttering, chains and each new soul
  (each shown once).
- Everything is saved in this browser only (`localStorage`, one versioned key, repaired if
  damaged). Settings → **Reset progress** erases it. The Step 4 best score is migrated as
  the Nightmare best.

### Room, performance, install
- The parlour uses CC0 photo textures (wallpaper, panelling, floorboards in perspective),
  baked occlusion and contact shadows, a dead chandelier and a moonlight shaft from the
  window. If the textures cannot load, the code-drawn room is used. The dark is still
  calibrated to about L* 6.
- An automatic quality governor measures frame time and drops dust, particles and grain if
  frames run long, then restores them when there is headroom (Debug shows the tier).
- The laptop page is installable (manifest + service worker). After one visit it opens
  offline in mouse mode; pairing a phone always needs the network. The service worker is
  network-first, so a new deploy shows on the next load.

### Smooth scope, reticle and feedback (Step 6)
- The laptop draws the beam and a **reticle** from a critically damped spring that follows
  the newest phone aim (`public/aim-smoother.js`: 75 ms smoothing, 40 ms velocity
  extrapolation, at most 50 ms). After 250 ms without a valid packet, or on AIM LOST, there
  is no reticle and AIM LOST shows. This is visual only. Shots still use the phone's own aim
  history (touch time − 80 ms, max age 200 ms).
- Reticle: amber ring with four ticks; phosphor and tighter over a lit soul; each shot
  pulses at the point the shot registered, then leaves a marker (phosphor hit, bone miss).
  Settings → Reticle on/off and Reticle size (remembered). Shown in Calibrate too; the
  trial's targets and scoring are unchanged and there is no aim assist.
- Phone: the trigger fires on touch-down, vibrates 15 ms where supported, pulses at once,
  and shows HIT / MISS with a short tone when the laptop answers. Debug shows that shot's
  round trip.
- Phone hints, computed from the live detection: no seals, only one seal ("face the screen /
  reduce glare"), seals under 31 camera px ("Move closer"), detection over 60 ms ("Slow:
  try standard resolution"). **Copy debug text** copies the debug overlay (seals with ids,
  pixel size and hamming, camera, dictionary, FPS, detection time, transport, round trips)
  so it can be pasted into a chat.
- Lag compensation (game only): the laptop keeps 600 ms of ghost positions; a phone shot
  hits a ghost where it is now OR where it was (one-way delay from the median of the last 10
  measured round trips / 2, plus the 35 ms display delay), at most 250 ms back.
- One Euro parameters (0.2, 22) were chosen from a synthetic table
  (`node test/helpers/motion-paths.js`): rest RMS jitter 0.641e-3 vs 0.655e-3 for Step 4's
  (0.6, 15), motion lag (pan + flick) 9.03e-3 vs 11.21e-3.
- Transport: the laptop no longer offers WebRTC into an empty room. It says hello; the
  phone asks for an offer. Round trips are measured host↔phone over the live path.
The phone schedules detection per camera frame (`requestVideoFrameCallback`), reads frames
back inside the worker where supported, and sends aim up to about 60 Hz.

### Wards (the corner seals)
- **Mouse mode:** the wards are not drawn at all (a mouse needs no tracking).
- **Phone paired:** the wards fade in within 300 ms (measured 255 ms in Chrome) and stay on
  every screen, above every menu and effect, framed as dark wooden plaques. The plaque sits
  outside the white quiet zone and was shown by the synthetic detection test not to change
  detection (see Testing). Dim them with **Seal brightness** in the ledger if the phone sees glare.

### Screens, keys and accessibility
- Title, safety notice, pairing card, play, game over, and the **ledger** (menu, slides down
  from the top): seal brightness, Mute, Reduce effects, Debug overlay, Zero aim, Calibrate,
  Back to title.
- On every screen: **Mute (M)**, **Reduce effects (R)**, **Menu (Esc)**. Reduce effects
  removes grain, scanlines, the heartbeat pulse and flicker; it is on by default if the
  system asks for reduced motion. Banish glints are the only flashes and a limiter caps
  them at 3 per second.
- Ambient: the room is calibrated to about 6% *lightness* (CIE L* ≈ 6, relative luminance
  ≈ 0.0066 on the displayed frame). For a brighter room add `?ambient=0.02` (or `0.06`) to
  the laptop URL.

### Calibrate (go/no-go session)
**Calibrate** opens the scored trial unchanged: fully visible circular targets (15% of
viewport height), no aim assist, every trigger pull counts (AIM LOST = miss). Blocks: front
7 / ~30° left 7 / ~30° right 6 / restart 10. Zero first if the beam is offset (ledger →
**Zero aim**, aim at the centre ring, tap the trigger), then **Export JSON** and save the
file into `/evidence`.
- Transport: WebRTC DataChannel preferred, automatic WebSocket-relay fallback after 5 s.
  `?transport=relay` forces the fallback (visible in the phone's debug overlay).
- Debug overlay (phone, **Debug** button): markers seen, tracking FPS, detection time,
  round-trip time, transport (P2P/RELAY), AIM LOST count, actual camera resolution,
  processing width, active dictionary, zero state.
- Laptop layout: every HUD box, card and the ledger sit in the centre column or the bands
  between the seals and never touch a quiet zone (tested at 16:9, 16:10, 4:3, 21:9 and in
  Chrome). During a calibration block the panel and the Mute/Reduce/Menu bar hide so
  nothing covers a target (keys still work); **Esc** abandons a running block (shots
  already fired stay in the export).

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

## Selling it (research notes; nothing implemented)
No payment, account or analytics code is in the game. What the research found:
- itch.io accepts payment for browser (HTML5) games only as pay-what-you-want donations; a
  paid game there must be a download ([itch.io forum](https://itch.io/t/6277781/can-i-lock-browser-based-html-game-behind-paywall),
  [itch.io developers](https://itch.io/developers)). A common model is a free web demo plus a paid download.
- Replay value is what supports a price ([pricing notes](https://www.cloudspress.com/how-to-price-an-indie-game-on-steam-without-undercutting-its-long-term-revenue/)).
  Persistent upgrades that survive a failed run are the usual "one more run" hook in roguelites
  ([meta progression](https://heroiclabs.com/blog/what-is-meta-progression-in-games/)), which is why Step 5 adds
  Embers, the Workshop, omens and a daily run.
- The unusual hook here is a phone used as a light gun without extra hardware. A store page
  would need a short clip of it working on a real phone, and that has not been recorded yet.

## Deploy (GitHub + Render free plan)

**Region:** `render.yaml` now asks for `region: singapore`. Render sets a region when a
service is created, so the existing service must be recreated from the blueprint (or a new
service made in Singapore) and redeployed. Pushing the change alone does not move it.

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
5. **Run it.** Laptop: open the HTTPS URL, **Light the lantern**. Phone: scan the QR (HTTPS is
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
`node test/helpers/decoration-report.js` prints detection with and without the plaques;
`node test/helpers/ambient-shots.js` renders the ambient comparison into `evidence/screens/`.
Step 4 adds P12 (aim interpolation), soul behaviour tests, a synthetic hand-track test of
the One Euro filter, and transport tests. Two bugs present since Step 1 were found and
fixed: the phone passed milliseconds to the One Euro filter, which expects seconds, so
the filter did almost no smoothing (alpha ≈ 0.995 at 30 fps); and WebRTC signalling was
double-wrapped, so the server dropped every offer/answer and P2P never connected (all
earlier sessions ran on the WebSocket relay). The e2e now shows `transport: P2P` in Chrome.
Headless Chrome is not a phone. Synthetic and headless results are NOT proof that real
phones work. Evidence from real sessions (user-saved trial exports) belongs
in `/evidence`; nothing there is generated or edited.

The 4-hour go/no-go gate and thresholds are in `.kiro/specs/ghost-light/requirements.md`
and `/evidence/README.md`. The result stays PENDING until real exports are supplied.

## Repo layout

See `.kiro/steering/structure.md`. Pure logic: `/shared`, `/server/rooms.js`. Client:
`/public`. Tests: `/test`. The `.kiro` folder (steering, specs, hooks) is committed and is
never git-ignored.
