// Live channels, a prototype (live/README.md): the relay's side. It passes
// messages on among those in a channel, keeps nothing but their hellos while
// they're connected, and can read none of what they say.

import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import { concat } from '../../ref/src/codec.ts';
import { encodeLeft, from, readDirect, readHeader, readWant, TRACKS_TRACK, TYPE } from '../../ref/src/live/packet.ts';
import type { LiveInfo, LiveTicket } from '../../ref/src/live/socket.ts';
import { accept, CLOSE, refusal, type ServerSocket } from './websocket.ts';

export interface LiveConfig {
  maxPeople: number;
  /** What each may send. */
  maxBitsPerSecond: number;
  maxMinutes: number;
  maxChannels: number;
  /** Bytes waiting for someone from which groups are left out, and from which datagrams are. */
  dropGroups: number;
  dropDatagrams: number;
  /** Bytes waiting for someone at which they're let go: they can't keep up even so. */
  maxWaiting: number;
  /** Seconds between pings. */
  heartbeat: number;
}

export const LIVE_DEFAULTS: LiveConfig = {
  maxPeople: 32,
  maxBitsPerSecond: 4_000_000,
  maxMinutes: 240,
  maxChannels: 1_000,
  dropGroups: 131_072,
  dropDatagrams: 262_144,
  maxWaiting: 4_194_304,
  heartbeat: 20,
};

/** How long a ticket works. */
const TICKET_MS = 30_000;
/** The largest message: a frame of video. */
const MAX_MESSAGE = 1_048_576;
/** How many seconds' worth someone may send at once. */
const BURST = 2;
/** The most tracks one may ask for. */
const MAX_WANTS = 1_024;
/** Numbers aren't used twice in a channel, and are two bytes. */
const MAX_NUMBER = 65_535;

export const LOCATOR = /^[A-Za-z0-9_-]{43}$/;

interface Member {
  number: number;
  socket: ServerSocket;
  hello?: Buffer;
  /** What they asked for: `<sender>/<track>`. */
  wants: Set<string>;
  /** By track, the group that is being left out for them, as part of it was. */
  dropping: Map<string, number>;
  /** Bytes they may still send now, and when that was so. */
  allowance: number;
  at: number;
}

interface Channel {
  members: Map<number, Member>;
  /** The tickets given out and not used yet. */
  tickets: number;
  count: number;
  end: NodeJS.Timeout;
}

export interface Live {
  readonly info: LiveInfo;
  has(locator: string): boolean;
  /** Opens a channel, or joins it. `undefined` if it's full, or the relay has as many as it takes. */
  ticket(locator: string): LiveTicket | undefined;
  /** Takes a connection, if it has a ticket. */
  upgrade(req: IncomingMessage, socket: Socket, head: Buffer): void;
  readonly stats: { channels: number; people: number; passed: number; dropped: number };
  close(): void;
}

export function createLive(c: LiveConfig, { url, now }: { url: string; now: () => number }): Live {
  const channels = new Map<string, Channel>();
  const tickets = new Map<string, { locator: string; number: number; expiry: NodeJS.Timeout }>();
  let passed = 0;
  let dropped = 0;

  function open(locator: string): Channel {
    const end = setTimeout(() => finish(locator, 'the channel has been open as long as it may be'), c.maxMinutes * 60_000);
    end.unref();
    const channel: Channel = { members: new Map(), tickets: 0, count: 0, end };
    channels.set(locator, channel);
    return channel;
  }

  function finish(locator: string, reason: string): void {
    const channel = channels.get(locator);
    if (!channel) return;
    channels.delete(locator);
    clearTimeout(channel.end);
    for (const m of channel.members.values()) m.socket.close(CLOSE.goingAway, reason);
  }

  /** A channel is there as long as someone is in it, or on their way. */
  function tidy(locator: string): void {
    const channel = channels.get(locator);
    if (channel && channel.members.size === 0 && channel.tickets === 0) finish(locator, '');
  }

  function send(to: Member, bytes: Uint8Array): void {
    if (to.socket.waiting > c.maxWaiting) return to.socket.close(CLOSE.tryLater, 'too slow to keep up');
    passed++;
    to.socket.send(bytes);
  }

  /** Whether to send someone a packet: they asked for it, and can keep up. */
  function takes(to: Member, sender: number, message: Uint8Array): boolean {
    const { header } = readHeader(message)!;
    if (header.track === TRACKS_TRACK) return true;
    const track = `${sender}/${header.track}`;
    if (!to.wants.has(track)) return false;
    const { waiting } = to.socket;
    let ok = true;
    if (header.delivery === 'datagram') ok = waiting <= c.dropDatagrams;
    else if (header.delivery === 'group') {
      // What follows a part that was left out is worth nothing, until the next group.
      ok = to.dropping.get(track) !== header.group && waiting <= c.dropGroups;
      if (!ok) to.dropping.set(track, header.group);
      else to.dropping.delete(track);
    }
    if (!ok) dropped++;
    return ok;
  }

  /** Whether someone may send this much more now. */
  function allowed(m: Member, bytes: number): boolean {
    const [t, rate] = [now(), c.maxBitsPerSecond / 8];
    m.allowance = Math.min(rate * BURST, m.allowance + ((t - m.at) / 1000) * rate);
    m.at = t;
    if (bytes > m.allowance) return false;
    m.allowance -= bytes;
    return true;
  }

  function take(channel: Channel, m: Member, message: Buffer): void {
    const others = () => [...channel.members.values()].filter((o) => o !== m);
    const wrong = () => m.socket.close(CLOSE.policy, 'not a message of a live channel');
    if (!allowed(m, message.length)) {
      // What may be lost is. All else is too much.
      const type = message[0];
      if (type === TYPE.datagram || type === TYPE.group) return void dropped++;
      return m.socket.close(CLOSE.policy, 'too much at once');
    }
    switch (message[0]) {
      case TYPE.hello: {
        if (m.hello || message.length > 16_384) return wrong();
        m.hello = message;
        const bytes = from(m.number, message);
        for (const o of others()) send(o, bytes);
        return;
      }
      case TYPE.direct: {
        const direct = readDirect(message);
        if (!direct || message.length > 4_096) return wrong();
        const to = channel.members.get(direct.to);
        // They may have just gone.
        if (to && to !== m) send(to, from(m.number, concat(message.subarray(0, 1), direct.bytes)));
        return;
      }
      case TYPE.want: {
        const want = readWant(message);
        if (!want) return wrong();
        const track = `${want.sender}/${want.track}`;
        if (!want.on) m.wants.delete(track);
        else if (m.wants.size < MAX_WANTS) m.wants.add(track);
        return;
      }
      case TYPE.datagram:
      case TYPE.group:
      case TYPE.reliable: {
        if (!readHeader(message)) return wrong();
        const bytes = from(m.number, message);
        for (const o of others()) if (takes(o, m.number, message)) send(o, bytes);
        return;
      }
      default:
        return wrong();
    }
  }

  return {
    info: { url: `${url}/live`, transports: ['websocket'], maxPeople: c.maxPeople, maxBitsPerSecond: c.maxBitsPerSecond, maxMinutes: c.maxMinutes },
    has: (locator) => channels.has(locator),
    ticket(locator) {
      const channel = channels.get(locator) ?? (channels.size < c.maxChannels ? open(locator) : undefined);
      if (!channel || channel.members.size + channel.tickets >= c.maxPeople || channel.count >= MAX_NUMBER) return undefined;
      const number = ++channel.count;
      channel.tickets++;
      const ticket = randomBytes(24).toString('base64url');
      const expiry = setTimeout(() => {
        tickets.delete(ticket);
        channel.tickets--;
        tidy(locator);
      }, TICKET_MS);
      expiry.unref();
      tickets.set(ticket, { locator, number, expiry });
      return { sender: number, expires: new Date(now() + TICKET_MS).toISOString(), websocket: `${url.replace(/^http/, 'ws')}/live/connect?ticket=${ticket}` };
    },
    upgrade(req, socket, head) {
      const ticket = new URL(req.url ?? '/', 'http://relay').searchParams.get('ticket') ?? '';
      const t = tickets.get(ticket);
      const channel = t && channels.get(t.locator);
      const refused = refusal(req) ?? (channel ? undefined : '403 Forbidden');
      if (refused || !t || !channel) {
        socket.end(`HTTP/1.1 ${refused}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
        return;
      }
      // It works once.
      tickets.delete(ticket);
      clearTimeout(t.expiry);
      channel.tickets--;
      const ws = accept(req, socket, head, { maxMessage: MAX_MESSAGE, heartbeat: c.heartbeat * 1000 });
      const m: Member = { number: t.number, socket: ws, wants: new Set(), dropping: new Map(), allowance: (c.maxBitsPerSecond / 8) * BURST, at: now() };
      for (const o of channel.members.values()) if (o.hello) send(m, from(o.number, o.hello));
      channel.members.set(m.number, m);
      ws.onmessage = (message) => take(channel, m, message);
      ws.onclose = () => {
        channel.members.delete(m.number);
        for (const o of channel.members.values()) {
          for (const w of o.wants) if (w.startsWith(`${m.number}/`)) o.wants.delete(w);
          for (const d of o.dropping.keys()) if (d.startsWith(`${m.number}/`)) o.dropping.delete(d);
          send(o, encodeLeft(m.number));
        }
        tidy(t.locator);
      };
    },
    get stats() {
      return { channels: channels.size, people: [...channels.values()].reduce((n, ch) => n + ch.members.size, 0), passed, dropped };
    },
    close() {
      for (const t of tickets.values()) clearTimeout(t.expiry);
      tickets.clear();
      for (const locator of [...channels.keys()]) finish(locator, 'the relay is stopping');
    },
  };
}
