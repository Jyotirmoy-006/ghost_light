---
inclusion: always
---

# Ghost Light — Structure Steering

```
/package.json, /package-lock.json, /LICENSE (MIT), /README.md, /THIRD_PARTY_NOTICES.md
/.gitignore               (node_modules, .env only — NEVER ignore .kiro)
/render.yaml              one free Node web service
/server/index.js          static files + WebSocket rooms + health route
/server/rooms.js          pure room logic (no socket library imports)
/shared/protocol.js       message validation
/shared/homography.js     normalised DLT, least squares over all detected corners
/shared/filter.js         One Euro filter
/shared/aim-history.js    timestamped aim buffer
/shared/hit-test.js       aspect-correct hit test
/shared/privacy-mask.js   phone-view masking geometry (pure)
/shared/seals.js          seal layout + marker acceptance (pure)
/shared/plaque.js         seal plaque frame geometry, shared by host + synthetic test (pure)
/shared/seal-visibility.js  seal render state: hidden / fading in / visible (pure)
/shared/oil.js            lantern-oil state machine (pure)
/shared/contrast.js       WCAG contrast for design-token text pairs (pure)
/shared/ui-layout.js      HUD / menu / ghost-safe rectangles clear of the seals (pure)
/shared/aim-interp.js     host-side snapshot interpolation of phone aim (pure, Step 4)
/shared/souls.js          soul behaviour: Wisp, Shade, Lurker, Widow (pure)
/shared/flash-limit.js    <= 3 flashes per second limiter (pure)
/shared/difficulty.js     Easy / Normal / Nightmare tuning (pure, Step 5)
/shared/rng.js            seeded RNG + daily seed (pure)
/shared/run.js            nights, quota, chain scoring, dawn, Second Wick (pure)
/shared/charms.js         run-only charms and offers (pure)
/shared/progress.js       versioned local save: embers, workshop, journal, omens (pure)
/shared/quality.js        automatic quality governor (pure)
/public/souls-render.js   soul art, particles, dust, floating text (cached sprites)
/public/aim-smoother.js   render-only critically damped spring + bounded extrapolation (Step 6)
/public/reticle.js        laptop reticle + shot pulse/markers (Step 6)
/shared/tracking-hints.js plain-language phone tracking hints from measurements (pure, Step 6)
/shared/lag-comp.js       ghost position history, rewind clamp, one-way delay estimate (pure, Step 6)
/test/helpers/motion-paths.js  synthetic slow pan / fast flick / rest paths for One Euro tuning
/public/hints.js          first-run hints (DOM)
/public/textures/         CC0 Poly Haven textures, resized to 512 px (credits in THIRD_PARTY_NOTICES.md)
/public/manifest.webmanifest, /public/sw.js, /public/icons/   installable host (PWA)
/public/room.js           dim room art + cached layers + beam reveal
/public/effects.js        grain tile, scanlines, vignette, heartbeat pulse (cached)
/public/screens.js        title / notice / pairing / play / game over / ledger state
/public/fonts/            IM Fell English latin woff2 + OFL.txt (vendored, no CDN)
/evidence/screens/        automated UI screenshots (NOT trial evidence)
/public/index.html, /public/host.js   laptop (host)
/public/gun.html, /public/gun.js      phone (gun)
/public/tracker-worker.js             marker detection in a Web Worker
/public/transport.js                  WebRTC with WebSocket fallback
/public/lantern.js, /public/audio.js, /public/trial.js, /public/styles.css
/test/*.test.js, /test/helpers/synthetic-camera.js
/test/privacy-mask.test.js (P10, P11)
/evidence/README.md       user-saved exports only; never generated or edited
```

## Rules
- Keep every module single-purpose. Pure logic in /shared and /server/rooms.js must run under
  Node without DOM or ws.
- Files in /public are served as-is. ES modules with `<script type="module">`. No bundling.
- Tests live in /test, helpers in /test/helpers. `npm test` must pass before any commit.
- New top-level files or directories need a matching requirements note; do not add
  dependencies beyond ws, js-aruco2, qrcode-generator (+ fast-check dev).
