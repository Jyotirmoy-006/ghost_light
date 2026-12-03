// Ghost Light — first-run hints (R94). Each hint is shown once (remembered in the save),
// one at a time, in the hint plate (centre column, clear of every keep-out).

export const HINTS = Object.freeze({
  find: { phone: 'Sweep your lantern across the room to find the dead.', mouse: 'Move the mouse to sweep your lantern across the room.' },
  strike: { phone: 'There! Pull the trigger to strike it.', mouse: 'There! Click to strike it.' },
  shutter: { phone: 'Point the lantern away from the screen to shutter it: oil refills in the dark.', mouse: 'Hold Space (or the right button) to shutter the lantern: oil refills in the dark.' },
  chain: { phone: 'Strike again quickly to grow the chain: every strike scores more.', mouse: 'Strike again quickly to grow the chain: every strike scores more.' },
  shade: { phone: 'A Shade. It takes two strikes.', mouse: 'A Shade. It takes two strikes.' },
  lurker: { phone: 'A Lurker moves only in the dark. Keep it in your light, then strike.', mouse: 'A Lurker moves only in the dark. Keep it in your light, then strike.' },
  widow: { phone: 'The Widow. Strike her again and again: she will not stay still.', mouse: 'The Widow. Strike her again and again: she will not stay still.' },
});

export class Hints {
  // seen(id) -> bool, mark(id) -> void (persists)
  constructor(el, { seen, mark }) {
    this.el = el; this.seen = seen; this.mark = mark;
    this.queue = []; this.until = 0; this.current = null;
  }

  // Queue a hint if it has never been shown. mode: 'phone' | 'mouse'.
  offer(id, mode, ms = 6000) {
    if (!HINTS[id] || this.seen(id) || this.current === id || this.queue.some((q) => q.id === id)) return false;
    this.queue.push({ id, text: HINTS[id][mode] || HINTS[id].mouse, ms });
    return true;
  }

  // Dismiss the current hint early (e.g. the player did the thing).
  done(id) { if (this.current === id) this.until = 0; }

  tick(now) {
    if (this.current && now < this.until) return;
    if (this.current) { this.current = null; this.el.hidden = true; }
    const next = this.queue.shift();
    if (!next) return;
    this.current = next.id;
    this.until = now + next.ms;
    this.el.textContent = next.text;
    this.el.hidden = false;
    this.mark(next.id);
  }

  clear() { this.queue = []; this.current = null; this.until = 0; this.el.hidden = true; }
}
