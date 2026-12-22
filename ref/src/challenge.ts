// 05 §4.1: challenges. A relay may refuse any request until an identity meets
// one: work on the record it sent, or a page to finish at a URL. What passing
// lets through, and for how long, is the relay's.

import { b32, timestamp } from './codec.ts';
import { KEY_KIND } from './kinds.ts';
import type { AnkhRecord } from './record.ts';
import { workOf } from './work.ts';

/** A challenge, as a `challenge-required` refusal lists it (05 §4.1). */
export type Challenge =
  /** Send again with record `id` remade to `bits` of work (04 §1.3). */
  | { type: 'work'; id: string; bits: number }
  /** Do what the page at `url` asks, then send again. */
  | { type: 'url'; url: string; expires: string };

/** What a `url` challenge answers as JSON (05 §4.1). */
export type ChallengeStatus = 'pending' | 'done' | 'expired';

/** What a relay asks in work, as its information document gives it (05 §5). */
export interface WorkRequirement {
  default?: number;
  kinds?: Record<string, number>;
}

/** What is being asked of: a record being published, or the auth record of a request (05 §4). */
export interface Asking {
  /** The record published, or the auth record. */
  record: AnkhRecord;
  request: 'publish' | 'auth';
  /** Whether the store holds a key record of the record's author (05 §4.2). */
  known: boolean;
  /** Where the request came from, for limits by network address (05 §4.2). */
  address?: string;
}

/** What a store asks before it takes a request (05 §4.1). */
export interface Gate {
  /** The challenges to meet, any one of them, or undefined to let it through. */
  challenge(a: Asking): Challenge[] | undefined;
}

export interface GatekeeperOptions {
  /** The least work asked (05 §5): of requests, the `auth` kind's. */
  work?: WorkRequirement;
  /** Bits asked, on top of `work`, of a key record of an identity the store doesn't know (05 §4.2). */
  newIdentity?: number;
  /** More bits the relay asks of this request: for its network address, say. */
  extra?: (a: Asking) => number;
  /**
   * Offer a `url` challenge alongside work: at `base` and a token, open for
   * `lifetime` milliseconds, letting its identity through for `grant`
   * milliseconds once done.
   */
  url?: { base: string; lifetime: number; grant: number };
}

interface Open {
  author: string;
  expires: number;
  done: boolean;
}

/**
 * A gate that asks work, by kind, more of new identities, and offers a page
 * to finish instead: what the reference relay asks.
 */
export class Gatekeeper implements Gate {
  readonly now: () => number;
  readonly options: GatekeeperOptions;
  /** Open `url` challenges, by token. */
  private readonly open = new Map<string, Open>();
  /** Identities let through, until when. */
  private readonly grants = new Map<string, number>();

  constructor(now: () => number, options: GatekeeperOptions = {}) {
    this.now = now;
    this.options = options;
  }

  /** The least work asked of a record of a kind (05 §5). */
  floor(kind: string): number {
    const w = this.options.work ?? {};
    return w.kinds?.[kind] ?? w.default ?? 0;
  }

  /** The bits asked of this record now. */
  bits(a: Asking): number {
    const fresh = a.record.kind === KEY_KIND && !a.known ? (this.options.newIdentity ?? 0) : 0;
    return this.floor(a.record.kind) + fresh + (this.options.extra?.(a) ?? 0);
  }

  challenge(a: Asking): Challenge[] | undefined {
    if (this.granted(a.record.author)) return undefined;
    const bits = this.bits(a);
    if (workOf(a.record.id) >= bits) return undefined;
    const out: Challenge[] = [{ type: 'work', id: a.record.id, bits }];
    if (this.options.url) out.push(this.issue(a.record.author));
    return out;
  }

  /** Whether an identity passed a `url` challenge that still lets it through. */
  granted(author: string): boolean {
    const until = this.grants.get(author);
    if (until === undefined) return false;
    if (until > this.now()) return true;
    this.grants.delete(author);
    return false;
  }

  /** A `url` challenge for an identity: the one it has open, or a new one. */
  issue(author: string): Challenge & { type: 'url' } {
    const u = this.options.url!;
    const now = this.now();
    this.sweep();
    for (const [token, o] of this.open) {
      if (o.author === author && !o.done && o.expires - now > u.lifetime / 2) return { type: 'url', url: `${u.base}/${token}`, expires: timestamp(o.expires) };
    }
    const token = b32.encode(crypto.getRandomValues(new Uint8Array(16)));
    const expires = now + u.lifetime;
    this.open.set(token, { author, expires, done: false });
    return { type: 'url', url: `${u.base}/${token}`, expires: timestamp(expires) };
  }

  /** What a `url` challenge's URL answers as JSON (05 §4.1). A token never made, or forgotten, has expired. */
  status(token: string): ChallengeStatus {
    const o = this.open.get(token);
    if (!o || o.expires <= this.now()) return 'expired';
    return o.done ? 'done' : 'pending';
  }

  /** The page was finished: let its identity through. False if the challenge has expired. */
  complete(token: string): boolean {
    const o = this.open.get(token);
    const now = this.now();
    if (!o || o.expires <= now) return false;
    o.done = true;
    this.grants.set(o.author, now + this.options.url!.grant);
    return true;
  }

  /** Forget expired challenges and grants. */
  private sweep(): void {
    const now = this.now();
    for (const [token, o] of this.open) if (o.expires <= now) this.open.delete(token);
    for (const [author, until] of this.grants) if (until <= now) this.grants.delete(author);
  }
}
