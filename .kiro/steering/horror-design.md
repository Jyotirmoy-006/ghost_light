---
inclusion: fileMatch
fileMatchPattern: "public/**"
---

# Ghost Light — Horror Art Direction (inclusion: public/**)

## The idea
The player is alone in a dead house with an oil lantern. The four corner seals are "wards"
that keep the ghosts out. Dread and restraint, no gore. The room is dim, never blank: the
lantern beam reveals its detail, and ghosts are only seen inside the beam (with a faint cue
just outside it). Tension comes from darkness, silence, positional sound, a heartbeat and a
dwindling oil supply — never from constant noise or jump-flashes.

Everything is drawn in code or CSS: original art, synthesised audio (Web Audio), no
sprites, no samples, no references to existing works.

## Design tokens (CSS custom properties in public/styles.css — the single source)
| Token | Value | Use |
|---|---|---|
| `--void` | `#040506` | base background, overlays |
| `--soot` | `#0c0e10` | panels, cards, ledger |
| `--bone` | `#d8d0b8` | body text, headings |
| `--lantern` | `#f0b45a` | beam, oil bar, focus outline, primary buttons |
| `--phosphor` | `#a8d8c8` | ghosts and spectral UI (souls count, "Lantern bound") |
| `--blood` | `#8c1c1c` | DANGER ONLY: AIM LOST, low oil (< 20%), game over |

Contrast: body text >= 4.5:1 against its background (checked by `shared/contrast.js`
tests for every text pair used). `--blood` is too dark to be text on `--void`/`--soot`
(about 2.2:1), so danger text is always `--bone` ON a `--blood` plate (about 5.9:1).

## Type
- Display and body: **IM Fell English** (SIL OFL 1.1, © 2010 Igino Marini), bundled from
  this origin as one latin-subset woff2 (`public/fonts/`), no CDN. Fallback stack:
  `Georgia, 'Palatino Linotype', serif`.
- Headings: small caps with letter-spacing. Debug and telemetry text stay monospace.
- Motion is reserved for state changes (pairing, game over, menu open). No idle bouncing.

## Seals as wards (tracking safety comes first — overrides any art decision)
- **Mouse mode (no gun paired): seals are not rendered at all.**
- **Phone mode:** seals render the moment a gun pairs (fade in over <= 300 ms at the full
  configured brightness) and stay rendered on every screen while paired, ABOVE every
  overlay, menu, vignette and grain. The menu never hides them.
- Each seal is framed as a dark wall plaque (carved wood / tarnished brass look) drawn
  OUTSIDE the white quiet zone. The marker pixels and the quiet zone are pure and never
  modified. Frame contrast stays low: no bright rings, no high-contrast square outlines
  near the marker that could form competing contours. Default size 22% of viewport
  height; the seal brightness slider stays.
- The plaque is defined once (`shared/plaque.js`) and the same geometry is rendered by the
  synthetic detection test, so the test measures what the laptop shows. If decoration
  ever makes detection worse, strip it back.
- Ghosts, HUD, effects content and menus never overlap a seal's quiet zone (tested).

## Screen treatment and effects (all drawn UNDER the seals)
- Grain from a precomputed noise tile, faint scanlines, a vignette, and a slow heartbeat
  pulse in the vignette that quickens as a ghost nears. Static layers are cached.
- Never more than 3 flashes per second (there are no deliberate flashes; flicker is a
  small, continuous amplitude). Reduce effects removes grain, pulse and flicker;
  `prefers-reduced-motion` turns Reduce effects on by default.
- Target 60 FPS on an RTX 3050-class laptop; report measured numbers, never assume.

## Screens
Title (dim room, flickering candle, engraved "GHOST LIGHT", "Point. Reveal. Banish.",
Light the lantern / Calibrate / Settings) → Safety notice (once per session) → Pairing
card (parchment: "Bind your lantern", QR, spaced room code, "Play with mouse instead";
"Lantern bound" on pairing) → Play (oil bar + souls count top-centre, AIM LOST
bottom-centre, all between the seals) → Game over ("The lantern goes out", stats, Light
it again / Menu). The ledger menu slides down from the top edge inside the centre column,
away from the seals.

## Reticle (Step 6)
Thin amber (lantern) ring with four ticks; phosphor when over a lit soul; shot markers
phosphor for a hit, dim bone for a miss (never blood red: misses are not danger). Drawn on
the scene canvas, under the seals; Reduce effects removes its pulses.

## Accessibility (mandatory)
Warning before play; Mute and Reduce effects reachable from every screen (buttons, and
keys M / R); visible keyboard focus; ARIA labels; readable contrast; all text selectable;
no more than 3 flashes per second.

## Sound design
Whispers are panned to hint where the ghost is. A heartbeat quickens as the ghost gets
closer. Silence is the default; the game earns sound.
