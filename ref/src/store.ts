// 04 §6–8 and 05 §2: storing versions, conflicts, expiration, deletion and filters.
//
// An in-memory store with the rules a relay (or a client's local database)
// follows. It stores events that have already been validated (04 §2); use
// `publish` to validate and store in one step.

import { addressKey, addressOf, checkEvent, deletedAddresses, KEY_KIND, type Event } from './event.ts';
import { acceptsNewEvents, canReplaceKeyEvent, resolveKey, type KeyState } from './keys.ts';
import { validateEvent } from './validate.ts';

export type PutResult =
  | { ok: true; duplicate?: boolean }
  | { ok: false; code: 'conflict'; heads: string[]; message: string }
  | { ok: false; code: 'deleted' | 'expired' | 'invalid' | 'key-missing' | 'key-revoked' | 'key-expired'; message: string };

export interface Filter {
  ids?: string[];
  authors?: string[];
  kinds?: string[];
  slots?: string[];
  since?: number;
  until?: number;
  versions?: 'heads' | 'all';
  limit?: number;
  [tag: `#${string}`]: string[] | undefined;
}

/** The heads among some versions of one address: those no other version names as `prev` (04 §6.1). */
export function headsOf<T extends Pick<Event, 'id' | 'prev'>>(versions: Iterable<T>): T[] {
  const list = [...versions];
  const replaced = new Set(list.map((v) => v.prev).filter((p) => p !== undefined));
  return list.filter((v) => !replaced.has(v.id));
}

/** What a client shows when it can't merge several heads: the newest, then the lowest id (04 §6.1). */
export function newest<T extends Pick<Event, 'id' | 'created_at'>>(events: T[]): T | undefined {
  return [...events].sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))[0];
}

export class Store {
  readonly now: () => number;
  private readonly events = new Map<string, Event>();
  /** Live versions by address. */
  private readonly addresses = new Map<string, Set<string>>();
  /** Deleted addresses: the latest deletion's created_at. */
  private readonly tombstones = new Map<string, number>();

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  private versions(address: string): Event[] {
    return [...(this.addresses.get(address) ?? [])].map((id) => this.events.get(id)!);
  }

  heads(address: string): Event[] {
    return headsOf(this.versions(address));
  }

  get(id: string): Event | undefined {
    const e = this.events.get(id);
    return e && !this.isExpired(e) ? e : undefined;
  }

  private isExpired(e: Event): boolean {
    return e.expires !== undefined && e.expires <= this.now();
  }

  /** What the key events held here say about one of an author's signing keys (03 §3). */
  keyState(author: string, id: string): KeyState | undefined {
    return resolveKey(author, id, this.versions(addressKey(author, KEY_KIND, id)));
  }

  /**
   * Validate an event against the author's key events held here (05 §2.1, §3),
   * check that its key still accepts new events (03 §5), then store it.
   */
  publish(input: unknown): PutResult {
    let e: Event;
    try {
      e = checkEvent(input);
    } catch (err) {
      return { ok: false, code: 'invalid', message: (err as Error).message };
    }
    if (this.events.has(e.id)) return { ok: true, duplicate: true };
    const keyEvents = e.kind === KEY_KIND ? [] : this.versions(addressKey(e.author, KEY_KIND, e.key!));
    const v = validateEvent(e, keyEvents);
    if (!v.valid) return { ok: false, code: v.code as 'invalid', message: v.reason };
    if (e.kind === KEY_KIND) {
      const replaced = e.prev === undefined ? undefined : this.events.get(e.prev);
      if (replaced && !canReplaceKeyEvent(e, replaced)) {
        return { ok: false, code: 'invalid', message: 'a revoked key stays revoked, and compromised stays compromised' };
      }
    } else {
      const accepts = acceptsNewEvents(this.keyState(e.author, e.key!)!, this.now());
      if (!accepts.ok) return { ok: false, code: accepts.code, message: accepts.reason };
    }
    return this.put(e);
  }

  /** Store an event that is already known to be valid (04 §6.4, §7, §8). */
  put(e: Event): PutResult {
    if (this.events.has(e.id)) return { ok: true, duplicate: true };
    if (this.isExpired(e)) return { ok: false, code: 'expired', message: 'the event has expired' };

    const address = addressOf(e);
    const deletedAt = this.tombstones.get(address);
    if (deletedAt !== undefined && e.created_at <= deletedAt) {
      return { ok: false, code: 'deleted', message: 'the address was deleted after this event was made' };
    }

    const heads = this.heads(address).map((h) => h.id);
    if (e.prev === undefined && heads.length > 0) {
      return { ok: false, code: 'conflict', heads, message: 'the address already has a version' };
    }
    if (e.prev !== undefined && !heads.includes(e.prev)) {
      return { ok: false, code: 'conflict', heads, message: 'prev is not the current version' };
    }

    this.events.set(e.id, e);
    const set = this.addresses.get(address) ?? new Set();
    set.add(e.id);
    this.addresses.set(address, set);

    if (e.kind === 'deletion') this.applyDeletion(e);
    return { ok: true };
  }

  private applyDeletion(d: Event): void {
    for (const address of deletedAddresses(d)) {
      this.tombstones.set(address, Math.max(this.tombstones.get(address) ?? 0, d.created_at));
      const set = this.addresses.get(address);
      if (!set) continue;
      for (const id of [...set]) {
        if (this.events.get(id)!.created_at <= d.created_at) {
          set.delete(id);
          this.events.delete(id);
        }
      }
      if (set.size === 0) this.addresses.delete(address);
    }
  }

  /** 05 §2.2. */
  query(f: Filter): Event[] {
    const mode = f.versions ?? 'heads';
    const tagFilters = Object.entries(f).filter(([k]) => k.startsWith('#')) as Array<[string, string[]]>;

    const matches = (e: Event) =>
      !this.isExpired(e) &&
      (!f.ids || f.ids.includes(e.id)) &&
      (!f.authors || f.authors.includes(e.author)) &&
      (!f.kinds || f.kinds.includes(e.kind)) &&
      (!f.slots || f.slots.includes(e.slot)) &&
      tagFilters.every(([k, values]) => e.tags.some((t) => t[0] === k.slice(1) && values.includes(t[1]!)));

    const results: Array<{ e: Event; time: number }> = [];
    for (const ids of this.addresses.values()) {
      const versions = [...ids].map((id) => this.events.get(id)!);
      if (mode === 'all') {
        for (const e of versions) results.push({ e, time: e.created_at });
      } else {
        // Placed by when the address was first posted (04 §6.5).
        const posted = Math.min(...versions.map((v) => v.created_at));
        for (const e of headsOf(versions)) results.push({ e, time: posted });
      }
    }

    return results
      .filter(({ e, time }) => matches(e) && (f.since === undefined || time >= f.since) && (f.until === undefined || time <= f.until))
      .sort((a, b) => b.time - a.time || (a.e.id < b.e.id ? -1 : 1))
      .slice(0, f.limit ?? Infinity)
      .map(({ e }) => e);
  }
}

/** The relay's answer to `EVENT` (05 §2.1). */
export function okMessage(id: string, r: PutResult): [string, string, boolean, string] {
  if (r.ok) return ['OK', id, true, r.duplicate ? 'duplicate: already have it' : ''];
  if (r.code === 'conflict') {
    return ['OK', id, false, r.heads.length ? `conflict: ${r.heads.join(',')} ${r.message}` : `conflict: ${r.message}`];
  }
  return ['OK', id, false, `${r.code}: ${r.message}`];
}
