// Live channels (15): connecting to a relay for one (15 §6.2), over
// WebTransport or a WebSocket. It runs in browsers and Node.

import { RelayClient, RelayError } from '../client.ts';
import { b64u } from '../codec.ts';
import type { LiveInfo } from '../info.ts';
import type { Carrier } from './channel.ts';
import { inbox, overSession, type BothWays, type TransportSession } from './streams.ts';

export type Transport = 'webtransport' | 'websocket';

type Session = TransportSession & { ready: Promise<unknown>; createBidirectionalStream(): Promise<BothWays> };
export type TransportConstructor = new (url: string, options?: { serverCertificateHashes?: { algorithm: string; value: Uint8Array<ArrayBuffer> }[]; congestionControl?: string }) => Session;

export interface ConnectOptions {
  /** The ways to connect that may be used, the first first. By default WebTransport if there is any, and else a WebSocket. */
  transports?: Transport[];
  /** Node has none of its own. */
  WebTransport?: TransportConstructor;
}

/** How long WebTransport may take to connect. Some networks let no UDP through, and say nothing. */
const PATIENCE_MS = 3_000;

/** Connects to a relay for a live channel, which is still to be joined. */
export async function connectLive(relay: string, o: ConnectOptions = {}): Promise<Carrier> {
  const { WebTransport = (globalThis as { WebTransport?: TransportConstructor }).WebTransport, transports = ['webtransport', 'websocket'] } = o;
  const client = new RelayClient(relay);
  let last: unknown = new RelayError(relay, { code: 'unavailable', message: 'the relay has no way to connect that may be used' });
  for (const t of transports) {
    try {
      if (t === 'websocket') return await connect(await client.base());
      const at = WebTransport && (await client.info()).live?.webtransport;
      if (at) return await connectTransport(at, WebTransport);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/** A carrier over a WebSocket, once it's open, to the relay with this base URL (07 §1.2). */
export function connect(base: string): Promise<Carrier> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/live`);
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
    ws.onerror = () => reject(new RelayError(base, { code: 'unavailable', message: 'the relay takes no connection for live channels' }));
    ws.onmessage = (e: MessageEvent<ArrayBuffer>) => box.take(new Uint8Array(e.data));
    ws.onclose = (e) => carrier.onclose(e.reason || (e.code === 1000 ? 'it was closed' : 'the connection was lost'));
  });
}

/** A carrier over WebTransport, once it's open. */
export async function connectTransport({ url, certificates }: NonNullable<LiveInfo['webtransport']>, WebTransport: TransportConstructor): Promise<Carrier> {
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
    return overSession(session, control, { relay: false });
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
