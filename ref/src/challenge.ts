// 05 §4.1: challenges. A relay may refuse any request until an identity meets
// one: work on the record it sent, or a page to finish at a URL. What passing
// lets through, and for how long, is the relay's. 05 §4.3: what it asks may
// rise under load, a bit a minute at most, and work that met what it asked
// in the last 10 minutes is still taken.

import { b32, timestamp } from './codec.ts';
import { KEY_KIND } from './kinds.ts';
import type { AnkhRecord } from './record.ts';
import { workOf } from './work.ts';

/** A challenge, as a `challenge-required` refusal lists it (05 §4.1). */
export type Challenge =
  /** Send again with record `id` remade to `bits` of work (04 §1.3). */
  | { type: 'work'; id: string; bits: number }
  /**
   * Do what the page at `url` asks, then send again. `description` says what
   * that gives. `payment` has URIs, paying any one of which meets it without
   * the page.
   */
  | UrlChallenge;

export interface UrlChallenge {
  type: 'url';
  url: string;
  expires: string;
  description?: string;
  payment?: string[];
}

/** What a `url` challenge answers as JSON (05 §4.1). */
export type ChallengeStatus = 'pending' | 'done' | 'expired';

/** What is being asked of: a record being published, or the auth record of a request (05 §4). */
export interface Asking {
  /** The record published, or the auth record. */
  record: AnkhRecord;
  /** Who is asked: the record's author, or for a record by nobody, the identity the request authenticates as (05 §2.1). */
  identity: string;
  request: 'publish' | 'auth';
  /** The least work asked of it, by the rule it goes by, or of requests (05 §5). */
  work: number;
  /** Whether the store holds a key record of the identity asked (05 §4.2). */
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
  /** Bits asked, on top of the least, of a key record of an identity the store doesn't know (05 §4.2). */
  newIdentity?: number;
  /** More bits the relay asks of this request: for its network address, say. */
  extra?: (a: Asking) => number;
  /**
   * Offer a `url` challenge alongside work: at `base` and a token, open for
   * `lifetime` milliseconds, letting its identity through for `grant`
   * milliseconds once done.
   */
  url?: {
    base: string;
    lifetime: number;
    grant: number;
    description?: string;
    /** Payment URIs made for this challenge alone, by its token, which the relay finds it by when one is paid. */
    payment?: (token: string) => string[];
  };
  /** The most bits load may add (05 §4.3). 8 by default. */
  maxSurcharge?: number;
}

/** 05 §4.3: how long work asked of an identity is still taken, in milliseconds. */
export const GRACE_MS = 10 * 60 * 1000;
/** 05 §4.3: how often what is asked may change by a bit, in milliseconds. */
export const PACE_MS = 60 * 1000;

/** How long a challenge that takes payments is remembered after it expires, as a payment may still come, in milliseconds. */
const LATE_MS = 24 * 60 * 60 * 1000;

interface Open {
  author: string;
  /** When it expires, or once done, when what it lets through ends. */
  expires: number;
  done: boolean;
  /** A payment was seen, and isn't accepted yet. */
  paid: boolean;
  challenge: UrlChallenge;
}

/**
 * A gate that asks the least work the relay's rules say, more of new identities and under load,
 * taking for 10 minutes what it asked of an identity before, and offers a
 * page to finish instead: what the reference relay asks.
 */
export class Gatekeeper implements Gate {
  readonly now: () => number;
  readonly options: GatekeeperOptions;
  /** Open `url` challenges, by token. */
  private readonly open = new Map<string, Open>();
  /** Identities let through, until when. */
  private readonly grants = new Map<string, number>();
  /** The bits asked of each identity for each kind in the last 10 minutes, and when (05 §4.3). */
  private readonly asked = new Map<string, { bits: number; at: number }[]>();
  /** Bits load adds to everything asked (05 §4.3). */
  private extraForLoad = 0;
  /** When the surcharge last changed. */
  private changed = -Infinity;

  constructor(now: () => number, options: GatekeeperOptions = {}) {
    this.now = now;
    this.options = options;
  }

  /** The bits asked of this record now. */
  bits(a: Asking): number {
    const fresh = a.record.kind === KEY_KIND && !a.known ? (this.options.newIdentity ?? 0) : 0;
    return a.work + fresh + (this.options.extra?.(a) ?? 0) + this.extraForLoad;
  }

  /** The bits load adds now (05 §4.3). */
  get surcharge(): number {
    return this.extraForLoad;
  }

  /**
   * Tell the gate whether the relay is busy: the surcharge rises a bit if so,
   * and falls a bit if not, at most once a minute and from 0 to
   * `maxSurcharge` (05 §4.3). Returns the surcharge.
   */
  adjust(busy: boolean): number {
    const now = this.now();
    if (now - this.changed < PACE_MS) return this.extraForLoad;
    const next = Math.max(0, Math.min(this.options.maxSurcharge ?? 8, this.extraForLoad + (busy ? 1 : -1)));
    if (next !== this.extraForLoad) {
      this.extraForLoad = next;
      this.changed = now;
    }
    return next;
  }

  challenge(a: Asking): Challenge[] | undefined {
    if (this.granted(a.identity)) return undefined;
    const bits = this.bits(a);
    const work = workOf(a.record.id);
    if (work >= bits) return undefined;
    // Work that meets what was asked of the identity for the kind in the last 10 minutes is taken (05 §4.3).
    const key = `${a.identity} ${a.record.kind}`;
    const now = this.now();
    const recent = (this.asked.get(key) ?? []).filter((x) => now - x.at < GRACE_MS);
    if (recent.some((x) => work >= x.bits)) return undefined;
    if (this.asked.size > 100_000) this.forgetAsked();
    this.asked.set(key, [...recent.filter((x) => x.bits !== bits), { bits, at: now }]);
    const out: Challenge[] = [{ type: 'work', id: a.record.id, bits }];
    if (this.options.url) out.push(this.issue(a.identity));
    return out;
  }

  /** Forget what was asked more than 10 minutes ago. */
  private forgetAsked(): void {
    const now = this.now();
    for (const [key, list] of this.asked) {
      const recent = list.filter((x) => now - x.at < GRACE_MS);
      if (recent.length > 0) this.asked.set(key, recent);
      else this.asked.delete(key);
    }
    if (this.asked.size > 100_000) this.asked.clear();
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
  issue(author: string): UrlChallenge {
    const u = this.options.url!;
    const now = this.now();
    this.sweep();
    for (const o of this.open.values()) {
      // One to pay is the same until it expires, so nobody pays twice; a page needs time left to finish it.
      const left = o.challenge.payment ? 0 : u.lifetime / 2;
      if (o.author === author && !o.done && (o.paid || o.expires - now > left)) return o.challenge;
    }
    const token = b32.encode(crypto.getRandomValues(new Uint8Array(16)));
    const expires = now + u.lifetime;
    const challenge: UrlChallenge = {
      type: 'url',
      url: `${u.base}/${token}`,
      expires: timestamp(expires),
      ...(u.description === undefined ? {} : { description: u.description }),
      ...(u.payment ? { payment: u.payment(token) } : {}),
    };
    this.open.set(token, { author, expires, done: false, paid: false, challenge });
    return challenge;
  }

  /** What a `url` challenge's URL answers as JSON (05 §4.1). A token never made, or forgotten, has expired. */
  status(token: string): ChallengeStatus {
    const o = this.open.get(token);
    if (!o || (o.expires <= this.now() && !o.paid)) return 'expired';
    return o.done ? 'done' : 'pending';
  }

  /** A payment for a challenge was seen, though the relay doesn't accept it yet: it's pending until `complete`, however long that takes. */
  paid(token: string): void {
    const o = this.open.get(token);
    if (o?.challenge.payment && !o.done) o.paid = true;
  }

  /**
   * The page was finished, or the relay accepts a payment, confirmed or not: let its identity through.
   * False if the challenge has expired, unless it takes payments, which count
   * though they're late.
   */
  complete(token: string): boolean {
    const o = this.open.get(token);
    const now = this.now();
    if (!o || (o.expires <= now && (o.done || !o.challenge.payment))) return false;
    if (o.done) return true;
    o.done = true;
    o.paid = false;
    o.expires = now + this.options.url!.grant;
    this.grants.set(o.author, Math.max(o.expires, this.grants.get(o.author) ?? 0));
    return true;
  }

  /** Forget expired challenges and grants. */
  private sweep(): void {
    const now = this.now();
    for (const [token, o] of this.open) if (!o.paid && o.expires + (o.challenge.payment && !o.done ? LATE_MS : 0) <= now) this.open.delete(token);
    for (const [author, until] of this.grants) if (until <= now) this.grants.delete(author);
  }
}
