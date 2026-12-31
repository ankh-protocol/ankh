// Who plays: an identity of this tab's own, and what it publishes and asks.

import { signer, type Signer } from '../../ref/src/algs.ts';
import { authHeader, createAuth } from '../../ref/src/auth.ts';
import { MAX_WORK, RelayClient, workFor } from '../../ref/src/client.ts';
import { b64u, timestamp } from '../../ref/src/codec.ts';
import { kinds, PROFILE_KIND, SIGNING_KEY_KIND, standardKinds, type KindLookup } from '../../ref/src/kinds.ts';
import { createRecord, type AnkhRecord, type Body } from '../../ref/src/record.ts';
import { validateRecord } from '../../ref/src/validate.ts';
import { leastWork, withWork } from '../../ref/src/work.ts';
import { LOBBY_DEFINITION, RESULT_DEFINITION } from '../src/formats.ts';

interface Made {
  identity: string;
  secret: Uint8Array;
  keyRecord: AnkhRecord;
}

const own = kinds(LOBBY_DEFINITION, RESULT_DEFINITION);
export const lookup: KindLookup = (kind) => own(kind) ?? standardKinds(kind);

const make = (relay: string) =>
  new Promise<Made>((resolve, reject) => {
    const worker = new Worker('/live/demo/identity.worker.ts', { type: 'module' });
    worker.onmessage = (e: MessageEvent<Made>) => {
      resolve(e.data);
      worker.terminate();
    };
    worker.onerror = (e) => reject(new Error(e.message || 'the identity couldn\'t be made'));
    worker.postMessage(relay);
  });

export class Person {
  readonly identity: string;
  readonly relay: RelayClient;
  private readonly signer: Signer;
  private readonly keyRecord: AnkhRecord;
  private token?: { header: string; until: number };

  private constructor(made: Made, relay: RelayClient) {
    this.identity = made.identity;
    this.keyRecord = made.keyRecord;
    this.signer = signer('falcon512', made.secret);
    this.relay = relay;
  }

  /** The one this tab has, or a new one. `kept` is false for one that is nobody's, such as the computer's. */
  static async create(relay: RelayClient, kept = true): Promise<Person> {
    const at = 'star-duel/identity';
    const saved = kept ? sessionStorage.getItem(at) : null;
    let made: Made;
    if (saved) {
      const s = JSON.parse(saved) as { identity: string; secret: string; keyRecord: AnkhRecord };
      made = { ...s, secret: b64u.decode(s.secret) };
    } else {
      made = await make(relay.url);
      if (kept) sessionStorage.setItem(at, JSON.stringify({ ...made, secret: b64u.encode(made.secret) }));
    }
    const person = new Person(made, relay);
    // The relay may have forgotten it since.
    await relay.publish(made.keyRecord, lookup);
    return person;
  }

  /** What a signer does: signs a record as this person. */
  sign = (o: { kind: string; body: Record<string, unknown>; slot?: string; expires?: number }): AnkhRecord => {
    const now = timestamp(Date.now());
    return createRecord({
      author: this.identity,
      signer: this.signer,
      kind: o.kind,
      ...(o.slot === undefined ? { published: now } : { slot: o.slot, updated: now }),
      ...(o.expires === undefined ? {} : { expires: timestamp(o.expires) }),
      body: o.body as Body,
    });
  };

  async publish(o: Parameters<Person['sign']>[0]): Promise<unknown> {
    const record = this.sign(o);
    return this.relay.publish(withWork(record, await workFor(record, [this.relay], lookup)), lookup);
  }

  rename(name: string): Promise<unknown> {
    names.set(this.identity, name);
    return this.publish({ kind: PROFILE_KIND, slot: '', body: { name } });
  }

  /** An Authorization header, good for a few minutes yet. */
  async auth(): Promise<string> {
    if (!this.token || this.token.until < Date.now()) {
      const { work } = (await this.relay.info()).auth;
      const bits = work && leastWork(work, MAX_WORK);
      this.token = { header: authHeader(createAuth({ author: this.identity, signer: this.signer, url: this.relay.url, now: Date.now(), bits })), until: Date.now() + 480_000 };
    }
    return this.token.header;
  }
}

/** The key records of someone's key. */
export const keyRecordsAt = (relay: RelayClient) => (author: string, key: string) => relay.query({ where: { kind: SIGNING_KEY_KIND, author, slot: key } });

/** Those of these records that are valid. */
export async function valid(relay: RelayClient, records: AnkhRecord[]): Promise<AnkhRecord[]> {
  const known = await Promise.all(records.map((r) => keyRecordsAt(relay)(r.author, r.key!)));
  return records.filter((r, i) => validateRecord(r, known[i], lookup).valid);
}

const names = new Map<string, string>();
/** What someone calls themselves. */
export async function nameOf(relay: RelayClient, identity: string): Promise<string> {
  const short = `${identity.slice(8, 16)}…`;
  if (!names.has(identity)) {
    const [profile] = await relay.query({ where: { kind: PROFILE_KIND, author: identity, slot: '' } }).then((r) => valid(relay, r)).catch(() => []);
    if (typeof profile?.body.name !== 'string') return short;
    names.set(identity, profile.body.name);
  }
  return names.get(identity)!;
}
