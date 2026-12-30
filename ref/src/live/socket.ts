// Live channels, a prototype (live/README.md): joining one at a relay, and a
// `Carrier` over a WebSocket. It runs in browsers and Node.

import { RelayError } from '../client.ts';
import { isObject } from '../codec.ts';
import { channelOf } from './keys.ts';
import type { Carrier } from './session.ts';

/** The member of `/info` with which a relay says that it has live channels. */
export const LIVE_INFO = 'https://ankh.social/live';

/** What a relay says of its live channels. */
export interface LiveInfo {
  url: string;
  transports: string[];
  maxPeople: number;
  maxBitsPerSecond: number;
  maxMinutes: number;
}

/** What a relay answers whoever opens or joins a channel. */
export interface LiveTicket {
  sender: number;
  expires: string;
  websocket: string;
}

/** Opens the channel with this secret at a relay, or joins it, if it's there. `auth` is an Authorization header, which opening takes. */
export async function joinChannel(relay: string, secret: string, auth?: string): Promise<{ carrier: Carrier; ticket: LiveTicket }> {
  const res = await fetch(`${relay}/live`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(auth === undefined ? {} : { Authorization: auth }) },
    body: JSON.stringify({ locator: channelOf(secret).locator }),
  });
  const body: unknown = await res.json().catch(() => undefined);
  if (!res.ok || !isObject(body)) throw RelayError.from(relay, body, `${relay} answered ${res.status}`);
  const ticket = body as unknown as LiveTicket;
  return { ticket, carrier: await connect(ticket.websocket) };
}

/** A carrier over a WebSocket, once it's open. */
export function connect(url: string): Promise<Carrier> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    /** What came before anyone listened. */
    let early: Uint8Array[] | undefined = [];
    let onmessage = (m: Uint8Array) => void early!.push(m);
    const carrier: Carrier = {
      send: (m) => ws.readyState === WebSocket.OPEN && ws.send(m as Uint8Array<ArrayBuffer>),
      get waiting() {
        return ws.bufferedAmount;
      },
      get onmessage() {
        return onmessage;
      },
      set onmessage(f) {
        onmessage = f;
        const waited = early ?? [];
        early = undefined;
        for (const m of waited) f(m);
      },
      onclose: () => {},
      close: () => ws.close(1000),
    };
    ws.onopen = () => resolve(carrier);
    ws.onerror = () => reject(new RelayError(url, { code: 'unavailable', message: 'the channel doesn\'t open' }));
    ws.onmessage = (e: MessageEvent<ArrayBuffer>) => onmessage(new Uint8Array(e.data));
    ws.onclose = (e) => carrier.onclose(e.reason || (e.code === 1000 ? 'it was closed' : 'the connection was lost'));
  });
}
