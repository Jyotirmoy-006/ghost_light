# Ghost Light — Horror Art Direction (inclusion: public/**)

## The idea
A dead house seen only by lantern light. Dread and restraint, no gore. The screen is almost
black; the phone aims a lantern beam, and ghosts are visible only inside it. Tension comes from
darkness, silence, positional sound and a heartbeat — never from constant noise.

## Palette
- Near-black base.
- Sickly pale phosphor (cold greenish-white) for spirits.
- Warm lantern light (amber) for the beam and aim glow.
- One deep red, used ONLY for danger (AIM LOST, misses, danger states).

## Screen treatment
- Subtle CRT texture: grain, faint scanlines, vignette.
- Ghosts are original, drawn in code (no sprites, no references to existing works).
- All audio synthesised with Web Audio (no samples).
- Never more than 3 flashes per second. Readable text contrast everywhere.

## Tracking markers are sacred
The four corner seals are always rendered on the TOP layer. They must never be covered by
grain, darkness, animation, the vignette, the beam, the ghost, or any UI. Keep a white quiet
zone around each marker. A seal brightness slider (to fight camera glare) may dim the seals,
but layout and the top layer rule are fixed.

## Accessibility (mandatory in every public page)
- A warning before play (darkness, flashing lights, sound).
- A mute control.
- A reduce-effects toggle (grain/scanlines/flicker off, steady beam).
- No more than 3 flashes per second.
- Readable text contrast.

## Sound design
Whispers are panned to hint where the ghost is. A heartbeat quickens as the ghost gets closer.
Silence is the default; the game earns sound.
