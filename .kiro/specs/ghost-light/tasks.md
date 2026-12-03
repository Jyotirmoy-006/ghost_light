# Ghost Light — Tasks (Step 1)

Tick a task only after its check passes.

## Foundations
- [x] T1 package.json + install ws/js-aruco2/qrcode-generator (fast-check dev), registry licence check (all MIT)
- [x] T2 LICENSE (MIT), .gitignore (node_modules, .env only), render.yaml (R40)
- [x] T3 .kiro steering files + hook (validated against current Kiro hook docs; valid, agent-saves only)

## Shared modules
- [x] T4 shared/homography.js: normalised DLT, guards — checks: P1, P2, P3, P4 pass (R12, R29–R32)
- [x] T5 shared/filter.js: One Euro — check: P5 passes (R33)
- [x] T6 shared/aim-history.js: 80/200 ms rules — check: P6 passes (R34, R16)
- [x] T7 shared/hit-test.js: aspect-correct — check: P8 passes (R36, R24)
- [x] T8 shared/protocol.js: validation — check: P7 passes (R35, R5)

## Server
- [x] T9 server/rooms.js pure logic — checks: room unit tests + P9 pass (R2, R5, R6, R37)
- [x] T10 server/index.js static + /health + ws wiring — check: smoke test passes (R39)

## Client
- [x] T11 public/index.html + host.js: room, QR, seals, layout send, resize/fullscreen resend (R1, R9, R10)
- [x] T12 public/tracker-worker.js: js-aruco2 in worker (R11)
- [x] T13 public/transport.js: WebRTC + fallback (R3, R4, R5)
- [x] T14 public/gun.html + gun.js: camera, worker, homography, filter, history, trigger, zeroing, debug (R7, R11–R17, R21)
- [x] T15 public/lantern.js + audio.js: lantern room, ghost, synth audio (R18–R22)
- [x] T16 public/trial.js: blocks, presets, export (R24–R28)
- [x] T17 public/styles.css: art direction + accessibility (R9 layering, a11y)
- [ ] T18 mouse mode (R8) — implemented (mouse aim + click in host.js); browser run NOT DONE, so unticked

## Tests & verification
- [x] T19 property tests P1–P9 (fast-check) all pass
- [x] T20 synthetic-camera integration test (real detector + solver) passes (R38)
- [x] T21 server smoke test passes (R39)
- [x] T22 npm test (28/28), npm ls, npm audit clean; git commit
- [x] T23 README, THIRD_PARTY_NOTICES, evidence/README with GATE text
