// 04 §5: kinds. A kind is the digest of its definition, a schema in the
// language of 04 §5.2–5.4 that says what a record's body holds, how relays
// index it, and whether its records are regular or addressable.

import { isAddress } from './address.ts';
import { isIdentity, parseKey } from './algs.ts';
import { AnkhError, b64u, canonical, digestFromHash, digestOf, fail, H, isDigest, isObject, isObjectDigest, isTimestamp, utf8 } from './codec.ts';
import { compilePattern } from './iregexp.ts';
import { checkRecordFilter } from './query.ts';

export const TYPE_NAMES = [
  'string',
  'integer',
  'boolean',
  'timestamp',
  'ulid',
  'identity',
  'id',
  'address',
  'digest',
  'key',
  'url',
  'base64url',
  'array',
  'object',
  'map',
  'ref',
  'filter',
] as const;
export type TypeName = (typeof TYPE_NAMES)[number];

/** A type (04 §5.3). */
export interface Type {
  type: TypeName;
  min?: number;
  max?: number;
  values?: string[];
  of?: Type;
  fields?: Record<string, Type>;
  required?: string[];
  unique?: boolean;
  to?: string;
  /** An I-Regexp the whole string matches (04 §5.3). */
  pattern?: string;
  index?: string[];
}

/** A definition (04 §5.2). */
export interface Definition {
  name: string;
  storage: 'regular' | 'addressable';
  slot?: Type;
  fields: Record<string, Type>;
  required?: string[];
  types?: Record<string, Type>;
  expires?: 'forbidden' | 'optional' | 'required';
  maxLifetime?: number;
  /** `false` if an addressable kind's records never replace one another: they have no `prev`. */
  editable?: boolean;
  /** `false` if deletions can't remove records of the kind (04 §8). */
  deletable?: boolean;
  /** `false` if relays only pass records of the kind to live subscribers, and never store them (04 §7). */
  store?: boolean;
  scope?: string[];
}

/** The modes 04 §5.4 defines. Definitions may name others, which stores leave out (05 §2.4). */
export const INDEX_MODES = ['exact', 'text', 'prefix', 'sort'] as const;
export type IndexMode = (typeof INDEX_MODES)[number];
/** 04 §5.4: the most paths a definition indexes. */
export const MAX_INDEX_PATHS = 32;
/** 04 §5.4: the most values a record indexes `exact` or `prefix`. */
export const MAX_INDEXED_VALUES = 256;
/** 04 §1.1: member names in a body. */
export const FIELD_NAME = /^[a-z][a-zA-Z0-9]{0,63}$/;

// ---------------------------------------------------------------------------
// The definitions this specification gives, exactly as it writes them.

/**
 * The schema of definitions (04 §5.5): what every definition holds, in the
 * language definitions describe records in, so that a definition is checked
 * the way a body is.
 */
export const DEFINITION_SCHEMA: { types: Record<string, Type>; fields: Record<string, Type>; required: string[] } = {
  types: {
    type: {
      type: 'object',
      fields: {
        type: {
          type: 'string',
          values: ['string', 'integer', 'boolean', 'timestamp', 'ulid', 'identity', 'id', 'address', 'digest', 'key', 'url', 'base64url', 'array', 'object', 'map', 'ref', 'filter'],
        },
        min: { type: 'integer' },
        max: { type: 'integer' },
        values: { type: 'array', of: { type: 'string', max: 256 }, min: 1, max: 64, unique: true },
        of: { type: 'ref', to: 'type' },
        fields: { type: 'map', of: { type: 'ref', to: 'type' }, max: 64 },
        required: { type: 'array', of: { type: 'string', max: 64 }, max: 64, unique: true },
        unique: { type: 'boolean' },
        to: { type: 'string', max: 64 },
        pattern: { type: 'string', min: 1, max: 256 },
        index: { type: 'array', of: { type: 'string', min: 1, max: 32 }, min: 1, unique: true },
      },
      required: ['type'],
    },
  },
  fields: {
    name: { type: 'string', min: 1, max: 64 },
    storage: { type: 'string', values: ['regular', 'addressable'] },
    slot: { type: 'ref', to: 'type' },
    expires: { type: 'string', values: ['forbidden', 'optional', 'required'] },
    maxLifetime: { type: 'integer', min: 1 },
    editable: { type: 'boolean' },
    deletable: { type: 'boolean' },
    store: { type: 'boolean' },
    types: { type: 'map', of: { type: 'ref', to: 'type' }, max: 64 },
    fields: { type: 'map', of: { type: 'ref', to: 'type' }, max: 64 },
    required: { type: 'array', of: { type: 'string', max: 64 }, max: 64, unique: true },
    scope: { type: 'array', of: { type: 'string', max: 64 }, max: 8, unique: true },
  },
  required: ['name', 'storage', 'fields'],
};

/** 03 §1: key records. */
export const KEY_DEFINITION: Definition = {
  name: 'key',
  storage: 'addressable',
  slot: { type: 'digest' },
  expires: 'forbidden',
  deletable: false,
  fields: {
    key: { type: 'key' },
    allow: { type: 'array', of: { type: 'filter', max: 1024 }, min: 1, max: 8 },
    name: { type: 'string' },
    until: { type: 'timestamp' },
    revoked: { type: 'string', values: ['retired', 'compromised'] },
    endorsed: { type: 'array', of: { type: 'id' }, min: 1, unique: true },
    content: { type: 'string' },
  },
  required: ['key'],
};

/** 04 §8: deletions. */
export const DELETION_DEFINITION: Definition = {
  name: 'deletion',
  storage: 'regular',
  deletable: false,
  fields: {
    ids: { type: 'array', of: { type: 'id' }, min: 1, max: 256, unique: true, index: ['exact'] },
    addresses: { type: 'array', of: { type: 'address' }, min: 1, max: 256, unique: true, index: ['exact'] },
    content: { type: 'string' },
  },
};

/** 05 §4: authentication. */
export const AUTH_DEFINITION: Definition = {
  name: 'auth',
  storage: 'regular',
  expires: 'required',
  maxLifetime: 600,
  fields: {
    relay: { type: 'url' },
  },
  required: ['relay'],
  scope: ['relay'],
};

/** 11 §1: spaces, each defined by its owner's space record. */
export const SPACE_DEFINITION: Definition = {
  name: 'space',
  storage: 'addressable',
  slot: { type: 'string', min: 1, max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*' },
  fields: {
    name: { type: 'string', max: 256, index: ['prefix', 'text'] },
    type: { type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*', index: ['exact'] },
    relays: { type: 'array', of: { type: 'url', max: 2048 }, min: 1, max: 16, unique: true },
    read: { type: 'string', values: ['members', 'anyone'] },
    discoverable: { type: 'boolean' },
    content: { type: 'string', max: 10000, index: ['text'] },
  },
  required: ['relays'],
};

/** 11 §3: a space's members, one record each, by its owner. */
export const MEMBER_DEFINITION: Definition = {
  name: 'member',
  storage: 'addressable',
  slot: { type: 'identity' },
  fields: {
    role: { type: 'string', values: ['reader', 'writer', 'moderator'], index: ['exact'] },
  },
  required: ['role'],
};

/** 11 §4: removals, by which moderators take records out of a space. */
export const REMOVAL_DEFINITION: Definition = {
  name: 'removal',
  storage: 'regular',
  deletable: false,
  fields: {
    ids: { type: 'array', of: { type: 'id' }, min: 1, max: 256, unique: true, index: ['exact'] },
    addresses: { type: 'array', of: { type: 'address' }, min: 1, max: 256, unique: true, index: ['exact'] },
    content: { type: 'string' },
  },
};

/** 04 §10.1: profiles. */
export const PROFILE_DEFINITION: Definition = {
  name: 'profile',
  storage: 'addressable',
  slot: { type: 'string', max: 0 },
  types: {
    media: {
      type: 'object',
      fields: {
        url: { type: 'url', max: 2048 },
        type: { type: 'string', max: 128, pattern: '[a-z]+/[a-zA-Z0-9.+\\-]+' },
        hash: { type: 'digest' },
        size: { type: 'integer' },
        width: { type: 'integer' },
        height: { type: 'integer' },
        durationMs: { type: 'integer' },
        alt: { type: 'string', max: 4000 },
        placeholder: { type: 'string', max: 128 },
      },
      required: ['url'],
    },
  },
  fields: {
    name: { type: 'string', max: 256, index: ['prefix', 'text'] },
    avatar: { type: 'ref', to: 'media' },
    banner: { type: 'ref', to: 'media' },
    links: { type: 'array', of: { type: 'url', max: 2048 }, max: 16 },
    nameAddress: { type: 'string', max: 256, index: ['prefix'] },
    lightning: { type: 'string', max: 256, pattern: '[a-z0-9._+\\-]+@[a-z0-9\\-]+(\\.[a-z0-9\\-]+)+' },
    bot: { type: 'boolean' },
    content: { type: 'string', max: 10000, index: ['text'] },
  },
};

/** 04 §10.2: what people need to know about a kind. */
export const KIND_INFO_DEFINITION: Definition = {
  name: 'kind-info',
  storage: 'addressable',
  slot: { type: 'digest' },
  types: {
    media: {
      type: 'object',
      fields: {
        url: { type: 'url', max: 2048 },
        type: { type: 'string', max: 128, pattern: '[a-z]+/[a-zA-Z0-9.+\\-]+' },
        hash: { type: 'digest' },
        size: { type: 'integer' },
        width: { type: 'integer' },
        height: { type: 'integer' },
        durationMs: { type: 'integer' },
        alt: { type: 'string', max: 4000 },
        placeholder: { type: 'string', max: 128 },
      },
      required: ['url'],
    },
  },
  fields: {
    title: { type: 'string', max: 128, index: ['prefix', 'text'] },
    summary: { type: 'string', max: 1000, index: ['text'] },
    content: { type: 'string', index: ['text'] },
    fields: { type: 'map', of: { type: 'string' } },
    status: { type: 'string', values: ['active', 'deprecated'], index: ['exact'] },
    replaces: { type: 'array', of: { type: 'digest' }, unique: true, index: ['exact'] },
    replacedBy: { type: 'array', of: { type: 'digest' }, unique: true, index: ['exact'] },
    fallback: { type: 'string', max: 64 },
    icon: { type: 'ref', to: 'media' },
    links: { type: 'array', of: { type: 'url', max: 2048 }, max: 16 },
  },
};

/** 06 §2: encryption keys. */
export const ENCRYPTION_KEY_DEFINITION: Definition = {
  name: 'encryption-key',
  storage: 'addressable',
  slot: { type: 'string', max: 0 },
  fields: {
    kem: { type: 'key' },
  },
  required: ['kem'],
};

/** 10 §2: a channel's messages, such as those between a client and a remote signer. */
export const CHANNEL_MESSAGE_DEFINITION: Definition = {
  name: 'channel-message',
  storage: 'regular',
  expires: 'required',
  maxLifetime: 86400,
  fields: {
    to: { type: 'identity', index: ['exact'] },
    ciphertext: { type: 'base64url' },
  },
  required: ['to', 'ciphertext'],
};

/**
 * 04 §6.3, 09 §4: a reference to a record: its author, kind and the id of the
 * version seen, the slot when it's to an address, its space when it's in
 * one, and relays as hints.
 * Written out where it's used, since a path doesn't go through a `ref`
 * (04 §5.4).
 */
const REFERENCE: Type = {
  type: 'object',
  fields: {
    author: { type: 'identity', index: ['exact'] },
    kind: { type: 'digest', index: ['exact'] },
    slot: { type: 'string', max: 512, index: ['exact'] },
    space: { type: 'address', index: ['exact'] },
    id: { type: 'id', index: ['exact'] },
    relays: { type: 'array', of: { type: 'url', max: 2048 }, min: 1, max: 4, unique: true },
  },
  required: ['author', 'kind', 'id'],
};

/** 04 §5.2: the example definition of a short post, which the tests and vectors use as `post`. */
export const POST_DEFINITION: Definition = {
  name: 'post',
  storage: 'addressable',
  slot: { type: 'ulid' },
  types: {
    media: {
      type: 'object',
      fields: {
        url: { type: 'url', max: 2048 },
        type: { type: 'string', max: 128, pattern: '[a-z]+/[a-zA-Z0-9.+\\-]+' },
        hash: { type: 'digest' },
        size: { type: 'integer' },
        width: { type: 'integer' },
        height: { type: 'integer' },
        durationMs: { type: 'integer' },
        alt: { type: 'string', max: 4000 },
        placeholder: { type: 'string', max: 128 },
      },
      required: ['url'],
    },
  },
  fields: {
    content: { type: 'string', max: 100000, index: ['text'] },
    mentions: { type: 'array', of: { type: 'identity' }, max: 256, unique: true, index: ['exact'] },
    topics: { type: 'array', of: { type: 'string', max: 64 }, max: 32, unique: true, index: ['exact'] },
    reply: REFERENCE,
    root: REFERENCE,
    quote: REFERENCE,
    language: { type: 'string', max: 35, pattern: '[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*', index: ['exact'] },
    contentWarning: { type: 'string', max: 1000 },
    media: { type: 'array', of: { type: 'ref', to: 'media' }, max: 20 },
  },
  required: ['content'],
};

/** 04 §5.1: a kind's id, the digest of its definition. */
export function kindOf(definition: Definition): string {
  return digestOf(definition as unknown as Record<string, unknown>);
}

/** The core kinds (04 §5.7), which relays and clients have built in. */
export const KEY_KIND = kindOf(KEY_DEFINITION);
export const DELETION_KIND = kindOf(DELETION_DEFINITION);
export const AUTH_KIND = kindOf(AUTH_DEFINITION);
export const SPACE_KIND = kindOf(SPACE_DEFINITION);
export const MEMBER_KIND = kindOf(MEMBER_DEFINITION);
export const REMOVAL_KIND = kindOf(REMOVAL_DEFINITION);

/** The other kinds this specification defines (04 §10). */
export const PROFILE_KIND = kindOf(PROFILE_DEFINITION);
export const KIND_INFO_KIND = kindOf(KIND_INFO_DEFINITION);
export const ENCRYPTION_KEY_KIND = kindOf(ENCRYPTION_KEY_DEFINITION);
export const CHANNEL_MESSAGE_KIND = kindOf(CHANNEL_MESSAGE_DEFINITION);
export const POST_KIND = kindOf(POST_DEFINITION);

export const CORE_DEFINITIONS: readonly Definition[] = [
  KEY_DEFINITION,
  DELETION_DEFINITION,
  AUTH_DEFINITION,
  SPACE_DEFINITION,
  MEMBER_DEFINITION,
  REMOVAL_DEFINITION,
];
/** The kinds 04 §10 lists, core and not, by name. */
export const STANDARD_DEFINITIONS: Readonly<Record<string, Definition>> = {
  key: KEY_DEFINITION,
  deletion: DELETION_DEFINITION,
  auth: AUTH_DEFINITION,
  space: SPACE_DEFINITION,
  member: MEMBER_DEFINITION,
  removal: REMOVAL_DEFINITION,
  profile: PROFILE_DEFINITION,
  'kind-info': KIND_INFO_DEFINITION,
  'encryption-key': ENCRYPTION_KEY_DEFINITION,
  'channel-message': CHANNEL_MESSAGE_DEFINITION,
};

/** Finds a kind's definition, or undefined when the verifier has none (04 §2). */
export type KindLookup = (kind: string) => Definition | undefined;

/** A lookup for the core kinds and any others given. The definitions given must be valid. */
export function kinds(...definitions: Definition[]): KindLookup {
  const map = new Map([...CORE_DEFINITIONS, ...definitions].map((d) => [kindOf(d), d]));
  return (kind) => map.get(kind);
}

/** Can deletions remove records of this kind (04 §5.2, §8)? */
export function isDeletable(d: Definition): boolean {
  return d.deletable !== false;
}

/** Do relays store records of this kind, or only pass them to live subscribers (04 §7)? */
export function isStored(d: Definition): boolean {
  return d.store !== false;
}

/** The core kinds alone. */
export const coreKinds: KindLookup = kinds();

// ---------------------------------------------------------------------------
// Values against types (04 §5.3, §5.6).

/** 04 §5.3: a ULID in lowercase, 26 characters of Crockford's base32; the first at most 7, as the ULID spec's largest. */
const ULID = /^[0-7][0-9a-hjkmnp-tv-z]{25}$/;

export function isUlid(x: unknown): x is string {
  return typeof x === 'string' && ULID.test(x);
}

/** 04 §5.3: an absolute URL, with a scheme, that the WHATWG URL Standard can parse. */
export function isUrl(x: unknown): x is string {
  // Without a base, the URL Standard parses only absolute URLs, which have a scheme.
  return typeof x === 'string' && URL.canParse(x);
}

function isKey(x: unknown): boolean {
  try {
    parseKey(x);
    return true;
  } catch {
    return false;
  }
}

const chars = (s: string) => [...s].length;

/** Check a value against a type, all the way down (04 §5.6). Throws `invalid:` naming the path. */
export function checkValue(t: Type, v: unknown, path: string, types: Record<string, Type> = {}): void {
  const no = (what: string): never => fail('invalid', `${path}: ${what}`);
  const isString = typeof v === 'string';
  switch (t.type) {
    case 'string': {
      if (!isString) no('must be a string');
      const n = chars(v as string);
      if (t.min !== undefined && n < t.min) no(`must be at least ${t.min} characters`);
      if (t.max !== undefined && n > t.max) no(`must be at most ${t.max} characters`);
      if (t.values !== undefined && !t.values.includes(v as string)) no(`must be one of ${t.values.map((x) => JSON.stringify(x)).join(', ')}`);
      if (t.pattern !== undefined && !compilePattern(t.pattern).matches(v as string)) no(`must match the pattern ${JSON.stringify(t.pattern)}`);
      return;
    }
    case 'integer':
      if (typeof v !== 'number' || !Number.isSafeInteger(v)) no('must be an integer');
      if (t.min !== undefined && (v as number) < t.min) no(`must be at least ${t.min}`);
      if (t.max !== undefined && (v as number) > t.max) no(`must be at most ${t.max}`);
      return;
    case 'boolean':
      if (typeof v !== 'boolean') no('must be true or false');
      return;
    case 'timestamp':
      if (!isTimestamp(v)) no('must be a timestamp');
      return;
    case 'ulid':
      if (!isUlid(v)) no('must be a lowercase ULID');
      return;
    case 'identity':
      if (!isIdentity(v)) no('must be an identity');
      return;
    case 'id':
      if (!isObjectDigest(v)) no('must be a record id');
      return;
    case 'digest':
      if (!isDigest(v)) no('must be a digest');
      return;
    case 'address':
      if (!isAddress(v)) no('must be an address, ankh:<identity>/<kind>/<slot>');
      return;
    case 'key':
      if (!isKey(v)) no('must be a key, as a did:key');
      return;
    case 'url':
      if (!isUrl(v)) no('must be an absolute URL in the form the URL Standard serializes it');
      if (t.max !== undefined && chars(v as string) > t.max) no(`must be at most ${t.max} characters`);
      return;
    case 'base64url':
      try {
        b64u.decode(v, path);
      } catch {
        no('must be base64url without padding');
      }
      if (t.max !== undefined && (v as string).length > t.max) no(`must be at most ${t.max} characters`);
      return;
    case 'array': {
      if (!Array.isArray(v)) no('must be an array');
      const a = v as unknown[];
      if (t.min !== undefined && a.length < t.min) no(`must have at least ${t.min} elements`);
      if (t.max !== undefined && a.length > t.max) no(`must have at most ${t.max} elements`);
      a.forEach((x, i) => checkValue(t.of!, x, `${path}[${i}]`, types));
      if (t.unique && new Set(a.map((x) => canonical(x))).size !== a.length) no('has an element twice');
      return;
    }
    case 'object': {
      if (!isObject(v)) no('must be an object');
      const o = v as Record<string, unknown>;
      for (const r of t.required ?? []) if (!Object.hasOwn(o, r)) no(`missing ${r}`);
      for (const [k, x] of Object.entries(o)) {
        const ft = Object.hasOwn(t.fields!, k) ? t.fields![k] : undefined;
        if (!ft) no(`unknown member ${k}`);
        checkValue(ft!, x, `${path}.${k}`, types);
      }
      return;
    }
    case 'map': {
      if (!isObject(v)) no('must be an object');
      const entries = Object.entries(v as Record<string, unknown>);
      if (t.max !== undefined && entries.length > t.max) no(`must have at most ${t.max} members`);
      for (const [k, x] of entries) {
        if (!FIELD_NAME.test(k)) no(`member names are a lowercase letter, then letters and digits (${JSON.stringify(k)})`);
        checkValue(t.of!, x, `${path}.${k}`, types);
      }
      return;
    }
    case 'ref':
      return checkValue(types[t.to!]!, v, path, types);
    case 'filter':
      if (!isObject(v)) no('must be a filter, an object');
      try {
        checkRecordFilter(v);
      } catch (e) {
        no(e instanceof AnkhError ? e.message.slice(e.code.length + 2) : (e as Error).message);
      }
      if (t.max !== undefined && utf8(canonical(v)).length > t.max) no(`must be at most ${t.max} bytes in canonical form`);
      return;
  }
}

// ---------------------------------------------------------------------------
// Checking a definition (04 §5.5).

/** The members each type takes besides `type` and `index` (04 §5.3), and those it requires. */
const TAKES: Record<TypeName, { optional: string[]; required?: string[] }> = {
  string: { optional: ['min', 'max', 'values', 'pattern'] },
  integer: { optional: ['min', 'max'] },
  boolean: { optional: [] },
  timestamp: { optional: [] },
  ulid: { optional: [] },
  identity: { optional: [] },
  id: { optional: [] },
  address: { optional: [] },
  digest: { optional: [] },
  key: { optional: [] },
  url: { optional: ['max'] },
  base64url: { optional: ['max'] },
  array: { optional: ['min', 'max', 'unique'], required: ['of'] },
  object: { optional: ['required'], required: ['fields'] },
  map: { optional: ['max'], required: ['of'] },
  ref: { optional: [], required: ['to'] },
  filter: { optional: ['max'] },
};

/** 04 §5.4: the types `exact` indexes, alone or in an array. */
const SCALARS: ReadonlySet<string> = new Set(['string', 'integer', 'boolean', 'timestamp', 'ulid', 'identity', 'id', 'address', 'digest', 'key', 'url']);
/** 04 §5.4: the types `sort` indexes, one value at a path. Not booleans: nothing is sorted true or false. */
const SORTABLE: ReadonlySet<string> = new Set(['string', 'integer', 'timestamp', 'ulid', 'identity', 'id', 'address', 'digest', 'key', 'url']);
/** 04 §5.2: what a slot may hold. */
const SLOT_TYPES: ReadonlySet<string> = new Set(['string', 'ulid', 'identity', 'id', 'address', 'digest']);
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** 04 §5.4: a mode is a lowercase word. */
const MODE = /^[a-z]+$/;
/** A type's name with its article: `a string`, `an integer`. */
const a = (name: string) => (/^[aeio]/.test(name) ? `an ${name}` : `a ${name}`);

/** Body paths, without `body.`, to the modes a kind indexes them in. */
export type IndexMap = ReadonlyMap<string, readonly string[]>;

/**
 * Can a type with these modes be indexed (04 §5.4)? Undefined if so, else why
 * not. `single` says whether its path holds one value, going through no array.
 */
function modeProblem(t: Type, mode: string, single: boolean): string | undefined {
  const elem = t.type === 'array' ? t.of!.type : t.type;
  const scalar = SCALARS.has(elem) && (t.type !== 'array' || SCALARS.has(t.of!.type));
  if (mode === 'exact') return scalar ? undefined : `exact indexes ${[...SCALARS].join(', ')} and arrays of them`;
  if (mode === 'text' || mode === 'prefix') return elem === 'string' ? undefined : `${mode} indexes strings and arrays of strings`;
  if (mode === 'sort') {
    if (!SORTABLE.has(t.type)) return `sort indexes one value of ${[...SORTABLE].join(', ')}, not ${a(t.type)}`;
    return single ? undefined : 'sort indexes a path with one value, not one through an array';
  }
  // A mode this document doesn't define: allowed on any type, if it is a lowercase word (04 §5.5).
  return MODE.test(mode) ? undefined : `modes are lowercase words, not ${JSON.stringify(mode)}`;
}

/**
 * Walk a type: check it follows 04 §5.3, and collect the paths it indexes.
 * `reachable` says whether a path reaches it (04 §5.4), and `indexable`
 * whether it is the type of a field or an object's member.
 */
function walk(t: Type, where: string, path: string, reachable: boolean, indexable: boolean, d: Definition, out: Map<string, string[]>, single = true): void {
  const takes = TAKES[t.type];
  for (const k of Object.keys(t)) {
    if (k !== 'type' && k !== 'index' && !takes.optional.includes(k) && !takes.required?.includes(k)) {
      fail('invalid', `${where}: ${a(t.type)} takes no ${k}`);
    }
  }
  for (const k of takes.required ?? []) if (!(k in t)) fail('invalid', `${where}: ${a(t.type)} needs ${k}`);
  if (t.min !== undefined && t.max !== undefined && t.min > t.max) fail('invalid', `${where}: min is greater than max`);
  if (t.pattern !== undefined) {
    try {
      compilePattern(t.pattern);
    } catch (e) {
      fail('invalid', `${where}.${(e as Error).message.replace(/^invalid: /, '')}`);
    }
  }
  if (t.type === 'ref' && !(d.types && Object.hasOwn(d.types, t.to!))) fail('invalid', `${where}: no type named ${JSON.stringify(t.to)} in types`);
  if (t.index !== undefined) {
    if (!indexable || !reachable) {
      fail('invalid', `${where}: only the type of a field or an object's member, on a path that a query can reach, takes index`);
    }
    for (const mode of t.index) {
      const problem = modeProblem(t, mode, single);
      if (problem) fail('invalid', `${where}: ${problem}`);
    }
    out.set(path, [...t.index]);
  }
  switch (t.type) {
    case 'array':
      walk(t.of!, `${where}.of`, path, reachable, false, d, out, false);
      break;
    case 'map':
      walk(t.of!, `${where}.of`, path, false, false, d, out);
      break;
    case 'object': {
      const fields = t.fields!;
      for (const r of t.required ?? []) if (!Object.hasOwn(fields, r)) fail('invalid', `${where}: required names ${r}, which is not in its fields`);
      for (const [name, ft] of Object.entries(fields)) walk(ft, `${where}.fields.${name}`, path ? `${path}.${name}` : name, reachable, true, d, out, single);
      break;
    }
  }
}

const checked = new WeakMap<object, IndexMap>();

/**
 * Check a definition (04 §5.5): that it follows the schema of definitions, and
 * the rules beyond it. Returns the paths it indexes, with their modes.
 * Throws `invalid:` saying why not.
 */
export function checkDefinition(x: unknown): IndexMap {
  if (isObject(x) && checked.has(x)) return checked.get(x)!;
  if (!isObject(x)) fail('invalid', 'a definition is an object');
  canonical(x); // JSON with integers only (01 §1)
  checkValue({ type: 'object', fields: DEFINITION_SCHEMA.fields, required: DEFINITION_SCHEMA.required }, x, 'definition', DEFINITION_SCHEMA.types);
  const d = x as unknown as Definition;
  if (!NAME.test(d.name)) fail('invalid', 'definition.name: lowercase letters and digits, in words joined by single hyphens');
  if (d.storage === 'addressable') {
    if (d.slot === undefined) fail('invalid', 'definition.slot: an addressable kind says what its slot holds');
    if (!SLOT_TYPES.has(d.slot.type)) fail('invalid', `definition.slot: a slot holds ${[...SLOT_TYPES].map(a).join(', ')}, not ${a(d.slot.type)}`);
  } else if (d.slot !== undefined) {
    fail('invalid', 'definition.slot: a regular kind has no slot');
  }
  if (d.maxLifetime !== undefined && d.expires === 'forbidden') fail('invalid', 'definition.maxLifetime: not with expires forbidden');
  if (d.editable !== undefined && d.storage !== 'addressable') fail('invalid', 'definition.editable: only in an addressable kind');

  const out = new Map<string, string[]>();
  for (const [name, t] of Object.entries(d.types ?? {})) {
    if (t.type === 'ref') fail('invalid', `definition.types.${name}: a named type can't be only a ref`);
    walk(t, `definition.types.${name}`, '', false, false, d, out);
  }
  if (d.slot !== undefined) walk(d.slot, 'definition.slot', '', false, false, d, out);
  for (const r of d.required ?? []) if (!Object.hasOwn(d.fields, r)) fail('invalid', `definition.required: ${r} is not in fields`);
  for (const s of d.scope ?? []) {
    const t = Object.hasOwn(d.fields, s) ? d.fields[s] : undefined;
    if (t?.type !== 'string' && t?.type !== 'url') fail('invalid', `definition.scope: ${s} is not a field of type string or url`);
  }
  for (const [name, t] of Object.entries(d.fields)) walk(t, `definition.fields.${name}`, name, true, true, d, out);
  if (out.size > MAX_INDEX_PATHS) fail('invalid', `definition: indexes ${out.size} paths, more than ${MAX_INDEX_PATHS}`);
  checked.set(x, out);
  return out;
}

/** Is this a valid definition (04 §5.5)? */
export function isDefinition(x: unknown): x is Definition {
  try {
    checkDefinition(x);
    return true;
  } catch {
    return false;
  }
}

/**
 * The bytes of a definition as relays serve it at `/ipfs/<kind>` (05 §6): its
 * canonical form in UTF-8, the bytes its kind is the CID of (04 §5.1).
 */
export function definitionBytes(definition: Definition): Uint8Array {
  return utf8(canonical(definition));
}

/**
 * 05 §6: the definition some bytes hold, given as those of a kind: they hash
 * to it, so they are its canonical form, and they are a valid definition.
 * Throws `invalid:` saying why not, and `unsupported:` for a CID that isn't
 * the digest of an object, which relays take no bytes for.
 */
export function definitionFromBytes(kind: string, bytes: Uint8Array): Definition {
  if (!isDigest(kind)) fail('invalid', 'not a CID in the form 01 §2 allows');
  if (!isObjectDigest(kind)) fail('unsupported', 'this relay takes only kind definitions, CIDs of the json codec');
  if (digestFromHash(H(bytes), 'json') !== kind) fail('invalid', 'the bytes don\'t hash to the CID');
  let x: unknown;
  try {
    x = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    fail('invalid', 'the bytes aren\'t JSON');
  }
  checkDefinition(x);
  return x as Definition;
}

/** The body paths a valid definition indexes, without `body.`, each with its modes (04 §5.4). */
export function indexOf(definition: Definition): IndexMap {
  return checkDefinition(definition);
}

/** The paths a definition indexes `text`, whose words `$text` searches together (05 §2.2). */
export function textPaths(definition: Definition): string[] {
  return [...indexOf(definition)].filter(([, modes]) => modes.includes('text')).map(([p]) => p);
}

/**
 * What a store that indexes only `supported` modes leaves out of a kind's
 * indexes (05 §2.4), as body paths and modes; undefined if nothing.
 */
export function unindexedOf(definition: Definition, supported: readonly string[] = INDEX_MODES): Record<string, string[]> | undefined {
  const out: Record<string, string[]> = {};
  for (const [path, modes] of indexOf(definition)) {
    const left = modes.filter((m) => !supported.includes(m));
    if (left.length > 0) out[path] = left;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
