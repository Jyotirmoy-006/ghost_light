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
- [x] T18 mouse mode (R8) — RAN in real headless Chrome 158 (npm run e2e): beam follows mouse, click, front block 7 shots (6 hit / 1 miss as planned), JSON export verified

## Tests & verification
- [x] T19 property tests P1–P9 (fast-check) all pass
- [x] T20 synthetic-camera integration test (real detector + solver) passes (R38)
- [x] T21 server smoke test passes (R39)
- [x] T22 npm test (28/28), npm ls, npm audit clean; git commit
- [x] T23 README, THIRD_PARTY_NOTICES, evidence/README with GATE text

## Step 2 — robustness & privacy
- [x] T24 Dictionary comparison: ARUCO 25-bit vs MIP_36h12, same poses/blur/noise, 720p+1080p, table; default = winner, configurable (R41) — MIP_36h12 chosen (720p 45/48 vs 40/48); table in README
- [x] T25 Seal size 22% + play-area clearance; presets re-checked (R42) — layout + preset clearance property tests pass; quiet zone 25% by measurement
- [x] T26 Acceptance tightening + wrong-id-never-aim tests (R43, R44) — unit, property and real-detector tests pass
- [x] T27 Capture default 1280x720, remembered high-res toggle; camera selector with re-zero requirement (R45, R46) — checked in Chrome e2e (fake camera)
- [x] T28 Debug shows camera resolution + dictionary (R47) — checked in Chrome e2e
- [x] T29 /shared/privacy-mask.js + P10/P11 fast-check tests + DOM-wiring test (R48–R50) — pass; fail-closed view also checked in Chrome
- [x] T30 README privacy note; verify (npm test/audit/start); commit
- [x] T31 Browser end-to-end incl. mouse mode — RAN: 31/31 checks, real headless Chrome via DevTools protocol (no Playwright dependency)

- [x] T32 Fixes found by the browser check (R51–R53): HUD over a seal and over the right-edge target; full-screen trigger layer blocking every phone control; debug overlay blocking buttons; /gun route 404; seals only sent before the gun joined; right-hand seals drawn mid-screen (step-1 layout bug)
