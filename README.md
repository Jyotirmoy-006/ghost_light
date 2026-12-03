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
  round-trip time, transport (P2P/RELAY), AIM LOST count.

### Camera resolution note (important for the 1 m go/no-go)
The default capture is 1280x720 (portrait frame 720 wide, per spec). Synthetic-camera tests
(720 px processing, clean renders) detect 3-4/4 seals at 1 m including ~30° standing angles,
with aim error 0.05-0.63% of viewport height; the smallest reliable marker is ~31 px
(≈1.25 m at 18% seals). Real phones add compression and hand motion. If tracking is
marginal at 1 m, press **Cam: 1280 → 1920** on the phone (high-res mode: 1920x1080 capture,
1080 px processing; in synthetics this detects 4/4 at 1 m / 30°, aim error 0.15%). This is a
documented deviation from the "about 1280x720" capture, off by default, and was reported to
the user.

## Deploy (GitHub + Render free plan)

1. Create a public GitHub repo (e.g. `ghost-light`), then:
   ```bash
   git remote add origin https://github.com/<you>/ghost-light.git
   git push -u origin main
   ```
2. On <https://render.com> (check the current free-plan terms there — do not select a paid
   plan): **New + → Web Service**, connect the repo. Render reads `render.yaml`
   (build `npm ci`, start `npm start`, health check `/health`).
3. Wait for the build; open the HTTPS URL (e.g. `https://ghost-light.onrender.com`).
   Note: free services sleep when idle — the first load after a pause can take ~30-60 s
   (cold start). Reload once if the QR or room code does not appear immediately.
4. Laptop: open the HTTPS URL. Phone: scan the QR (must be HTTPS for the camera).
5. For the trial over the 5G hotspot: laptop on the hotspot Wi-Fi, phone on mobile data
   (or both on the same hotspot; record which in the evidence notes).

## Testing

`npm test` runs property-based tests (fast-check), a synthetic-camera integration test
(real js-aruco2 detector + real solver), and a server smoke test. Synthetic results are NOT
proof that real phones work. Evidence from real sessions (user-saved trial exports) belongs
in `/evidence`; nothing there is generated or edited.

The 4-hour go/no-go gate and thresholds are in `.kiro/specs/ghost-light/requirements.md`
and `/evidence/README.md`. The result stays PENDING until real exports are supplied.

## Repo layout

See `.kiro/steering/structure.md`. Pure logic: `/shared`, `/server/rooms.js`. Client:
`/public`. Tests: `/test`. The `.kiro` folder (steering, specs, hooks) is committed and is
never git-ignored.
