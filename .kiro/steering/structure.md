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
