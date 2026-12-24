import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { kemKeyPair, keySlot, SEED_LENGTH, signer, type RootSigner, type Signer } from '../src/algs.ts';
import { concat, H, rawCid, timestamp, utf8 } from '../src/codec.ts';
import { createRecord, createKeyRecord, limitedSigner, refOf, uriOf, type Body, type AnkhRecord, type Revocation } from '../src/record.ts';
import { definitionBytes, kindOf, kinds, slotFrom, COMMENT_DEFINITION, FOLLOW_DEFINITION, POST_DEFINITION, PROFILE_DEFINITION, REACTION_DEFINITION, REPOST_DEFINITION, STANDARD_DEFINITIONS, type Definition } from '../src/kinds.ts';
import type { Filter } from '../src/query.ts';
import { Store, type Backend, type DefinitionResult, type StoreOptions } from '../src/store.ts';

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
  return kemKeyPair(seed(`xwing/${label}`, 32));
}

export const T0 = 1_765_065_600_000; // 2025-12-07T00:00:00.000Z, in milliseconds

/** The timestamp `ms` milliseconds after T0. */
export function at(ms = 0): string {
  return timestamp(T0 + ms);
}

// ---------------------------------------------------------------------------
// Kinds the tests use: `post`, `comment`, `reaction`, `repost`, `profile`
// and `follow` as the spec gives them, a regular `statement` with a comment's fields, and
// others for articles, mutes and so on (docs/from-nostr.md).

export const DEFINITIONS = {
  post: POST_DEFINITION,
  comment: COMMENT_DEFINITION,
  reaction: REACTION_DEFINITION,
  repost: REPOST_DEFINITION,
  profile: PROFILE_DEFINITION,
  follow: FOLLOW_DEFINITION,
  /** A regular kind with the spec's comment's fields, only content required: the tests' record without a slot. */
  statement: (({ slot: _, ...comment }) => ({ ...comment, name: 'statement', storage: 'regular', body: { ...comment.body, required: ['content'] } }) as Definition)(COMMENT_DEFINITION),
  /** A regular kind only a space's owner writes (02 §3.10): only the owner removes one. */
  announcement: { name: 'announcement', storage: 'regular', space: 'required', author: 'owner', body: { type: 'object', fields: { content: { type: 'string', max: 1000 } }, required: ['content'] } },
  article: {
    name: 'article',
    storage: 'addressable',
    slot: { type: 'string' },
    body: {
      type: 'object',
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
        labels: { type: 'array', of: { type: 'string', max: 64 }, max: 16, unique: true, index: ['exact'] },
        content: { type: 'string', index: ['text'] },
      },
    },
  },
  /** 02 §5.18's example of an encrypted field. */
  notes: {
    name: 'example-notes',
    storage: 'addressable',
    slot: { type: 'string', max: 0 },
    space: 'forbidden',
    readers: ['author'],
    body: {
      type: 'object',
      fields: {
        key: { type: 'cid' },
        notes: {
          type: 'encrypted',
          key: 'body.key',
          of: { type: 'object', fields: { text: { type: 'string', max: 10000 }, color: { type: 'string' } }, required: ['text'], closed: false },
        },
      },
      required: ['key', 'notes'],
    },
  },
  mute: {
    name: 'mute',
    storage: 'addressable',
    slot: { type: 'identity' },
    body: { type: 'object', fields: {} },
  },
  /** A kind whose slot is an address. */
  bookmark: {
    name: 'bookmark',
    storage: 'addressable',
    slot: { type: 'address' },
    body: { type: 'object', fields: { note: { type: 'string', max: 200 } } },
  },
  typing: {
    name: 'typing',
    storage: 'regular',
    expires: 'required',
    maxLifetime: 60,
    body: { type: 'object', fields: { to: { type: 'identity', index: ['exact'] } } },
  },
  'zap-goal': {
    name: 'zap-goal',
    storage: 'regular',
    body: {
      type: 'object',
      fields: {
        zap: {
          type: 'array',
          of: { type: 'object', fields: { to: { type: 'identity', index: ['exact'] }, weight: { type: 'integer', index: ['exact'] } }, required: ['to', 'weight'] },
        },
      },
    },
  },
  scores: {
    name: 'scores',
    storage: 'regular',
    body: { type: 'object', fields: { scores: { type: 'array', of: { type: 'integer' }, index: ['exact'] } } },
  },
  /** Something for sale, sorted by its price (02 §7). */
  listing: {
    name: 'listing',
    storage: 'addressable',
    slot: { type: 'string' },
    body: {
      type: 'object',
      fields: {
        title: { type: 'string', max: 200 },
        price: { type: 'integer', index: ['exact', 'sort'] },
      },
    },
  },
  /** Scores again, unindexed. */
  tally: {
    name: 'tally',
    storage: 'regular',
    body: { type: 'object', fields: { scores: { type: 'array', of: { type: 'integer' } } } },
  },
  /** A ticket in a tracker: its slot and fields take patterns (02 §5.1). */
  ticket: {
    name: 'ticket',
    storage: 'addressable',
    slot: { type: 'string', pattern: '[A-Z]{2,5}-[0-9]{1,6}' },
    body: {
      type: 'object',
      fields: {
        title: { type: 'string', max: 200, pattern: '.+' },
        commit: { type: 'string', pattern: '[0-9a-f]{40}' },
        labels: { type: 'array', of: { type: 'string', pattern: '\\p{Ll}+(-\\p{Ll}+)*' } },
      },
      required: ['title'],
    },
  },
  /**
   * A card: unions and members the kind doesn't name (02 §5.13). Its body
   * isn't closed, nor is `extra`, nor the union `embed`.
   */
  card: {
    name: 'card',
    storage: 'regular',
    types: {
      link: { type: 'object', fields: { url: { type: 'url', max: 2048 }, title: { type: 'string', max: 200 } }, required: ['url'] },
    },
    body: {
      type: 'object',
      fields: {
        content: { type: 'string', max: 10000, index: ['text'] },
        attachment: {
          type: 'union',
          tag: 'variant',
          index: ['exact'],
          variants: {
            image: { type: 'object', fields: { url: { type: 'url', max: 2048, index: ['exact'] }, alt: { type: 'string', max: 4000 } }, required: ['url'] },
            video: { type: 'object', fields: { url: { type: 'url', max: 2048, index: ['exact'] }, durationMs: { type: 'integer', min: 0 } }, required: ['url'] },
            poll: { type: 'object', fields: { options: { type: 'array', of: { type: 'string', max: 100 }, min: 2, max: 10 } }, required: ['options'] },
            link: { type: 'ref', to: 'link' },
          },
        },
        price: {
          type: 'union',
          index: ['exact'],
          variants: { amount: { type: 'integer', min: 0 }, free: { type: 'string', values: ['free'] } },
        },
        embed: {
          type: 'union',
          tag: 'variant',
          closed: false,
          index: ['exact'],
          variants: { record: { type: 'object', fields: { id: { type: 'id', index: ['exact'] } }, required: ['id'] } },
        },
        // A tagged union as an array's elements, its tag indexed (02 §5.12).
        media: {
          type: 'array',
          max: 4,
          of: {
            type: 'union',
            tag: 'variant',
            index: ['exact'],
            variants: {
              image: { type: 'object', fields: { url: { type: 'url', max: 2048, index: ['exact'] } }, required: ['url'] },
              video: { type: 'object', fields: { url: { type: 'url', max: 2048, index: ['exact'] }, durationMs: { type: 'integer', min: 0 } }, required: ['url'] },
            },
          },
        },
        // An array of an untagged union, indexed in a mode each variant allows (02 §7.5).
        labels: { type: 'array', max: 8, index: ['exact'], of: { type: 'union', variants: { word: { type: 'string', max: 64 }, number: { type: 'integer' } } } },
        extra: { type: 'object', closed: false, fields: { source: { type: 'url', max: 2048 } } },
      },
      closed: false,
    },
  },
  /** A statement that may take the place of an earlier one, which publishing it deletes (02 §6.3, 04 §5). */
  correction: {
    name: 'correction',
    storage: 'regular',
    expires: 'forbidden',
    deleters: [],
    body: {
      type: 'object',
      fields: {
        content: { type: 'string', max: 1000, index: ['text'] },
        replaces: { type: 'id', target: { space: 'same' }, deletes: true },
      },
      required: ['content'],
    },
  },
  /** A moderator's action on others' records, with a reason from a list, which deletes them (02 §6.3, 10 §4). */
  takedown: {
    name: 'takedown',
    storage: 'regular',
    expires: 'forbidden',
    deleters: [],
    space: 'required',
    body: {
      type: 'object',
      fields: {
        records: { type: 'array', of: { type: 'address', target: { space: 'same' }, deletes: true }, min: 1, max: 64, unique: true },
        reason: { type: 'string', values: ['spam', 'abuse', 'off-topic'], index: ['exact'] },
      },
      required: ['records', 'reason'],
    },
  },
  /** A post that indexes nothing. */
  note: {
    name: 'note',
    storage: 'regular',
    body: { type: 'object', fields: { content: { type: 'string' }, topics: { type: 'array', of: { type: 'string' } } } },
  },
} satisfies Record<string, Definition>;

export type KindName = keyof typeof DEFINITIONS;

/** The id of each test kind, by name. */
export const K = Object.fromEntries(Object.entries(DEFINITIONS).map(([n, d]) => [n, kindOf(d)])) as Record<KindName, string>;

/** A lookup with every kind this repository defines and every test kind. */
export const testKinds = kinds(...Object.values(DEFINITIONS));

// ---------------------------------------------------------------------------
// Identities and records.

const keyRecords = new Map<string, AnkhRecord>();

/** The versions a test record replaces, as `prev`: one, or several it takes in. */
function prevOf(prev: AnkhRecord | AnkhRecord[] | undefined): string[] | undefined {
  if (prev === undefined) return undefined;
  return (Array.isArray(prev) ? prev : [prev]).map((p) => p.id);
}

/** A later version's `published`: the earliest of the versions it replaces (04 §2). */
function publishedOf(prev: AnkhRecord | AnkhRecord[] | undefined): string | undefined {
  if (prev === undefined) return undefined;
  return (Array.isArray(prev) ? prev : [prev]).map((p) => p.published).sort()[0];
}

/**
 * A test identity: a root with label `<name>/root` and signing keys with labels
 * `<name>/key/<n>` (03 §10). Key records are cached, because SLH-DSA signing is slow.
 */
export function makeIdentity(name: string) {
  const r = root(`${name}/root`);
  /** A signing key, with what records it signs name in `key` (03 §4). */
  const named = (k: Signer) => ({ ...k, id: keySlot(r.identity, k.key, k.allow) });
  const signing = (n: number) => named(key(`${name}/key/${n}`));
  /** The key record issuing signing key n, or a later version of it. `until` is in ms after T0. */
  const issue = (
    n: number,
    o: { at?: number; prev?: AnkhRecord | AnkhRecord[]; revoked?: Revocation; until?: number; name?: string; allow?: Filter[] } = {},
  ) => {
    const cacheKey = JSON.stringify([name, n, o.at, prevOf(o.prev), o.revoked, o.until, o.name, o.allow]);
    if (!keyRecords.has(cacheKey)) {
      keyRecords.set(
        cacheKey,
        createKeyRecord({
          root: r,
          key: signing(n).key,
          published: publishedOf(o.prev),
          updated: at(o.at),
          prev: prevOf(o.prev),
          revoked: o.revoked,
          until: o.until === undefined ? undefined : at(o.until),
          name: o.name,
          allow: o.allow,
        }),
      );
    }
    return keyRecords.get(cacheKey)!;
  };
  /** Signing key n as a key limited by `allow` names itself in records (03 §4.1). */
  const limited = (n: number, allow: Filter[]) => named(limitedSigner(signing(n), allow));
  return { name, identity: r.identity, root: r, signing, limited, issue };
}

export type TestIdentity = ReturnType<typeof makeIdentity>;

/**
 * A record signed with signing key `n` (default 0). `at` is when it's made, in
 * ms after T0. With a `slot` it is addressable, an `article` unless `kind`
 * says otherwise; without, it is regular, a `statement` unless `kind` says
 * otherwise. A later version passes the version it replaces as `prev` (or the
 * versions it takes in), and keeps their `published`; one that names none
 * gives `published`, in ms after T0, if it isn't `at`. With `space`, it is in
 * that space (10 §2).
 */
export function record(
  who: TestIdentity,
  o: { kind?: string; slot?: string; space?: string; at?: number; published?: number; prev?: AnkhRecord | AnkhRecord[]; body?: Body; expires?: number; n?: number; signer?: Signer; nonce?: number; work?: number } = {},
): AnkhRecord {
  const addressable = o.slot !== undefined;
  return createRecord({
    author: who.identity,
    signer: o.signer ?? who.signing(o.n ?? 0),
    kind: o.kind ?? (addressable ? K.article : K.statement),
    published: addressable ? (o.published === undefined ? publishedOf(o.prev) : at(o.published)) : at(o.at),
    updated: addressable ? at(o.at) : undefined,
    slot: o.slot,
    space: o.space,
    prev: prevOf(o.prev),
    expires: o.expires === undefined ? undefined : at(o.expires),
    nonce: o.nonce,
    work: o.work,
    body: o.body ?? (addressable ? {} : { content: '' }),
  });
}

/** A post's or a statement's body. */
/** A reference to a record (01 §5.2): its author, kind and id, and its slot if it has one. */
export const uri = uriOf;
/** What a record says of one it refers to, in refs (kinds/fields.md#references): its URI, the id seen, and relay hints. */
export const ref = refOf;

/** A comment's body on what `to` is, and the URIs above it: its ancestors, first of the thread first, and it, and its depth (kinds/comment.md). */
export function on(to: AnkhRecord | string, above: (AnkhRecord | string)[] = []): Body {
  const u = (x: AnkhRecord | string) => (typeof x === 'string' ? x : uriOf(x));
  return { parent: u(to), ancestors: [...above.map(u), u(to)], depth: above.length + 1 };
}

/** The slot of a reaction to a subject, or a repost of it: made from its URI (kinds/reaction.md, kinds/repost.md). */
export function subjectSlot(subject: string): string {
  return slotFrom(REACTION_DEFINITION, { author: '', body: { subject } })!;
}

/** A reaction to a subject, by its URI, as `record` takes one. */
export function reacting(subject: string, ...reactions: string[]): { kind: string; slot: string; body: Body } {
  return { kind: K.reaction, slot: subjectSlot(subject), body: { subject, reactions } };
}

/** A custom emoji, as `emojis` holds one (kinds/media.md). */
export function emojiFile(name: string) {
  return { name, url: `https://emoji.example/${name}.webp`, type: 'image/webp', cid: rawCid(utf8(name)), size: 8_412, width: 128, height: 128 };
}

export function text(content: string, more: Body = {}): Body {
  return { content, ...more };
}

/** Give a store a kind's definition, as one fetched from `/kinds/<kind>` (05 §4). */
export function teach(s: Store, definition: Definition): DefinitionResult {
  return s.addDefinition(kindOf(definition), definitionBytes(definition));
}

/**
 * A module that makes backends, named by ANKH_BACKEND, so that the tests can
 * run against another backend than the reference's in memory: its default
 * export makes a new, empty one.
 */
const makeBackend: (() => Backend) | undefined = process.env.ANKH_BACKEND
  ? ((await import(pathToFileURL(resolve(process.env.ANKH_BACKEND)).href)) as { default: () => Backend }).default
  : undefined;

/** A new, empty store at `now`, on ANKH_BACKEND's backend if it names one. */
export function newStore(now: () => number, options: StoreOptions = {}): Store {
  return new Store(now, makeBackend ? { backend: makeBackend(), ...options } : options);
}

/**
 * A store at `now` (a time, or a clock) that has the first key record of each identity, and the
 * definitions of every test kind and standard one.
 */
export function storeWith(now: number | (() => number), people: TestIdentity[], options: StoreOptions = {}): Store {
  const s = newStore(typeof now === 'number' ? () => now : now, options);
  for (const p of people) {
    const r = s.publish(p.issue(0));
    if (!r.ok) throw new Error(`key record refused: ${r.message}`);
  }
  for (const d of [...Object.values(STANDARD_DEFINITIONS), ...Object.values(DEFINITIONS)]) {
    const r = teach(s, d);
    if (!r.ok) throw new Error(`definition refused: ${r.message}`);
  }
  return s;
}
