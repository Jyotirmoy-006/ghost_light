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

## Step 3 — presentation, wards and lantern oil (tick only after the check passes)
- [x] T33 Steering (horror-design, product, structure, front matter) + spec updated FIRST — steering front matter added (fileMatch now real), horror-design/product/structure + spec updated before code
- [x] T34 Design tokens + IM Fell English vendored (OFL) + THIRD_PARTY_NOTICES (R54, R56) — tokens in styles.css; IM Fell English woff2 vendored (OFL, hash in notices); loads in Chrome
- [x] T35 shared/contrast.js + test over every text token pair (R55) — all 8 text pairs >= 4.5:1 (min bone on blood 5.93)
- [x] T36 shared/seal-visibility.js + tests: hidden w/o gun, visible <= 300 ms, visible with menu open (R57, R58) — unit + property tests pass; Chrome: visible +8 ms, full +255 ms, rendered with menu open
- [x] T37 shared/plaque.js + host drawing + synthetic test before/after decoration (R59, R60) — before/after identical (24/24 solved, seals 3.96/4.00); quiet-zone pixels unchanged; nothing stripped
- [x] T38 shared/ui-layout.js + layout test at 16:9, 16:10, 4:3, 21:9 incl. ghost bounds (R61) — all rects clear at 4 aspects; ghost clamp property; Chrome: 0 overlaps on every screen
- [x] T39 shared/oil.js + property tests (R69) — range, monotonic, latch, beam narrowing: property tests pass
- [x] T40 public/room.js (dim room, beam reveal, ghost cue) + effects.js (R65, R70) — ambient calibrated to L* 6 (displayed frame 0.0115 incl. grain); frame work 0.65 ms on RTX 3050 (headless)
- [x] T41 Screens: title, notice, pairing, play HUD, game over, ledger (R62–R68, R71) — Chrome e2e 37/37: all screens, ledger, a11y bar, keys, calibrate export
- [x] T42 Verify: npm test, audit, start, /health / /gun; screenshots to evidence/screens; FPS measured or NOT MEASURED; commit — npm test 61/61, audit 0, /health / /gun 200; screenshots in evidence/screens; commit

## Step 4 — smooth scope, souls, atmosphere, performance (tick only after the check passes)
- [x] T43 Steering + spec updated FIRST (product scope, R72–R81)
- [x] T44 shared/aim-interp.js + P12 property tests; host renders phone aim through it (R72, R73)
- [x] T45 One Euro retune measured on a synthetic hand track, before/after table (R74)
- [x] T46 Gun: requestVideoFrameCallback, worker-side readback, 60 Hz aim (R75)
- [x] T47 P2P fix: gun requests offer on join; checked in Chrome (R76)
- [x] T48 shared/souls.js (types, behaviour, spawning, banish, oil return) + property tests (R77–R79)
- [x] T49 public/souls-render.js: procedural bodies, eyes, tails, particles, banish spiral (R77, R79)
- [x] T50 Atmosphere: dust motes, portrait eyes, glint limiter (R80)
- [x] T51 Perf: cached beam masks, pooled particles, frame work before/after (R81)
- [x] T52 Verify: npm test, audit, e2e, screenshots, commit, push, Render live
## Step 5 — difficulty, nights, progression, realism, performance (tick only after the check passes)
- [x] T53 Steering + spec updated FIRST (product scope, structure, R82–R97)
- [x] T54 shared/difficulty.js + shared/rng.js (seeded, daily seed) + tests (R82, R92)
- [x] T55 shared/run.js: nights, quota, chain, scoring, dawn, Second Wick + tests (R84, R85, R87)
- [x] T56 shared/charms.js + shared/progress.js (save, repair, migrate, embers, workshop) + omens + tests (R89–R91, R93)
- [x] T57 shared/souls.js: per-soul size, difficulty/charm mods, night plan, Widow + keep-out property tests (R82, R84, R86)
- [x] T58 shared/quality.js governor + tests (R96)
- [x] T59 Room realism: CC0 textures (resized), baked lighting, chandelier, moonlight, fallback; ambient still calibrated (R95)
- [x] T60 Screens: title, dawn (charms), workshop, journal, game over (embers, omens, next goal), settings (difficulty, volume, reset) (R83, R85, R89, R91, R93)
- [x] T61 Feel: floating text, chain HUD, chime, shake, hit-stop, Widow art, bell/dawn audio (R86, R88)
- [x] T62 Tutorial hints, first run only (R94)
- [x] T63 PWA: manifest, icons, network-first service worker (R97)
- [x] T64 Verify: npm test, audit, e2e (updated for the new screens), screenshots, frame work measured, commit, push, Render live
## Step 6 — feel, feedback, transport; FEATURE FREEZE (tick only after the check passes)
- [x] T65 Steering + spec updated FIRST (R98–R111)
- [x] T66 public/aim-smoother.js + tests; beam + reticle render from it (R98)
- [x] T67 One Euro parameter table on slow pan / fast flick / rest; choose by the rule (R99)
- [x] T68 Transport: hello/need-offer (no offer without a gun), peer ping median + tests (R100, R101)
- [x] T69 render.yaml region singapore (R102)
- [x] T70 shared/tracking-hints.js + gun hints, debug overlay, Copy debug text + tests (R103, R104)
- [x] T71 Reticle states, settings, trial reticle (R105–R107)
- [x] T72 Phone: pointerdown, vibrate, local pulse, HIT/MISS tone, shot round trip (R108, R109)
- [x] T73 shared/lag-comp.js + host integration + P18–P22 (R110, R111)
- [x] T74 Verify: npm test, audit, e2e, npm start, /health / /gun; reticle screenshots; local commit (no push)
- [x] T75 Reconnection fix: server idle timeout 15 s (R112), gun retries refused joins with a visible reason (R113); smoke test

## Step 7 — phone UI cleanup (tick only after the check passes)

- [x] T76 Steering + spec updated FIRST (R114–R119)
- [x] T77 gun.html + styles: status bar, camera panel, trigger zone, settings sheet, safe areas (R114–R118)
- [x] T78 gun.js: sheet open/close, Phone view remembered, status pill text (R115, R117)
- [x] T79 e2e: zone sizes, no scroll, sheet controls tappable, privacy checks unchanged (R114–R119)
- [x] T80 Verify: npm test, audit, e2e, phone screenshot; commit; push; Render live
- [x] T81 Steering + spec updated FIRST (R120–R122)
- [x] T82 shared/lag-comp.js ClockOffset + shotWindow + windowTimes; souls.shoot takes a list (R120, R121)
- [x] T83 host: per-shot window, debug line; test/step7.test.js P23–P26 (R122)
- [x] T84 Verify: npm test, audit, e2e; commit; push; Render live
