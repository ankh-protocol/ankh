// Pictures that arrive unevenly. Each is a message of its own, so a small one
// may overtake a large one, and any may be lost. Most are only what changed
// since the one before, so after a gap nothing can be shown until the next
// that's whole, which this asks for.

import type { Picture } from './formats.ts';

/** How long to wait for one that others have overtaken, before it counts as lost. */
const PATIENCE_MS = 200;
/** How long to wait for a whole one, before asking again. */
const ASK_MS = 500;
/** The most to keep for later. */
const MOST = 120;

export class Frames {
  /** The number of the one to show next, or undefined if it has to be a whole one. */
  private next?: number;
  private shown = -1;
  private readonly early = new Map<number, Picture>();
  /** Since when one is missing. */
  private since?: number;
  private asked: number;
  private readonly show: (p: Picture) => void;
  private readonly ask: () => void;

  /** Whoever makes this has just asked for a whole one. */
  constructor(show: (p: Picture) => void, ask: () => void, now = performance.now()) {
    this.show = show;
    this.ask = ask;
    this.asked = now;
  }

  take(p: Picture, now = performance.now()): void {
    if (p.number <= this.shown) return;
    if (p.key || p.number === this.next) {
      this.since = undefined;
      this.showFrom(p);
    } else this.early.set(p.number, p);
    if (this.early.size > MOST) this.early.delete(Math.min(...this.early.keys()));
    if (this.early.size > 0) this.since ??= now;
    if (this.next !== undefined && this.since !== undefined && now - this.since > PATIENCE_MS) this.next = undefined;
    else if (this.next !== undefined || now - this.asked < ASK_MS) return;
    this.asked = now;
    this.ask();
  }

  /** Shows one, and those that came before it but are of after. */
  private showFrom(first: Picture): void {
    for (let p: Picture | undefined = first; p; p = this.early.get(this.next!)) {
      this.show(p);
      this.shown = p.number;
      this.next = p.number + 1;
    }
    for (const n of this.early.keys()) if (n <= this.shown) this.early.delete(n);
  }
}
