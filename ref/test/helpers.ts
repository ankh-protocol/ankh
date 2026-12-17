import { kemKeyPair, SEED_LENGTH, signer, type RootSigner, type Signer } from '../src/algs.ts';
import { concat, H, timestamp, utf8 } from '../src/codec.ts';
import { createDef, createEvent, createKeyEvent, limitedSigner, type Body, type Event, type Revocation } from '../src/event.ts';
import { kindOf, kinds, POST_DEFINITION, PROFILE_DEFINITION, type Definition } from '../src/kinds.ts';
import type { Filter } from '../src/query.ts';
import { Store, type StoreOptions } from '../src/store.ts';

/** Deterministic bytes from a label. */
export function seed(label: string, length: number): Uint8Array {
  const parts: Uint8Array[] = [];
  for (let i = 0; parts.length * 32 < length; i++) parts.push(H(utf8(`${label}:${i}`)));
  return concat(...parts).slice(0, length);
}

const roots = new Map<string, RootSigner>();
const keys = new Map<string, Signer>();

/** A deterministic root key, cached. */
export function root(label: string): RootSigner {
  const k = `slh128s/${label}`;
  if (!roots.has(k)) roots.set(k, signer('slh128s', seed(k, SEED_LENGTH.slh128s), { deterministic: true }));
  return roots.get(k)!;
}

/** A deterministic falcon512 signing key, cached because Falcon key generation is slow. */
export function key(label: string): Signer {
  const k = `falcon512/${label}`;
  if (!keys.has(k)) keys.set(k, signer('falcon512', seed(k, SEED_LENGTH.falcon512), { deterministic: true }));
  return keys.get(k)!;
}

export function kem(label: string) {
  return kemKeyPair(seed(`mlkem768/${label}`, 64));
}

export const T0 = 1_765_065_600_000; // 2025-12-07T00:00:00.000Z, in milliseconds

/** The timestamp `ms` milliseconds after T0. */
export function at(ms = 0): string {
  return timestamp(T0 + ms);
}

// ---------------------------------------------------------------------------
// Kinds the tests use: `post` and `profile` as the spec gives them, and others
// for articles, follows, reactions and so on (04 §9).

export const DEFINITIONS = {
  post: POST_DEFINITION,
  profile: PROFILE_DEFINITION,
  article: {
    name: 'article',
    storage: 'addressable',
    slot: { type: 'string' },
    fields: {
      title: { type: 'string', max: 200, index: ['prefix', 'text'] },
      image: {
        type: 'object',
        fields: {
          url: { type: 'url', index: ['exact'] },
          alt: { type: 'string', max: 2000 },
          width: { type: 'integer', index: ['exact'] },
          height: { type: 'integer' },
        },
        required: ['url'],
      },
      mentions: { type: 'array', of: { type: 'identity' }, max: 256, unique: true, index: ['exact'] },
      topics: { type: 'array', of: { type: 'string', max: 64 }, max: 32, unique: true, index: ['exact'] },
      contentWarning: { type: 'string', max: 200, index: ['exact'] },
      content: { type: 'string', index: ['text'] },
    },
  },
  follow: {
    name: 'follow',
    storage: 'addressable',
    slot: { type: 'identity' },
    fields: { petname: { type: 'string', max: 64 } },
  },
  mute: {
    name: 'mute',
    storage: 'addressable',
    slot: { type: 'identity' },
    fields: {},
  },
  reaction: {
    name: 'reaction',
    storage: 'addressable',
    slot: { type: 'reference' },
    fields: { content: { type: 'string', min: 1, max: 64 } },
  },
  repost: {
    name: 'repost',
    storage: 'addressable',
    slot: { type: 'reference' },
    fields: {},
  },
  typing: {
    name: 'typing',
    storage: 'regular',
    expires: 'required',
    maxLifetime: 60,
    fields: { to: { type: 'identity', index: ['exact'] } },
  },
  'zap-goal': {
    name: 'zap-goal',
    storage: 'regular',
    fields: {
      zap: {
        type: 'array',
        of: { type: 'object', fields: { to: { type: 'identity', index: ['exact'] }, weight: { type: 'integer', index: ['exact'] } }, required: ['to', 'weight'] },
      },
    },
  },
  scores: {
    name: 'scores',
    storage: 'regular',
    fields: { scores: { type: 'array', of: { type: 'integer' }, index: ['exact'] } },
  },
  /** Scores again, unindexed. */
  tally: {
    name: 'tally',
    storage: 'regular',
    fields: { scores: { type: 'array', of: { type: 'integer' } } },
  },
  /** A ticket in a tracker: its slot and fields take patterns (04 §5.3). */
  ticket: {
    name: 'ticket',
    storage: 'addressable',
    slot: { type: 'string', pattern: '[A-Z]{2,5}-[0-9]{1,6}' },
    fields: {
      title: { type: 'string', max: 200, pattern: '.+' },
      commit: { type: 'string', pattern: '[0-9a-f]{40}' },
      labels: { type: 'array', of: { type: 'string', pattern: '\\p{Ll}+(-\\p{Ll}+)*' } },
    },
    required: ['title'],
  },
  /** A post that indexes nothing. */
  note: {
    name: 'note',
    storage: 'regular',
    fields: { content: { type: 'string' }, topics: { type: 'array', of: { type: 'string' } } },
  },
} satisfies Record<string, Definition>;

export type KindName = keyof typeof DEFINITIONS;

/** The id of each test kind, by name. */
export const K = Object.fromEntries(Object.entries(DEFINITIONS).map(([n, d]) => [n, kindOf(d)])) as Record<KindName, string>;

/** A lookup with the core kinds and every test kind. */
export const testKinds = kinds(...Object.values(DEFINITIONS));

// ---------------------------------------------------------------------------
// Identities and events.

const keyEvents = new Map<string, Event>();

/** The versions a test event replaces, as `prev`: one, or several for a merge. */
function prevOf(prev: Event | Event[] | undefined): string[] | undefined {
  if (prev === undefined) return undefined;
  return (Array.isArray(prev) ? prev : [prev]).map((p) => p.id);
}

/** A later version's `published`: the earliest of the versions it replaces. */
function publishedOf(prev: Event | Event[] | undefined): string | undefined {
  if (prev === undefined) return undefined;
  return (Array.isArray(prev) ? prev : [prev]).map((p) => p.published).sort()[0];
}

/**
 * A test identity: a root with label `<name>/root` and signing keys with labels
 * `<name>/key/<n>` (02 §5). Key events are cached, because SLH-DSA signing is slow.
 */
export function makeIdentity(name: string) {
  const r = root(`${name}/root`);
  const signing = (n: number) => key(`${name}/key/${n}`);
  /** The key event issuing signing key n, or a later version of it. `until` is in ms after T0. */
  const issue = (
    n: number,
    o: { at?: number; prev?: Event | Event[]; revoked?: Revocation; endorsed?: Event[]; until?: number; name?: string; allow?: Filter[] } = {},
  ) => {
    const cacheKey = JSON.stringify([name, n, o.at, prevOf(o.prev), o.revoked, o.endorsed?.map((e) => e.id), o.until, o.name, o.allow]);
    if (!keyEvents.has(cacheKey)) {
      keyEvents.set(
        cacheKey,
        createKeyEvent({
          root: r,
          key: signing(n).key,
          published: publishedOf(o.prev),
          updated: at(o.at),
          prev: prevOf(o.prev),
          revoked: o.revoked,
          endorsed: o.endorsed?.map((e) => e.id),
          until: o.until === undefined ? undefined : at(o.until),
          name: o.name,
          allow: o.allow,
        }),
      );
    }
    return keyEvents.get(cacheKey)!;
  };
  /** Signing key n as a key limited by `allow` names itself in events (03 §1.1). */
  const limited = (n: number, allow: Filter[]) => limitedSigner(signing(n), allow);
  return { name, identity: r.identity, root: r, signing, limited, issue };
}

export type TestIdentity = ReturnType<typeof makeIdentity>;

/**
 * An event signed with signing key `n` (default 0). `at` is when it's made, in
 * ms after T0. With a `slot` it is addressable, an `article` unless `kind`
 * says otherwise; without, it is regular, a `post` unless `kind` says
 * otherwise. A later version passes the version it replaces as `prev` (or the
 * versions, for a merge), and keeps their `published`.
 */
export function event(
  who: TestIdentity,
  o: { kind?: string; slot?: string; at?: number; prev?: Event | Event[]; body?: Body; expires?: number; n?: number; signer?: Signer } = {},
): Event {
  const addressable = o.slot !== undefined;
  return createEvent({
    author: who.identity,
    signer: o.signer ?? who.signing(o.n ?? 0),
    kind: o.kind ?? (addressable ? K.article : K.post),
    published: addressable ? publishedOf(o.prev) : at(o.at),
    updated: addressable ? at(o.at) : undefined,
    slot: o.slot,
    prev: prevOf(o.prev),
    expires: o.expires === undefined ? undefined : at(o.expires),
    body: o.body ?? (addressable ? {} : { content: '' }),
  });
}

/** A post's body. */
export function text(content: string, more: Body = {}): Body {
  return { content, ...more };
}

const defEvents = new Map<string, Event>();

/** A `def` event for a definition, signed by an identity's key 0 at T0, cached. */
export function def(who: TestIdentity, definition: Definition, ms = 0): Event {
  const k = JSON.stringify([who.name, kindOf(definition), ms]);
  if (!defEvents.has(k)) {
    defEvents.set(k, createDef({ author: who.identity, signer: who.signing(0), published: at(ms), definition }));
  }
  return defEvents.get(k)!;
}

/**
 * A store at `now` (a time, or a clock) that has the first key event of each identity, and the
 * `def` events of every test kind, published by the first identity.
 */
export function storeWith(now: number | (() => number), people: TestIdentity[], options: StoreOptions = {}): Store {
  const s = new Store(typeof now === 'number' ? () => now : now, options);
  for (const p of people) {
    const r = s.publish(p.issue(0));
    if (!r.ok) throw new Error(`key event refused: ${r.message}`);
  }
  for (const d of Object.values(DEFINITIONS)) {
    const r = s.publish(def(people[0]!, d));
    if (!r.ok) throw new Error(`def event refused: ${r.message}`);
  }
  return s;
}
