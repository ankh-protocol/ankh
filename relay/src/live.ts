// Live channels (15): the relay's side. It passes messages on among those in a
// channel, keeps nothing but who's there, and can read none of what they say.

import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import type { LiveInfo } from '../../ref/src/info.ts';
import { encodeJoined, encodeLeft, encodePassed, encodeRefused, encodeWelcome, KEYS_LANE, MAX_MESSAGE, MAX_PRIORITY, readJoin, readSend, TYPE } from '../../ref/src/live/messages.ts';
import { accept, CLOSE, refusal } from './websocket.ts';

export interface LiveConfig {
  maxPeople: number;
  /** What each may send. */
  maxBitsPerSecond: number;
  maxMinutes: number;
  maxChannels: number;
  /** Bytes waiting for someone from which nothing that may be lost is sent to them. What has a lower priority is left out from a part of it. */
  dropAt: number;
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
  dropAt: 524_288,
  maxWaiting: 4_194_304,
  heartbeat: 20,
};

/** Someone's connection, whatever it's over. */
export interface Connection {
  send(message: Uint8Array): void;
  /** The bytes that wait for the other side to take them. */
  readonly waiting: number;
  close(reason: string, code: number): void;
  onmessage: (message: Uint8Array) => void;
  /** Once, however it ended. */
  onclose: (reason: string) => void;
}

/** How long someone may take to say which channel they join. */
const JOIN_MS = 10_000;
/** How often they may try. */
const TRIES = 4;
/** How many seconds' worth someone may send at once. */
const BURST = 2;
/** Numbers aren't used twice in a channel, and are two bytes. */
const MAX_NUMBER = 65_535;
/** The most of what sets a hello and keys up. */
const MAX_STEP = 16_384;

interface Member {
  number: number;
  connection: Connection;
  /** Bytes they may still send now, and when that was so. */
  allowance: number;
  at: number;
}

interface Channel {
  members: Map<number, Member>;
  count: number;
  end: NodeJS.Timeout;
}

export interface Live {
  readonly info: LiveInfo;
  /** Takes a WebSocket. */
  upgrade(req: IncomingMessage, socket: Socket, head: Buffer): void;
  /** Takes a connection of any other kind, from this address. */
  take(connection: Connection, address?: string): void;
  readonly stats: { channels: number; people: number; passed: number; dropped: number };
  close(): void;
}

export interface LiveOptions {
  now: () => number;
  /** Lets in whoever a token is of, to open a channel, or says why not, as the body of an error. */
  mayOpen: (token: string | undefined, address?: string) => unknown;
}

export function createLive(c: LiveConfig, { now, mayOpen }: LiveOptions): Live {
  const channels = new Map<string, Channel>();
  const joining = new Set<Connection>();
  const info: LiveInfo = { maxPeople: c.maxPeople, maxBitsPerSecond: c.maxBitsPerSecond, maxMinutes: c.maxMinutes };
  const rate = c.maxBitsPerSecond / 8;
  // However little one may send, the largest message can be sent once in a while.
  const burst = Math.max(rate * BURST, MAX_MESSAGE);
  let passed = 0;
  let dropped = 0;

  const full = (message: string) => ({ error: { code: 'rate-limited', message } });

  /** Lets someone into a channel, which it opens if nobody is there; or says why not. */
  function enter(connection: Connection, { locator, token }: { locator: string; token?: string }, address?: string): { error: unknown } | { channel: Channel; member: Member; leave: () => void } {
    let channel = channels.get(locator);
    if (!channel) {
      const error = mayOpen(token, address);
      if (error) return { error };
      if (channels.size >= c.maxChannels) return { error: full('the relay has as many channels as it takes') };
      const end = setTimeout(() => finish(locator, 'the channel has been open as long as it may be'), c.maxMinutes * 60_000);
      end.unref();
      channels.set(locator, (channel = { members: new Map(), count: 0, end }));
    }
    if (channel.members.size >= c.maxPeople || channel.count >= MAX_NUMBER) return { error: full('the channel is full') };
    const there = channel;
    const number = ++there.count;
    const member: Member = { number, connection, allowance: burst, at: now() };
    connection.send(encodeWelcome(number, [...there.members.keys()]));
    for (const m of there.members.values()) m.connection.send(encodeJoined(number));
    there.members.set(number, member);
    const leave = () => {
      if (!there.members.delete(number)) return;
      for (const m of there.members.values()) m.connection.send(encodeLeft(number));
      if (there.members.size > 0 || channels.get(locator) !== there) return;
      channels.delete(locator);
      clearTimeout(there.end);
    };
    return { channel: there, member, leave };
  }

  function finish(locator: string, reason: string): void {
    const channel = channels.get(locator);
    if (!channel) return;
    channels.delete(locator);
    clearTimeout(channel.end);
    for (const m of channel.members.values()) m.connection.close(reason, CLOSE.goingAway);
  }

  /** Whether someone may send this much more now. */
  function allowed(m: Member, bytes: number): boolean {
    const t = now();
    m.allowance = Math.min(burst, m.allowance + ((t - m.at) / 1000) * rate);
    m.at = t;
    if (bytes > m.allowance) return false;
    m.allowance -= bytes;
    return true;
  }

  function pass(channel: Channel, from: Member, message: Uint8Array): void {
    const m = readSend(message);
    if (!m || message.length > MAX_MESSAGE || (m.reliable && m.lane === KEYS_LANE && message.length > MAX_STEP)) return from.connection.close('not a message of a live channel', CLOSE.policy);
    if (!allowed(from, message.length)) {
      // What may be lost is. All else is too much.
      if (!m.reliable) return void dropped++;
      return from.connection.close('too much at once', CLOSE.policy);
    }
    const bytes = encodePassed({ from: from.number, ...(m.reliable ? { lane: m.lane } : {}), sealed: m.sealed });
    // Whoever it names may have just gone.
    const to = m.to.length === 0 ? channel.members.values() : [...new Set(m.to)].flatMap((n) => channel.members.get(n) ?? []);
    for (const member of to) {
      if (member === from) continue;
      const { connection } = member;
      if (!m.reliable && connection.waiting > (c.dropAt * (m.priority + 1)) / (MAX_PRIORITY + 1)) dropped++;
      else if (connection.waiting > c.maxWaiting) connection.close('too slow to keep up', CLOSE.tryLater);
      else {
        passed++;
        connection.send(bytes);
      }
    }
  }

  function take(connection: Connection, address?: string): void {
    let inside: { channel: Channel; member: Member; leave: () => void } | undefined;
    let tries = 0;
    let late: NodeJS.Timeout | undefined;
    const wait = () => {
      clearTimeout(late);
      late = setTimeout(() => connection.close('it joined nothing', CLOSE.policy), JOIN_MS);
      late.unref();
    };
    joining.add(connection);
    wait();
    connection.onmessage = (message) => {
      if (inside) return pass(inside.channel, inside.member, message);
      const join = message[0] === TYPE.join && message.length <= MAX_STEP ? readJoin(message) : undefined;
      if (!join) return connection.close('not a message of a live channel', CLOSE.policy);
      const r = enter(connection, join, address);
      if ('error' in r) {
        connection.send(encodeRefused(r.error));
        if (++tries >= TRIES) return connection.close('it can\'t join', CLOSE.policy);
        return wait();
      }
      inside = r;
      clearTimeout(late);
      joining.delete(connection);
    };
    connection.onclose = () => {
      clearTimeout(late);
      joining.delete(connection);
      inside?.leave();
    };
  }

  return {
    info,
    take,
    upgrade(req, socket, head) {
      const refused = refusal(req);
      if (refused) return void socket.end(`HTTP/1.1 ${refused}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      take(accept(req, socket, head, { maxMessage: MAX_MESSAGE, heartbeat: c.heartbeat * 1000 }), socket.remoteAddress);
    },
    get stats() {
      return { channels: channels.size, people: [...channels.values()].reduce((n, ch) => n + ch.members.size, 0), passed, dropped };
    },
    close() {
      for (const connection of joining) connection.close('the relay is stopping', CLOSE.goingAway);
      for (const locator of [...channels.keys()]) finish(locator, 'the relay is stopping');
    },
  };
}
