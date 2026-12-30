// Playing sound that arrives unevenly: it waits until there's a little, and
// plays at an even pace. Too little, and it waits again; too much, and it skips.

export class JitterBuffer {
  private readonly ring: Float32Array;
  private readonly target: number;
  private readonly most: number;
  private start = 0;
  private count = 0;
  private waiting = true;
  /** How often it ran out, and how many samples it skipped. */
  underruns = 0;
  skipped = 0;

  /** In samples: how much to have before it plays, and at which it skips back to that. */
  constructor(target: number, most: number) {
    this.target = target;
    this.most = most;
    this.ring = new Float32Array(most * 2);
  }

  get length(): number {
    return this.count;
  }

  push(samples: Float32Array): void {
    const { ring } = this;
    for (const s of samples.length > ring.length ? samples.subarray(-ring.length) : samples) {
      if (this.count === ring.length) this.drop(1);
      ring[(this.start + this.count++) % ring.length] = s;
    }
    if (this.count > this.most) this.drop(this.count - this.target);
  }

  private drop(n: number): void {
    this.start = (this.start + n) % this.ring.length;
    this.count -= n;
    this.skipped += n;
  }

  /** Fills `out`, with silence where there's nothing. */
  pull(out: Float32Array): void {
    if (this.waiting && this.count < this.target) return void out.fill(0);
    this.waiting = false;
    for (let i = 0; i < out.length; i++) {
      if (this.count === 0) {
        out.fill(0, i);
        this.waiting = true;
        this.underruns++;
        return;
      }
      out[i] = this.ring[this.start]!;
      this.start = (this.start + 1) % this.ring.length;
      this.count--;
    }
  }
}
