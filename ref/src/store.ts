// 03, 04, 07 §4, 08 and 12 §6: kinds, storing versions, conflicts,
// expiration, deletion, spaces, queries and counts.
//
// A store with the rules a relay (or a client's local database) follows. It
// keeps what it holds in a backend (see backend.ts): in memory by default, or
// a database. It has the protocol's own kinds built in, and learns others from their
// definitions, which come with records published (07 §2). `put` stores records that have already been validated (02 §8);
// `publish` validates and stores in one step; `receive` does the same for a request to publish, as a relay takes it.

import { didMethod, keyTypeName, MULTICODEC_NAME, NOBODY, parseKey, rootOf } from './algs.ts';
import { AnkhError, b64u, canonical, cidType, fail, isCid, isObject, timestamp, utf8 } from './codec.ts';
import { compareEntries, splitEntries, type Entry, type SplitCount } from './sync.ts';
import { formatAddress, parseAddress, parseSpace } from './address.ts';
import { addressOf, checkEnvelope, deletedTargets, isAddressable, isSigned, namesOthers, revocationOf, sizeOf, timeOf, uriOf, type AnkhRecord, type Deleted } from './record.ts';
import { acceptsRecord, resolveKey, type KeyState } from './keys.ts';
import {
  checkDefinition,
  canDelete,
  indexedBody,
  PROTOCOL_DEFINITIONS,
  definitionBytes,
  definitionFromBytes,
  DELETION_KIND,
  INDEX_MODES,
  isDeletable,
  isOfSpace,
  publishOf,
  stepOf,
  deletersOf,
  identitiesAt,
  ENCRYPTION_KEY_KIND,
  HOMES_KIND,
  isRootSigned,
  KEY_KIND,
  kindOf,
  MEMBER_KIND,
  SPACE_KIND,
  unindexedOf,
  valueAt,
  type Definition,
  type IndexMap,
} from './kinds.ts';
import {
  acceptOf,
  checkCountQuery,
  checkQuery,
  ACCEPT_MEMBERS,
  CORE_META,
  DEFAULT_ACCEPT,
  DEFAULT_LIMITS,
  indexes,
  kindsAsked,
  lookupFilter,
  lookupOf,
  lookupProblem,
  matches,
  namesKind,
  namesValue,
  project,
  recordMeta,
  resolveSubqueries,
  namesSpaces,
  SCORE,
  selected,
  sortValue,
  textScore,
  type Accept,
  type AcceptMember,
  type Answer,
  type Fields,
  type Filter,
  type Lookup,
  type MetaFields,
  type MetaOf,
  type Query,
  type QueryLimits,
  type Scalar,
} from './query.ts';
import { Counts } from './counts.ts';
import { Splits, withoutTimes, type ReadEntries } from './splits.ts';
import { isStale, Joins, rulesOut, type Found as Joined } from './joins.ts';
import { readPublishRequest, type PublishRequest } from './publish.ts';
import { validateRecord } from './validate.ts';
import { Gatekeeper, type Asking, type Challenge, type Gate } from './challenge.ts';
import { DEFAULT_RULES, isAlwaysTaken, LIMIT_FLOORS, MAX_RECORD_BYTES, ruleFor, type Days, type PublishRule } from './info.ts';
import { withKnownWork, workOf, type Bits } from './work.ts';
import { comparePositions, conflict, conflicts, currentOf, isAhead, MemoryBackend, type Arrival, type Backend, type Passed, type Position, type Row } from './backend.ts';

export { compareSort, currentOf, isAhead, MemoryBackend, type Arrival, type Backend, type Passed, type Position, type Row, type Scan, type ScanOptions } from './backend.ts';

/**
 * A record the store has: just stored, or already there. Of a version just
 * stored (07 §2): `current`, the address's current version, if it isn't.
 */
export type Stored = { ok: true; duplicate?: boolean; current?: string; unindexed?: Unindexed };

/** How a record was sent: from which address, and the version it replaces, or null for none, if that is to be checked (07 §2.1). */
interface Sent {
  address?: string;
  replaces?: string | null;
  /** To schedule it (07 §7.1): only check it, as if it were published at its time, which may be up to this many days ahead. */
  hold?: number;
  /** Scheduled before, and its time has come (07 §7.2): no challenge is asked. */
  due?: boolean;
}

/** The body paths and modes a store leaves out of a kind's indexes (08 §13). */
export type Unindexed = Record<string, string[]>;

export type PutResult =
  | Stored
  /** A record of a kind that isn't stored (04 §4): valid, and passed on, but not kept. */
  | { ok: true; stored: false; unindexed?: Unindexed }
  | { ok: false; code: 'key-missing'; key: string; message: string }
  /** The address's current version isn't the one the request replaces (07 §2.1). */
  | { ok: false; code: 'conflict'; current: string; message: string }
  /** A record by nobody, sent without authenticating (07 §2). */
  | { ok: false; code: 'auth-required'; message: string }
  | { ok: false; code: 'challenge-required'; challenges: Challenge[]; message: string }
  | { ok: false; code: 'space-missing'; space: string; message: string }
  /** `unsupported`: in forms a later version adds, which this one can't check (02 §8, 07 §2). */
  | { ok: false; code: 'deleted' | 'expired' | 'future' | 'invalid' | 'key-revoked' | 'key-expired' | 'refused' | 'restricted' | 'too-large' | 'unsupported'; message: string };

/**
 * What the store answers a definition given by its kind, as one fetched
 * from `/files/<kind>.json` is (07 §4.1): taken, or already known (`duplicate`), with what it leaves out of the indexes the
 * definition asks for (08 §13); or refused.
 */
export type DefinitionResult =
  | { ok: true; duplicate?: boolean; unindexed?: Unindexed }
  | { ok: false; code: 'invalid' | 'unsupported'; message: string };

/** Who may act in a space (12 §3): its owner, or a member in a role. */
export type SpaceRole = 'owner' | 'reader' | 'writer' | 'moderator';

/** 12 §1: a space record's settings, with their defaults. */
export function spaceSettings(e: Pick<AnkhRecord, 'body'>): { visibility: 'hidden' | 'listed' | 'public'; relays: string[] } {
  return { visibility: (e.body.visibility as 'hidden' | 'listed' | 'public' | undefined) ?? 'hidden', relays: e.body.relays as string[] };
}

/** Who deleted a record by id, or all they may: the deletion's author, in a space or outside every space (04 §5, 12 §2). */
const deleter = (author: string, space: string | undefined) => `${author} ${space ?? ''}`;

/** Whose records a space's owner or a moderator removed from it (12 §4). */
const removed = (author: string, space: string) => `${space} ${author}`;

/** 07 §2: how far after the relay's clock a record's time may be, in milliseconds. */
export const MAX_FUTURE_MS = 10 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** What a row that a backend passed over counts for toward `maxRead`: it takes about a tenth of reading a record. */
const PASSED = 0.1;
/** What looking up whether an author had an earlier match counts for (08 §5.1), besides what it reads: it takes about as long as reading ten records. */
const LOOKED_UP = 10;

/** A refusal of what a check threw on. */
function refusalOf(err: unknown): PutResult {
  // AnkhError's message starts with its code, which the error's own code repeats.
  const message = err instanceof AnkhError ? err.message.slice(err.code.length + 2) : (err as Error).message;
  // A record in forms this version doesn't support may be valid, so it isn't refused as invalid (02 §8, 07 §2).
  return { ok: false, code: err instanceof AnkhError && err.code === 'unsupported' ? 'unsupported' : 'invalid', message };
}

/** One of a store's rules (10 §1.1): as its information document gives it, but with the authors let in, if not everyone. */
export interface StoreRule extends Pick<PublishRule, 'where' | 'work' | 'maxBytes' | 'keep'> {
  authors?: readonly string[];
}

/** What a store asks of requests (10 §1), with the identities let in, if not everyone. */
export interface StoreAuth {
  work?: Bits;
  identities?: readonly string[];
}

export interface StoreOptions {
  /** Which records it takes, on what terms (10 §1.1); every one by default. */
  rules?: readonly StoreRule[];
  auth?: StoreAuth;
  /** The index modes the store supports (08 §13, 10 §1). `exact` always; all four by default. */
  indexModes?: readonly string[];
  /**
   * What it asks before it takes a record or an auth record (10 §2). By
   * default the least work `rules` and `auth` ask, and nothing else.
   */
  gate?: Gate;
  /** Where it keeps what it holds. In memory by default. */
  backend?: Backend;
  /**
   * The most records it reads to answer one request (08 §13): for a page,
   * after which it sends a short one with a cursor (08 §5); and for a set,
   * a subquery's or a count's, which can't be cut short, so the query is
   * refused with `unsupported`. Unlimited by default.
   */
  maxRead?: { page: number; set: number };
  /** From how many on the store keeps a count it made, or the pieces of a split one, up to date (src/counts.ts, src/splits.ts): 1,000 by default, as smaller ones are quick to make again. */
  keepCountsFrom?: number;
  /** How many ids and times a split count reads at a time, others being answered in between (`Store.splitting`): 10,000 by default, some 20 ms. */
  entriesAtATime?: number;
}

/**
 * A page of a query's answer (08 §5): what it sends, and a cursor if there
 * may be more. With `include`, what its includes found too, and whether some
 * of that is missing, as one record alone led to more than the limits (08 §9).
 */
export interface Page {
  records: Answer[];
  included?: Answer[];
  incomplete?: true;
  next?: string;
}

/** A cursor (08 §5): a position in a query's order, as base64url of its canonical JSON. */
export function encodeCursor(p: Position): string {
  return b64u.encode(utf8(canonical([p.value ?? null, p.id])));
}

export function decodeCursor(s: string): Position {
  try {
    const [value, id] = JSON.parse(new TextDecoder().decode(b64u.decode(s))) as [Scalar | null, string];
    if (typeof id !== 'string' || !isCid(id) || (value !== null && !['string', 'number', 'boolean'].includes(typeof value))) throw new Error();
    return { value: value ?? undefined, id };
  } catch {
    fail('invalid', 'not a cursor this relay made');
  }
}

/** How a query is read: its filter resolved, its order, and how much may be read. */
interface Read {
  where: Filter;
  versions: 'current' | 'all';
  sort: string;
  dir: 1 | -1;
  /** Only the first match of each author (08 §5.1). */
  distinct?: boolean;
  viewer: string | undefined;
  meta: MetaOf;
  /** What the query's `accept` lets through (08 §7). */
  accept: Accept;
  /** Scores a backend's own search gave, by record id, which are their `meta.score`. */
  scores: Map<string, number>;
}

/** An include of a query, ready to look records up (08 §9). `read` has its filter without the values, its subqueries resolved. */
interface Including {
  lookup: Lookup;
  read: Read;
  fields: Fields | undefined;
}

/** A record an include found, and what to send of it. */
interface Found {
  record: AnkhRecord;
  fields: Fields | undefined;
}

export class Store {
  readonly now: () => number;
  readonly indexModes: readonly string[];
  readonly rules: readonly StoreRule[];
  readonly auth: StoreAuth;
  readonly gate: Gate;
  readonly backend: Backend;
  readonly maxRead: { page: number; set: number };
  /** The `meta` fields the store gives (02 §4, 10 §1): every core one. */
  readonly meta: MetaFields = CORE_META;
  /** What the store supports (10 §1), as a query's `accept` names it: what this version defines, and nothing else. */
  readonly supports: Readonly<Record<AcceptMember, readonly string[]>> = DEFAULT_ACCEPT;
  /** The kinds the store knows: the protocol's own, and those it was given definitions of, once looked up (07 §2, §4). */
  private readonly definitions = new Map<string, Definition | null>(Object.values(PROTOCOL_DEFINITIONS).map((d) => [kindOf(d), d]));
  /** What each kind indexes, as far as the store supports its modes. */
  private readonly indexMaps = new Map<string, IndexMap>();
  /** The algorithm of each signing key, by author and key, for `accept` (08 §7): a key's never changes. */
  private readonly algs = new Map<string, string | undefined>();
  /** What subqueries found (08 §8), until a record that could change it comes or goes. */
  private readonly joins = new Joins();
  /** Large counts of public records (08 §11), kept up to date. */
  private readonly counts = new Counts((e, where) => this.matchesFilter(e, where));
  /** The pieces of large split counts (08 §11.1), kept up to date. */
  private readonly splits: Splits;
  private readonly keepCountsFrom: number;

  constructor(now: () => number = () => Date.now(), options: StoreOptions = {}) {
    this.now = now;
    this.indexModes = options.indexModes ?? INDEX_MODES;
    this.rules = options.rules ?? (DEFAULT_RULES as readonly StoreRule[]);
    this.auth = options.auth ?? {};
    this.gate = options.gate ?? new Gatekeeper(now);
    this.backend = options.backend ?? new MemoryBackend();
    this.maxRead = options.maxRead ?? { page: Infinity, set: Infinity };
    this.keepCountsFrom = options.keepCountsFrom ?? 1_000;
    this.splits = new Splits((e, where) => this.matchesFilter(e, where), options.entriesAtATime ?? 10_000);
  }

  /** The definition of a kind, if the store knows it. */
  definition(kind: string): Definition | undefined {
    let d = this.definitions.get(kind);
    if (d === undefined) {
      d = this.backend.definition(kind) ?? null;
      // Only kinds the store knows are remembered: one it learns later is looked up again.
      if (d) this.definitions.set(kind, d);
    }
    return d ?? undefined;
  }

  /**
   * Learn a kind from its definition's bytes, given with the kind, as a
   * client fetches them from `/files/<kind>.json` (07 §4.1): they must hash to it
   * and be a valid definition.
   */
  addDefinition(kind: string, bytes: Uint8Array): DefinitionResult {
    let d: Definition;
    try {
      d = definitionFromBytes(kind, bytes);
    } catch (err) {
      if (!(err instanceof AnkhError)) throw err;
      return { ok: false, code: err.code === 'unsupported' ? 'unsupported' : 'invalid', message: err.message.slice(err.code.length + 2) };
    }
    const known = this.definition(kind) !== undefined;
    if (!known) {
      this.backend.addDefinition(kind, d);
      this.definitions.set(kind, d);
    }
    const unindexed = unindexedOf(d, this.indexModes);
    return { ok: true, ...(known ? { duplicate: true } : {}), ...(unindexed ? { unindexed } : {}) };
  }

  /**
   * The bytes a relay serves at `/files/<kind>.json` (07 §4.1), if the store knows
   * the kind, built in or learned: the canonical form of its definition.
   */
  kindBytes(cid: string): Uint8Array | undefined {
    if (!isCid(cid)) return undefined;
    const d = this.definition(cid);
    return d && definitionBytes(d);
  }

  private readonly views = new WeakMap<AnkhRecord, AnkhRecord>();
  private readonly wholes = new WeakMap<AnkhRecord, AnkhRecord>();

  /**
   * A record as its kind's indexes see it (03 §7): its body only what its
   * kind's types name, which is what relays index and conditions on body
   * paths match. Nothing in the body, for a kind the store doesn't know.
   */
  readonly indexedView = (e: AnkhRecord): AnkhRecord => {
    const seen = this.views.get(e);
    if (seen) return seen;
    const d = this.definition(e.kind);
    const v = { ...e, body: d ? indexedBody(e.body, d) : {} } as AnkhRecord;
    this.views.set(e, v);
    this.views.set(v, v);
    this.wholes.set(v, e);
    return v;
  };

  /** What a record's kind indexes, in the modes this store supports. */
  readonly indexOf = (e: Pick<AnkhRecord, 'kind'>): IndexMap => {
    let m = this.indexMaps.get(e.kind);
    if (m) return m;
    const d = this.definition(e.kind);
    if (!d) return new Map();
    m = new Map([...checkDefinition(d)].map(([path, modes]) => [path, modes.filter((x) => this.indexModes.includes(x))] as const).filter(([, modes]) => modes.length > 0));
    this.indexMaps.set(e.kind, m);
    return m;
  };

  private versions(address: string): AnkhRecord[] {
    return this.backend.versions(address);
  }

  /** An address's current version (04 §1), unless it has expired, or the store has none. */
  current(address: string): AnkhRecord | undefined {
    const versions = this.versions(address);
    const e = versions[0] && currentOf(versions, this.definition(versions[0].kind));
    return e && !this.isExpired(e) ? e : undefined;
  }

  get(id: string): AnkhRecord | undefined {
    const e = this.backend.get(id)?.record;
    return e && !this.isExpired(e) ? e : undefined;
  }

  private isExpired(e: AnkhRecord): boolean {
    return e.expires !== undefined && e.expires <= timestamp(this.now());
  }

  /** What the key records held here say about one of an author's signing keys (01 §6). */
  keyState(author: string, id: string): KeyState | undefined {
    return resolveKey(author, id, this.versions(formatAddress(author, KEY_KIND, id)));
  }

  /** The current version of a space's record, or undefined if the store doesn't have the space (12 §1, §5). */
  spaceRecord(space: string): AnkhRecord | undefined {
    return this.current(space);
  }

  /** What an identity may do in a space (12 §3), or undefined if nothing, or the store doesn't have the space. */
  roleIn(space: string, who: string | undefined): SpaceRole | undefined {
    const owner = parseSpace(space)?.owner;
    if (who === undefined || owner === undefined || !this.spaceRecord(space)) return undefined;
    if (who === owner) return 'owner';
    const member = this.current(formatAddress(owner, MEMBER_KIND, who, space));
    return member && (member.body.role as SpaceRole);
  }

  /** 12 §6: whether an identity, or anyone if undefined, may read a space. */
  canRead(space: string, who: string | undefined): boolean {
    const e = this.spaceRecord(space);
    return e !== undefined && (spaceSettings(e).visibility === 'public' || this.roleIn(space, who) !== undefined);
  }

  /** 12 §6: whether an identity, or anyone if undefined, may see that a space exists. */
  canSee(space: string, who: string | undefined): boolean {
    const e = this.spaceRecord(space);
    return e !== undefined && (spaceSettings(e).visibility !== 'hidden' || this.canRead(space, who));
  }

  /** 08 §12: whether an identity, or anyone if undefined, is among a record's readers, if its kind has them. */
  isReader(e: AnkhRecord, viewer: string | undefined): boolean {
    const d = this.definition(e.kind);
    return d?.readers === undefined || (viewer !== undefined && identitiesAt(d.readers, e).includes(viewer));
  }

  /** 08 §12: does the store know this kind to have readers? */
  hasReaders(kind: string): boolean {
    return this.definition(kind)?.readers !== undefined;
  }

  /** 08 §12: only an authenticated query may name a kind the store knows to have readers, in any of its filters. */
  checkReaders(q: Pick<Query, 'where' | 'include'>, viewer: string | undefined, asked = viewer === undefined ? kindsAsked(q) : []): void {
    if (viewer === undefined && asked.some((k) => this.hasReaders(k))) {
      fail('auth-required', 'only their readers can read records of a kind it names: authenticate as one');
    }
  }

  /** 08 §12, 12 §6.2–6.3: whether a record can be served to an identity, or to anyone if undefined. */
  visible(e: AnkhRecord, viewer: string | undefined): boolean {
    if (!this.isReader(e, viewer)) return false;
    if (e.space === undefined || this.canRead(e.space, viewer)) return true;
    // A listed space's record can be read by anyone; nothing else in it can.
    return e.kind === SPACE_KIND && this.canSee(e.space, viewer);
  }

  /**
   * 12 §6.1: whether the request may see the space a record is in, and its
   * author may publish there. Someone who may not see the space gets the
   * same answer as for a space the store doesn't have.
   */
  private checkSpace(e: AnkhRecord & { space: string }, d: Definition, viewer: string | undefined): PutResult | undefined {
    const missing: PutResult = { ok: false, code: 'space-missing', space: e.space, message: 'publish the space record first' };
    const removes = namesOthers(e, d, (k) => this.definition(k));
    // A deletion of its author's own records needs no role, and its author may send it whatever they may see (12 §6.1).
    // Only of the kind `deletion`: another that deletes may carry anything else, so it takes a role to publish.
    if (e.kind === DELETION_KIND && !removes) return viewer === e.author || this.canSee(e.space, viewer) ? undefined : missing;
    const held = this.spaceRecord(e.space) !== undefined;
    // The space record is a space's first record, and needs nothing before it.
    if (e.kind === SPACE_KIND && !held) return undefined;
    if (!held || !this.canSee(e.space, viewer)) return missing;
    const role = this.roleIn(e.space, e.author);
    const may = removes ? moderates(role) : role !== undefined && role !== 'reader';
    return may ? undefined : { ok: false, code: 'restricted', message: 'the author may not do this in the space' };
  }

  /**
   * Take a request to publish, the body of `POST /records` (07 §2): a
   * record with exactly the definitions checking it takes, whether or not the
   * store has them, and then as `publish` does. The store learns their kinds
   * if it takes the record, and only then.
   */
  receive(body: unknown, viewer?: string, o: { address?: string } = {}): PutResult {
    return this.request(body, viewer, o);
  }

  /**
   * Check a request to schedule a record, the body of `POST /scheduled` (07
   * §7.1), for the identity that asks. `ok` says that it may be held, or with
   * `duplicate` that it's published by now. The store keeps nothing of it, nor
   * learns its kinds: whoever holds it calls `release` once its time comes.
   */
  hold(body: unknown, viewer: string, o: { address?: string; days?: number } = {}): PutResult {
    return this.request(body, viewer, { address: o.address, hold: o.days ?? LIMIT_FLOORS.maxScheduleDays });
  }

  /** Publish what `hold` took, now that its time has come, as if the identity that scheduled it had just sent it (07 §7.2). */
  release(body: unknown, viewer: string): PutResult {
    return this.request(body, viewer, { due: true });
  }

  /**
   * Does deletion `d`, which the store has taken, cancel something that `who`
   * scheduled (07 §7.3)? If it names them, and would delete the record were it
   * published; or if it isn't in a space, and the record is by nobody.
   */
  cancels(d: AnkhRecord, who: string, { record: e, definitions }: Pick<PublishRequest, 'record' | 'definitions'>): boolean {
    if (!this.deletedBy(d).identities.includes(who)) return false;
    if (!isSigned(e)) return d.space === undefined;
    const name = who === d.author ? deleter(who, d.space) : removed(who, d.space!);
    const learned = this.learn(new Map(definitions.map((x) => [kindOf(x), x])));
    try {
      return this.reachedBy(e, (n) => n === name);
    } finally {
      this.forget(learned);
    }
  }

  /** Know these kinds until `forget` is called with what this returns, those the store didn't know. */
  private learn(definitions: Map<string, Definition>): [string, Definition][] {
    const learned = [...definitions].filter(([kind]) => this.definition(kind) === undefined);
    for (const [kind, d] of learned) this.definitions.set(kind, d);
    return learned;
  }

  private forget(learned: [string, Definition][]): void {
    for (const [kind] of learned) {
      this.definitions.delete(kind);
      this.indexMaps.delete(kind);
    }
  }

  /** `receive`, `hold` and `release`. */
  private request(body: unknown, viewer: string | undefined, o: Omit<Sent, 'replaces'>): PutResult {
    let request: ReturnType<typeof readPublishRequest>;
    try {
      request = readPublishRequest(body, (kind) => this.definition(kind) !== undefined);
    } catch (err) {
      return refusalOf(err);
    }
    const { record, definitions, replaces } = request;
    const d = definitions.get(record.kind)!;
    // Storing the record takes its kind, so the store knows them from here, and forgets them if it refuses it.
    const learned = this.learn(definitions);
    let taken = false;
    try {
      const result = this.transaction(() => {
        const r = this.take(record, viewer, { ...o, replaces });
        if (r.ok && o.hold === undefined) for (const [kind, x] of learned) this.backend.addDefinition(kind, x);
        return r;
      });
      taken = result.ok && o.hold === undefined;
      const unindexed = unindexedOf(d, this.indexModes);
      return result.ok && unindexed ? { ...result, unindexed } : result;
    } finally {
      if (!taken) this.forget(learned);
    }
  }

  /**
   * Validate a record against the kinds and the author's key records held
   * here (07 §2, §3, 07 §4), check that relays take it from its key (01 §8),
   * and, in a space, that the request may see the space and the author may
   * publish there (12 §6.1), and that it meets the gate's challenges (10
   * §2), then store it. `viewer` is who the request is authenticated as, if
   * anyone (09 §7); `address`, where it came from; `replaces`, the version it
   * takes the place of, or null for none, if that should be checked (07 §2.1).
   */
  publish(input: unknown, viewer?: string, o: Sent = {}): PutResult {
    let e: AnkhRecord;
    try {
      e = checkEnvelope(input);
    } catch (err) {
      return refusalOf(err);
    }
    return this.take(e, viewer, o);
  }

  /** `publish`, for a record whose envelope has been checked. */
  private take(sent: AnkhRecord, viewer: string | undefined, { address, replaces, hold, due }: Sent): PutResult {
    // It keeps no proof that it can't check (02 §7).
    const e = withKnownWork(sent);
    if (hold !== undefined && isSigned(e) && e.author !== viewer) return { ok: false, code: 'restricted', message: 'a record is scheduled by its author' };
    // In a space, whether the relay has the record is told only to those who may see the space (12 §6.1).
    const had = e.space === undefined ? this.had(e) : undefined;
    if (had) return had;
    const against = this.againstRules(e, viewer);
    if (against) return against;
    const keyRecords = isRootSigned(this.definition(e.kind)) || !isSigned(e) ? [] : this.versions(formatAddress(e.author, KEY_KIND, e.key));
    const v = validateRecord(e, keyRecords, (k) => this.definition(k));
    if (!v.valid) {
      if (v.code === 'key-missing') return { ok: false, code: 'key-missing', key: e.key!, message: 'publish the key record first' };
      const code = v.code === 'unsupported' ? 'unsupported' : 'invalid';
      const message = v.reason.startsWith(`${code}: `) ? v.reason.slice(code.length + 2) : v.reason;
      return { ok: false, code, message };
    }
    // Valid, but nobody's `accept` could be told to let it through (07 §2).
    if (e.kind === ENCRYPTION_KEY_KIND && keyTypeName(e.body.publicKey as string) === undefined) {
      return { ok: false, code: 'unsupported', message: 'the encryption key is of a type this relay doesn\'t support' };
    }
    const kind = this.definition(e.kind)!;
    // A kind used only where the protocol carries it, as auth records are in requests, is never published (03 §3.9).
    if (publishOf(kind) === 'refuse') return { ok: false, code: 'invalid', message: `records of kind ${kind.name} are never published` };
    // A record by nobody has no author to limit, so the request's identity is limited instead (07 §2).
    // One in a place the relay already keeps is taken from whoever knows it (10 §1.1).
    const open = this.isOpen(e);
    if (!isSigned(e) && viewer === undefined && !open) return { ok: false, code: 'auth-required', message: 'records by nobody are taken from authenticated requests' };
    if (!isRootSigned(kind) && isSigned(e)) {
      const accepts = acceptsRecord(this.keyState(e.author, e.key)!, e);
      if (!accepts.ok) return { ok: false, code: accepts.code, message: accepts.reason };
    }
    if (hold !== undefined) {
      if (timeOf(e) <= timestamp(this.now())) return { ok: false, code: 'invalid', message: 'the record\'s time has come: publish it instead' };
      if (timeOf(e) > timestamp(this.now() + hold * DAY_MS)) return { ok: false, code: 'future', message: `records are scheduled at most ${hold} days ahead` };
    } else if (timeOf(e) > timestamp(this.now() + MAX_FUTURE_MS)) {
      return { ok: false, code: 'future', message: 'the record is dated more than ten minutes from now' };
    }
    const refused = open || due ? undefined : this.challenge(e, 'publish', address, isSigned(e) ? undefined : viewer);
    if (refused) return refused;
    return this.transaction(() => {
      if (e.space !== undefined) {
        const refused = this.checkSpace(e as AnkhRecord & { space: string }, kind, viewer);
        if (refused) return refused;
      }
      // Which other versions an address in a space, or of a kind with readers, has is for those who may read it (08 §12, 12 §6.2).
      const reads = (e.space === undefined || this.canRead(e.space, viewer)) && this.isReader(e, viewer);
      if (!reads && replaces !== undefined && this.backend.get(e.id) === undefined) {
        return { ok: false, code: viewer === undefined ? 'auth-required' : 'restricted', message: 'replaces is for those who may read the record' };
      }
      if (hold !== undefined) return this.untaken(e) ?? { ok: true };
      const result = this.put(e, replaces);
      if (!reads && result.ok && !('stored' in result)) delete result.current;
      return result;
    });
  }

  /** Why the store's rules don't take a record (10 §1.1), or undefined if they do. */
  private againstRules(e: AnkhRecord, viewer: string | undefined): PutResult | undefined {
    const d = this.definition(e.kind);
    // Without its definition it can't be checked, so it's refused for that.
    if (d === undefined) return undefined;
    const tooLarge = (max: number): PutResult | undefined => (sizeOf(e) > max ? { ok: false, code: 'too-large', message: `such records are at most ${max} bytes in canonical form` } : undefined);
    if (isAlwaysTaken(e) && this.knows(e.author)) return tooLarge(MAX_RECORD_BYTES);
    const rule = ruleFor(this.rules, e, d);
    if (rule === undefined) return { ok: false, code: 'refused', message: 'none of this relay\'s rules takes this record' };
    // A record by nobody goes by who sends it, once that is known (07 §2).
    const who = isSigned(e) ? e.author : viewer;
    if (rule.authors && who !== undefined && !rule.authors.includes(who) && !this.isOpen(e)) return { ok: false, code: 'restricted', message: 'this relay takes such records only from some authors' };
    return tooLarge(rule.maxBytes ?? MAX_RECORD_BYTES);
  }

  /** 10 §1.1: is this a record by nobody of an unlisted kind, with a value that one the store holds has too? */
  private isOpen(e: AnkhRecord): boolean {
    const path = isSigned(e) ? undefined : this.definition(e.kind)?.unlisted;
    if (path === undefined || !isObject(e.body)) return false;
    const value = valueAt(path, e);
    if (typeof value !== 'string') return false;
    for (const record of this.candidates({ kind: e.kind, [path]: value }, 'current', 'published')) if (record.kind === e.kind && valueAt(path, record) === value && !this.isExpired(record)) return true;
    return false;
  }

  /** The least work asked of a record published, by algorithm (10 §1.1). */
  workFor(e: AnkhRecord): Bits | undefined {
    const d = this.definition(e.kind);
    return d && ruleFor(this.rules, e, d)?.work;
  }

  /**
   * 10 §1.1: drop the records kept as long as their rule says, unless they
   * delete others, or are key records, homes or a space's own. An address goes with
   * all its versions, by the rule of its current one, from when the last of
   * them arrived. Returns the ids dropped.
   */
  dropOld(): string[] {
    const keeps = this.rules.map((r) => r.keep).filter((k): k is Exclude<Days, 'forever'> => typeof k === 'number');
    if (keeps.length === 0) return [];
    const now = this.now();
    const dropped: string[] = [];
    for (const { record: e } of this.backend.arrivedBy(now - Math.min(...keeps) * DAY_MS)) {
      // Another version of its address may have taken it along.
      if (this.backend.get(e.id) === undefined || [KEY_KIND, HOMES_KIND, SPACE_KIND, MEMBER_KIND].includes(e.kind) || this.isDeletion(e)) continue;
      const d = this.definition(e.kind)!;
      const versions = isAddressable(e) ? this.versions(addressOf(e)) : [e];
      const keep = ruleFor(this.rules, currentOf(versions, d)!, d)?.keep;
      if (typeof keep !== 'number') continue;
      const last = Math.max(...versions.map((v) => Date.parse(this.backend.arrival(v.id)!.received)));
      if (last > now - keep * DAY_MS) continue;
      this.transaction(() => versions.forEach((v) => this.remove(v)));
      dropped.push(...versions.map((v) => v.id));
    }
    return dropped;
  }

  /**
   * 10 §3: drop the key records of identities that have no other records
   * here but their homes, which go with them (11 §2), none of whose keys is
   * revoked, unused since `before` (milliseconds):
   * last used when `used` says, if it knows, and otherwise when their latest
   * key record arrived. Returns the identities dropped.
   */
  dropIdle(before: number, used: (author: string) => number | undefined = () => undefined): string[] {
    const now = timestamp(this.now());
    const byAuthor = new Map<string, AnkhRecord[]>();
    for (const record of this.candidates({ kind: KEY_KIND }, 'all', 'updated')) {
      if (record.kind !== KEY_KIND) continue;
      const keys = byAuthor.get(record.author) ?? [];
      keys.push(record);
      byAuthor.set(record.author, keys);
    }
    const dropped: string[] = [];
    for (const [author, keys] of byAuthor) {
      // A revocation stays, or whoever has the key could publish an older version again (10 §3).
      if (keys.some((k) => revocationOf(k) !== undefined)) continue;
      const arrived = keys.map((k) => Date.parse(this.backend.arrival(k.id)?.received ?? '') || 0);
      if (Math.max(used(author) ?? 0, ...arrived) >= before) continue;
      if (this.hasOtherRecords(author, now)) continue;
      const homes = this.versions(formatAddress(author, HOMES_KIND, ''));
      this.transaction(() => [...keys, ...homes].forEach((e) => this.remove(e)));
      dropped.push(author);
    }
    return dropped;
  }

  /** Does the store hold a record of this author's other than its key records and homes? */
  private hasOtherRecords(author: string, now: string): boolean {
    for (const record of this.candidates({ author, kind: { $nin: [KEY_KIND, HOMES_KIND] } }, 'all', 'updated')) {
      if (record.author === author && record.kind !== KEY_KIND && record.kind !== HOMES_KIND) return true;
    }
    return false;
  }

  /** The records the backend finds for a filter, latest first, and perhaps others, which whoever asks checks. */
  private *candidates(where: Filter, versions: 'current' | 'all', sort: 'published' | 'updated'): Generator<AnkhRecord> {
    for (const row of this.backend.scan({ where, versions, sort, dir: -1, now: timestamp(this.now()) }).rows) if (!('passed' in row)) yield row.record;
  }

  /** Does the store hold a key record of this identity (10 §3)? */
  knows(author: string): boolean {
    for (const record of this.candidates({ author, kind: KEY_KIND }, 'all', 'updated')) if (record.author === author && record.kind === KEY_KIND) return true;
    return false;
  }

  /**
   * The gate's challenges for a record published or an auth record (10
   * §2), as a refusal, or undefined to let it through. Never for a
   * deletion, a key record that revokes a key, or homes, of an identity the
   * store knows. They are asked of the record's author, or of `identity`, the
   * request's, for a record by nobody (07 §2).
   */
  challenge(e: AnkhRecord, request: Asking['request'], address?: string, identity: string = e.author): Extract<PutResult, { code: 'challenge-required' }> | undefined {
    const known = this.knows(identity);
    if (known && isAlwaysTaken(e)) return undefined;
    const work = request === 'auth' ? this.auth.work : this.workFor(e);
    const challenges = this.gate.challenge({ record: e, identity, request, known, ...(work === undefined ? {} : { work }), ...(address === undefined ? {} : { address }) });
    if (!challenges) return undefined;
    const asked = challenges.flatMap((c) => (c.type === 'work' ? [`${c.bits} ${c.bits === 1 ? 'bit' : 'bits'} of work by ${c.alg}`] : []));
    const message = asked.length > 0 ? `this relay asks for ${asked.join(', or ')}` : 'this relay asks for a challenge to be met';
    return { ok: false, code: 'challenge-required', challenges, message };
  }

  /** Who may delete this record, by its kind's `deleters` (03 §3.6, 04 §5): its author, for a kind that has none. */
  private deletersOf(e: AnkhRecord): string[] {
    const d = this.definition(e.kind);
    return d === undefined ? [e.author] : identitiesAt(deletersOf(d), e);
  }

  /** May the owner and moderators of a record's space remove it (12 §4)? Not if no one deletes its kind, or it's the space's own record or a member's. */
  private removable(e: AnkhRecord): boolean {
    const d = this.definition(e.kind);
    return e.space !== undefined && (d === undefined || (isDeletable(d) && !isOfSpace(e.kind)));
  }

  /**
   * Does deleting an identity's records, all that its deletion's author may,
   * reach this one (04 §5)? `named` says whose were deleted: the names of the
   * tombstones that reach it are `deleter`'s and `removed`'s.
   */
  private reachedBy(e: AnkhRecord, named: (name: string) => boolean): boolean {
    const d = this.definition(e.kind);
    if (this.deletersOf(e).some((who) => named(deleter(who, undefined)) || (e.space !== undefined && named(deleter(who, e.space))))) return true;
    if (e.space !== undefined) return this.removable(e) && named(removed(e.author, e.space));
    // Outside spaces, someone's deletions reach only what deleting all of their records does, so they go too.
    return d !== undefined && canDelete(d) && named(deleter(e.author, undefined));
  }

  /** What the store answers to a record it has. If it came with more work by an algorithm this time, it keeps that proof (02 §7). */
  private had(e: AnkhRecord): PutResult | undefined {
    const row = this.backend.get(e.id);
    if (!row) return undefined;
    for (const [alg, proof] of Object.entries(e.work ?? {})) {
      if (proof === row.record.work?.[alg]) continue;
      const bits = workOf(e, alg);
      if (bits <= (this.metaOf(row.record, `work.${alg}`) as number)) continue;
      this.backend.setProof(e.id, alg, proof, bits);
      this.changed(e);
    }
    return { ok: true, duplicate: true };
  }

  /** What the store answers to a record it has, or won't have, as it has expired or was deleted (04 §4, 04 §5); undefined if it may be stored, or passed on. */
  private untaken(e: AnkhRecord): PutResult | undefined {
    const had = this.had(e);
    if (had) return had;
    const d = this.definition(e.kind);
    if (d && publishOf(d) === 'pass') return undefined;
    if (this.isExpired(e)) return { ok: false, code: 'expired', message: 'the record has expired' };
    const gone = this.reachedBy(e, (name) => {
      const at = this.backend.tombstone(name);
      return at !== undefined && e.published <= at;
    });
    if (gone) return { ok: false, code: 'deleted', message: 'its author\'s records, or those of someone who may delete it, were deleted after it was published' };
    if (!isAddressable(e)) {
      // A deletion that came first counts if its author is one who may delete the record.
      const deleted = this.deletersOf(e).some((who) => this.backend.isDeleted(e.id, deleter(who, e.space)));
      const removed = this.removable(e) && this.backend.isRemoved(e.id, e.space!);
      return deleted || removed ? { ok: false, code: 'deleted', message: 'the record was deleted' } : undefined;
    }
    // A deletion of an address goes by when it was first published, which its edits keep (04 §5).
    const deletedAt = this.backend.tombstone(addressOf(e));
    if (deletedAt !== undefined && e.published <= deletedAt) {
      return { ok: false, code: 'deleted', message: 'the address was deleted after it was first published' };
    }
    return undefined;
  }

  /** Store a record that is already known to be valid (04 §2, §4, 04 §5), in place of the version `replaces` says (07 §2.1). */
  put(sent: AnkhRecord, replaces?: string | null): PutResult {
    const e = withKnownWork(sent);
    const untaken = this.untaken(e);
    if (untaken) return untaken;
    const d = this.definition(e.kind);
    // A kind that isn't stored is passed to live subscribers only; this store has none to pass it to (04 §4, 08 §10).
    if (d && publishOf(d) === 'pass') return { ok: true, stored: false };
    if (!isAddressable(e)) return this.keep(e);

    const address = addressOf(e);
    const before = this.current(address);
    if (before && conflicts(before, e, d, replaces)) return conflict(before);
    const result = this.keep(e);
    if (before && isAhead(before, e, d)) result.current = before.id;
    return result;
  }

  /** What a record deletes, by its kind's fields with `deletes` (04 §5). */
  deletedBy(e: AnkhRecord): Deleted {
    const d = this.definition(e.kind);
    return d ? deletedTargets(e, d) : { ids: [], addresses: [], identities: [] };
  }

  /** Does a record delete others (04 §5)? */
  isDeletion(e: AnkhRecord): boolean {
    return Object.values(this.deletedBy(e)).some((names) => names.length > 0);
  }

  /**
   * The next record's `meta.seq` and `meta.received` (02 §4.2, §4.3). The first is
   * the time in microseconds, or one more than the last given if the clock
   * isn't past it: always higher, and never one given before, though the store
   * was restored from a backup that doesn't know of it.
   */
  private arrival(): Arrival {
    const now = this.now();
    return { seq: Math.max(now * 1_000, this.backend.lastSeq() + 1), received: timestamp(now) };
  }

  /** Keep a record, then delete what it deletes. */
  private keep(e: AnkhRecord): Stored {
    const deleted = this.deletedBy(e);
    const deletes = [...deleted.ids, ...deleted.addresses, ...deleted.identities];
    const d = this.definition(e.kind);
    const deleters = this.deletersOf(e).filter((who) => who !== e.author);
    const before = !this.keeps || !isAddressable(e) ? undefined : this.holds(e);
    this.backend.insert(e, this.arrival(), this.indexOf(e), this.indexedView(e).body, deletes, deleters, d ? stepOf(d, e.body) : 0);
    this.changed(e);
    if (this.keeps && (before === undefined || isAhead(e, before, d))) this.shift(before, e);
    if (deletes.length > 0) this.applyDeletion(e, deleted);
    return { ok: true };
  }

  /** A record's `meta` values (02 §4): those read from the record, and what the store gave it when it took it. */
  readonly metaOf: MetaOf = (x, name) => {
    // A record's meta values are the whole record's, even where a filter sees only what is indexed.
    const e = this.wholes.get(x) ?? x;
    if (name === 'seq' || name === 'received') return this.backend.arrival(e.id)?.[name];
    if (name.startsWith('work.')) return this.backend.work?.(e.id, name.slice('work.'.length)) ?? recordMeta(e, name);
    return recordMeta(e, name, this.definition(e.kind));
  };

  /**
   * The multicodec name of the type of key that signed a record, for `accept`
   * (08 §7): from its key record, or for a kind with `key` `root`, the root it names.
   */
  private signingType(e: AnkhRecord & { key: string }): string | undefined {
    if (isRootSigned(this.definition(e.kind))) return MULTICODEC_NAME[parseKey(rootOf(e.author)!).alg];
    const k = `${e.author} ${e.key}`;
    if (!this.algs.has(k)) {
      const key = this.keyState(e.author, e.key)?.key;
      if (key === undefined) return undefined;
      if (this.algs.size > 10_000) this.algs.clear();
      this.algs.set(k, MULTICODEC_NAME[parseKey(key).alg]);
    }
    return this.algs.get(k);
  }

  /**
   * Remove what a deletion names, and keep it as a tombstone (04 §5). In a
   * space, the owner's and moderators' remove anyone's records (12 §4).
   */
  private applyDeletion(d: AnkhRecord, { ids, addresses, identities }: Deleted): void {
    const removes = d.space !== undefined && moderates(this.roleIn(d.space, d.author));
    for (const id of ids) {
      this.backend.addDeleted(id, deleter(d.author, d.space));
      if (removes) this.backend.addRemoved(id, d.space!);
      const e = this.backend.get(id)?.record;
      // An id names a regular record in the deletion's space, which its author may delete, or removes.
      if (e && !isAddressable(e) && e.space === d.space && (this.deletersOf(e).includes(d.author) || (removes && this.removable(e)))) this.remove(e);
    }
    this.removeAddresses(addresses, d.published);
    for (const who of identities) {
      if (who === d.author) this.removeAll(d, who, deleter(who, d.space));
      else if (removes) this.removeAll(d, who, removed(who, d.space!));
    }
  }

  /** Remove every record that deletion `d` reaches by naming an identity, and remember that they were deleted, under `name` (04 §5). */
  private removeAll(d: AnkhRecord, who: string, name: string): void {
    this.bury(name, d.published);
    for (const e of this.backend.involving(who, d.published)) {
      if (e.id === d.id || !this.reachedBy(e, (n) => n === name)) continue;
      this.remove(e);
      if (isAddressable(e)) this.dropSpace(addressOf(e));
    }
  }

  /** Remember when an address, or an identity's records, were last deleted. */
  private bury(name: string, time: string): void {
    const was = this.backend.tombstone(name);
    if (was === undefined || was < time) this.backend.setTombstone(name, time);
  }

  /** A deleted space takes everything in it along, but its deletions (12 §5). */
  private dropSpace(address: string): void {
    // What's in it was only found by who might read it, which `changed` was told of with the space's own record.
    if (parseSpace(address) && this.versions(address).length === 0) this.backend.deleteSpace(address);
  }

  private remove(e: AnkhRecord): void {
    const before = this.keeps ? this.holds(e) : undefined;
    this.backend.delete(e.id);
    this.changed(e);
    if (before) this.shift(before, isAddressable(e) ? this.holds(e) : undefined);
  }

  /** Whether it keeps any count, or pieces of one, up to date. */
  private get keeps(): boolean {
    return !this.counts.empty || !this.splits.empty;
  }

  /** What an address, or a regular record's id, holds went from one record to another, or from or to nothing. */
  private shift(from: AnkhRecord | undefined, to: AnkhRecord | undefined): void {
    this.counts.shift(from, to);
    this.splits.shift(from, to);
  }

  private matchesFilter(e: AnkhRecord, where: Filter): boolean {
    return !rulesOut(where, e) && matches(this.indexedView(e), where, this.indexOf(e), this.metaOf);
  }

  /** What a record's address has as its current version, though it has expired; or a regular record itself. */
  private holds(e: AnkhRecord, also: AnkhRecord[] = []): AnkhRecord | undefined {
    return isAddressable(e) ? currentOf([...also, ...this.versions(addressOf(e))], this.definition(e.kind)) : e;
  }

  /** Do what writes all together or not at all; if it's undone, the counts kept may be of what isn't there. */
  private transaction<T>(fn: () => T): T {
    try {
      return this.backend.transaction(fn);
    } catch (err) {
      this.counts.clear();
      this.splits.clear();
      throw err;
    }
  }

  /** Records the backend holds no longer, though the store didn't delete them, as when it purges what has expired. */
  gone(records: Iterable<AnkhRecord>): void {
    const together = new Map<string, AnkhRecord[]>();
    for (const e of records) {
      this.changed(e);
      if (!this.keeps) continue;
      const item = uriOf(e);
      together.set(item, [...(together.get(item) ?? []), e]);
    }
    for (const es of together.values()) this.shift(this.holds(es[0]!, es), isAddressable(es[0]!) ? this.holds(es[0]!) : undefined);
  }

  /** A record came or went, which may change what subqueries found: by itself, or by who may read its space (12 §6.2). */
  private changed(e: AnkhRecord): void {
    this.joins.touch(e);
    if (e.space !== undefined && isOfSpace(e.kind)) this.joins.touchSpace(e.space);
  }

  /** Remove the versions at each address first published no later than `time`, and remember the addresses as deleted (04 §5). */
  private removeAddresses(addresses: string[], time: string): void {
    for (const address of addresses) {
      this.bury(address, time);
      const versions = this.versions(address);
      if (versions.length === 0) continue;
      for (const v of versions) if (v.published <= time) this.remove(v);
      this.dropSpace(address);
    }
  }

  // -------------------------------------------------------------------------
  // Reading (08)

  /** Does a candidate the backend found belong in the answer? */
  private admits(e: AnkhRecord, r: Read): boolean {
    const view = this.indexedView(e);
    if (this.isExpired(e) || !this.accepts(e, r.accept) || !matches(view, r.where, this.indexOf(e), r.meta) || !this.visible(e, r.viewer)) return false;
    // A record of a kind with readers matches only a filter that names its kind (08 §12).
    if (this.hasReaders(e.kind) && !namesKind(r.where, e.kind)) return false;
    // Nor does one of an unlisted kind, but by a filter that also names the value it's found by (08 §12.1).
    const unlisted = this.definition(e.kind)?.unlisted;
    if (unlisted !== undefined && !(namesKind(r.where, e.kind) && namesValue(r.where, unlisted, valueAt(unlisted, e)))) return false;
    // Sorting on a body path considers only records whose kinds index it sort, and that have a value there (08 §2.1).
    return !r.sort.startsWith('body.') || (indexes(this.indexOf(e), r.sort.slice('body.'.length), 'sort') && sortValue(view, r.sort, r.meta) !== undefined);
  }

  private position(row: Row, r: Read): Position {
    return { value: r.sort === SCORE ? (r.meta(row.record, 'score') as Scalar | undefined) : sortValue(this.indexedView(row.record), r.sort, r.meta), id: row.record.id };
  }

  /**
   * Read up to `limit` records in a query's order, after `after`. Returns them,
   * and where to go on from, if there may be more: after the last record sent,
   * or, when the store stopped reading at `maxRead.page`, after the last it read.
   */
  private readPage(r: Read, limit: number, after: Position | undefined): { rows: Row[]; next?: Position } {
    // Whether each author has had their one match, in this page or before it, with `distinct` (08 §5.1).
    const had = r.distinct ? new Map<string, boolean>([[NOBODY, true]]) : undefined;
    // A page of none has no last record to go on from.
    if (limit === 0) return { rows: [] };
    const scan = this.backend.scan({ where: r.where, versions: r.versions, sort: r.sort, dir: r.dir, after, now: timestamp(this.now()) });
    const out: Row[] = [];
    let read = 0;
    if (scan.sorted) {
      let last: Row | Passed | undefined;
      const where = (row: Row | Passed) => ('passed' in row ? row.passed : this.position(row, r));
      for (const row of scan.rows) {
        if ('passed' in row) {
          if ((read += PASSED) > this.maxRead.page) return { rows: out, next: row.passed };
          last = row;
          continue;
        }
        if (row.score !== undefined) r.scores.set(row.record.id, row.score);
        if (++read > this.maxRead.page) return { rows: out, next: where(last!) };
        const before = last;
        last = row;
        const { author } = row.record;
        if (had?.get(author) || !this.admits(row.record, r)) continue;
        if (had) {
          // The page reads all that comes after `after`, so only a match before that has to be looked for.
          const earlier = after === undefined ? { found: false, read: 0 } : this.precedes(author, r, after);
          if (after !== undefined) read += LOOKED_UP + earlier.read;
          had.set(author, true);
          if (earlier.found) continue;
        }
        // With `distinct`, after the last one read, not the last sent, so that the next page doesn't read again what this one passed over.
        if (out.length === limit) return { rows: out, next: had ? where(before!) : this.position(out.at(-1)!, r) };
        out.push(row);
      }
      return { rows: out };
    }
    for (const row of scan.rows) {
      if ((read += 'passed' in row ? PASSED : 1) > this.maxRead.set) fail('unsupported', 'the query reads more records than this relay reads for one answer; narrow it');
      if (!('passed' in row) && this.admits(row.record, r)) out.push(row);
    }
    let sorted = out.map((row) => ({ row, p: this.position(row, r) })).sort((a, b) => comparePositions(a.p, b.p, r.dir));
    if (had) sorted = sorted.filter(({ row: { record: { author } } }) => !had.get(author) && had.set(author, true));
    if (after) sorted = sorted.filter((x) => comparePositions(x.p, after, r.dir) > 0);
    const page = sorted.slice(0, limit);
    return { rows: page.map((x) => x.row), next: sorted.length > limit ? page.at(-1)!.p : undefined };
  }

  /**
   * Does an author have a match no later in a query's order than a position,
   * and so in a page before it (08 §5.1)? Also how many records it read to tell.
   */
  private precedes(author: string, r: Read, position: Position): { found: boolean; read: number } {
    // What the filter says of the author holds for this one, as a record of theirs matched.
    const scan = this.backend.scan({ where: { ...r.where, author }, versions: r.versions, sort: r.sort, dir: r.dir, now: timestamp(this.now()) });
    let read = 0;
    for (const row of scan.rows) {
      if ((read += 'passed' in row ? PASSED : 1) > this.maxRead.set) fail('unsupported', 'the query reads more records than this relay reads for one answer; narrow it');
      const at = 'passed' in row ? row.passed : this.position(row, r);
      if (comparePositions(at, position, r.dir) > 0) {
        if (scan.sorted) break;
        continue;
      }
      if (!('passed' in row) && this.admits(row.record, r)) return { found: true, read };
    }
    return { found: false, read };
  }

  /**
   * Does a query's `accept` let a record through (08 §7)? What makes a
   * record unsupported (02 §8) must each be named: the DID method and type of
   * root of its author and of its space's owner, the type of key that signed
   * it unless its root signed it (03 §3.11), and the types of CID
   * of its id, its kind, its key, and its space's kind. So must the type of the
   * key in an encryption key's record (06 §1). A record by nobody has only its id and
   * kind to check.
   */
  accepts(e: AnkhRecord, accept: Accept): boolean {
    const has = (m: keyof Accept, v: string | number | boolean | undefined) => typeof v === 'string' && accept[m].has(v);
    if (!isSigned(e)) return [e.id, e.kind].every((cid) => has('cid', cidType(cid)));
    const space = e.space === undefined ? undefined : parseAddress(e.space);
    for (const identity of space ? [e.author, space.author] : [e.author]) {
      const method = didMethod(identity);
      const root = rootOf(identity);
      if (!has('did', method) || !has('root', root === undefined ? undefined : keyTypeName(root))) return false;
    }
    if (!isRootSigned(this.definition(e.kind)) && !has('alg', this.signingType(e))) return false;
    if (e.kind === ENCRYPTION_KEY_KIND && !has('encryption', keyTypeName(e.body.publicKey as string))) return false;
    const cids = [e.id, e.kind, e.key, ...(space ? [space.kind] : [])];
    return cids.every((cid) => has('cid', cidType(cid)));
  }

  /** Every record a filter matches, for a subquery or a count, which can't be cut short (08 §8, §11). */
  private readAll(where: Filter, versions: 'current' | 'all', viewer: string | undefined, accept: Accept, meta: MetaOf = this.metaOf): AnkhRecord[] {
    const r: Read = { where, versions, sort: versions === 'all' ? 'updated' : 'published', dir: -1, viewer, meta, accept, scores: new Map() };
    const scan = this.backend.scan({ where, versions, sort: r.sort, dir: r.dir, now: timestamp(this.now()) });
    const out: AnkhRecord[] = [];
    let read = 0;
    for (const row of scan.rows) {
      if ((read += 'passed' in row ? PASSED : 1) > this.maxRead.set) fail('unsupported', 'the query reads more records than this relay reads for one answer; narrow it');
      if (!('passed' in row) && this.admits(row.record, r)) out.push(row.record);
    }
    return out;
  }

  /**
   * A filter's subqueries replaced by what they find, as `viewer` may see, with
   * the query's `accept` (08 §8 rule 2). What each found is added to `joined`.
   */
  private resolve(q: Pick<Query, 'where' | 'accept'>, limits: QueryLimits, viewer: string | undefined, budget = { values: 0 }, joined: Joined[] = []): Filter {
    const accept = acceptOf(q);
    const run = (from: Filter, select: string) => {
      // Who asks matters only where it decides what they may read (08 §12, 12 §6.2).
      const whose = namesSpaces(from) || kindsAsked({ where: from }).some((k) => this.hasReaders(k)) ? viewer : undefined;
      const found = this.joins.get(from, select, JSON.stringify([q.accept, whose]), this.now(), timestamp, () => {
        const values = new Set<Scalar>();
        let until: string | undefined;
        for (const e of this.readAll(from, 'current', viewer, accept)) {
          if (e.expires !== undefined && (until === undefined || e.expires < until)) until = e.expires;
          for (const v of selected(this.indexedView(e), select, this.metaOf)) values.add(v);
        }
        return { values: [...values], ...(until === undefined ? {} : { until }) };
      });
      joined.push(found);
      if (found.error) throw found.error;
      return found.values;
    };
    return resolveSubqueries(q.where, run, limits, budget);
  }

  /** A query checked, its subqueries resolved, and how to read it. */
  private prepare(q: Query, limits: QueryLimits, viewer: string | undefined, budget = { values: 0 }, joined: Joined[] = []): Read {
    const accept = acceptOf(q);
    const where = this.resolve(q, limits, viewer, budget, joined);
    const search = where.$text as string | undefined;
    const scores = new Map<string, number>();
    const meta: MetaOf = (e, name) => {
      if (name !== 'score') return this.metaOf(e, name);
      return search === undefined ? undefined : (scores.get(e.id) ?? textScore(this.indexedView(e), this.indexOf(e), search));
    };
    const versions = q.versions ?? 'current';
    const [sort, dir] = Object.entries(q.sort ?? { [versions === 'all' ? 'updated' : 'published']: -1 })[0]!;
    return { where, versions, sort, dir: dir as 1 | -1, distinct: q.distinct !== undefined, viewer, meta, accept, scores };
  }

  /** A query and its includes, all checked, ready to read. Their subqueries share the limit on values (08 §8). */
  private prepareAll(q: Query, limits: QueryLimits, viewer: string | undefined, joined: Joined[] = []): { read: Read; includes: Including[] } {
    this.checkReaders(q, viewer);
    const budget = { values: 0 };
    const read = this.prepare(q, limits, viewer, budget, joined);
    const includes = (q.include ?? []).map((x): Including => {
      const lookup = lookupOf(x.where);
      const d = this.definition(kindNamed(lookup.where) ?? '');
      // Of a kind the store doesn't know it has no records, so there is nothing to check, or to find.
      const problem = d && lookupProblem(lookup, d);
      if (problem) fail('invalid', problem);
      return { lookup, read: this.prepare({ where: lookup.where, versions: x.versions, accept: q.accept }, limits, viewer, budget, joined), fields: x.fields };
    });
    return { read, includes };
  }

  /** The values an include selects from some records, each once. */
  private valuesFor(x: Including, from: AnkhRecord[]): Scalar[] {
    return [...new Set(from.flatMap((e) => selected(this.indexedView(e), x.lookup.select, this.metaOf)))];
  }

  /** The records an include finds by some values, in the default order of its `versions` (08 §9). */
  private lookUp(x: Including, values: Scalar[]): AnkhRecord[] {
    if (values.length === 0) return [];
    const { read } = x;
    const found = this.readAll(lookupFilter({ ...x.lookup, where: read.where }, values), read.versions, read.viewer, read.accept, read.meta);
    return found
      .map((record) => ({ record, p: this.position({ record } as Row, read) }))
      .sort((a, b) => comparePositions(a.p, b.p, read.dir))
      .map((e) => e.record);
  }

  /**
   * What includes find for some records (08 §9), in order, each from those
   * records and what the ones before it found. Leaves out those in `seen`,
   * and adds the rest to it. `values` gives what to look up of the values an
   * include selects. `over` if there was more than the limits allow.
   */
  gather(from: AnkhRecord[], includes: Including[], limits: QueryLimits, seen: Set<string>, values: (x: number, found: Scalar[]) => Scalar[] = (_, v) => v, first = 0): { found: Found[]; over: boolean } {
    const pool = [...from];
    const found: Found[] = [];
    let over = false;
    for (let i = first; i < includes.length; i++) {
      const x = includes[i]!;
      let vs = values(i, this.valuesFor(x, pool));
      if (vs.length > limits.maxQueryValues) {
        over = true;
        vs = vs.slice(0, limits.maxQueryValues);
      }
      for (const record of this.lookUp(x, vs)) {
        if (seen.has(record.id)) continue;
        if (found.length === limits.maxIncluded) {
          over = true;
          break;
        }
        seen.add(record.id);
        found.push({ record, fields: x.fields });
        pool.push(record);
      }
    }
    return { found, over };
  }

  /**
   * Would an include find a record that just arrived, by a value selected
   * before (08 §10)? As `admitsLive`, and one of its values must be known.
   */
  includesLive(e: AnkhRecord, x: Including, known: ReadonlySet<Scalar>): boolean {
    if (!selected(this.indexedView(e), x.lookup.path, this.metaOf).some((v) => known.has(v))) return false;
    // The kind may be one the store learned since the query was prepared.
    if (lookupProblem(x.lookup, this.definition(e.kind)!) !== undefined) return false;
    return this.admitsLive(e, x.read);
  }

  /**
   * The first records a prepared query matches, whole, for a stream (08 §10).
   * It has no cursor to go on from, so unlike a page it can't be cut short: it
   * reads on, up to `maxRead.set` records, and is refused past that.
   */
  first(r: Read, limit: number): AnkhRecord[] {
    const out: AnkhRecord[] = [];
    let after: Position | undefined;
    for (let read = 0; ; read += this.maxRead.page) {
      if (read > this.maxRead.set) fail('unsupported', 'the query reads more records than this relay reads for one answer; narrow it');
      const { rows, next } = this.readPage(r, limit - out.length, after);
      for (const row of rows) out.push(row.record);
      if (next === undefined || out.length >= limit) return out;
      after = next;
    }
  }

  /**
   * A page of what a query matches (08 §5), in its order, shaped by its
   * `fields`, with the `meta` values they ask for, and a cursor if there may
   * be more; and with `include`, what that finds for the page, which is made
   * shorter if there is too much of it (08 §9). Throws `invalid:` for a malformed query and `unsupported:` for
   * one over the limits. `viewer` is who the request is authenticated as, if
   * anyone, which decides what it may read in spaces (12 §6.2). `limit`
   * applies when the query has none, and `maxLimit` caps either (10 §1.2).
   */
  page(input: unknown, o: { limits?: QueryLimits; viewer?: string; after?: string; limit?: number; maxLimit?: number } = {}): Page {
    const limits = o.limits ?? DEFAULT_LIMITS;
    const q = checkQuery(input, limits, this.meta);
    const { read: r, includes } = this.prepareAll(q, limits, o.viewer);
    const limit = Math.min(q.limit ?? o.limit ?? Infinity, o.maxLimit ?? Infinity);
    let { rows, next } = this.readPage(r, limit, o.after === undefined ? undefined : decodeCursor(o.after));
    const gather = () => this.gather(rows.map((row) => row.record), includes, limits, new Set(rows.map((row) => row.record.id)));
    let more = gather();
    while (more.over && rows.length > 1) {
      rows = rows.slice(0, Math.ceil(rows.length / 2));
      next = this.position(rows.at(-1)!, r);
      more = gather();
    }
    return {
      records: rows.map((row) => project(row.record, q.fields, r.meta)),
      ...(q.include ? { included: more.found.map((f) => project(f.record, f.fields, this.metaOf)) } : {}),
      ...(more.over ? { incomplete: true as const } : {}),
      ...(next ? { next: encodeCursor(next) } : {}),
    };
  }

  /** The records of a query's first page, whole, whatever its `fields`. */
  query(input: unknown, limits: QueryLimits = DEFAULT_LIMITS, viewer?: string): AnkhRecord[] {
    const q = checkQuery(input, limits, this.meta);
    this.checkReaders(q, viewer);
    return this.readPage(this.prepare(q, limits, viewer), q.limit ?? Infinity, undefined).rows.map((row) => row.record);
  }

  /** What a relay sends for a query's first page (08 §5), shaped by its `fields`. */
  answer(input: unknown, limits: QueryLimits = DEFAULT_LIMITS, viewer?: string): Answer[] {
    return this.page(input, { limits, viewer }).records;
  }

  /**
   * A query prepared to check records one at a time, as they arrive, for a
   * subscription (08 §10). Subqueries are resolved now; `refresh` resolves
   * them again (08 §8 rule 5).
   */
  live(input: unknown, limits: QueryLimits = DEFAULT_LIMITS, viewer?: string): LiveQuery {
    const live = this.watch(input, limits, viewer);
    live.refresh();
    return live;
  }

  /** As `live`, but its subqueries aren't resolved until `refresh`, which may throw: until it succeeds, nothing matches (14 §3.1). */
  watch(input: unknown, limits: QueryLimits = DEFAULT_LIMITS, viewer?: string): LiveQuery {
    const q = checkQuery(input, limits, this.meta);
    if (q.distinct !== undefined) fail('invalid', 'a subscription has no distinct: what is first changes as records arrive');
    return new LiveQuery(this, q, viewer, limits, (joined) => this.prepareAll(q, limits, viewer, joined));
  }

  /**
   * Does a record that just arrived belong in what a prepared query reads? For
   * live queries. With `versions: "current"`, only a version that became
   * current when it was stored (08 §10).
   */
  admitsLive(e: AnkhRecord, r: Read): boolean {
    if (rulesOut(r.where, e)) return false;
    if (r.versions === 'current' && isAddressable(e) && this.current(addressOf(e))?.id !== e.id) return false;
    return this.admits(e, r);
  }

  /**
   * Is a record that just arrived, and that a prepared query reads, news to
   * who is pushed what it matches (14 §3.1)? Not if the version of its address
   * that was current before it matches too.
   */
  isNews(e: AnkhRecord, r: Read): boolean {
    if (!isAddressable(e)) return true;
    const before = currentOf(this.versions(addressOf(e)).filter((v) => v.id !== e.id), this.definition(e.kind));
    return before === undefined || !this.admits(before, r);
  }

  /**
   * Count what a query matches (08 §11): regular records, and addresses
   * whose current version matches; or with `versions: "all"`, records, every
   * version counted. With `distinct`, count who wrote them, but for nobody.
   */
  count(input: unknown, limits: QueryLimits = DEFAULT_LIMITS, viewer?: string): number {
    const q = checkCountQuery(input, limits, this.meta);
    this.checkReaders(q, viewer);
    const accept = acceptOf(q);
    const joined: Joined[] = [];
    const where = this.resolve(q, limits, viewer, undefined, joined);
    const versions = q.versions ?? 'current';
    const now = timestamp(this.now());
    // A backend that can decide the filter exactly counts without reading the records; it can't apply an `accept` that leaves out what the store holds.
    // Nor can it tell who may read records of kinds with readers, or that are unlisted, so it counts only for filters that name kinds, none of them such (08 §12).
    const simple = this.acceptsAll(accept) && this.namesOnlyPublicKinds(where);
    if (q.distinct) return (simple ? this.backend.countAuthors?.({ where, versions, now }) : undefined) ?? new Set(this.readAll(where, versions, viewer, accept).filter(isSigned).map((e) => e.author)).size;
    // What a subquery finds changes, and with it everything that matches, so those counts aren't kept. Nor are those by work, which a record may get more of.
    const keeps = simple && versions === 'current' && joined.length === 0 && !namesWork(where);
    const kept = keeps ? this.counts.get(where, now) : undefined;
    if (kept !== undefined) return kept;
    const counted = simple ? this.backend.count?.({ where, versions, now }) : undefined;
    // An address has one current version, so each is counted once.
    if (!counted) return this.readAll(where, versions, viewer, accept).length;
    if (keeps && counted.count >= this.keepCountsFrom) this.counts.keep(where, counted);
    return counted.count;
  }

  /** Count what a query matches in ranges of time, each with a fingerprint, as its `split` asks (08 §11.1). */
  split(input: unknown, limits: QueryLimits = DEFAULT_LIMITS, viewer?: string): SplitCount {
    const steps = this.splitting(input, limits, viewer);
    for (;;) {
      const { done, value } = steps.next();
      if (done) return value;
    }
  }

  /** As `split`, yielding now and then while it reads much, so that others can be answered, and records stored, in between. */
  *splitting(input: unknown, limits: QueryLimits = DEFAULT_LIMITS, viewer?: string): Generator<void, SplitCount> {
    const q = checkCountQuery(input, limits, this.meta);
    if (q.split === undefined) fail('invalid', 'a count is split only if it says into how many');
    this.checkReaders(q, viewer);
    const joined: Joined[] = [];
    const { where, versions, accept } = this.prepare(q, limits, viewer, undefined, joined);
    // As with counts, what subqueries find changes, and records' work, so it isn't kept.
    if (this.backend.entries && this.acceptsAll(accept) && versions === 'current' && joined.length === 0 && !namesWork(where)) {
      const read = (now: string): ReadEntries => (o) => this.entries(withoutTimes(where).base, versions, accept, { ...o, now });
      const kept = yield* this.splits.split(where, q.split, read, () => timestamp(this.now()), this.keepCountsFrom);
      if (kept) return kept;
    }
    const entries = this.entries(where, versions, accept)?.entries ?? this.readAll(where, versions, viewer, accept).map((e) => ({ id: e.id, updated: timeOf(e) })).sort(compareEntries);
    return splitEntries(entries, q.split);
  }

  /** What the backend can list of a filter's matches without the store reading them, but for what the filter can't find (08 §12); undefined if the store has to look. */
  private entries(where: Filter, versions: 'current' | 'all', accept: Accept, o: { after?: Entry; upto?: Entry; limit?: number; now?: string } = {}): ReturnType<ReadEntries> {
    const found = this.acceptsAll(accept) ? this.backend.entries?.({ now: timestamp(this.now()), ...o, where, versions }) : undefined;
    if (!found) return undefined;
    const more = found.length === o.limit;
    const hidden = new Set([...new Set(found.map((e) => e.kind))].filter((k) => this.hasReaders(k) || this.definition(k)?.unlisted !== undefined));
    // One that the filter names may be found, by some.
    for (const k of hidden) if (namesKind(where, k)) return undefined;
    return { entries: hidden.size === 0 ? found : found.filter((e) => !hidden.has(e.kind)), more };
  }

  /** Does a filter have a top-level condition on `kind` naming only kinds the store knows to have no readers, and not to be unlisted (08 §12)? */
  private namesOnlyPublicKinds(where: Filter): boolean {
    const k = where.kind;
    const named = typeof k === 'string' ? [k] : k !== null && typeof k === 'object' && !Array.isArray(k) ? [...('$eq' in k ? [k.$eq] : []), ...('$in' in k && Array.isArray(k.$in) ? k.$in : [])] : [];
    const conds = k !== null && typeof k === 'object' && !Array.isArray(k) ? Object.keys(k) : [];
    if (named.length === 0 || conds.some((c) => c !== '$eq' && c !== '$in')) return false;
    return named.every((x) => typeof x === 'string' && this.definition(x) !== undefined && !this.hasReaders(x) && this.definition(x)!.unlisted === undefined);
  }

  /** Does an `accept` let through every form the store supports, and so every record it holds (10 §1)? */
  private acceptsAll(accept: Accept): boolean {
    return ACCEPT_MEMBERS.every((m) => this.supports[m].every((v) => accept[m].has(v)));
  }
}

/** What a stream sends of a record (08 §10), or, as `incomplete`, that the one after it has more included than the limits let it send. */
export type Message = { event: 'record' | 'included'; data: Answer } | { event: 'incomplete'; data: { id: string } };

/** A query kept open (08 §10): gives what to send first, and then of records as they arrive. */
export class LiveQuery {
  readonly query: Query;
  readonly viewer: string | undefined;
  private readonly store: Store;
  private readonly limits: QueryLimits;
  private readonly prepare: (joined: Joined[]) => { read: Read; includes: Including[] };
  /** Absent while its subqueries find more than the limits allow. */
  private read?: Read;
  private includes: Including[] = [];
  /** What its subqueries found. */
  private joined: Joined[] = [];
  /** The kinds its filters name. */
  private readonly asked: string[];
  /** The values each include has selected so far, by which it finds records that arrive later. */
  private readonly known: Set<Scalar>[];
  /** The records sent, by id, with `include`: none is sent again as included. */
  private readonly sent = new Set<string>();

  constructor(store: Store, query: Query, viewer: string | undefined, limits: QueryLimits, prepare: (joined: Joined[]) => { read: Read; includes: Including[] }) {
    this.store = store;
    this.query = query;
    this.viewer = viewer;
    this.limits = limits;
    this.prepare = prepare;
    this.asked = kindsAsked(query);
    this.known = (query.include ?? []).map(() => new Set());
  }

  /** Whether its subqueries may find something else now: a record that could change what they found has come or gone, or one they found has expired. */
  get stale(): boolean {
    return this.joined.some((x) => isStale(x, () => timestamp(this.store.now())));
  }

  /** How many values and records it remembers, for its includes. */
  get remembered(): number {
    return this.known.reduce((n, s) => n + s.size, this.sent.size);
  }

  /** Resolve the subqueries again, with what the store holds now (08 §8 rule 5). If that throws, nothing matches until it's done again and doesn't. */
  refresh(): void {
    this.read = undefined;
    this.includes = [];
    this.joined = [];
    ({ read: this.read, includes: this.includes } = this.prepare(this.joined));
  }

  /** Does a record that just arrived match? */
  matches(e: AnkhRecord): boolean {
    return this.read !== undefined && this.store.admitsLive(e, this.read);
  }

  /** Should a record that just arrived be pushed for this query (14 §3.1)? Throws as `arrive` does. */
  pushes(e: AnkhRecord): boolean {
    this.store.checkReaders(this.query, this.viewer, this.asked);
    return this.matches(e) && this.store.isNews(e, this.read!);
  }

  /** What to send of the records stored, up to `limit` of them. */
  stored(limit: number): Message[] {
    return limit === 0 ? [] : this.store.first(this.read!, limit).flatMap((e) => this.record(e));
  }

  /**
   * What to send of a record that just arrived: nothing, unless it matches, or
   * an include finds it by a value selected before. Throws `auth-required`, to
   * close the stream with, if the store has learned that a kind it names has
   * readers, and it isn't authenticated (08 §12).
   */
  arrive(e: AnkhRecord): Message[] {
    this.store.checkReaders(this.query, this.viewer, this.asked);
    if (this.matches(e)) return this.record(e);
    if (this.sent.has(e.id)) return [];
    const i = this.includes.findIndex((x, n) => this.store.includesLive(e, x, this.known[n]!));
    return i < 0 ? [] : [...this.before(e, i + 1), { event: 'included', data: project(e, this.includes[i]!.fields, this.store.metaOf) }];
  }

  private record(e: AnkhRecord): Message[] {
    return [...this.before(e, 0), { event: 'record', data: project(e, this.query.fields, this.read!.meta) }];
  }

  /** What the includes from the `first` on find for a record, and hadn't yet, which goes before it. */
  private before(e: AnkhRecord, first: number): Message[] {
    if (this.includes.length === 0) return [];
    this.sent.add(e.id);
    const unknown = (i: number, found: Scalar[]) => {
      const vs = found.filter((v) => !this.known[i]!.has(v));
      for (const v of vs.slice(0, this.limits.maxQueryValues)) this.known[i]!.add(v);
      return vs;
    };
    const { found, over } = this.store.gather([e], this.includes, this.limits, this.sent, unknown, first);
    const out: Message[] = found.map((f) => ({ event: 'included', data: project(f.record, f.fields, this.store.metaOf) }));
    if (over) out.push({ event: 'incomplete', data: { id: e.id } });
    return out;
  }
}

/** Does a filter ask for records' work, which may grow (02 §7)? */
function namesWork(where: Filter): boolean {
  return JSON.stringify(where).includes('"meta.work.');
}

/** The one kind a filter names at its top level, if it does. */
function kindNamed(where: Filter): string | undefined {
  const k = where.kind as string | { $eq?: string } | undefined;
  return typeof k === 'string' ? k : k?.$eq;
}

/** Whether a role may delete others' records in a space (12 §4). */
function moderates(role: SpaceRole | undefined): boolean {
  return role === 'owner' || role === 'moderator';
}
