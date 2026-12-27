// 07 §7: scheduled records, which the relay holds until their time comes, and
// then publishes.
//
// They're kept in the database, in a table of their own, so that nothing that
// reads records can find them. The rules are the store's (ref/src/store.ts):
// `hold` says what may be scheduled, and `release` publishes it.

import { errorResponse, fail, publishResponse, timeOf, timestamp, type AnkhRecord, type ErrorBody, type PublishRequest, type PutResult, type RelayLimits, type Store } from '../../ref/src/index.ts';
import type { SqliteBackend } from './sqlite.ts';

/** How long one that failed stays in the list: the least a relay may keep it (07 §7.2). */
export const FAILED_MS = 30 * 24 * 60 * 60 * 1000;
/** The longest wait before looking again, as timers can't be set for months, and clocks are set. */
const LOOK_MS = 60_000;

/** A scheduled record as the database has it. */
export interface StoredScheduled {
  identity: string;
  id: string;
  /** The record's time, when it's to be published. */
  time: string;
  /** The key that signed the request's auth record. */
  key: string;
  request: PublishRequest;
  /** Why it failed, and when. */
  error?: ErrorBody;
  failed?: string;
}

/** What `GET /scheduled` says of one (07 §7.3). */
export interface ListedScheduled {
  id: string;
  kind: string;
  time: string;
  space?: string;
  error?: ErrorBody;
}

export class Scheduler {
  private readonly store: Store;
  private readonly backend: SqliteBackend;
  private readonly limits: RelayLimits;
  /** Told of each record published, and whether it was stored or only passed on. */
  private readonly published: (e: AnkhRecord, stored: boolean) => void;
  private timer: NodeJS.Timeout | undefined;
  private closed = true;

  constructor(o: { store: Store; backend: SqliteBackend; limits: RelayLimits; published: (e: AnkhRecord, stored: boolean) => void }) {
    this.store = o.store;
    this.backend = o.backend;
    this.limits = o.limits;
    this.published = o.published;
  }

  /** An identity's that a key may see: all, or if it's limited, its own (07 §7). */
  private sees(s: StoredScheduled | undefined, key: string): s is StoredScheduled {
    return s !== undefined && (s.key === key || this.store.keyState(s.identity, key)?.allow === undefined);
  }

  /** Does an identity have any? Then it uses the relay (10 §3). */
  has(identity: string): boolean {
    return this.backend.scheduledOf(identity).length > 0;
  }

  /** `POST /scheduled` (07 §7.1). Throws `rate-limited` for one too many. */
  schedule(body: unknown, identity: string, key: string, address?: string): PutResult {
    const result = this.store.hold(body, identity, { address, days: this.limits.maxScheduleDays });
    if (!result.ok || 'duplicate' in result) return result;
    const request = body as PublishRequest;
    const { id } = request.record;
    const old = this.backend.scheduled(identity, id);
    if (!old && this.backend.scheduledOf(identity).length >= this.limits.maxScheduled) {
      fail('rate-limited', `at most ${this.limits.maxScheduled} scheduled records: cancel one first`);
    }
    this.backend.putScheduled({ identity, id, time: timeOf(request.record), key: old?.key ?? key, request });
    this.wait();
    return old ? { ok: true, duplicate: true } : result;
  }

  /** `GET /scheduled` (07 §7.3), the earliest first. */
  list(identity: string, key: string): ListedScheduled[] {
    return this.backend
      .scheduledOf(identity)
      .filter((s) => this.sees(s, key))
      .map(({ id, time, request, error }) => {
        const { kind, space } = request.record;
        return { id, kind, time, ...(space === undefined ? {} : { space }), ...(error ? { error } : {}) };
      });
  }

  /** `GET /scheduled/<id>`: the request, as it was sent. */
  get(id: string, identity: string, key: string): PublishRequest | undefined {
    const s = this.backend.scheduled(identity, id);
    return this.sees(s, key) ? s.request : undefined;
  }

  /** `DELETE /scheduled/<id>`: whether there was one. */
  cancel(id: string, identity: string, key: string): boolean {
    if (!this.sees(this.backend.scheduled(identity, id), key)) return false;
    this.backend.dropScheduled(identity, id);
    return true;
  }

  /** The store took a record: it waits no longer, if it did, nor does what it cancels by deleting all of someone's (07 §7.3). */
  took(e: AnkhRecord): void {
    this.backend.dropPublished(e.id);
    for (const who of this.store.deletedBy(e).identities) {
      for (const s of this.backend.scheduledOf(who)) if (this.store.cancels(e, who, s.request)) this.backend.dropScheduled(who, s.id);
    }
  }

  /** Publish what is due, the earliest first (07 §7.2), and forget what failed long ago. */
  run(): void {
    // One at a time, as each may cancel others.
    for (let s; (s = this.backend.nextScheduled()) !== undefined && s.time <= timestamp(this.store.now()); ) this.release(s);
    this.backend.dropFailed(timestamp(this.store.now() - FAILED_MS));
    this.wait();
  }

  private release(s: StoredScheduled): void {
    const { record } = s.request;
    let result: PutResult | undefined;
    try {
      result = this.store.release(s.request, s.identity);
    } catch (err) {
      console.error(err);
    }
    if (result?.ok) {
      this.backend.dropScheduled(s.identity, s.id);
      if (!('duplicate' in result)) this.published(record, !('stored' in result));
      return;
    }
    const error = result ? (publishResponse(s.id, result).body as ErrorBody) : errorResponse('error', 'the relay failed').body;
    this.backend.putScheduled({ ...s, error, failed: timestamp(this.store.now()) });
  }

  /** From here on, publish what is due when it is, starting with what came due while the relay was off. */
  start(): void {
    this.closed = false;
    this.run();
  }

  /** Look again when the next is due. */
  private wait(): void {
    if (this.closed) return;
    clearTimeout(this.timer);
    const next = this.backend.nextScheduled();
    if (next === undefined) return;
    this.timer = setTimeout(() => {
      try {
        this.run();
      } catch (err) {
        console.error(err);
        this.wait();
      }
    }, Math.min(LOOK_MS, Math.max(1, Date.parse(next.time) - this.store.now())));
    this.timer.unref();
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
  }
}
