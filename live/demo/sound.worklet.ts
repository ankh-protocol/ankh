// What runs on the browser's audio thread: taking sound in pieces of 20 ms, and
// playing it as evenly as it can.

import { JitterBuffer } from '../src/jitter.ts';

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, of: new () => AudioWorkletProcessor): void;

/** 20 ms at 48 kHz. */
const PIECE = 960;

class Take extends AudioWorkletProcessor {
  private piece = new Float32Array(PIECE);
  private at = 0;

  process([input]: Float32Array[][]): boolean {
    const samples = input?.[0];
    if (!samples) return true;
    for (const s of samples) {
      this.piece[this.at++] = s;
      if (this.at < PIECE) continue;
      this.port.postMessage(this.piece, [this.piece.buffer]);
      this.piece = new Float32Array(PIECE);
      this.at = 0;
    }
    return true;
  }
}

class Play extends AudioWorkletProcessor {
  /** It plays 60 ms late, or up to 200. */
  private readonly buffer = new JitterBuffer(PIECE * 3, PIECE * 10);

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<Float32Array>) => this.buffer.push(e.data);
  }

  process(_: unknown, [output]: Float32Array[][]): boolean {
    const [first, ...rest] = output!;
    this.buffer.pull(first!);
    for (const o of rest) o.set(first!);
    return true;
  }
}

registerProcessor('take', Take);
registerProcessor('play', Play);
