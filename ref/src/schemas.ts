// JSON Schemas (2020-12) of the protocol's own JSON: records, definitions,
// queries, and what relays and signers are sent and answer. A body's fields
// aren't here: its kind's definition is their schema (02).
//
// The specification is the authority. These say as much of it as JSON Schema
// can, each part with a sentence for people and the section that defines it,
// which the site shows on the examples in the text. scripts/build-schemas.ts
// writes them to schemas/, with the OpenAPI document in openapi.ts.

import { ERROR_STATUS } from './http.ts';
import { LIMIT_FLOORS } from './info.ts';
import { DEFINITION_SCHEMA, type Type } from './kinds.ts';
import { MAX_SPLIT } from './sync.ts';

export type Schema = {
  $ref?: string;
  title?: string;
  description?: string;
  /** The section that defines it, as `01 §2.1` or `kinds/site.md#the-manifest`. */
  at?: string;
  type?: string | string[];
  const?: string | number | boolean;
  enum?: (string | number)[];
  properties?: Record<string, Schema>;
  patternProperties?: Record<string, Schema>;
  additionalProperties?: Schema | boolean;
  items?: Schema;
  oneOf?: Schema[];
  anyOf?: Schema[];
  required?: string[];
  [keyword: string]: unknown;
};

const ref = (name: string): Schema => ({ $ref: `#/$defs/${name}` });

/** A schema with what it's for, and where that's defined. */
const say = (schema: Schema, description: string, at?: string): Schema => ({ ...schema, description, ...(at ? { at } : {}) });

const str: Schema = { type: 'string' };
const int: Schema = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const bool: Schema = { type: 'boolean' };
const list = (items: Schema, more: Schema = {}): Schema => ({ type: 'array', items, ...more });
const map = (values: Schema, more: Schema = {}): Schema => ({ type: 'object', additionalProperties: values, ...more });

/** An object with these members, those with a `?` optional, and no others unless `open`. */
function obj(members: Record<string, Schema>, o: { open?: boolean } & Schema = {}): Schema {
  const { open, ...more } = o;
  const names = Object.keys(members);
  const required = names.filter((n) => !n.endsWith('?'));
  return {
    type: 'object',
    properties: Object.fromEntries(names.map((n) => [n.replace(/\?$/, ''), members[n]!])),
    ...(required.length ? { required } : {}),
    ...(open ? {} : { additionalProperties: false }),
    ...more,
  };
}

/** One of these strings, each with what it means. */
const oneOf = (values: Record<string, string>): Schema => ({ type: 'string', oneOf: Object.entries(values).map(([v, d]) => ({ const: v, description: d })) });

// ---------------------------------------------------------------------------
// Values

const VALUES: Record<string, Schema> = {
  identity: {
    title: 'identity',
    type: 'string',
    maxLength: 256,
    pattern: '^did:[a-z0-9]+:(?:[A-Za-z0-9._-]|%[0-9A-Fa-f]{2})*(?::(?:[A-Za-z0-9._-]|%[0-9A-Fa-f]{2})*)*$',
    description: 'A DID: `did:key:` and a root key, or `did:null:null`, which is nobody.',
    at: '03 §1',
  },
  cid: {
    title: 'CID',
    type: 'string',
    pattern: '^b[a-z2-7]+$',
    description: 'The hash of some bytes, and how it was made: a CIDv1 in base32. One of SHA-256 starts `bafkrei` and has 59 characters.',
    at: '13 §2',
  },
  kind: {
    title: 'kind',
    type: 'string',
    pattern: '^b[a-z2-7]+$',
    description: 'A kind’s id: the CID of its definition. `<post>` stands for that of the kind named `post`.',
    at: '02 §2',
  },
  key: {
    title: 'key',
    type: 'string',
    pattern: '^[uz][A-Za-z0-9_-]+$',
    description: 'A key, with its type inside it, in base64url after a `u`.',
    at: '13 §5',
  },
  address: {
    title: 'address',
    type: 'string',
    pattern: '^ankh:did:[^/?#]+/b[a-z2-7]+/[^/?#]*(?:/did:[^/?#]+/b[a-z2-7]+/[^/?#]*)?$',
    description: 'The `ankh:` URI of an addressable record: `ankh:<identity>/<kind>/<slot>`, after the space’s own if it’s in one.',
    at: '01 §5.1',
  },
  uri: {
    title: 'record URI',
    type: 'string',
    pattern: '^ankh:did:[^?#]+$',
    description: 'A record’s one URI: its address if it’s addressable, otherwise `ankh:<identity>/<id>`.',
    at: '01 §5.1',
  },
  timestamp: {
    title: 'timestamp',
    type: 'string',
    pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$',
    description: 'A time in UTC, always `YYYY-MM-DDTHH:MM:SS.sssZ`, so that string order is time order.',
    at: '13 §7',
  },
  base64url: {
    title: 'base64url',
    type: 'string',
    pattern: '^[A-Za-z0-9_-]*$',
    description: 'Bytes in base64url, without padding.',
    at: '13 §3',
  },
  'relay-url': {
    title: 'base URL',
    type: 'string',
    pattern: '^https?://',
    description: 'A base URL: `https`, in one form, with no user info, query, fragment or `/` at the end.',
    at: '05 §1.1',
  },
  path: {
    title: 'path',
    type: 'string',
    description: 'A path from the top of a record: `author`, `slot`, `body.<field>`.',
    at: '02 §4',
  },
};

// ---------------------------------------------------------------------------
// Records

const RECORD = {
  id: say(ref('cid'), 'Its hash: the CID of everything in it but `id` and `sig`.', '01 §2.1'),
  author: say(ref('identity'), 'Whose record it is.', '01 §2.2'),
  key: say({ anyOf: [ref('cid'), { type: 'null' }] }, 'The name of the key that signed it. `null` only in a record by nobody.', '01 §2.3'),
  kind: say(ref('kind'), 'What kind of record it is: the hash of its definition.', '01 §2.4'),
  'slot?': say({ type: 'string', maxLength: 512 }, 'Which of its author’s records of the kind it is. Only addressable records have one.', '01 §2.5'),
  published: say(ref('timestamp'), 'When it was first published. Every version of an address has the same.', '01 §2.6'),
  'updated?': say(ref('timestamp'), 'When this version was made. Only addressable records have it.', '01 §2.7'),
  'space?': say(ref('address'), 'The space it is in, by its address. Absent: it’s public.', '01 §2.8'),
  'expires?': say(ref('timestamp'), 'When it ends.', '01 §2.9'),
  'nonce?': say(int, 'What was tried for proof of work: changing it changes the `id`.', '01 §2.10'),
  body: say({ type: 'object' }, 'What it says. Its kind’s definition is its schema.', '01 §3'),
  sig: say({ anyOf: [ref('base64url'), { type: 'null' }] }, 'The signature of its `id`, by `key`. `null` only in a record by nobody.', '01 §2.11'),
};

const optional = (members: Record<string, Schema>) => Object.fromEntries(Object.entries(members).map(([n, s]) => [n.endsWith('?') ? n : `${n}?`, s]));

const RECORDS: Record<string, Schema> = {
  record: {
    title: 'Record',
    ...obj(RECORD, { dependentRequired: { slot: ['updated'], updated: ['slot'] } }),
    description: 'What everything on Ankh is: a post, a profile, a follow. It’s JSON signed by its author, so anyone can check whose it is, wherever they got it. Its `kind` says what sort of record it is.',
    at: '01 §1',
  },
  result: {
    title: 'Record, as a relay sends it',
    ...obj({ ...optional(RECORD), id: RECORD.id, 'meta?': ref('meta') }),
    description: 'A record, or only the parts of it that the query’s `fields` asked for, with `meta` if it did.',
    at: '06 §6',
  },
  meta: {
    title: 'Meta',
    ...obj(
      {
        'uri?': say(ref('uri'), 'The record’s one URI, by which others refer to it.', '01 §4.1'),
        'seq?': say(int, 'Its place in the order this relay stored records.', '01 §4.2'),
        'received?': say(ref('timestamp'), 'When this relay stored it.', '01 §4.3'),
        'bytes?': say(int, 'Its size, in canonical form.', '01 §4.4'),
        'work?': say(int, 'Its proof of work: the leading zero bits of its `id`.', '01 §4.5'),
        'deletes?': say(list(str), 'What it deletes: ids, addresses and identities.', '01 §4.6'),
        'score?': say(int, 'How well it matches a text search, on this relay.', '01 §4.7'),
      },
      { additionalProperties: { type: ['string', 'integer', 'boolean', 'array'], description: 'A field of the relay’s own, which its `/info` describes.', at: '08 §1' } },
    ),
    description: 'What this relay knows about the record. Nobody signed it.',
    at: '01 §4',
  },
  template: {
    title: 'Record to sign',
    ...obj({ ...optional(RECORD), kind: RECORD.kind, published: RECORD.published, body: RECORD.body }),
    description: 'A record without `id` and `sig`, which the signer adds, with `author` and `key` if they’re absent.',
    at: '12 §3.3',
  },
};
for (const absent of ['id', 'sig']) delete RECORDS.template!.properties![absent];

// ---------------------------------------------------------------------------
// Definitions: the schema of 02 §8.2, with what each part says

const VALUE_WORDS: Record<string, Record<string, string>> = {
  storage: { regular: 'Its records never change.', addressable: 'Its records can be edited: each has a `slot`, and a new version replaces the last.' },
  expires: { forbidden: 'Its records never expire.', optional: 'Its records may have `expires`. The default.', required: 'Its records always have `expires`.' },
  publish: { store: 'Relays keep them. The default.', pass: 'Relays send them to live subscribers, and don’t keep them.', refuse: 'Relays refuse them: they’re only for use elsewhere.' },
  space: { optional: 'Its records are public, or in a space. The default.', forbidden: 'Its records are always public.', required: 'Its records are always in a space.', self: 'Each of its records is the space it’s in.' },
  author: { owner: 'Only the owner of the space writes them.', null: 'Nobody writes them: they’re by `did:null:null`, unsigned.' },
  key: { root: 'The author’s root signs them. Absent: one of its signing keys.' },
  role: { root: 'For signing records of kinds with `key` `root`.', signing: 'For signing everything else.', encryption: 'For encrypting to an identity.', file: 'For opening an encrypted file.' },
  'target.space': { same: 'In the same space as this record, or public with it.' },
};

/** What each type holds, and the section that defines it. */
export const TYPE_WORDS: Record<string, [string, string]> = {
  string: ['Text.', '02 §5.1'],
  integer: ['A whole number.', '02 §5.2'],
  boolean: ['`true` or `false`.', '02 §5.3'],
  timestamp: ['A time in UTC, always `YYYY-MM-DDTHH:MM:SS.sssZ`.', '02 §5.4'],
  identity: ['An identity, by its DID.', '02 §5.5'],
  id: ['A record’s id.', '02 §5.6'],
  address: ['The `ankh:` URI of an addressable record.', '02 §5.7'],
  cid: ['Any CID: the hash of some bytes.', '02 §5.8'],
  key: ['A key, with its type inside it.', '02 §5.9'],
  url: ['An absolute URL or URI.', '02 §5.10'],
  base64url: ['Bytes, in base64url.', '02 §5.11'],
  array: ['A list, its elements all of one type.', '02 §5.12'],
  object: ['An object with the members it names.', '02 §5.13'],
  map: ['An object with any members, all of one type.', '02 §5.14'],
  ref: ['Whatever the type of that name in `types` holds.', '02 §5.15'],
  union: ['One of several types.', '02 §5.16'],
  filter: ['A query’s `where`.', '02 §5.17'],
  encrypted: ['A value that only the record’s author can open.', '02 §5.18'],
  sealed: ['A signed record that only one identity can open.', '02 §5.19'],
};
VALUE_WORDS.type = Object.fromEntries(Object.entries(TYPE_WORDS).map(([n, [d]]) => [n, d]));

const INDEX_WORDS = {
  exact: 'Finds records by the whole value.',
  text: 'Finds them by the words in it, with `$text`.',
  prefix: 'Finds them by how its words start, with `$prefix`.',
  sort: 'Puts them in order by it.',
};

/** What each member of a definition says. */
const DEFINITION_WORDS: Record<string, [string, string]> = {
  name: ['The kind’s name, for people. Two kinds may share one: the id tells them apart.', '02 §3.1'],
  storage: ['Whether its records can be edited.', '02 §3.2'],
  slot: ['The type of its records’ `slot`: what an author can have only one of.', '02 §3.3'],
  body: ['The type of its records’ `body`, always an object. Its members are the kind’s fields.', '02 §3.4'],
  types: ['Types used more than once, by name.', '02 §3.5'],
  expires: ['Whether its records expire.', '02 §3.6'],
  maxLifetime: ['How long its records last at most, in seconds.', '02 §3.6'],
  deleters: ['Who may delete its records, by where a record names them. Absent: the author. `[]`: no one.', '02 §3.7'],
  readers: ['The only ones relays serve its records to, by where a record names them. Absent: anyone.', '02 §3.8'],
  unlisted: ['Where the value is that one must know to find its records.', '02 §3.9'],
  author: ['Who writes its records. Absent: anyone.', '02 §3.10'],
  space: ['Whether its records are in a space.', '02 §3.11'],
  key: ['Which key signs its records. Absent: one of the author’s signing keys.', '02 §3.14'],
  publish: ['What relays do with a record of it.', '02 §3.12'],
  scope: ['The values that signers ask about, and permissions narrow to.', '02 §3.13'],
};

/** What each member of a type says. */
const MEMBER_WORDS: Record<string, [string, string]> = {
  type: ['What it holds.', '02 §5'],
  min: ['The least it may be, or the shortest.', '02 §5'],
  max: ['The most it may be, or the longest.', '02 §5'],
  values: ['The only values it may have.', '02 §5.1'],
  of: ['The type of what’s in it.', '02 §5.12'],
  fields: ['The object’s members, each with its type.', '02 §5.13'],
  required: ['The members it must have.', '02 §5.13'],
  requiredAny: ['Groups of members, of each of which it must have one.', '02 §5.13'],
  unique: ['No two elements are the same.', '02 §5.12'],
  to: ['For a `ref`, the name of the type. For a `sealed` field, the path to whom it’s sealed to.', '02 §5.15'],
  key: ['The path to the name of the encryption key that opens it.', '02 §5.18'],
  kind: ['The path to the kind of the record sealed in it.', '02 §5.19'],
  pattern: ['A regular expression (I-Regexp) that the whole string must match.', '02 §5.1'],
  variants: ['The types it may be, by name.', '02 §5.16'],
  tag: ['The member that names the variant.', '02 §5.16'],
  closed: ['`false`: members or variants it doesn’t name are allowed.', '02 §5.13'],
  from: ['What the slot is made from: it’s the hash of these parts of the record.', '02 §3.3'],
  role: ['What the key must be for.', '02 §5.9'],
  ratchet: ['Versions only move forward through `values`: the one furthest along is current.', '02 §6.1'],
  target: ['What the record it names must be.', '02 §6.2'],
  deletes: ['Publishing the record deletes what this names.', '02 §6.3'],
  index: ['How relays index it, so that queries can use it.', '02 §7'],
};

const PATH_MEMBERS = new Set(['deleters', 'readers', 'unlisted', 'scope', 'from', 'key', 'kind']);

/** One of the types the schema of definitions uses (02 §8.2), as JSON Schema. */
function fromType(t: Type, name: string): Schema {
  const words = VALUE_WORDS[name];
  switch (t.type) {
    case 'string': {
      if (t.values) return words ? { type: 'string', oneOf: t.values.map((v) => ({ const: v, description: words[v]!, ...(name === 'type' ? { at: TYPE_WORDS[v]![1] } : {}) })) } : { type: 'string', enum: [...t.values] };
      const limits = { ...(t.min === undefined ? {} : { minLength: t.min }), ...(t.max === undefined ? {} : { maxLength: t.max }) };
      return PATH_MEMBERS.has(name) || name === 'target.author' ? { ...VALUES.path!, ...limits } : { type: 'string', ...limits };
    }
    case 'integer':
      return { ...int, ...(t.min === undefined ? {} : { minimum: t.min }) };
    case 'boolean':
      return bool;
    case 'array':
      return list(name === 'index' ? { type: 'string', minLength: 1, maxLength: 32, anyOf: [oneOf(INDEX_WORDS), { type: 'string' }] } : fromType(t.of!, name), {
        ...(t.min === undefined ? {} : { minItems: t.min }),
        ...(t.max === undefined ? {} : { maxItems: t.max }),
        ...(t.unique ? { uniqueItems: true } : {}),
      });
    case 'map':
      return map(fromType(t.of!, ''), { maxProperties: t.max });
    case 'ref':
      return ref('type');
    case 'object': {
      const members = Object.entries(t.fields!).map(([m, x]) => [t.required?.includes(m) ? m : `${m}?`, fromType(x, `${name}.${m}`)] as const);
      return obj(Object.fromEntries(members));
    }
    default:
      throw new Error(`no JSON Schema for a ${t.type}`);
  }
}

function described(t: Type, words: Record<string, [string, string]>): Record<string, Schema> {
  return Object.fromEntries(Object.entries(t.fields!).map(([m, x]) => [t.required?.includes(m) ? m : `${m}?`, say(fromType(x, m), ...words[m]!)]));
}

const target = (DEFINITION_SCHEMA.types.type!.fields as Record<string, Type>).target!;
const DEFINITIONS: Record<string, Schema> = {
  definition: {
    title: 'Kind definition',
    ...obj(described(DEFINITION_SCHEMA.body as Type, DEFINITION_WORDS), { dependentRequired: { unlisted: ['space'], readers: ['space'] } }),
    description: 'The rules for one kind of record, such as posts: which fields it has, what they hold, and how relays keep and index it. Anyone can write one. Its hash is the kind’s id, which each record of that kind has as its `kind`.',
    at: '02 §3',
  },
  type: {
    title: 'Type',
    ...obj(described(DEFINITION_SCHEMA.types.type!, MEMBER_WORDS)),
    description: 'What a field may hold.',
    at: '02 §5',
  },
};
DEFINITIONS.type!.properties!.target = say(
  obj({
    'author?': say(fromType(target.fields!.author!, 'target.author'), 'It’s by one of the identities the record holds at these paths.', '02 §6.2'),
    'space?': say(fromType(target.fields!.space!, 'target.space'), 'Where it is.', '02 §6.2'),
  }),
  ...MEMBER_WORDS.target!,
);

// ---------------------------------------------------------------------------
// Queries

const scalar: Schema = { type: ['string', 'integer', 'boolean'] };
const VERSIONS = say(oneOf({ current: 'Only the current version of each address. The default.', all: 'Every version, old ones too.' }), 'Which versions to send.', '06 §4');
const FIELDS = say(map({ type: 'integer', oneOf: [{ const: 1, description: 'Send only this.' }, { const: 0, description: 'Send everything but this.' }] }), 'Which parts of each record to send, by path, and which `meta`.', '06 §6');
const strings = (more: Schema = {}) => list(str, more);

const set = (what: string, at = '06 §2') => say({ anyOf: [list(scalar), ref('subquery'), ref('page-values')] }, what, at);
const QUERIES: Record<string, Schema> = {
  query: {
    title: 'Query',
    ...obj({
      where: say(ref('filter'), 'The filter: which records to send. `{}` matches all.', '06 §2'),
      'sort?': say(
        map({ type: 'integer', oneOf: [{ const: 1, description: 'Least first: oldest, or lowest.' }, { const: -1, description: 'Greatest first: newest, or highest.' }] }, { minProperties: 1, maxProperties: 1 }),
        'In what order: one path. By default the newest `published` first.',
        '06 §1',
      ),
      'limit?': say(int, 'How many records to send at most.', '06 §1'),
      'versions?': VERSIONS,
      'fields?': FIELDS,
      'accept?': ref('accept'),
      'include?': say(list(ref('include')), 'Records to send with the page’s own, which those lead to.', '06 §9'),
    }),
    description: 'What’s asked of a relay: which records to send, in what order, and how many. It can be answered once, or as a stream.',
    at: '06 §1',
  },
  'count-query': {
    title: 'Count query',
    ...obj({
      where: say(ref('filter'), 'The filter: which records to count. `{}` matches all.', '06 §2'),
      'versions?': VERSIONS,
      'accept?': ref('accept'),
      'split?': say({ type: 'integer', minimum: 2, maximum: MAX_SPLIT }, 'Into how many ranges of time to split the count, each with a fingerprint.', '06 §11.2'),
    }),
    description: 'What’s asked of `/count`: how many records match.',
    at: '06 §11',
  },
  filter: {
    title: 'Filter',
    type: 'object',
    properties: {
      $and: say(list(ref('filter')), 'Matches every one of these filters.', '06 §2'),
      $or: say(list(ref('filter')), 'Matches at least one of these filters.', '06 §2'),
      $nor: say(list(ref('filter')), 'Matches none of these filters.', '06 §2'),
      $text: say(str, 'Full text search of everything indexed `text`.', '06 §3'),
    },
    patternProperties: { '^[^$]': ref('condition') },
    additionalProperties: false,
    description: 'Conditions on a record, by path. It matches if all of them do.',
    at: '06 §2',
  },
  condition: {
    title: 'Condition',
    anyOf: [
      { ...scalar, description: 'The value it must equal.', at: '06 §2' },
      ref('operators'),
    ],
    description: 'What must be there: a value, or operators.',
    at: '06 §2',
  },
  operators: {
    title: 'Operators',
    ...obj({
      '$eq?': say(scalar, 'Equals this.', '06 §2'),
      '$ne?': say(scalar, 'Doesn’t equal this, or is absent.', '06 §2'),
      '$in?': set('Equals one of these.'),
      '$nin?': set('Equals none of these, or is absent.'),
      '$all?': say(list(scalar), 'Is an array with every one of these.', '06 §2'),
      '$gt?': say({ type: ['string', 'integer'] }, 'Is greater than this.', '06 §2'),
      '$gte?': say({ type: ['string', 'integer'] }, 'Is this or greater.', '06 §2'),
      '$lt?': say({ type: ['string', 'integer'] }, 'Is less than this.', '06 §2'),
      '$lte?': say({ type: ['string', 'integer'] }, 'Is this or less.', '06 §2'),
      '$exists?': say(bool, 'Is there (`true`), or isn’t (`false`).', '06 §2'),
      '$elemMatch?': say({ anyOf: [ref('operators'), ref('filter')] }, 'Is an array with one element that matches this.', '06 §2'),
      '$not?': say(ref('operators'), 'Doesn’t match these operators.', '06 §2'),
      '$prefix?': say(str, 'Has a word that starts with this.', '06 §2'),
    }),
    description: 'What a value must be. All of them apply.',
    at: '06 §2',
  },
  subquery: {
    title: 'Subquery',
    ...obj({
      $from: say(ref('filter'), 'Which records to take the values from.', '06 §8'),
      $select: say({ ...VALUES.path! }, 'Where in them the values are.', '06 §8'),
    }),
    description: 'The values other records hold.',
    at: '06 §8',
  },
  'page-values': {
    title: 'The page’s values',
    ...obj({ $select: say({ ...VALUES.path! }, 'Where in the page’s own records the values are.', '06 §9') }),
    description: 'The values the page’s own records hold.',
    at: '06 §9',
  },
  include: {
    title: 'Include',
    ...obj({ where: say(ref('filter'), 'What to send, by one `$select` of the page’s values.', '06 §9'), 'versions?': VERSIONS, 'fields?': FIELDS }),
    description: 'Records that a page’s records lead to.',
    at: '06 §9',
  },
  accept: {
    title: 'Accept',
    ...obj(
      {
        'did?': say(strings(), 'DID methods. By default `key`.', '06 §7'),
        'root?': say(strings(), 'Types of root key.', '06 §7'),
        'alg?': say(strings(), 'Types of signing key.', '06 §7'),
        'cid?': say(strings(), 'Types of CID.', '06 §7'),
      },
      { open: true },
    ),
    description: 'The forms the client can check. Records in others aren’t sent.',
    at: '06 §7',
  },
  page: {
    title: 'Page',
    ...obj({
      records: say(list(ref('result')), 'The records that match, in order.', '06 §1'),
      'included?': say(list(ref('result')), 'What the query’s `include` found.', '06 §9'),
      'next?': say(str, 'A cursor to the next page, for `after`. Absent: this was the last.', '06 §5'),
      'incomplete?': say({ const: true }, 'More was included than the relay’s limits let it send.', '06 §9'),
    }),
    description: 'The answer to a query.',
    at: '06 §1',
  },
  count: {
    title: 'Count',
    ...obj({
      count: say(int, 'How many records match.', '06 §11'),
      'hll?': say({ ...ref('base64url'), minLength: 342, maxLength: 342 }, 'HyperLogLog registers, which merge with other relays’ without counting anything twice.', '06 §11.1'),
      'approximate?': say({ const: true }, 'The count is an estimate.', '06 §11'),
      'ranges?': say(list(ref('count-range')), 'The count in ranges of time, oldest first, if the query has `split`.', '06 §11.2'),
    }),
    description: 'The answer to `/count`.',
    at: '06 §11',
  },
  'count-range': {
    title: 'Range of a count',
    ...obj({
      from: say(ref('timestamp'), 'The `updated` of its first record. It goes up to the next range’s `from`.', '06 §11.2'),
      count: say(int, 'How many records are in it.', '06 §11.2'),
      fingerprint: say(ref('cid'), 'A hash of the ids of its records: the same as yours if you have the same ones.', '06 §11.2'),
    }),
    description: 'Some of what a split count counted, by time.',
    at: '06 §11.2',
  },
};

// ---------------------------------------------------------------------------
// Relays

const ERROR_WORDS: Record<keyof typeof ERROR_STATUS, [string, string]> = {
  invalid: ['Malformed, or against a rule.', '01 §8'],
  'auth-required': ['Say who you are, or the auth was refused.', '07 §7'],
  blocked: ['The author or client is blocked.', '05 §1.6'],
  restricted: ['The identity isn’t allowed, or its token is for other operations.', '08 §1'],
  'key-revoked': ['The key may have leaked, so nothing more is taken from it.', '03 §8'],
  'key-expired': ['It was made after the key’s `until`.', '03 §8'],
  future: ['Its time is over 10 minutes ahead of the relay’s clock.', '05 §2'],
  'challenge-required': ['Meet one of `challenges` first.', '08 §2'],
  refused: ['None of the relay’s rules takes it.', '08 §1.1'],
  'key-missing': ['The relay lacks the key record: publish that first.', '05 §3'],
  conflict: ['The version it replaces isn’t the current one.', '05 §2.1'],
  'space-missing': ['The relay lacks the space, or it’s hidden.', '10 §6.1'],
  'not-found': ['The relay has no such definition, or registration.', '05 §4.1'],
  deleted: ['It was deleted.', '04 §5'],
  expired: ['It has ended.', '04 §4'],
  'too-large': ['It’s over a limit.', '08 §1.2'],
  unsupported: ['It has a form, or asks for something, that the relay can’t do.', '06 §13'],
  'rate-limited': ['Too many requests. See `Retry-After`.', '05 §1.6'],
  error: ['The relay failed.', '05 §1.6'],
};

const LIMIT_WORDS: Record<keyof typeof LIMIT_FLOORS, [string, string]> = {
  maxRecordBytes: ['Bytes of a record.', '08 §1.2'],
  maxDefinitionBytes: ['Bytes of a request’s definitions together.', '05 §2'],
  defaultLimit: ['Records sent without `limit`.', '06 §1'],
  maxLimit: ['Records sent, whatever `limit`.', '06 §1'],
  maxSubscriptions: ['Open subscriptions of one client.', '06 §10'],
  maxQueryBytes: ['Bytes of a query’s body.', '08 §1.2'],
  maxConditions: ['Conditions in a query.', '08 §1.2'],
  maxQueryValues: ['Values in one `$in`, `$nin`, `$all` or include.', '08 §1.2'],
  maxSubqueryDepth: ['Subqueries in one another.', '06 §8'],
  maxSubqueries: ['Subqueries in a query.', '06 §8'],
  maxSubqueryValues: ['Values of all of a query’s subqueries.', '06 §8'],
  maxIncludes: ['Includes in a query.', '06 §9'],
  maxIncluded: ['Records included with a page.', '06 §9'],
  maxRegistrations: ['An identity’s registrations for push notifications.', '14 §1.1'],
  maxPushQueries: ['Queries in one registration.', '14 §1.1'],
  maxPushBytes: ['Bytes of a registration.', '14 §1.1'],
  maxPushes: ['Pushes to one registration in 10 minutes.', '14 §3.1'],
};

const WORK = (what: string) => say(int, `The least proof of work ${what} needs, in bits.`, '08 §4');
const CHALLENGES = say(strings(), 'The types of challenge the relay may ask.', '08 §2');
const days = { anyOf: [{ type: 'integer', minimum: 1 }, { const: 'forever' }] };

const RELAYS: Record<string, Schema> = {
  publish: {
    title: 'Request to publish',
    ...obj({
      record: say(ref('record'), 'The record to publish.', '05 §2'),
      definitions: say(list(ref('definition'), { minItems: 1 }), 'The definition of its kind, and of each kind it deletes from.', '05 §2'),
      'replaces?': say({ anyOf: [ref('cid'), { type: 'null' }] }, 'The version it replaces, by id, or `null` for none. The relay refuses the record if another is current.', '05 §2.1'),
    }),
    description: 'A record, with the definitions it’s checked against.',
    at: '05 §2',
  },
  published: {
    title: 'Answer to publishing',
    ...obj({
      id: say(ref('cid'), 'The record’s id.', '05 §2'),
      'duplicate?': say({ const: true }, 'The relay had it already.', '05 §2'),
      'current?': say(ref('cid'), 'The address’s current version, when this isn’t it.', '05 §2'),
      'unindexed?': say(map(strings()), 'The indexes its kind asks for that the relay skips, by path.', '06 §13'),
    }),
    description: 'What the relay did with the record.',
    at: '05 §2',
  },
  error: {
    title: 'Error',
    ...obj(
      {
        error: say(
          { type: 'string', oneOf: Object.entries(ERROR_WORDS).map(([code, [description, at]]) => ({ const: code, description, at })) },
          'What went wrong, as a code to act on.',
          '05 §1.6',
        ),
        'message?': say(str, 'The same, for people.', '05 §1.6'),
        'key?': say(ref('cid'), 'With `key-missing`: the name of the key whose record is missing.', '05 §3'),
        'space?': say(ref('address'), 'With `space-missing`: the address of the space.', '10 §6.1'),
        'current?': say(ref('cid'), 'With `conflict`: the address’s current version.', '05 §2.1'),
        'challenges?': say(list(ref('challenge')), 'With `challenge-required`: what would let the request through, any one of them.', '08 §2'),
      },
      { open: true },
    ),
    description: 'Why a relay refused a request.',
    at: '05 §1.6',
  },
  challenge: {
    title: 'Challenge',
    anyOf: [
      obj(
        {
          type: say({ const: 'work' }, 'Proof of work: do more, and send again.', '08 §2'),
          id: say(ref('cid'), 'The record that is short of work.', '08 §2'),
          bits: say(int, 'How much work it needs.', '01 §7'),
        },
        { open: true },
      ),
      obj(
        {
          type: say({ const: 'url' }, 'A page: do what it asks, and send again.', '08 §2'),
          url: say({ type: 'string', format: 'uri' }, 'The page to open.', '08 §2'),
          expires: say(ref('timestamp'), 'When the challenge ends.', '08 §2'),
          'description?': say(str, 'What meeting it gives, for people.', '08 §2'),
        },
        { open: true },
      ),
      obj({ type: { type: 'string', not: { enum: ['work', 'url'] }, description: 'A later type, which clients ignore.' } }, { open: true }),
    ],
    description: 'Something to do before the relay takes the request.',
    at: '08 §2',
  },
  'challenge-status': {
    title: 'State of a challenge',
    ...obj(
      {
        status: say(oneOf({ pending: 'Not met yet.', done: 'Met: send the request again.', expired: 'Over: send again for a new one.' }), 'Whether it has been met.', '08 §2'),
        'expires?': say(ref('timestamp'), 'When it ends, while it’s `pending`.', '08 §2'),
        'description?': say(str, 'What meeting it gives, for people.', '08 §2'),
      },
      { open: true },
    ),
    description: 'What a `url` challenge’s page answers as JSON.',
    at: '08 §2',
  },
  info: {
    title: 'Relay information',
    ...obj(
      {
        ankh: say({ type: 'integer', minimum: 1 }, 'The version of the specification it supports, whole.', '08 §1'),
        'name?': say(str, 'Its name, for people.', '08 §1'),
        'description?': say(str, 'What it’s for, for people.', '08 §1'),
        'icon?': say(str, 'The URL of an image.', '08 §1'),
        'operator?': say(ref('identity'), 'Who runs it.', '08 §1'),
        'contact?': say(str, 'How to reach them, as a URL.', '08 §1'),
        'terms?': say(str, 'The URL of its rules, in words.', '08 §1'),
        'software?': say(
          obj({ 'url?': say(str, 'Where the software is from.', '08 §1'), 'version?': say(str, 'Which version it runs.', '08 §1') }, { open: true }),
          'What it runs.',
          '08 §1',
        ),
        'limits?': say(
          obj(
            Object.fromEntries(Object.entries(LIMIT_FLOORS).map(([n, floor]) => {
              const [d, at] = LIMIT_WORDS[n as keyof typeof LIMIT_FLOORS];
              return [`${n}?`, say({ type: 'integer', minimum: floor, default: floor }, `${d} At least ${floor.toLocaleString('en-US')}, which it is if absent.`, at)];
            })),
            { open: true },
          ),
          'Its limits, where they’re over the least a relay may have.',
          '08 §1.2',
        ),
        'auth?': say(
          obj(
            {
              'read?': say(bool, 'Whether queries, streams and counts need authentication.', '08 §1'),
              'identities?': say(oneOf({ restricted: 'Only those the relay lets in.' }), 'Who may authenticate.', '08 §1'),
              'work?': WORK('an `auth` record'),
              'challenges?': CHALLENGES,
            },
            { open: true },
          ),
          'What it asks of requests.',
          '08 §1',
        ),
        'publish?': say(list(ref('rule')), 'Which records it takes: each goes by the first rule that matches it. Absent: every record.', '08 §1.1'),
        'meta?': say(
          map(
            obj(
              {
                type: say({ type: 'string', enum: ['integer', 'string', 'boolean', 'timestamp'] }, 'What the field holds.', '08 §1'),
                'description?': say(str, 'What the field says, for people.', '08 §1'),
              },
              { open: true, description: 'A `meta` field of the relay’s own.', at: '08 §1' },
            ),
          ),
          'The `meta` fields of its own, by name.',
          '08 §1',
        ),
        'accept?': say(map(strings()), 'The forms it takes, if more than version 1’s.', '08 §1'),
        'features?': say(map({ type: 'object', description: 'A feature, by its name, with settings of its own.', at: '08 §1' }), 'What it does beyond the specification, by name.', '08 §1'),
      },
      { open: true },
    ),
    description: 'What a relay does beyond what every relay does, and what it asks.',
    at: '08 §1',
  },
  rule: {
    title: 'Rule',
    ...obj(
      {
        where: say(ref('filter'), 'The records it’s for.', '08 §1.1'),
        'authors?': say(oneOf({ restricted: 'Only those the relay lets in.' }), 'Whose it takes.', '08 §1.1'),
        'work?': WORK('a record'),
        'challenges?': CHALLENGES,
        'maxBytes?': say(int, 'The largest it takes, in bytes.', '08 §1.1'),
        'keep?': say(days, 'Days it keeps them at least, or `"forever"`.', '08 §1.1'),
        'history?': say(days, 'Days it keeps old versions at least, or `"forever"`.', '08 §1.1'),
      },
      { open: true },
    ),
    description: 'Which records a relay takes, and on what terms.',
    at: '08 §1.1',
  },
};

// ---------------------------------------------------------------------------
// Push notifications

const PUSH_QUERIES = say(
  map(obj({ where: QUERIES.query!.properties!.where!, 'accept?': ref('accept') }, { description: 'One of the app’s queries, under a name it chose.', at: '14 §1.1' }), {
    minProperties: 1,
    propertyNames: { pattern: '^[A-Za-z0-9_-]{1,32}$' },
  }),
  'What to push, as queries by names of the app’s choice.',
  '14 §1.1',
);
const EXPIRES = say(ref('timestamp'), 'When the registration ends, unless it’s renewed.', '14 §1.1');

const PUSH: Record<string, Schema> = {
  registration: {
    title: 'Registration',
    ...obj({
      name: say({ type: 'string', minLength: 1, maxLength: 100 }, 'What people know the app and device by.', '14 §1.1'),
      target: ref('target'),
      queries: PUSH_QUERIES,
    }),
    description: 'What an app wants to hear of while it isn’t running, and where to push it.',
    at: '14 §1.1',
  },
  target: {
    title: 'Target',
    ...obj({
      url: say({ type: 'string', pattern: '^https?://[^#]+$', maxLength: 2048 }, 'Where to push.', '14 §2'),
      p256dh: say(ref('base64url'), 'The app’s public key for encryption.', '14 §2'),
      auth: say(ref('base64url'), 'The secret that goes with it.', '14 §2'),
      vapid: say(ref('base64url'), 'The private key that the relay signs pushes with.', '14 §2'),
    }),
    description: 'Where to push, and the keys to do it with: a Web Push subscription.',
    at: '14 §2',
  },
  'push-queries': { title: 'Queries to push', ...PUSH_QUERIES },
  registered: {
    title: 'Answer to registering',
    ...obj({ id: say(ref('cid'), 'The registration’s id: the CID of `target.url`.', '14 §1.1'), expires: EXPIRES }),
    description: 'The registration, as the relay holds it.',
    at: '14 §1.1',
  },
  registrations: {
    title: 'Registrations',
    ...obj({
      registrations: say(
        list(
          obj({
            id: say(ref('cid'), 'The registration’s id, to remove it by.', '14 §1.3'),
            name: say(str, 'What people know the app and device by.', '14 §1.1'),
            host: say(str, 'The host of `target.url`. The relay gives nothing else of it.', '14 §1.2'),
            key: say(ref('cid'), 'The name of the signing key that registered it last.', '14 §1.2'),
            queries: PUSH_QUERIES,
            created: say(ref('timestamp'), 'When it was first registered.', '14 §1.2'),
            expires: EXPIRES,
          }),
        ),
        'The identity’s registrations, the latest first.',
        '14 §1.2',
      ),
    }),
    description: 'What an identity has registered.',
    at: '14 §1.2',
  },
  'push-message': {
    title: 'Pushed message',
    ...obj({
      relay: say(ref('relay-url'), 'The relay that sent it.', '14 §3.3'),
      identity: say(ref('identity'), 'Whose registration it is.', '14 §3.3'),
      queries: say(strings(), 'The names of the queries that matched.', '14 §3.3'),
      'record?': say(ref('record'), 'The record, whole, if it fits.', '14 §3.3'),
      'id?': say(ref('cid'), 'Otherwise its id, to query it by.', '14 §3.3'),
    }),
    description: 'What a push says, once decrypted.',
    at: '14 §3.3',
  },
};

// ---------------------------------------------------------------------------
// Signers

const IDENTITY = say(ref('identity'), 'Which of the identities the client holds to use.', '12 §1');
const DEFS = say(list(ref('definition')), 'The definitions of the kinds the request takes.', '12 §2.3');
const PUBLIC_KEY = say(ref('key'), 'The signing key.', '12 §3.6');
const ALLOW = say(list(ref('filter'), { minItems: 1, maxItems: 8 }), 'What the key may sign, as filters.', '03 §4.1');
const NOSTR_KEY = say({ type: 'string', pattern: '^[0-9a-f]{64}$' }, 'The other side’s Nostr public key, in hex.', '12 §3.10');

const PARAMS: Record<string, [Record<string, Schema>, string, string]> = {
  connect: [
    {
      'permissions?': say(list(ref('permission')), 'What the client would like to do without asking each time.', '12 §4'),
      'definitions?': DEFS,
      'client?': say(
        obj({ 'name?': say(str, 'Its name.', '12 §3.1'), 'url?': say(str, 'Its site.', '12 §3.1'), 'image?': say(str, 'Its picture.', '12 §3.1') }, { open: true }),
        'What the client says it is.',
        '12 §3.1',
      ),
    },
    'Asks for an identity.',
    '12 §3.1',
  ],
  disconnect: [{ identity: IDENTITY }, 'Lets go of an identity.', '12 §3.2'],
  sign: [{ identity: IDENTITY, record: say(ref('template'), 'The record to sign.', '12 §3.3'), definitions: DEFS }, 'Signs a record.', '12 §3.3'],
  derive: [{ identity: IDENTITY, info: say({ type: 'string', minLength: 1, maxLength: 256 }, 'Which of the app’s secrets.', '12 §3.5') }, 'Gives a secret of the app’s own.', '12 §3.5'],
  decrypt: [
    { identity: IDENTITY, record: say(ref('result'), 'The record to open.', '12 §3.4'), definitions: DEFS },
    'Opens a record’s encrypted and sealed fields.',
    '12 §3.4',
  ],
  issue: [
    { identity: IDENTITY, publicKey: PUBLIC_KEY, 'allow?': ALLOW, 'definitions?': DEFS, 'name?': say(str, 'A label for the key.', '12 §3.6'), 'until?': say(ref('timestamp'), 'After when the key signs nothing.', '03 §4') },
    'Issues a signing key.',
    '12 §3.6',
  ],
  revoke: [{ identity: IDENTITY, publicKey: PUBLIC_KEY, 'allow?': ALLOW }, 'Revokes a signing key.', '12 §3.7'],
  'nostr-key': [{ identity: IDENTITY }, 'Gives the identity’s Nostr key.', '12 §3.8'],
  'nostr-sign': [{ identity: IDENTITY, event: say(ref('nostr-event'), 'The Nostr event to sign.', '12 §3.9') }, 'Signs a Nostr event.', '12 §3.9'],
  'nostr-encrypt': [{ identity: IDENTITY, publicKey: NOSTR_KEY, plaintext: say(str, 'What to encrypt.', '12 §3.10') }, 'Encrypts by NIP-44.', '12 §3.10'],
  'nostr-decrypt': [{ identity: IDENTITY, publicKey: NOSTR_KEY, ciphertext: say(str, 'What to decrypt.', '12 §3.11') }, 'Decrypts by NIP-44.', '12 §3.11'],
};

/** The methods of signers (12 §3). */
export const SIGNER_METHODS = Object.keys(PARAMS);

const REQUEST_ID = (what: string) => say({ type: ['string', 'null'] }, what, '12 §2.1');
const SIGNERS: Record<string, Schema> = {
  'signer-request': {
    title: 'Request to a signer',
    anyOf: Object.entries(PARAMS).map(([method, [params, description, at]]) =>
      obj({
        id: REQUEST_ID('Which request it is, for the response to name.'),
        method: say({ const: method }, description, at),
        params: say(obj(params, { open: true }), 'What the method takes.', at),
        ...(method === 'connect' ? { 'secret?': say(ref('base64url'), 'Over a channel: the secret of the signer’s pairing URI.', '12 §5.5') } : {}),
      }),
    ),
    description: 'What a client asks a signer.',
    at: '12 §2.1',
  },
  'signer-response': {
    title: 'Response of a signer',
    ...obj({
      id: REQUEST_ID('The request it answers.'),
      'result?': say(
        {
          anyOf: [
            obj({
              identity: say(ref('identity'), 'The identity the user picked.', '12 §3.1'),
              keyRecord: say(ref('record'), 'The record of the key the signer will use.', '12 §3.1'),
              methods: say(strings(), 'The optional methods it has for the identity.', '12 §3.1'),
            }),
            ref('result'),
            ref('nostr-event'),
            str,
            { const: true },
          ],
        },
        'What the method gives.',
        '12 §3',
      ),
      'error?': say(
        obj(
          {
            code: say(
              oneOf({
                invalid: 'Malformed: fix the call.',
                'key-changed': 'The wrong key: `key` gives the right one.',
                'not-found': 'The client doesn’t hold the identity.',
                'not-allowed': 'The user declined, or didn’t answer.',
                unsupported: 'The signer can’t do this.',
                unavailable: 'It’s locked, or failed: try later.',
              }),
              'What went wrong, as a code to act on.',
              '12 §2.2',
            ),
            'message?': say(str, 'The same, for people.', '12 §2.2'),
            'key?': say(str, 'With `key-changed`: the right key.', '12 §2.2'),
          },
          { open: true },
        ),
        'Why it failed.',
        '12 §2.2',
      ),
      'secret?': say(ref('base64url'), 'With `connect`’s result: on a Unix socket, the client’s secret from now on; over a channel, that of the client’s pairing URI.', '12 §2.1'),
    }),
    description: 'What a signer answers.',
    at: '12 §2.1',
  },
  notification: {
    title: 'Notification',
    ...obj({ method: say(str, 'What happened.', 'kinds/channel-message.md#messages'), params: say({ type: 'object' }, 'What the protocol says of it.', 'kinds/channel-message.md#messages') }),
    description: 'A message over a channel that takes no answer.',
    at: 'kinds/channel-message.md#messages',
  },
  'signer-hello': {
    title: 'Hello, on a Unix socket',
    anyOf: [
      obj({ signer: say(str, 'The signer’s name: it greets first.', '12 §5.3') }, { open: true }),
      obj({ secret: say(ref('base64url'), 'The client’s secret from its first connection.', '12 §5.3') }, { open: true }),
    ],
    description: 'What each side says first on a Unix socket.',
    at: '12 §5.3',
  },
  permission: {
    title: 'Permission',
    ...obj(
      {
        method: say(str, 'The method it allows.', '12 §4'),
        'kind?': say({ anyOf: [ref('kind'), int] }, 'The kind it allows it for. A number for a Nostr event’s.', '12 §4'),
        'body?': say({ type: 'object' }, 'Only with these values, of paths in the kind’s `scope`.', '12 §4'),
        'slot?': say(str, 'Only at this slot, if it’s in the kind’s `scope`.', '12 §4'),
        'space?': say({ anyOf: [ref('address'), { const: true }] }, 'Only in this space. `true`: in any.', '12 §4'),
        'info?': say(str, 'For `derive`: only this secret.', '12 §4'),
      },
      { open: true },
    ),
    description: 'Something a client may do without asking.',
    at: '12 §4',
  },
};

// ---------------------------------------------------------------------------
// What isn't Ankh's own, or is only a kind's

const OTHERS: Record<string, Schema> = {
  'nostr-event': {
    title: 'Nostr event',
    ...obj(
      {
        'id?': say(str, 'Its hash, in hex.', '12 §3.9'),
        'pubkey?': say(str, 'Its author: their public key, in hex.', '12 §3.9'),
        created_at: say(int, 'When it was made, in seconds since 1970.', '12 §3.9'),
        kind: say(int, 'What kind of event it is, as a number.', '12 §3.9'),
        tags: say(list(strings()), 'What it refers to, and what it can be found by.', '12 §3.9'),
        content: say(str, 'What it says.', '12 §3.9'),
        'sig?': say(str, 'The signature of its `id`.', '12 §3.9'),
      },
      { open: true },
    ),
    description: 'Nostr’s signed object, as NIP-01 defines it.',
    at: '12 §3.9',
  },
  'site-manifest': {
    title: 'Site manifest',
    ...obj(
      {
        files: say(
          map(
            obj(
              {
                cid: say(ref('cid'), 'The CID of its bytes.', 'kinds/site.md#the-manifest'),
                size: say(int, 'How many bytes it has, exactly.', 'kinds/site.md#the-manifest'),
                type: say({ type: 'string', maxLength: 255 }, 'Its media type.', 'kinds/site.md#the-manifest'),
              },
              { open: true, description: 'A file, by its path on the site.', at: 'kinds/site.md#the-manifest' },
            ),
            { minProperties: 1 },
          ),
          'The site’s files, by path.',
          'kinds/site.md#the-manifest',
        ),
      },
      { open: true },
    ),
    description: 'Every file of a website, which a `site` record names by its hash.',
    at: 'kinds/site.md#the-manifest',
  },
};

/** Every schema, by name. Their `$ref`s are to `#/$defs/<name>`. */
export const SCHEMAS: Readonly<Record<string, Schema>> = { ...RECORDS, ...DEFINITIONS, ...QUERIES, ...RELAYS, ...PUSH, ...SIGNERS, ...OTHERS, ...VALUES };
