// Live channels (15): a `Carrier` over WebTransport (15 §6.2).
// Both ends have the same API, so participants and relays both use this. What
// may be lost is a datagram, or a stream of its own if it's too long for one,
// each lane is a stream, and all else is on the one that both ways share: so
// nothing waits for what was lost of something else.

import { concat, readVarint, varint } from '../codec.ts';
import type { Carrier } from './channel.ts';
import { KEYS_LANE, MAX_MESSAGE, TYPE } from './messages.ts';

/** As much of a WebTransport session as this uses. */
export interface TransportSession {
  readonly closed: Promise<{ reason?: string } | undefined | void>;
  readonly datagrams: { readonly readable: ReadableStream<Uint8Array>; readonly maxDatagramSize: number; outgoingMaxAge?: number | null; readonly writable?: WritableStream<Uint8Array>; createWritable?(): WritableStream<Uint8Array> };
  readonly incomingUnidirectionalStreams: ReadableStream<ReadableStream<Uint8Array>>;
  createUnidirectionalStream(): Promise<WritableStream<Uint8Array>>;
  close(info?: { closeCode?: number; reason?: string }): void;
}

export interface BothWays {
  readonly readable: ReadableStream<Uint8Array>;
  readonly writable: WritableStream<Uint8Array>;
}

/** Milliseconds after which a datagram that still waits here isn't worth sending. */
const DATAGRAM_AGE = 150;
/** The same of what's too long for a datagram. */
const LOSSY_AGE = 1_000;

/** What's called with each message, and until then keeps them. */
export function inbox(): { take: (m: Uint8Array) => void; listener: (m: Uint8Array) => void } {
  let early: Uint8Array[] | undefined = [];
  let f = (m: Uint8Array) => void early!.push(m);
  return {
    take: (m) => f(m),
    get listener() {
      return f;
    },
    set listener(to) {
      const waited = early ?? [];
      [f, early] = [to, undefined];
      for (const m of waited) f(m);
    },
  };
}

/** Reads messages off a stream, each after its length. */
async function readAll(stream: ReadableStream<Uint8Array>, take: (m: Uint8Array) => void): Promise<void> {
  const reader = stream.getReader();
  let buffer: Uint8Array = new Uint8Array();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer = buffer.length === 0 ? new Uint8Array(value) : concat(buffer, value);
    for (;;) {
      const length = readVarint(buffer, 0);
      if (length ? length.n > MAX_MESSAGE : buffer.length >= 9) {
        await reader.cancel();
        throw new Error('a message is too long');
      }
      if (!length || buffer.length < length.next + length.n) break;
      take(buffer.slice(length.next, length.next + length.n));
      buffer = buffer.slice(length.next + length.n);
    }
  }
}

/** Messages on a stream, which may still have to open. */
class Out {
  waiting = 0;
  private readonly writer: Promise<WritableStreamDefaultWriter<Uint8Array>>;
  private stopped = false;

  constructor(stream: WritableStream<Uint8Array> | Promise<WritableStream<Uint8Array>>) {
    this.writer = Promise.resolve(stream).then((s) => s.getWriter());
    this.writer.catch(() => {});
  }

  send(message: Uint8Array): void {
    const bytes = concat(varint(message.length), message);
    this.waiting += bytes.length;
    this.writer
      .then((w) => (this.stopped ? undefined : w.write(bytes)))
      .catch(() => {})
      .finally(() => (this.waiting -= bytes.length));
  }

  /** Ends the stream: once all of it is sent, or at once, without what still waits. */
  end(now = false): void {
    if (now) this.stopped = true;
    this.writer.then((w) => (now ? w.abort() : w.close())).catch(() => {});
  }
}

/**
 * A carrier over an open session, with `control` for what both ways share.
 * `relay` is whether this is the relay's end, whose messages say who sent them.
 */
export function overSession(session: TransportSession, control: BothWays, { relay }: { relay: boolean }): Carrier {
  const box = inbox();
  const main = new Out(control.writable);
  /** By lane, and at a relay by sender too. */
  const lanes = new Map<string, Out>();
  /** Streams of one message each, until they're sent. */
  const single = new Set<Out>();
  const datagrams = (session.datagrams.createWritable?.() ?? session.datagrams.writable!).getWriter();
  if ('outgoingMaxAge' in session.datagrams) session.datagrams.outgoingMaxAge = DATAGRAM_AGE;
  let closed = false;

  function sendSingle(message: Uint8Array): void {
    const out = new Out(session.createUnidirectionalStream());
    out.send(message);
    out.end();
    single.add(out);
    const began = performance.now();
    const look = setInterval(() => {
      const late = performance.now() - began > LOSSY_AGE;
      if (out.waiting > 0 && !late && !closed) return;
      // By now there's something newer.
      if (out.waiting > 0) out.end(true);
      clearInterval(look);
      single.delete(out);
    }, 50);
  }

  function sendInLane(message: Uint8Array): void {
    const name = relay ? `${message[2]}.${message[3]}/${message[1]}` : String(message[1]);
    let out = lanes.get(name);
    if (!out) lanes.set(name, (out = new Out(session.createUnidirectionalStream())));
    out.send(message);
  }

  const carrier: Carrier = {
    transport: 'webtransport',
    send(message) {
      if (closed) return;
      if (message[0] === TYPE.lossy) return message.length <= session.datagrams.maxDatagramSize ? void datagrams.write(message).catch(() => {}) : sendSingle(message);
      if (message[0] === TYPE.reliable && message[1] !== KEYS_LANE) return sendInLane(message);
      main.send(message);
      if (!relay || message[0] !== TYPE.left) return;
      // Nothing more comes of theirs.
      for (const [name, out] of lanes) {
        if (!name.startsWith(`${message[1]}.${message[2]}/`)) continue;
        out.end();
        lanes.delete(name);
      }
    },
    get waiting() {
      let n = main.waiting;
      for (const out of [...lanes.values(), ...single]) n += out.waiting;
      return n;
    },
    get onmessage() {
      return box.listener;
    },
    set onmessage(f) {
      box.listener = f;
    },
    onclose: () => {},
    close(reason = '') {
      if (closed) return;
      session.close({ closeCode: 0, reason });
      // Not every library says so to the end that closed it.
      end(reason || 'it was closed');
    },
  };

  const end = (reason: string) => {
    if (closed) return;
    closed = true;
    carrier.onclose(reason);
  };
  session.closed.then(
    (info) => end(info?.reason || 'it was closed'),
    () => end('the connection was lost'),
  );

  const take = (m: Uint8Array) => {
    if (!closed) box.take(m);
  };
  const wrong = () => carrier.close();
  readAll(control.readable, take).then(wrong, wrong);
  void (async () => {
    const reader = session.datagrams.readable.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      take(value);
    }
  })().catch(() => {});
  void (async () => {
    const reader = session.incomingUnidirectionalStreams.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      // What may be lost is given up on by itself, but a lane has all of what's sent in it.
      let lane = false;
      readAll(value, (m) => {
        lane ||= m[0] === TYPE.reliable;
        take(m);
      }).catch(() => lane && wrong());
    }
  })().catch(() => {});
  return carrier;
}
