// Live channels, a prototype (live/README.md): joining one at a relay, and a
// `Carrier` over WebTransport or a WebSocket. It runs in browsers and Node.

import { RelayError } from '../client.ts';
import { b64u, isObject } from '../codec.ts';
import { channelOf } from './keys.ts';
import type { Carrier } from './session.ts';
import { inbox, overSession, type BothWays, type TransportSession } from './streams.ts';

/** The member of `/info` with which a relay says that it has live channels. */
export const LIVE_INFO = 'https://ankh.social/live';

export type Transport = 'webtransport' | 'websocket';

/** What a relay says of its live channels. */
export interface LiveInfo {
  url: string;
  transports: string[];
  maxPeople: number;
  maxBitsPerSecond: number;
  maxMinutes: number;
}

/** What a relay answers whoever opens or joins a channel. It's good for one connection, by either. */
export interface LiveTicket {
  sender: number;
  expires: string;
  websocket: string;
  /** `certificates` are the SHA-256 hashes of the relay's own, if no authority signed it. */
  webtransport?: { url: string; certificates?: string[] };
}

type Session = TransportSession & { ready: Promise<unknown>; createBidirectionalStream(): Promise<BothWays> };
export type TransportConstructor = new (url: string, options?: { serverCertificateHashes?: { algorithm: string; value: Uint8Array<ArrayBuffer> }[]; congestionControl?: string }) => Session;

export interface JoinOptions {
  /** An Authorization header, which opening a channel takes. */
  auth?: string;
  /** The ways to connect that may be used, the first first. By default WebTransport if there is any, and else a WebSocket. */
  transports?: Transport[];
  /** Node has none of its own. */
  WebTransport?: TransportConstructor;
}

/** The largest message. */
export const MAX_MESSAGE = 1_048_576;
/** How long WebTransport may take to connect. Some networks let no UDP through, and say nothing. */
const PATIENCE_MS = 3_000;

/** Opens the channel with this secret at a relay, or joins it, if it's there. */
export async function joinChannel(relay: string, secret: string, o: JoinOptions = {}): Promise<{ carrier: Carrier; ticket: LiveTicket }> {
  const res = await fetch(`${relay}/live`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(o.auth === undefined ? {} : { Authorization: o.auth }) },
    body: JSON.stringify({ locator: channelOf(secret).locator }),
  });
  const body: unknown = await res.json().catch(() => undefined);
  if (!res.ok || !isObject(body)) throw RelayError.from(relay, body, `${relay} answered ${res.status}`);
  const ticket = body as unknown as LiveTicket;
  const { WebTransport = (globalThis as { WebTransport?: TransportConstructor }).WebTransport, transports = ['webtransport', 'websocket'] } = o;
  let last: unknown = new RelayError(relay, { code: 'unavailable', message: 'the relay has no way to connect that may be used' });
  for (const t of transports) {
    try {
      if (t === 'websocket') return { ticket, carrier: await connect(ticket.websocket) };
      if (ticket.webtransport && WebTransport) return { ticket, carrier: await connectTransport(ticket.webtransport, WebTransport) };
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/** A carrier over a WebSocket, once it's open. */
export function connect(url: string): Promise<Carrier> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    const box = inbox();
    const carrier: Carrier = {
      transport: 'websocket',
      send: (m) => ws.readyState === WebSocket.OPEN && ws.send(m as Uint8Array<ArrayBuffer>),
      get waiting() {
        return ws.bufferedAmount;
      },
      get onmessage() {
        return box.listener;
      },
      set onmessage(f) {
        box.listener = f;
      },
      onclose: () => {},
      close: () => ws.close(1000),
    };
    ws.onopen = () => resolve(carrier);
    ws.onerror = () => reject(new RelayError(url, { code: 'unavailable', message: 'the channel doesn\'t open' }));
    ws.onmessage = (e: MessageEvent<ArrayBuffer>) => box.take(new Uint8Array(e.data));
    ws.onclose = (e) => carrier.onclose(e.reason || (e.code === 1000 ? 'it was closed' : 'the connection was lost'));
  });
}

/** A carrier over WebTransport, once it's open. */
export async function connectTransport({ url, certificates }: { url: string; certificates?: string[] }, WebTransport: TransportConstructor): Promise<Carrier> {
  const session = new WebTransport(url, {
    congestionControl: 'low-latency',
    ...(certificates ? { serverCertificateHashes: certificates.map((c) => ({ algorithm: 'sha-256', value: b64u.decode(c).slice() })) } : {}),
  });
  // Whoever waits for `ready` hears of it.
  session.closed.catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new RelayError(url, { code: 'unavailable', message: 'no answer over UDP' })), PATIENCE_MS)));
    const control = await Promise.race([session.ready.then(() => session.createBidirectionalStream()), late]);
    // The relay learns of the stream by its first byte: a message of none.
    const writer = control.writable.getWriter();
    await writer.write(Uint8Array.of(0));
    writer.releaseLock();
    return overSession(session, control, { relay: false, maxMessage: MAX_MESSAGE });
  } catch (e) {
    try {
      session.close();
    } catch {
      // It never opened.
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
