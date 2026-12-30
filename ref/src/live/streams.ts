// Live channels, a prototype (live/README.md): a `Carrier` over WebTransport.
// Both ends have the same API, so participants and relays both use this. What's
// soon stale is a datagram, each group is a stream of its own, and all else is
// on one stream, in order: so nothing waits for what was lost of something else.

import { concat, readVarint, varint } from '../codec.ts';
import { TYPE } from './packet.ts';
import type { Carrier } from './session.ts';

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

/** Reads messages off a stream, each after its length. One of no bytes is only there to open the stream. */
async function readAll(stream: ReadableStream<Uint8Array>, maxMessage: number, take: (m: Uint8Array) => void): Promise<void> {
  const reader = stream.getReader();
  let buffer: Uint8Array = new Uint8Array();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer = buffer.length === 0 ? new Uint8Array(value) : concat(buffer, value);
    for (;;) {
      const length = readVarint(buffer, 0);
      if (length ? length.n > maxMessage : buffer.length >= 9) {
        await reader.cancel();
        throw new Error('a message is too long');
      }
      if (!length || buffer.length < length.next + length.n) break;
      if (length.n > 0) take(buffer.slice(length.next, length.next + length.n));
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
 * A carrier over an open session, with `control` for what has to arrive.
 * `relay` is whether this is the relay's end, whose packets say who sent them.
 */
export function overSession(session: TransportSession, control: BothWays, { relay, maxMessage }: { relay: boolean; maxMessage: number }): Carrier {
  const box = inbox();
  const main = new Out(control.writable);
  /** By sender and track, the group that is being sent. */
  const groups = new Map<string, { group: number; out: Out }>();
  /** Streams that end once they're sent. */
  const ending = new Set<Out>();
  const datagrams = (session.datagrams.createWritable?.() ?? session.datagrams.writable!).getWriter();
  if ('outgoingMaxAge' in session.datagrams) session.datagrams.outgoingMaxAge = DATAGRAM_AGE;
  let closed = false;

  function finish(out: Out): void {
    out.end();
    if (out.waiting === 0) return;
    ending.add(out);
    const look = setInterval(() => {
      if (out.waiting > 0 && !closed) return;
      clearInterval(look);
      ending.delete(out);
    }, 100);
  }

  function sendGroup(message: Uint8Array): void {
    const at = relay ? 3 : 1;
    const track = readVarint(message, at)!;
    const { n: group } = readVarint(message, readVarint(message, track.next)!.next)!;
    const name = relay ? `${message[1]}.${message[2]}/${track.n}` : String(track.n);
    let current = groups.get(name);
    // Streams don't wait for each other, so the end of one group may come after the start of the next.
    if (current && group < current.group) return;
    if (!current || group > current.group) {
      // What still waits of the group before is late, now that there's a newer one.
      current?.out.end(current.out.waiting > 0);
      groups.set(name, (current = { group, out: new Out(session.createUnidirectionalStream()) }));
    }
    current.out.send(message);
  }

  const carrier: Carrier = {
    transport: 'webtransport',
    send(message) {
      if (closed) return;
      if (message[0] === TYPE.group) return sendGroup(message);
      if (message[0] !== TYPE.datagram) return main.send(message);
      if (message.length <= session.datagrams.maxDatagramSize) return void datagrams.write(message).catch(() => {});
      // One that's too large for a datagram still needn't hold up others.
      const out = new Out(session.createUnidirectionalStream());
      out.send(message);
      finish(out);
    },
    get waiting() {
      let n = main.waiting;
      for (const g of groups.values()) n += g.out.waiting;
      for (const o of ending) n += o.waiting;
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
      if (!closed) session.close({ closeCode: 0, reason });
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
  readAll(control.readable, maxMessage, take).then(wrong, wrong);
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
      // One that's given up on, or wrong, is only that one.
      readAll(value, maxMessage, take).catch(() => {});
    }
  })().catch(() => {});
  return carrier;
}
