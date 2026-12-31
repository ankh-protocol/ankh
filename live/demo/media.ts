// Voice and video over a live channel: WebCodecs makes the packets and reads
// them, and the channel carries them like any other bytes.

import type { Picture, Size, Sound } from '../src/formats.ts';
import { Frames } from '../src/frames.ts';

const RATE = 48_000;
/** What one message has of sound. */
const MOMENT_US = 20_000;

let context: Promise<AudioContext> | undefined;
/** The page's sound. Browsers start it only once something was clicked. */
export function sound(): Promise<AudioContext> {
  return (context ??= (async () => {
    const c = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
    await c.audioWorklet.addModule('/live/demo/sound.worklet.ts');
    return c;
  })()).then(async (c) => {
    if (c.state === 'suspended') await c.resume();
    return c;
  });
}

/** Sends the sound of a stream, as Opus. Gives what stops it. */
export async function sendSound(stream: MediaStream, send: (data: Uint8Array) => void, heard: (level: number) => void): Promise<() => void> {
  const c = await sound();
  const source = c.createMediaStreamSource(stream);
  const take = new AudioWorkletNode(c, 'take', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
  const encoder = new AudioEncoder({
    output(chunk) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      send(data);
    },
    error: (e) => console.error('sound', e),
  });
  encoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1, bitrate: 32_000, opus: { frameDuration: MOMENT_US, usedtx: false } } as AudioEncoderConfig);
  let samples = 0;
  take.port.onmessage = ({ data }: MessageEvent<Float32Array<ArrayBuffer>>) => {
    if (encoder.state !== 'configured') return;
    const piece = new AudioData({ format: 'f32', sampleRate: RATE, numberOfFrames: data.length, numberOfChannels: 1, timestamp: (samples / RATE) * 1e6, data });
    samples += data.length;
    encoder.encode(piece);
    piece.close();
    heard(levelOf(data));
  };
  source.connect(take);
  return () => {
    source.disconnect();
    take.port.onmessage = null;
    if (encoder.state !== 'closed') encoder.close();
    heard(0);
  };
}

const levelOf = (samples: Float32Array) => Math.sqrt(samples.reduce((n, s) => n + s * s, 0) / samples.length);

/** Plays someone's voice. */
export class Speaker {
  private decoder?: AudioDecoder;
  private node?: AudioWorkletNode;
  private readonly heard: (level: number) => void;

  constructor(heard: (level: number) => void) {
    this.heard = heard;
  }

  async start(): Promise<void> {
    const c = await sound();
    const node = new AudioWorkletNode(c, 'play', { numberOfInputs: 0, outputChannelCount: [2] });
    node.connect(c.destination);
    this.node = node;
    this.decoder = new AudioDecoder({
      output: (data) => {
        const samples = new Float32Array(data.numberOfFrames);
        data.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
        data.close();
        this.heard(levelOf(samples));
        node.port.postMessage(samples, [samples.buffer]);
      },
      error: (e) => console.error('voice', e),
    });
    this.decoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1 });
  }

  private last = -1;

  take({ number, data }: Sound): void {
    // One that others have overtaken is too late to be heard.
    if (number <= this.last || this.decoder?.state !== 'configured') return;
    this.last = number;
    this.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: number * MOMENT_US, data: data as Uint8Array<ArrayBuffer> }));
  }

  stop(): void {
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.node?.disconnect();
  }
}

/** A size that pictures are made in. */
export interface Made {
  size: Size;
  width: number;
  height: number;
  bitrate: number;
  /** One frame of how many is sent. */
  every: number;
  /** Does anyone want them? */
  wanted(): boolean;
  send(key: boolean, data: Uint8Array): void;
  /** Whether too much waits already: then a frame isn't sent, nor those after it until the next that's whole. */
  full(): boolean;
}

/** Sends pictures in several sizes, each as VP8. */
export class Pictures {
  private readonly encoders: { made: Made; encoder: VideoEncoder; canvas: OffscreenCanvas; whole: boolean; broken: boolean }[];
  private count = 0;

  constructor(sizes: Made[]) {
    this.encoders = sizes.map((made) => {
      const e = {
        made,
        canvas: new OffscreenCanvas(made.width, made.height),
        /** Whether the next has to be whole. */
        whole: true,
        broken: false,
        encoder: new VideoEncoder({
          output: (chunk) => {
            const key = chunk.type === 'key';
            if (made.full()) e.broken = true;
            else if (key) e.broken = false;
            if (e.broken) return;
            const data = new Uint8Array(chunk.byteLength);
            chunk.copyTo(data);
            made.send(key, data);
          },
          error: (err) => console.error('picture', err),
        }),
      };
      e.encoder.configure({ codec: 'vp8', width: made.width, height: made.height, bitrate: made.bitrate, framerate: 24, latencyMode: 'realtime' });
      return e;
    });
  }

  /** Someone needs a whole picture of this size, to start from or after a gap. */
  refresh(size: Size): void {
    for (const e of this.encoders) if (e.made.size === size) e.whole = true;
  }

  frame(image: CanvasImageSource, width: number, height: number): void {
    const time = performance.now() * 1000;
    this.count++;
    for (const e of this.encoders) {
      if (!e.made.wanted() || (this.count % e.made.every !== 0 && !e.whole)) continue;
      if (e.encoder.state !== 'configured' || e.encoder.encodeQueueSize > 2) continue;
      const g = e.canvas.getContext('2d')!;
      const scale = Math.max(e.made.width / width, e.made.height / height);
      g.drawImage(image, (e.made.width - width * scale) / 2, (e.made.height - height * scale) / 2, width * scale, height * scale);
      const frame = new VideoFrame(e.canvas, { timestamp: time });
      e.encoder.encode(frame, { keyFrame: e.whole || e.broken });
      e.whole = false;
      frame.close();
    }
  }

  stop(): void {
    for (const e of this.encoders) if (e.encoder.state !== 'closed') e.encoder.close();
  }
}

/** Calls `take` with each frame of a stream. Gives what stops it. */
export function framesOf(stream: MediaStream, take: (image: CanvasImageSource, width: number, height: number) => void): () => void {
  const video = document.createElement('video');
  video.srcObject = stream;
  video.muted = true;
  void video.play();
  let on = true;
  const next = () => {
    if (!on) return;
    if (video.videoWidth > 0) take(video, video.videoWidth, video.videoHeight);
    video.requestVideoFrameCallback(next);
  };
  video.requestVideoFrameCallback(next);
  return () => {
    on = false;
    video.srcObject = null;
  };
}

/** Shows someone's pictures on a canvas. */
export class Screen {
  private decoder: VideoDecoder | undefined;
  private frames: Frames;
  private readonly canvas: HTMLCanvasElement;
  private readonly ask: () => void;

  /** `ask` asks for a whole picture. */
  constructor(canvas: HTMLCanvasElement, ask: () => void) {
    this.canvas = canvas;
    this.ask = ask;
    this.frames = this.anew();
  }

  private anew(): Frames {
    return new Frames((p) => this.show(p), this.ask);
  }

  private open(): VideoDecoder {
    const decoder = new VideoDecoder({
      output: (frame) => {
        if (this.canvas.width !== frame.displayWidth) [this.canvas.width, this.canvas.height] = [frame.displayWidth, frame.displayHeight];
        this.canvas.getContext('2d')!.drawImage(frame, 0, 0);
        frame.close();
      },
      error: (e) => console.error('screen', e),
    });
    decoder.configure({ codec: 'vp8', optimizeForLatency: true });
    return decoder;
  }

  take(p: Picture): void {
    this.frames.take(p);
  }

  private show({ key, number, data }: Picture): void {
    if (!this.decoder || this.decoder.state === 'closed') {
      if (!key) return;
      this.decoder = this.open();
    }
    this.decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: number, data: data as Uint8Array<ArrayBuffer> }));
  }

  stop(): void {
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.decoder = undefined;
    this.frames = this.anew();
  }
}

/** A tone in place of a microphone's sound. */
export async function tone(): Promise<{ stream: MediaStream; stop: () => void }> {
  const c = await sound();
  const [o, g, out] = [c.createOscillator(), c.createGain(), c.createMediaStreamDestination()];
  o.frequency.value = 440;
  g.gain.value = 0.2;
  o.connect(g).connect(out);
  o.start();
  return { stream: out.stream, stop: () => o.stop() };
}

/** Pictures without a camera. `each` gives what stops them. */
export function testCard(name: string): { each: (take: (image: HTMLCanvasElement) => void) => () => void } {
  const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
  const g = canvas.getContext('2d')!;
  const draw = () => {
    const t = performance.now() / 1000;
    const sky = g.createLinearGradient(0, 0, 0, 360);
    sky.addColorStop(0, '#1a1440');
    sky.addColorStop(0.62, '#c4573a');
    sky.addColorStop(0.63, '#241a35');
    sky.addColorStop(1, '#0b0918');
    g.fillStyle = sky;
    g.fillRect(0, 0, 640, 360);
    g.fillStyle = '#ffd98a';
    g.beginPath();
    g.arc(320 + Math.cos(t * 0.6) * 220, 190 - Math.abs(Math.sin(t * 0.6)) * 110, 34, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#120d22';
    for (const [x, s] of [[150, 90], [330, 130], [520, 70]] as const) {
      g.beginPath();
      g.moveTo(x - s, 228);
      g.lineTo(x, 228 - s);
      g.lineTo(x + s, 228);
      g.fill();
    }
    g.fillStyle = '#fff4d6';
    g.font = '600 26px system-ui';
    g.fillText(name, 24, 44);
    g.font = '18px ui-monospace, monospace';
    g.fillText(new Date().toISOString().slice(11, 23), 24, 70);
  };
  return {
    each(take) {
      const timer = setInterval(() => {
        draw();
        take(canvas);
      }, 1000 / 24);
      return () => clearInterval(timer);
    },
  };
}
