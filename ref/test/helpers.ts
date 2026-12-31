import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Bits, Proofs } from '../src/work.ts';
import { pathToFileURL } from 'node:url';
import { createSigningKey, kemKeyPair, keySlot, ROOT_SEED_LENGTH, signer, type RootSigner, type Signer } from '../src/algs.ts';
import { b64u, cidBytes, concat, H, hex, rawCid, timestamp, utf8 } from '../src/codec.ts';
import { createRecord, createKeyRecord, limitedSigner, refOf, uriOf, type Body, type AnkhRecord, type Revocation } from '../src/record.ts';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';
import { definitionBytes, kindOf, kinds, slotFrom, COMMENT_DEFINITION, FOLLOW_DEFINITION, MUTE_DEFINITION, POST_DEFINITION, PROFILE_DEFINITION, REACTION_DEFINITION, ROOM_DEFINITION, REPOST_DEFINITION, STANDARD_DEFINITIONS, type Definition } from '../src/kinds.ts';
import type { Filter } from '../src/query.ts';
import { Store, type Backend, type DefinitionResult, type StoreOptions } from '../src/store.ts';

/** Deterministic bytes from a label. */
export function seed(label: string, length: number): Uint8Array {
  const parts: Uint8Array[] = [];
  for (let i = 0; parts.length * 32 < length; i++) parts.push(H(utf8(`${label}:${i}`)));
  return concat(...parts).slice(0, length);
}

/** The folder that `npm test` keeps keys and signatures in from one run to the next, as making them takes longer than all else. */
const KEPT = process.env.ANKH_KEPT;
/** What makes them: whatever is changed here, they're made again. */
const MAKERS = KEPT ? ['../src/algs.ts', '../src/codec.ts', '../package-lock.json'].map((f) => H(readFileSync(new URL(f, import.meta.url)))) : [];

/** A key that `make` gives, or gave before for the same name, to any test. */
function keptKey(name: string, make: () => string): string {
  if (!KEPT) return make();
  const path = join(KEPT, hex(H(concat(...MAKERS, utf8(name)))));
  if (existsSync(path)) return readFileSync(path, 'utf8');
  const made = make();
  // Whole at once, as other tests may be reading it.
  writeFileSync(`${path}.${process.pid}`, made);
  renameSync(`${path}.${process.pid}`, path);
  return made;
}

/** The file of all the signatures that this test asked for when it last ran. */
const signatures = KEPT ? join(KEPT, `${(process.argv[1] ?? '').split('/').slice(-3).join('-')}-${hex(H(concat(...MAKERS))).slice(0, 16)}.json`) : '';
const signed: Record<string, string> = signatures && existsSync(signatures) ? JSON.parse(readFileSync(signatures, 'utf8')) : {};
/** Those that it asked for in this run, which are kept for the next if any is new. */
const asked: Record<string, string> = {};
let anyNew = false;
if (signatures) {
  process.on('exit', () => {
    if (!anyNew) return;
    writeFileSync(`${signatures}.${process.pid}`, JSON.stringify(asked));
    renameSync(`${signatures}.${process.pid}`, signatures);
  });
}

function keptSignature(name: string, sign: () => string): string {
  if (!KEPT) return sign();
  return (asked[name] ??= signed[name] ?? ((anyNew = true), sign()));
}

const roots = new Map<string, RootSigner>();
const keys = new Map<string, Signer>();

// Vectors have the same signatures each time they're made. Other tests don't need
// that of a root's, which are much faster to make without it.
const deterministic = !/(?<!vectors)\.test\.ts$/.test(process.argv[1] ?? '');

/**
 * The deterministic signature of a root, by OpenSSL from 3.5, which takes a fifth of the time that JavaScript does.
 * Undefined where there's none. They're the same bytes: the vectors have one that `signer` made.
 */
function signFast(secretKey: Uint8Array, cid: string, context: string): string | undefined {
  const dir = mkdtempSync(join(tmpdir(), 'ankh-sign-'));
  const [key, message] = [join(dir, 'key'), join(dir, 'message')];
  try {
    // The private key in PKCS #8.
    writeFileSync(key, concat(Uint8Array.of(0x30, 0x52, 2, 1, 0, 0x30, 0x0b, 6, 9, 0x60, 0x86, 0x48, 1, 0x65, 3, 4, 3, 0x14, 4, 0x40), secretKey));
    writeFileSync(message, cidBytes(cid));
    return b64u.encode(execFileSync('openssl', ['pkeyutl', '-sign', '-rawin', '-inkey', key, '-keyform', 'DER', '-in', message, '-pkeyopt', `context-string:${context}`, '-pkeyopt', 'deterministic:1'], { stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    return undefined;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A root key made from its label, cached. */
export function root(label: string): RootSigner {
  const k = `slh128s/${label}`;
  if (!roots.has(k)) {
    let made: RootSigner | undefined;
    let secret: Uint8Array | undefined;
    const real = () => (made ??= signer('slh128s', seed(k, ROOT_SEED_LENGTH), { deterministic }));
    const secretKey = () => (secret ??= slh_dsa_sha2_128s.keygen(seed(k, ROOT_SEED_LENGTH)).secretKey);
    const identity = keptKey(k, () => real().identity);
    roots.set(k, {
      identity,
      key: identity.slice('did:key:'.length),
      sign: (cid, context) => keptSignature(`${k} ${deterministic} ${context} ${cid}`, () => (deterministic ? signFast(secretKey(), cid, context) : undefined) ?? real().sign(cid, context)),
    });
  }
  return roots.get(k)!;
}

/** A deterministic falcon512 signing key, cached because Falcon key generation is slow. */
export function key(label: string): Signer {
  const k = `falcon512/${label}`;
  if (!keys.has(k)) {
    const real = signer('falcon512', signingSecret(label), { deterministic: true });
    keys.set(k, { key: real.key, sign: (cid, context) => keptSignature(`${k} ${context} ${cid}`, () => real.sign(cid, context)) });
  }
  return keys.get(k)!;
}

/** The private key of `key(label)`. */
export const signingSecret = (label: string): Uint8Array => b64u.decode(keptKey(`falcon512/${label}`, () => b64u.encode(createSigningKey(seed(`falcon512/${label}`, 48)))));

export function kem(label: string) {
  return kemKeyPair(seed(`mlkem1024/${label}`, 64));
}

export const T0 = 1_765_065_600_000; // 2025-12-07T00:00:00.000Z, in milliseconds

/** The timestamp `ms` milliseconds after T0. */
export function at(ms = 0): string {
  return timestamp(T0 + ms);
}

// ---------------------------------------------------------------------------
// Kinds the tests use: `post`, `comment`, `reaction`, `repost`, `profile`,
// `follow` and `mute` as the spec gives them, a regular `statement` with a comment's fields, and
// others for essays, bookmarks and so on (docs/from-nostr.md).

export const DEFINITIONS = {
  post: POST_DEFINITION,
  comment: COMMENT_DEFINITION,
  reaction: REACTION_DEFINITION,
  repost: REPOST_DEFINITION,
  profile: PROFILE_DEFINITION,
  follow: FOLLOW_DEFINITION,
  mute: MUTE_DEFINITION,
  /** A regular kind with the spec's comment's fields, only content required: the tests' record without a slot. */
  statement: (({ slot: _, ...comment }) => ({ ...comment, name: 'statement', body: { ...comment.body, required: ['content'] } }) as Definition)(COMMENT_DEFINITION),
  essay: {
    name: 'essay',
    slot: { type: 'string' },
    body: {
      type: 'object',
      fields: {
        title: { type: 'string', max: 200, index: ['autocomplete', 'text'] },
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
  /** 03 §5.19's example of an encrypted field. */
  notes: {
    name: 'example-notes',
    slot: { type: 'string', max: 0 },
    readers: ['author'],
    body: {
      type: 'object',
      fields: {
        key: { type: 'cid' },
        notes: {
          type: 'encrypted',
          key: 'body.key',
          of: { type: 'object', fields: { text: { type: 'string', max: 10000 }, color: { type: 'string' } }, required: ['text'] },
        },
      },
      required: ['key', 'notes'],
    },
  },
  /** A kind whose slot is an identity: what its author calls someone. */
  nickname: {
    name: 'nickname',
    slot: { type: 'identity' },
    body: { type: 'object', fields: { name: { type: 'string', max: 64 } } },
  },
  /** A kind whose slot is made from two fields: one of each subject in each place (03 §3.2). */
  role: {
    name: 'role',
    slot: { type: 'cid', from: ['body.place', 'body.subject'] },
    body: {
      type: 'object',
      fields: {
        place: { type: 'url', max: 2048, index: ['exact'] },
        subject: { type: 'url', max: 2048, index: ['exact'] },
        role: { type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*', index: ['exact'] },
      },
      required: ['place', 'subject', 'role'],
    },
  },
  /** A version of a program: objects in an array, whose fields are found together, and a field that never goes back (03 §6.1, 08 §2.2). */
  build: {
    name: 'build',
    slot: { type: 'cid', from: ['body.app', 'body.version'] },
    body: {
      type: 'object',
      fields: {
        app: { type: 'address', index: ['exact'] },
        version: { type: 'string', max: 64, index: ['exact'] },
        state: { type: 'string', values: ['withdrawn'], ratchet: true, index: ['exact'] },
        files: {
          type: 'array',
          of: {
            type: 'object',
            fields: {
              type: { type: 'string', max: 255, index: ['exact'] },
              os: { type: 'string', max: 32, index: ['exact'] },
              arches: { type: 'array', of: { type: 'string', max: 32 }, min: 1, max: 8, unique: true, index: ['exact'] },
            },
            required: ['type'],
          },
          min: 1,
          max: 64,
          unique: true,
        },
      },
      required: ['app', 'version', 'files'],
    },
  },
  /** Whom someone follows, known to them and their relays alone: a random slot, and one reader (kinds/design.md#private-data). */
  watch: {
    name: 'watch',
    slot: { type: 'string', min: 1, max: 128 },
    readers: ['author'],
    body: { type: 'object', fields: { subject: { type: 'url', max: 2048, index: ['exact'] } }, required: ['subject'] },
  },
  /** That its author gave someone something of value: an object whose fields are sorted by and asked for. */
  gift: {
    name: 'gift',
    body: {
      type: 'object',
      fields: {
        recipient: { type: 'url', max: 2048, index: ['exact'] },
        worth: {
          type: 'object',
          fields: { amount: { type: 'integer', min: 1, index: ['exact', 'sort'] }, currency: { type: 'string', min: 1, max: 256, index: ['exact'] } },
          required: ['amount', 'currency'],
        },
        receipt: { type: 'string', max: 512, index: ['exact'] },
      },
      required: ['recipient', 'worth'],
    },
  },
  /** A kind made for rooms: what someone thinks of a message (kinds/room.md#kinds-for-rooms). */
  'room-reaction': {
    name: 'room-reaction',
    slot: { type: 'cid', from: ['body.subject'] },
    publish: 'refuse',
    body: {
      type: 'object',
      fields: {
        locator: { type: 'string', pattern: '[A-Za-z0-9_\\-]{43}' },
        subject: { type: 'url', max: 2048 },
        reactions: { type: 'array', of: { type: 'string', min: 1, max: 128 }, max: 16, unique: true },
      },
      required: ['locator', 'subject', 'reactions'],
    },
  },
  /** A kind whose slot is an address. */
  bookmark: {
    name: 'bookmark',
    slot: { type: 'address' },
    body: { type: 'object', fields: { note: { type: 'string', max: 200 } } },
  },
  typing: {
    name: 'typing',
    expires: 'required',
    maxLifetime: 60,
    body: { type: 'object', fields: { to: { type: 'identity', index: ['exact'] } } },
  },
  'split-goal': {
    name: 'split-goal',
    body: {
      type: 'object',
      fields: {
        shares: {
          type: 'array',
          of: { type: 'object', fields: { to: { type: 'identity', index: ['exact'] }, weight: { type: 'integer', index: ['exact'] } }, required: ['to', 'weight'] },
        },
      },
    },
  },
  scores: {
    name: 'scores',
    body: { type: 'object', fields: { scores: { type: 'array', of: { type: 'integer' }, index: ['exact'] } } },
  },
  /** Something for sale, sorted by its price (03 §7). */
  offer: {
    name: 'offer',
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
    body: { type: 'object', fields: { scores: { type: 'array', of: { type: 'integer' } } } },
  },
  /** A ticket in a tracker: its slot and fields take patterns (03 §5.1). */
  ticket: {
    name: 'ticket',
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
   * A card: unions, alone and in an array, and an object (03 §5.13, §5.16).
   */
  card: {
    name: 'card',
    types: {
      link: { type: 'object', fields: { url: { type: 'url', max: 2048 }, title: { type: 'string', max: 200 } }, required: ['url'] },
    },
    body: {
      type: 'object',
      fields: {
        content: { type: 'string', max: 10000, index: ['text'] },
        attachment: {
          type: 'union',
          index: ['exact'],
          variants: {
            image: { type: 'object', fields: { url: { type: 'url', max: 2048, index: ['exact'] }, alt: { type: 'string', max: 4000 } }, required: ['url'] },
            video: { type: 'object', fields: { url: { type: 'url', max: 2048, index: ['exact'] }, durationMs: { type: 'integer' } }, required: ['url'] },
            poll: { type: 'object', fields: { options: { type: 'array', of: { type: 'string', max: 100 }, min: 2, max: 10 } }, required: ['options'] },
            link: { type: 'ref', to: 'link' },
          },
        },
        embed: {
          type: 'union',
          index: ['exact'],
          variants: { record: { type: 'object', fields: { id: { type: 'id', index: ['exact'] } }, required: ['id'] } },
        },
        // A union as an array's elements, its `variant` indexed (03 §5.12).
        media: {
          type: 'array',
          max: 4,
          of: {
            type: 'union',
            index: ['exact'],
            variants: {
              image: { type: 'object', fields: { url: { type: 'url', max: 2048, index: ['exact'] } }, required: ['url'] },
              video: { type: 'object', fields: { url: { type: 'url', max: 2048, index: ['exact'] }, durationMs: { type: 'integer' } }, required: ['url'] },
            },
          },
        },
        extra: { type: 'object', fields: { source: { type: 'url', max: 2048 } } },
      },
    },
  },
  /** A statement that may take the place of an earlier one, which publishing it deletes (03 §6.2, 04 §5). */
  correction: {
    name: 'correction',
    expires: 'forbidden',
    deleters: [],
    body: {
      type: 'object',
      fields: {
        content: { type: 'string', max: 1000, index: ['text'] },
        replaces: { type: 'id', deletes: true },
      },
      required: ['content'],
    },
  },
  /** Takes back one's own records, with a reason from a list, which deletes them (03 §6.2). */
  takedown: {
    name: 'takedown',
    expires: 'forbidden',
    deleters: [],
    body: {
      type: 'object',
      fields: {
        records: { type: 'array', of: { type: 'address', deletes: true }, min: 1, max: 64, unique: true },
        reason: { type: 'string', values: ['spam', 'abuse', 'off-topic'], index: ['exact'] },
      },
      required: ['records', 'reason'],
    },
  },
  /** A post that indexes nothing. */
  note: {
    name: 'note',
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

/**
 * A test identity: a root with label `<name>/root` and signing keys with labels
 * `<name>/key/<n>` (01 §10). Key records are cached, because SLH-DSA signing is slow.
 */
export function makeIdentity(name: string) {
  const r = root(`${name}/root`);
  /** A signing key, with what records it signs name in `key` (01 §4). */
  const named = (k: Signer) => ({ ...k, id: keySlot(r.identity, k.key, k.allow) });
  const signing = (n: number) => named(key(`${name}/key/${n}`));
  /** The key record issuing signing key n, or a later version of it. `until` is in ms after T0. */
  const issue = (
    n: number,
    o: { at?: number; edits?: AnkhRecord; revoked?: Revocation; since?: number; until?: number; allow?: Filter[] } = {},
  ) => {
    const cacheKey = JSON.stringify([name, n, o.at, o.edits?.id, o.revoked, o.until, o.allow, o.since]);
    if (!keyRecords.has(cacheKey)) {
      keyRecords.set(
        cacheKey,
        createKeyRecord({
          root: r,
          key: signing(n).key,
          published: o.edits?.published,
          updated: at(o.at),
          revoked: o.revoked,
          since: o.since === undefined ? undefined : at(o.since),
          until: o.until === undefined ? undefined : at(o.until),
          allow: o.allow,
        }),
      );
    }
    return keyRecords.get(cacheKey)!;
  };
  /** Signing key n as a key limited by `allow` names itself in records (01 §4.1). */
  const limited = (n: number, allow: Filter[]) => named(limitedSigner(signing(n), allow));
  return { name, identity: r.identity, root: r, signing, limited, issue };
}

export type TestIdentity = ReturnType<typeof makeIdentity>;

/**
 * A record signed with signing key `n` (default 0). `at` is when it's made, in
 * ms after T0. With a `slot` it is addressable, an `essay` unless `kind`
 * says otherwise; without, it is regular, a `statement` unless `kind` says
 * otherwise. A later version passes the version it `edits`, and keeps its
 * `published`; or it gives `published`, in ms after T0, if it isn't `at`.
 */
export function record(
  who: TestIdentity,
  o: { kind?: string; slot?: string; at?: number; published?: number; edits?: AnkhRecord; body?: Body; expires?: number; client?: string; source?: string; n?: number; signer?: Signer; work?: Proofs; bits?: Bits } = {},
): AnkhRecord {
  const addressable = o.slot !== undefined;
  return createRecord({
    author: who.identity,
    signer: o.signer ?? who.signing(o.n ?? 0),
    kind: o.kind ?? (addressable ? K.essay : K.statement),
    published: addressable ? (o.published === undefined ? o.edits?.published : at(o.published)) : at(o.at),
    updated: addressable ? at(o.at) : undefined,
    slot: o.slot,
    expires: o.expires === undefined ? undefined : at(o.expires),
    client: o.client,
    source: o.source,
    work: o.work,
    bits: o.bits,
    body: o.body ?? (addressable ? {} : { content: '' }),
  });
}

/** A post's or a statement's body. */
/** A reference to a record (02 §5.2): its author, kind and id, and its slot if it has one. */
export const uri = uriOf;
/** What a record says of one it refers to, in refs (kinds/fields.md#references): its URI, the id seen, and relay hints. */
export const ref = refOf;

/** A comment's body on what `to` is, and the URIs above it: its ancestors, first of the thread first, and it, and its depth (kinds/comment.md). */
export function on(to: AnkhRecord | string, above: (AnkhRecord | string)[] = []): Body {
  const u = (x: AnkhRecord | string) => (typeof x === 'string' ? x : uriOf(x));
  return { parent: u(to), ancestors: [...above.map(u), u(to)], depth: above.length + 1 };
}

/** kinds/room.md: the slot of a room with these members. */
export const membersSlot = (members: string[]) => slotFrom(ROOM_DEFINITION, { author: '', body: { members } })!;
/** The slot of a reaction to a subject, a repost or a follow of it: made from its URI (kinds/reaction.md, kinds/repost.md, kinds/follow.md). */
export function subjectSlot(subject: string): string {
  return slotFrom(REACTION_DEFINITION, { author: '', body: { subject } })!;
}

/** A reaction to a subject, by its URI, as `record` takes one. */
export function reacting(subject: string, ...reactions: string[]): { kind: string; slot: string; body: Body } {
  return { kind: K.reaction, slot: subjectSlot(subject), body: { subject, reactions } };
}

/** A follow of a subject, by its URI, as `record` takes one. */
/** A follow of something, with what else it says of it in `refs` (kinds/follow.md). */
export function following(subject: string, ref?: Body): { kind: string; slot: string; body: Body } {
  return { kind: K.follow, slot: subjectSlot(subject), body: { subject, ...(ref ? { refs: [{ uri: subject, ...ref }] } : {}) } };
}

/** A custom emoji, as `emojis` holds one (kinds/media.md). */
export function emojiFile(name: string) {
  return { name, url: `https://emoji.example/${name}.webp`, type: 'image/webp', cid: rawCid(utf8(name)), size: 8_412, width: 128, height: 128 };
}

export function text(content: string, more: Body = {}): Body {
  return { content, ...more };
}

/** Give a store a kind's definition, as one fetched from `/files/<kind>` (07 §4.1). */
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
