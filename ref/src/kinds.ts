// 03: kinds. A kind is the CID of its definition, a schema in the
// language of 03 that says what a record's body holds, how relays
// index it, and whether its records are regular or addressable.

import { isAddress } from './address.ts';
import { isWellFormedIdentity, isWellFormedKey, keyTypeName, readCiphertext, type Role } from './algs.ts';
import { AnkhError, b64u, canonical, cidOf, fail, isCid, isObject, isTimestamp, isWellFormedCid, rawCid, utf8 } from './codec.ts';
import { compilePattern } from './iregexp.ts';
import { checkRecordFilter } from './query.ts';

export const TYPE_NAMES = [
  'string',
  'integer',
  'boolean',
  'timestamp',
  'identity',
  'id',
  'address',
  'cid',
  'key',
  'url',
  'base64url',
  'ciphertext',
  'encrypted',
  'sealed',
  'array',
  'object',
  'map',
  'ref',
  'union',
  'filter',
] as const;
export type TypeName = (typeof TYPE_NAMES)[number];

/** A type (03 §5). */
export interface Type {
  type: TypeName;
  min?: number;
  max?: number;
  values?: string[];
  of?: Type;
  fields?: Record<string, Type>;
  required?: string[];
  /** An object's: groups of its fields, of each of which a value has at least one (03 §5.13). */
  requiredAny?: string[][];
  unique?: boolean;
  /** A ref's: the named type. A sealed's: the path to whom it's to (03 §4, §5.20). */
  to?: string;
  /** An encrypted's or sealed's: the path to the encryption key it's sealed to (03 §5.20). */
  key?: string;
  /** A sealed's: the path to the kind of the record in it, if one says (03 §5.20). */
  kind?: string;
  /** An I-Regexp the whole string matches (03 §5.1). */
  pattern?: string;
  /** A union's variants, by name (03 §5.16). */
  variants?: Record<string, Type>;
  /** `true` if an object takes members its `fields` doesn't name, or a union variants it doesn't (03 §5.13, §5.16). */
  open?: boolean;
  /** A slot's: the paths it is the CID of (03 §3.2). */
  from?: string[];
  /** A key's: the roles, in one of which its type must be allowed (03 §5.9, 05 §4). */
  role?: Role[];
  /** A field's of an addressable kind, a string with values: the version whose value is last in them is current (04 §1). One in a kind. */
  ratchet?: boolean;
  /** An id's, address's or identity's, as a field or a field's array's elements: publishing the record deletes what it names, or all of an identity's records, if its author may (03 §6.2, 04 §5). */
  deletes?: true;
  index?: string[];
}

/** A definition (03 §3). */
export interface Definition {
  name: string;
  /** What its records' slots hold. With one, the kind is addressable, and its records can be edited; without, regular (03 §3.2). */
  slot?: Type;
  /** The body's type, an object. */
  body: Type & { type: 'object'; fields: Record<string, Type> };
  types?: Record<string, Type>;
  expires?: 'forbidden' | 'optional' | 'required';
  maxLifetime?: number;
  /** Who may delete its records, as paths to identities: `author`, `slot`, or in a regular kind a body field. The author, if absent; no one, if empty (03 §3.6, 04 §5). */
  deleters?: string[];
  /** What relays do with a record of the kind published to them: `store` it (the default), only `pass` it to live subscribers, or `refuse` it (03 §3.9, 04 §4). */
  publish?: 'store' | 'pass' | 'refuse';
  /**
   * `root` if records of the kind are signed by their author's root; `null` if by
   * nobody, as they're by `did:null:null` (03 §3.11, 02 §6); by one of its
   * signing keys, if absent.
   */
  key?: 'root' | 'null';
  /** Who may read its records, the only ones relays serve them to, as paths to identities. Anyone, if absent (03 §3.7, 08 §12). */
  readers?: string[];
  /** The path to a value that a filter must name to find its records (03 §3.8, 08 §12.1). Anyone who knows it may read them. */
  unlisted?: string;
  /** Paths to the values signers ask about and permissions narrow to: `slot`, or body fields (03 §3.10, 12 §6.1). */
  scope?: string[];
}

/** The modes 03 §7 defines. Definitions may name others, which stores leave out (08 §13). */
export const INDEX_MODES = ['exact', 'text', 'prefix', 'sort'] as const;
export type IndexMode = (typeof INDEX_MODES)[number];
/** 03 §7.6: the most paths a definition indexes. */
export const MAX_INDEX_PATHS = 32;
/** 03 §7.6: the most values a record indexes `exact` or `prefix`. */
export const MAX_INDEXED_VALUES = 256;
/** 02 §3: member names in a body. */
export const FIELD_NAME = /^[a-z][a-zA-Z0-9]{0,63}$/;

// ---------------------------------------------------------------------------
// The definitions the specification and kinds/ give, exactly as they write them.

/**
 * The schema of definitions (03 §8.2): what every definition holds, in the
 * language definitions describe records in, so that a definition is checked
 * the way a body is.
 */
export const DEFINITION_SCHEMA: Pick<Definition, 'body'> & { types: Record<string, Type> } = {
  types: {
    type: {
      type: 'object',
      fields: {
        type: {
          type: 'string',
          values: ['string', 'integer', 'boolean', 'timestamp', 'identity', 'id', 'address', 'cid', 'key', 'url', 'base64url', 'ciphertext', 'encrypted', 'sealed', 'array', 'object', 'map', 'ref', 'union', 'filter'],
        },
        min: { type: 'integer' },
        max: { type: 'integer' },
        values: { type: 'array', of: { type: 'string', max: 256 }, min: 1, max: 64, unique: true },
        of: { type: 'ref', to: 'type' },
        fields: { type: 'map', of: { type: 'ref', to: 'type' }, max: 64 },
        required: { type: 'array', of: { type: 'string', max: 64 }, min: 1, max: 64, unique: true },
        requiredAny: { type: 'array', of: { type: 'array', of: { type: 'string', max: 64 }, min: 2, max: 16, unique: true }, min: 1, max: 8, unique: true },
        unique: { type: 'boolean' },
        to: { type: 'string', max: 69 },
        key: { type: 'string', max: 69 },
        kind: { type: 'string', max: 69 },
        pattern: { type: 'string', min: 1, max: 256 },
        variants: { type: 'map', of: { type: 'ref', to: 'type' }, max: 64 },
        open: { type: 'boolean' },
        from: { type: 'array', of: { type: 'string', max: 69 }, min: 1, max: 16, unique: true },
        role: { type: 'array', of: { type: 'string', values: ['root', 'signing', 'encryption', 'file'] }, min: 1, max: 4, unique: true },
        ratchet: { type: 'boolean' },
        deletes: { type: 'boolean' },
        index: { type: 'array', of: { type: 'string', min: 1, max: 32 }, min: 1, unique: true },
      },
      required: ['type'],
    },
  },
  body: {
    type: 'object',
    fields: {
      name: { type: 'string', min: 1, max: 64 },
      slot: { type: 'ref', to: 'type' },
      body: { type: 'ref', to: 'type' },
      expires: { type: 'string', values: ['forbidden', 'optional', 'required'] },
      maxLifetime: { type: 'integer', min: 1 },
      deleters: { type: 'array', of: { type: 'string', max: 69 }, max: 8, unique: true },
      publish: { type: 'string', values: ['store', 'pass', 'refuse'] },
      key: { type: 'string', values: ['root', 'null'] },
      types: { type: 'map', of: { type: 'ref', to: 'type' }, max: 64 },
      readers: { type: 'array', of: { type: 'string', max: 69 }, min: 1, max: 8, unique: true },
      unlisted: { type: 'string', max: 69 },
      scope: { type: 'array', of: { type: 'string', max: 69 }, min: 1, max: 8, unique: true },
    },
    required: ['name', 'body'],
  },
};

/** 01 §4: key records. */
export const SIGNING_KEY_DEFINITION: Definition = {
  name: 'signing-key',
  slot: { type: 'cid', from: ['author', 'body.allow', 'body.publicKey'] },
  key: 'root',
  expires: 'forbidden',
  deleters: [],
  body: {
    type: 'object',
    fields: {
      publicKey: { type: 'key', role: ['signing'] },
      allow: { type: 'array', of: { type: 'filter', max: 1024 }, min: 1, max: 8 },
      until: { type: 'timestamp' },
      revoked: { type: 'string', values: ['compromised'], ratchet: true },
    },
    required: ['publicKey'],
  },
};

/** 04 §5: the kind made only to delete. Others may too, by a field with `deletes`. */
export const DELETION_DEFINITION: Definition = {
  name: 'deletion',
  expires: 'forbidden',
  deleters: [],
  body: {
    type: 'object',
    fields: {
      ids: { type: 'array', of: { type: 'id', deletes: true }, min: 1, max: 256, unique: true },
      addresses: { type: 'array', of: { type: 'address', deletes: true }, min: 1, max: 256, unique: true },
      content: { type: 'string', max: 1000 },
    },
    requiredAny: [['ids', 'addresses']],
  },
};

/** 04 §5.1: deletes everything its author may, everywhere. The root signs it, so a stolen signing key can't. */
export const ERASURE_DEFINITION: Definition = {
  name: 'erasure',
  key: 'root',
  expires: 'forbidden',
  deleters: [],
  body: { type: 'object', fields: { identity: { type: 'identity', deletes: true } }, required: ['identity'] },
};

/** 09 §1: authentication, to relays (09 §7) and any other service. */
export const AUTH_DEFINITION: Definition = {
  name: 'auth',
  publish: 'refuse',
  expires: 'required',
  maxLifetime: 600,
  body: {
    type: 'object',
    fields: {
      url: { type: 'url', max: 2048 },
      kinds: { type: 'array', of: { type: 'cid' }, min: 1, max: 32, unique: true },
      request: {
        type: 'object',
        fields: {
          method: { type: 'string', min: 1, max: 32 },
          target: { type: 'string', max: 4096 },
          cid: { type: 'cid' },
        },
        required: ['method', 'target'],
      },
    },
    required: ['url'],
  },
  scope: ['body.url', 'body.kinds'],
};

/** kinds/media.md: the most bytes of a picture in a feed, and of one always shown small. */
export const MAX_IMAGE_BYTES = 524_288;
export const MAX_AVATAR_BYTES = 131_072;
/** kinds/media.md: the most bytes of a file of captions. */
export const MAX_CAPTIONS_BYTES = 524_288;

/** kinds/media.md: whether a kind's files are for everyone, or encrypted (06 §3), as its records are for some alone. */
type Secrecy = 'public' | 'secret';

/** kinds/media.md: what every file says: where it is, its type, its hash, its size and, if it's encrypted, its secret. */
const fileFields = (secrecy: Secrecy, type: Type, size: Type): Record<string, Type> => ({
  url: { type: 'url', max: 2048 },
  type,
  cid: { type: 'cid' },
  size,
  ...(secrecy === 'public' ? {} : { secret: { type: 'key', role: ['file'] } }),
});
const fileRequired = (secrecy: Secrecy, ...more: string[]) => ['url', 'type', 'cid', 'size', ...(secrecy === 'secret' ? ['secret'] : []), ...more];

/** kinds/media.md: the same of an image, video or sound, of up to `max` bytes. */
const mediaFile = (secrecy: Secrecy, type: 'image' | 'video' | 'audio', max?: number): Record<string, Type> =>
  fileFields(secrecy, { type: 'string', max: 64, pattern: `${type}/[a-z0-9.+\\-]+` }, { type: 'integer', min: 1, ...(max === undefined ? {} : { max }) });
const PIXELS: Record<string, Type> = { width: { type: 'integer', min: 1 }, height: { type: 'integer', min: 1 } };
const DURATION: Type = { type: 'integer', min: 1 };
const ALT: Type = { type: 'string', max: 4000 };

/** kinds/fields.md: a BCP 47 tag (RFC 5646) in its usual case, so that equal ones are equal strings: a language, and perhaps a script, a region and variants. */
const LANGUAGE: Type = { type: 'string', max: 35, pattern: '[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*' };

/** kinds/design.md#storage-and-slots: a slot that is new each time, chosen at random. Its characters are those a URI takes as they are, so other records can name it. */
const RANDOM_SLOT: Type = { type: 'string', max: 128, pattern: '[A-Za-z0-9._~\\-]+' };

/** kinds/media.md: the words of a video or a sound, timed, a file for each language. */
const captions = (secrecy: Secrecy): Type => ({
  type: 'array',
  of: {
    type: 'object',
    fields: { language: LANGUAGE, ...fileFields(secrecy, { type: 'string', max: 64, pattern: 'text/[a-z0-9.+\\-]+' }, { type: 'integer', min: 1, max: MAX_CAPTIONS_BYTES }) },
    required: ['language', ...fileRequired(secrecy)],
  },
  min: 1,
  max: 32,
});

/** kinds/media.md: another copy of an image, larger, or of a video, smaller. */
const copyOf = (secrecy: Secrecy, type: 'image' | 'video'): Type => ({
  type: 'object',
  fields: { ...mediaFile(secrecy, type), ...PIXELS },
  required: fileRequired(secrecy, 'width', 'height'),
});

/** kinds/media.md: a picture small enough to load unasked. A ThumbHash is at least 17 bytes, 23 characters. */
const picture = (secrecy: Secrecy, max: number, more: Record<string, Type> = {}): Type => ({
  type: 'object',
  fields: { ...mediaFile(secrecy, 'image', max), ...PIXELS, thumbhash: { type: 'base64url', min: 23, max: 48 }, alt: ALT, ...more },
  required: fileRequired(secrecy, 'width', 'height', 'thumbhash'),
});

/** kinds/media.md: a picture always shown small: an avatar or an icon. */
const avatar = (secrecy: Secrecy): Type => picture(secrecy, MAX_AVATAR_BYTES);

/** kinds/media.md#custom-emoji: a custom emoji, shown as small as an avatar, with a name to write in its place, and so no ThumbHash or `alt`: letters, digits, `_` and `-`. */
const emoji = (secrecy: Secrecy): Type => ({
  type: 'object',
  fields: { ...mediaFile(secrecy, 'image', MAX_AVATAR_BYTES), ...PIXELS, name: { type: 'string', min: 1, max: 64, pattern: '[\\p{L}\\p{M}\\p{N}_\\-]+' } },
  required: fileRequired(secrecy, 'width', 'height', 'name'),
});

/** kinds/fields.md: the custom emoji a record's facets or reactions name, each by its `cid`. */
const EMOJIS: Type = { type: 'array', of: { type: 'ref', to: 'emoji' }, max: 32 };
/** The same of reactions, of which there are up to 16. */
const REACTION_EMOJIS: Type = { ...EMOJIS, max: 16 };

/** kinds/media.md: any other picture: a banner, a video's poster, or a post's image, with a larger copy to open. */
const image = (secrecy: Secrecy): Type => picture(secrecy, MAX_IMAGE_BYTES, { full: copyOf(secrecy, 'image') });

/** kinds/media.md: the media type of a file of any type, a site's among them (kinds/site.md#the-manifest). */
export const FILE_TYPE_PATTERN = '[a-z0-9!#$&^_.+\\-]+/[a-z0-9!#$&^_.+\\-]+';

/** kinds/media.md: a file attached to a post, an image, a video, a sound or any other file, its `variant` saying which. */
const media = (secrecy: Secrecy): Type => ({
  type: 'union',
  variants: {
    image: { type: 'ref', to: 'image' },
    video: {
      type: 'object',
      fields: {
        ...mediaFile(secrecy, 'video'),
        ...PIXELS,
        durationMs: DURATION,
        poster: { type: 'ref', to: 'image' },
        alt: ALT,
        renditions: { type: 'array', of: copyOf(secrecy, 'video'), min: 1, max: 8 },
        captions: captions(secrecy),
        loop: { type: 'boolean' },
      },
      required: fileRequired(secrecy, 'width', 'height', 'durationMs', 'poster'),
    },
    audio: {
      type: 'object',
      fields: { ...mediaFile(secrecy, 'audio'), durationMs: DURATION, alt: ALT, captions: captions(secrecy) },
      required: fileRequired(secrecy, 'durationMs'),
    },
    file: {
      type: 'object',
      fields: {
        ...fileFields(secrecy, { type: 'string', max: 255, pattern: FILE_TYPE_PATTERN }, { type: 'integer' }),
        name: { type: 'string', min: 1, max: 255 },
        alt: ALT,
      },
      required: fileRequired(secrecy, 'name'),
    },
  },
});

/** kinds/media.md#in-a-definition: a record's files, by whose `variant` it's found: what a feed of videos asks for. A path doesn't go through a `ref`, so the union is in the field. */
const MEDIA_FOUND: Type = { type: 'array', of: { ...media('public'), index: ['exact'] }, max: 20 };

/** kinds/fields.md: related web pages, each with what to call it. */
const LINKS: Type = {
  type: 'array',
  of: { type: 'object', fields: { url: { type: 'url', max: 2048 }, title: { type: 'string', min: 1, max: 128 } }, required: ['url'] },
  max: 16,
};

/** kinds/fields.md#labels: what a record's author says it is, to hide or mark it by. */
const LABELS: Type = { type: 'array', of: { type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*' }, max: 16, unique: true, index: ['exact'] };

/** kinds/linked-account.md: that its author has an account elsewhere, with what the account's key signed if that's what shows it (accounts.ts). */
export const LINKED_ACCOUNT_DEFINITION: Definition = {
  name: 'linked-account',
  slot: { type: 'cid', from: ['body.subject'] },
  body: {
    type: 'object',
    fields: {
      subject: { type: 'url', max: 2048, index: ['exact'] },
      proof: {
        type: 'object',
        fields: { signature: { type: 'string', min: 1, max: 16384 }, signed: { type: 'timestamp' }, until: { type: 'timestamp' } },
        required: ['signature', 'signed', 'until'],
      },
    },
    required: ['subject'],
  },
};

/** kinds/standing.md: what someone or something is in a place, in a word, as whoever decides there says. */
export const STANDING_DEFINITION: Definition = {
  name: 'standing',
  slot: { type: 'cid', from: ['body.place', 'body.subject'] },
  body: {
    type: 'object',
    fields: {
      place: { type: 'url', max: 2048, index: ['exact'] },
      subject: { type: 'url', max: 2048, index: ['exact'] },
      standing: { type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*', index: ['exact'] },
    },
    required: ['place', 'subject', 'standing'],
  },
};

/** kinds/account-check.md: what its author found when they checked whether an account is an identity's. */
export const ACCOUNT_CHECK_DEFINITION: Definition = {
  name: 'account-check',
  slot: { type: 'cid', from: ['body.identity', 'body.subject'] },
  expires: 'required',
  maxLifetime: 7_776_000,
  body: {
    type: 'object',
    fields: {
      identity: { type: 'identity', index: ['exact'] },
      subject: { type: 'url', max: 2048, index: ['exact'] },
      linked: { type: 'boolean' },
    },
    required: ['identity', 'subject', 'linked'],
  },
};

/** kinds/known-accounts.md: the accounts its author's client found to be someone's, for itself, to tell when they change. */
export const KNOWN_ACCOUNTS_DEFINITION: Definition = {
  name: 'known-accounts',
  slot: RANDOM_SLOT,
  readers: ['author'],
  body: {
    type: 'object',
    fields: {
      key: { type: 'cid' },
      known: {
        type: 'encrypted',
        key: 'body.key',
        of: {
          type: 'object',
          fields: {
            identity: { type: 'identity' },
            accounts: {
              type: 'array',
              of: { type: 'object', fields: { subject: { type: 'url', max: 2048 }, seen: { type: 'timestamp' } }, required: ['subject', 'seen'] },
              max: 64,
            },
          },
          required: ['identity', 'accounts'],
          open: true,
        },
      },
    },
    required: ['key', 'known'],
  },
};

/** kinds/payment-methods.md: how to pay someone, as URIs of each scheme's own, the one to use first first. */
export const PAYMENT_METHODS_DEFINITION: Definition = {
  name: 'payment-methods',
  slot: { type: 'string', max: 0 },
  body: {
    type: 'object',
    fields: {
      methods: { type: 'array', of: { type: 'url', max: 2048 }, min: 1, max: 16, unique: true },
    },
    required: ['methods'],
  },
};

/**
 * 11 §1: an identity's homes: the relays that each hold all the records it publishes and take what's meant for it, and
 * those that hold its files (14), if they aren't the same ones. Relays keep it with its author's key records.
 */
export const HOMES_DEFINITION: Definition = {
  name: 'homes',
  slot: { type: 'string', max: 0 },
  expires: 'forbidden',
  body: {
    type: 'object',
    fields: {
      relays: { type: 'array', of: { type: 'url', max: 512 }, min: 1, max: 3, unique: true },
    },
    required: ['relays'],
  },
};

/** kinds/site.md#mirrors: a URL with one `{sha256}` or `{cid}` in it, after the host. */
export const MIRROR_PATTERN = 'https://[a-z0-9.\\-]+(:[0-9]+)?/[!$-z|~]*\\{(cid|sha256)\\}[!$-z|~]*';

/** kinds/site.md: a static website, whose manifest lists its files (see sites.ts). */
export const SITE_DEFINITION: Definition = {
  name: 'site',
  slot: { type: 'string', max: 64, pattern: '([a-z0-9]+(-[a-z0-9]+)*)?' },
  types: { avatar: avatar('public') },
  body: {
    type: 'object',
    fields: {
      manifest: {
        type: 'object',
        fields: { cid: { type: 'cid', index: ['exact'] }, size: { type: 'integer', min: 1 } },
        required: ['cid', 'size'],
      },
      mirrors: { type: 'array', of: { type: 'string', max: 2048, pattern: MIRROR_PATTERN }, min: 1, max: 8, unique: true },
      title: { type: 'string', min: 1, max: 256, index: ['prefix', 'text'] },
      summary: { type: 'string', max: 1000, index: ['text'] },
      icon: { type: 'ref', to: 'avatar' },
      source: { type: 'url', max: 2048 },
      copiedFrom: { type: 'url', max: 2048, index: ['exact'] },
    },
    required: ['manifest', 'mirrors'],
  },
};

/**
 * 06 §1: encryption keys, one record each, at the CID that what's sealed to
 * them names. People encrypt to the one published last, so none is deleted or
 * expires, which would make an older one the last.
 */
export const ENCRYPTION_KEY_DEFINITION: Definition = {
  name: 'encryption-key',
  slot: { type: 'cid', from: ['author', 'body.publicKey'] },
  key: 'root',
  expires: 'forbidden',
  deleters: [],
  body: {
    type: 'object',
    fields: {
      publicKey: { type: 'key', role: ['encryption'] },
      revoked: { type: 'string', values: ['retired', 'compromised'], ratchet: true },
    },
    required: ['publicKey'],
  },
};

/** kinds/connection-message.md: a connection's messages, such as those between a client and a remote signer. `key` is the encryption key each side's first is sealed to (06 §2). */
export const CONNECTION_MESSAGE_DEFINITION: Definition = {
  name: 'connection-message',
  expires: 'required',
  maxLifetime: 86400,
  readers: ['body.to'],
  body: {
    type: 'object',
    fields: {
      to: { type: 'identity', index: ['exact'] },
      key: { type: 'cid' },
      ciphertext: { type: 'ciphertext' },
    },
    required: ['to', 'ciphertext'],
  },
};

/**
 * kinds/wrap.md: a wrap, one record sealed to one reader, by nobody, so that relays
 * see whom it's for and the record's kind, but not who sent it. `key` is the
 * encryption key it's sealed to (06 §2).
 */
export const WRAP_DEFINITION: Definition = {
  name: 'wrap',
  key: 'null',
  deleters: ['body.to'],
  readers: ['body.to'],
  body: {
    type: 'object',
    fields: {
      to: { type: 'identity', index: ['exact'] },
      kind: { type: 'cid', index: ['exact'] },
      key: { type: 'cid', index: ['exact'] },
      ciphertext: { type: 'sealed', to: 'body.to', key: 'body.key', kind: 'body.kind' },
    },
    required: ['to', 'kind', 'key', 'ciphertext'],
  },
};

/** 02 §5.2, kinds/fields.md: a URI that refers to something: a record's (02 §5.1), or a web page's, a Nostr event's, a book's. */
const URI: Type = { type: 'url', max: 2048, index: ['exact'] };

/**
 * 02 §5.2, kinds/fields.md: what a record says of the URIs its body names: of a record,
 * the id of the version seen; relays as hints; of an https URI, the protocol
 * it speaks; and of a web page, a preview (kinds/fields.md#previews), its `image` of the type a
 * kind names so. Not indexed.
 */
const REFS: Type = {
  type: 'array',
  of: {
    type: 'object',
    fields: {
      uri: { type: 'url', max: 2048 },
      id: { type: 'id' },
      relays: { type: 'array', of: { type: 'url', max: 2048 }, min: 1, max: 4, unique: true },
      protocol: { type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*' },
      title: { type: 'string', min: 1, max: 256 },
      summary: { type: 'string', max: 1000 },
      image: { type: 'ref', to: 'image' },
    },
    required: ['uri'],
  },
  max: 64,
};

/**
 * kinds/fields.md: who a record names, each by a URI: an Ankh identity, or an account
 * elsewhere (`nostr:npub1…`, an ActivityPub actor's id, a Bluesky DID). With
 * all else that a comment indexes, 128 are within 03 §7.6's 256 values.
 */
const MENTIONS: Type = { type: 'array', of: { type: 'url', max: 2048 }, max: 128, unique: true, index: ['exact'] };

/** The same of a profile, and of what someone does to one thing, which only its authors need to hear of. */
const FEW_MENTIONS: Type = { ...MENTIONS, max: 8 };

/** kinds/fields.md: a hashtag, lowercase and without its `#`: letters of any script with their marks, digits, `_`, and the signs that words are written with in some scripts. */
const TOPIC: Type = { type: 'string', max: 64, pattern: '[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+' };
const TOPICS: Type = { type: 'array', of: TOPIC, max: 32, unique: true, index: ['exact'] };

/**
 * kinds/fields.md#facets: a facet, which marks code points `start` to `end` of `content` as one
 * of its variants, or in some styles, or both. Open, so apps can add
 * features and styles without a new kind. Not indexed: `mentions` and `topics` are.
 */
const facet = (variants: Record<string, Type>): Type => ({
  type: 'object',
  fields: {
    start: { type: 'integer', max: 100000 },
    end: { type: 'integer', min: 1, max: 100000 },
    styles: { type: 'array', of: { type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*' }, min: 1, max: 8, unique: true },
    feature: { type: 'union', variants, open: true },
  },
  required: ['start', 'end'],
  requiredAny: [['styles', 'feature']],
});
const LINK: Type = { type: 'object', fields: { uri: { type: 'url', max: 2048 } }, required: ['uri'] };
const EMOJI_FACET: Type = { type: 'object', fields: { cid: { type: 'cid' } }, required: ['cid'] };

/** kinds/fields.md#facets: the facets of a post, a comment or a profile. */
const FACET: Type = facet({
  mention: { type: 'object', fields: { uri: { type: 'url', max: 2048 } }, required: ['uri'] },
  link: LINK,
  topic: { type: 'object', fields: { topic: TOPIC }, required: ['topic'] },
  emoji: EMOJI_FACET,
});

/** The same of what has no `topics`, such as a message in a room. */
const PLAIN_FACET: Type = facet({ mention: { type: 'object', fields: { uri: { type: 'url', max: 2048 } }, required: ['uri'] }, link: LINK, emoji: EMOJI_FACET });

const FACETS: Type = { type: 'array', of: { type: 'ref', to: 'facet' }, max: 256 };

/**
 * kinds/profile.md: profiles. Feeds load one for every author, so a bio mentions few.
 */
export const PROFILE_DEFINITION: Definition = {
  name: 'profile',
  slot: { type: 'string', max: 0 },
  types: { avatar: avatar('public'), image: image('public'), emoji: emoji('public'), facet: FACET },
  body: {
    type: 'object',
    fields: {
      name: { type: 'string', max: 256, index: ['prefix', 'text'] },
      avatar: { type: 'ref', to: 'avatar' },
      banner: { type: 'ref', to: 'image' },
      content: { type: 'string', max: 10000, index: ['text'] },
      mentions: FEW_MENTIONS,
      topics: TOPICS,
      emojis: { ...EMOJIS, max: 8 },
      facets: FACETS,
      links: LINKS,
      account: { type: 'url', max: 2048 },
      location: { type: 'string', max: 128 },
      labels: LABELS,
    },
    open: true,
  },
};

/** kinds/app.md#builds: what a build of an app runs on: a system, processors, and by its media type, what opens it. */
const BUILD: Record<string, Type> = {
  type: { type: 'string', max: 255, pattern: FILE_TYPE_PATTERN, index: ['exact'] },
  os: { type: 'string', max: 32, pattern: '[a-z0-9]+(-[a-z0-9]+)*', index: ['exact'] },
  arches: { type: 'array', of: { type: 'string', max: 32, pattern: '[a-z0-9]+(_[a-z0-9]+)*' }, min: 1, max: 8, unique: true, index: ['exact'] },
};

/** kinds/app.md: a program people use, what it runs on, and which kinds it opens. */
export const APP_DEFINITION: Definition = {
  name: 'app',
  slot: { type: 'string', min: 1, max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*' },
  types: { avatar: avatar('public'), image: image('public'), media: media('public') },
  body: {
    type: 'object',
    fields: {
      name: { type: 'string', min: 1, max: 256, index: ['prefix', 'text'] },
      summary: { type: 'string', max: 1000, index: ['text'] },
      content: { type: 'string', max: 100000, index: ['text'] },
      icon: { type: 'ref', to: 'avatar' },
      media: { type: 'array', of: { type: 'ref', to: 'media' }, max: 20 },
      topics: TOPICS,
      labels: LABELS,
      url: { type: 'url', max: 2048 },
      source: { type: 'url', max: 2048 },
      license: { type: 'string', min: 1, max: 256, index: ['exact'] },
      builds: { type: 'array', of: { type: 'object', fields: BUILD, required: ['type'] }, min: 1, max: 64, unique: true },
      opens: {
        type: 'array',
        of: {
          type: 'object',
          fields: {
            kinds: { type: 'array', of: { type: 'cid' }, min: 1, max: 64, unique: true, index: ['exact'] },
            url: { type: 'url', max: 2048 },
          },
          required: ['kinds', 'url'],
        },
        min: 1,
        max: 16,
      },
    },
    required: ['name'],
  },
};

/** kinds/app-release.md: one version of an app, with its files. One whose `state` is `withdrawn` stays so. */
export const APP_RELEASE_DEFINITION: Definition = {
  name: 'app-release',
  slot: { type: 'cid', from: ['body.app', 'body.version'] },
  body: {
    type: 'object',
    fields: {
      app: { type: 'address', index: ['exact'] },
      version: { type: 'string', max: 64, pattern: '[0-9A-Za-z]+([.+_\\-][0-9A-Za-z]+)*', index: ['exact'] },
      channel: { type: 'string', max: 64, pattern: '[a-z0-9]+([.\\-][a-z0-9]+)*', index: ['exact'] },
      content: { type: 'string', max: 100000, index: ['text'] },
      state: { type: 'string', values: ['withdrawn'], ratchet: true, index: ['exact'] },
      commit: { type: 'string', pattern: '[0-9a-f]{40}|[0-9a-f]{64}', index: ['exact'] },
      files: {
        type: 'array',
        of: {
          type: 'object',
          fields: {
            name: { type: 'string', min: 1, max: 255 },
            title: { type: 'string', min: 1, max: 128 },
            url: { type: 'url', max: 2048 },
            cid: { type: 'cid', index: ['exact'] },
            size: { type: 'integer', min: 1 },
            ...BUILD,
            minOs: { type: 'string', min: 1, max: 64 },
            appId: { type: 'string', min: 1, max: 256, index: ['exact'] },
            versionCode: { type: 'integer' },
            certificates: { type: 'array', of: { type: 'cid' }, min: 1, max: 8, unique: true },
          },
          required: ['name', 'url', 'cid', 'size', 'type'],
        },
        min: 1,
        max: 64,
        unique: true,
      },
    },
    required: ['app', 'version', 'channel', 'files'],
  },
};

/** kinds/mute.md: a person or a thread its author wants to see no more of. Its slot is random, as deletions show it. */
export const MUTE_DEFINITION: Definition = {
  name: 'mute',
  slot: RANDOM_SLOT,
  readers: ['author'],
  body: { type: 'object', fields: { subject: URI }, required: ['subject'] },
};

/** kinds/muted-words.md: the words and topics its author wants to see no more of, which only they can open. */
export const MUTED_WORDS_DEFINITION: Definition = {
  name: 'muted-words',
  slot: { type: 'string', max: 0 },
  readers: ['author'],
  body: {
    type: 'object',
    fields: {
      key: { type: 'cid' },
      muted: {
        type: 'encrypted',
        key: 'body.key',
        of: {
          type: 'object',
          fields: {
            words: { type: 'array', of: { type: 'string', min: 1, max: 256 }, max: 1000, unique: true },
            topics: { type: 'array', of: TOPIC, max: 1000, unique: true },
          },
          open: true,
        },
      },
    },
    required: ['key', 'muted'],
  },
};

/** kinds/report.md: asks those it's to, whom alone relays serve it to besides its author, to look at something. Its slot is random, as deletions show it. */
export const REPORT_DEFINITION: Definition = {
  name: 'report',
  slot: RANDOM_SLOT,
  readers: ['author', 'body.to'],
  body: {
    type: 'object',
    fields: {
      to: { type: 'array', of: { type: 'identity' }, min: 1, max: 16, unique: true, index: ['exact'] },
      subject: URI,
      reason: { type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*', index: ['exact'] },
      content: { type: 'string', max: 10000 },
      refs: {
        type: 'array',
        of: {
          type: 'object',
          // No previews, so what's reported isn't copied into it.
          fields: {
            uri: { type: 'url', max: 2048 },
            id: { type: 'id' },
            relays: { type: 'array', of: { type: 'url', max: 2048 }, min: 1, max: 4, unique: true },
            protocol: { type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*' },
          },
          required: ['uri'],
        },
        max: 64,
      },
    },
    required: ['to', 'subject', 'reason'],
  },
};

/** kinds/post.md: a short post, which starts a thread and answers nothing. */
export const POST_DEFINITION: Definition = {
  name: 'post',
  slot: RANDOM_SLOT,
  types: { image: image('public'), emoji: emoji('public'), facet: FACET },
  body: {
    type: 'object',
    fields: {
      content: { type: 'string', max: 100000, index: ['text'] },
      mentions: MENTIONS,
      topics: TOPICS,
      quote: URI,
      languages: { type: 'array', of: LANGUAGE, max: 8, unique: true, index: ['exact'] },
      labels: LABELS,
      media: MEDIA_FOUND,
      refs: REFS,
      emojis: EMOJIS,
      facets: FACETS,
    },
    required: ['content'],
    open: true,
  },
};

/**
 * kinds/comment.md: a comment on a record of any kind, or on something outside Ankh:
 * what it answers in `parent`, and every URI above it, the first of its
 * thread first and `parent` last, in `ancestors`; and how deep it is, 1 for
 * one that answers the first, in `depth`.
 */
export const COMMENT_DEFINITION: Definition = {
  name: 'comment',
  slot: RANDOM_SLOT,
  types: { image: image('public'), emoji: emoji('public'), facet: FACET },
  body: {
    type: 'object',
    fields: {
      content: { type: 'string', max: 100000, index: ['text'] },
      mentions: MENTIONS,
      topics: TOPICS,
      parent: URI,
      ancestors: { type: 'array', of: { type: 'url', max: 2048 }, min: 1, max: 32, unique: true, index: ['exact'] },
      depth: { type: 'integer', min: 1, index: ['exact', 'sort'] },
      quote: URI,
      languages: { type: 'array', of: LANGUAGE, max: 8, unique: true, index: ['exact'] },
      labels: LABELS,
      media: MEDIA_FOUND,
      refs: REFS,
      emojis: EMOJIS,
      facets: FACETS,
    },
    required: ['content', 'parent', 'ancestors', 'depth'],
    open: true,
  },
};

/**
 * kinds/reaction.md: an author's reactions to one thing, a record, a person or anything
 * else with a URI: each an emoji, or the `cid` of a custom one in `emojis`.
 */
export const REACTION_DEFINITION: Definition = {
  name: 'reaction',
  slot: { type: 'cid', from: ['body.subject'] },
  types: { image: image('public'), emoji: emoji('public') },
  body: {
    type: 'object',
    fields: {
      subject: URI,
      reactions: { type: 'array', of: { type: 'string', min: 1, max: 128 }, min: 1, max: 16, unique: true, index: ['exact'] },
      emojis: REACTION_EMOJIS,
      mentions: FEW_MENTIONS,
      refs: REFS,
    },
    required: ['subject', 'reactions'],
  },
};

/** kinds/repost.md: a repost of one thing, of whatever a reaction may be to. */
export const REPOST_DEFINITION: Definition = {
  name: 'repost',
  slot: { type: 'cid', from: ['body.subject'] },
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: { subject: URI, mentions: FEW_MENTIONS, refs: REFS },
    required: ['subject'],
  },
};

/** kinds/design.md#storage-and-slots: a slot its author names, of the characters a URI takes as they are. */
const NAMED_SLOT: Type = RANDOM_SLOT;

/** kinds/design.md#names: a word of an open list: lowercase letters and digits, in words joined by hyphens. */
const WORD: Type = { type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*' };

/** kinds/fields.md#references: the versions and relays of what a record names, without previews. */
const PLAIN_REFS: Type = (({ title: _t, summary: _s, image: _i, ...fields }) => ({ ...REFS, of: { ...REFS.of!, fields } }) as Type)(REFS.of!.fields!);

/** kinds/article.md: a text with a title, in Markdown. */
export const ARTICLE_DEFINITION: Definition = {
  name: 'article',
  slot: NAMED_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      title: { type: 'string', min: 1, max: 256, index: ['prefix', 'text'] },
      summary: { type: 'string', max: 1000, index: ['text'] },
      content: { type: 'string', max: 1000000, index: ['text'] },
      image: { type: 'ref', to: 'image' },
      mentions: MENTIONS,
      topics: TOPICS,
      languages: { type: 'array', of: LANGUAGE, max: 8, unique: true, index: ['exact'] },
      labels: LABELS,
      media: MEDIA_FOUND,
      refs: REFS,
    },
    required: ['title', 'content'],
    open: true,
  },
};

/** kinds/list.md: the most things on a list. */
const MAX_LIST_ITEMS = 1000;

/** kinds/list.md: a list of things with URIs, all in one record, in their order. */
export const LIST_DEFINITION: Definition = {
  name: 'list',
  slot: NAMED_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      name: { type: 'string', min: 1, max: 256, index: ['prefix', 'text'] },
      type: { ...WORD, index: ['exact'] },
      summary: { type: 'string', max: 1000, index: ['text'] },
      items: {
        type: 'array',
        of: { type: 'object', fields: { subject: URI, content: { type: 'string', min: 1, max: 1000, index: ['text'] } }, required: ['subject'] },
        max: MAX_LIST_ITEMS,
      },
      image: { type: 'ref', to: 'image' },
      topics: TOPICS,
      labels: LABELS,
      refs: { ...REFS, max: MAX_LIST_ITEMS },
    },
    required: ['name', 'type', 'items'],
  },
};

/** kinds/follow.md: that its author follows something with a URI. */
export const FOLLOW_DEFINITION: Definition = {
  name: 'follow',
  slot: { type: 'cid', from: ['body.subject'] },
  types: { image: image('public') },
  body: { type: 'object', fields: { subject: URI, refs: REFS }, required: ['subject'] },
};

/** kinds/private-follow.md: a follow that only its author and their relays see. Its slot is random, as deletions show it. */
export const PRIVATE_FOLLOW_DEFINITION: Definition = {
  name: 'private-follow',
  slot: RANDOM_SLOT,
  readers: ['author'],
  body: { type: 'object', fields: { subject: URI, refs: PLAIN_REFS }, required: ['subject'] },
};

/** kinds/label.md: what its author says, in public, of a person, a record or anything else with a URI. */
export const LABEL_DEFINITION: Definition = {
  name: 'label',
  slot: { type: 'cid', from: ['body.subject'] },
  body: {
    type: 'object',
    fields: {
      subject: URI,
      words: { type: 'array', of: WORD, min: 1, max: 16, unique: true, index: ['exact'] },
      content: { type: 'string', max: 10000, index: ['text'] },
      refs: PLAIN_REFS,
    },
    required: ['subject', 'words'],
  },
};

/** kinds/private-bookmark.md: something its author wants to find again, encrypted for them alone. */
export const PRIVATE_BOOKMARK_DEFINITION: Definition = {
  name: 'private-bookmark',
  slot: RANDOM_SLOT,
  readers: ['author'],
  body: {
    type: 'object',
    fields: {
      key: { type: 'cid' },
      bookmark: {
        type: 'encrypted',
        key: 'body.key',
        of: {
          type: 'object',
          fields: {
            subject: { type: 'url', max: 2048 },
            folder: { type: 'string', min: 1, max: 256 },
            title: { type: 'string', min: 1, max: 256 },
            content: { type: 'string', max: 10000 },
          },
          required: ['subject'],
          open: true,
        },
      },
    },
    required: ['key', 'bookmark'],
  },
};

/** kinds/draft.md: a record of any kind that isn't finished, encrypted for its author alone. */
export const DRAFT_DEFINITION: Definition = {
  name: 'draft',
  slot: RANDOM_SLOT,
  readers: ['author'],
  body: {
    type: 'object',
    fields: {
      key: { type: 'cid' },
      draft: {
        type: 'encrypted',
        key: 'body.key',
        of: {
          type: 'object',
          fields: {
            kind: { type: 'cid' },
            slot: { type: 'string', max: 512 },
            body: { type: 'object', fields: {}, open: true },
          },
          required: ['kind', 'body'],
          open: true,
        },
      },
    },
    required: ['key', 'draft'],
  },
};

/** kinds/poll.md: the most options a poll has. */
export const MAX_POLL_OPTIONS = 20;

/** kinds/poll.md: a question with answers to choose from. It's regular, so that nobody's vote comes to mean something else. */
export const POLL_DEFINITION: Definition = {
  name: 'poll',
  body: {
    type: 'object',
    fields: {
      content: { type: 'string', min: 1, max: 1000, index: ['text'] },
      options: { type: 'array', of: { type: 'string', min: 1, max: 200 }, min: 2, max: MAX_POLL_OPTIONS, unique: true },
      maxChoices: { type: 'integer', min: 1, max: MAX_POLL_OPTIONS },
      end: { type: 'timestamp', index: ['exact'] },
      languages: { type: 'array', of: LANGUAGE, max: 8, unique: true, index: ['exact'] },
    },
    required: ['content', 'options'],
  },
};

/** kinds/poll-vote.md: what someone chose in a poll, by the places of its options, from 0. */
export const POLL_VOTE_DEFINITION: Definition = {
  name: 'poll-vote',
  slot: { type: 'cid', from: ['body.subject'] },
  body: {
    type: 'object',
    fields: {
      subject: URI,
      choices: { type: 'array', of: { type: 'integer', max: MAX_POLL_OPTIONS - 1 }, min: 1, max: MAX_POLL_OPTIONS, unique: true, index: ['exact'] },
    },
    required: ['subject', 'choices'],
  },
};

/** kinds/calendar-event.md: something that happens at a time, or on whole days. */
export const CALENDAR_EVENT_DEFINITION: Definition = {
  name: 'calendar-event',
  slot: RANDOM_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      title: { type: 'string', min: 1, max: 256, index: ['prefix', 'text'] },
      summary: { type: 'string', max: 1000, index: ['text'] },
      content: { type: 'string', max: 100000, index: ['text'] },
      start: { type: 'timestamp', index: ['exact', 'sort'] },
      end: { type: 'timestamp', index: ['exact'] },
      allDay: { type: 'boolean', index: ['exact'] },
      timezone: { type: 'string', max: 64, pattern: '[A-Za-z0-9_+\\-]+(/[A-Za-z0-9_+\\-]+)*' },
      location: { type: 'string', min: 1, max: 512, index: ['text'] },
      geohash: { type: 'string', min: 1, max: 12, pattern: '[0-9b-hjkmnp-z]+', index: ['exact', 'prefix'] },
      links: LINKS,
      cancelled: { type: 'boolean', index: ['exact'] },
      image: { type: 'ref', to: 'image' },
      mentions: MENTIONS,
      topics: TOPICS,
      languages: { type: 'array', of: LANGUAGE, max: 8, unique: true, index: ['exact'] },
      labels: LABELS,
      media: MEDIA_FOUND,
      refs: REFS,
    },
    required: ['title', 'start'],
    open: true,
  },
};

/** kinds/rsvp.md: whether its author is coming to an event. */
export const RSVP_DEFINITION: Definition = {
  name: 'rsvp',
  slot: { type: 'cid', from: ['body.subject'] },
  body: {
    type: 'object',
    fields: {
      subject: URI,
      status: { type: 'string', values: ['accepted', 'tentative', 'declined'], index: ['exact'] },
      start: { type: 'timestamp', index: ['exact'] },
      content: { type: 'string', max: 10000, index: ['text'] },
      mentions: FEW_MENTIONS,
      refs: PLAIN_REFS,
    },
    required: ['subject', 'status'],
  },
};

/** kinds/fields.md: what a text is in, the main language first. */
const LANGUAGES: Type = { type: 'array', of: LANGUAGE, max: 8, unique: true, index: ['exact'] };
/** kinds/fields.md: the title of a work, and a sentence or two about it. */
const TITLE: Type = { type: 'string', min: 1, max: 256, index: ['prefix', 'text'] };
const SUMMARY: Type = { type: 'string', max: 1000, index: ['text'] };
/** Text about something, in Markdown (kinds/article.md#the-text). */
const MARKDOWN: Type = { type: 'string', max: 100000, index: ['text'] };
/** kinds/fields.md: a place, in words and on a map. */
const PLACE: Record<string, Type> = {
  location: { type: 'string', min: 1, max: 512, index: ['text'] },
  geohash: { type: 'string', min: 1, max: 12, pattern: '[0-9b-hjkmnp-z]+', index: ['exact', 'prefix'] },
};
const LICENSE: Type = { type: 'string', min: 1, max: 256, index: ['exact'] };
const CURRENCY: Type = { type: 'string', min: 1, max: 256, index: ['exact'] };
/** kinds/fields.md#money: how much, and of what, each worth nothing without the other. */
const money = (min?: number, more: Record<string, Type> = {}): Type => ({
  type: 'object',
  fields: { amount: { type: 'integer', ...(min === undefined ? {} : { min }), index: ['exact', 'sort'] }, currency: CURRENCY, ...more },
  required: ['amount', 'currency'],
});

/** kinds/fields.md#credits: who made a work or is in it, by name, and by URI if they have one. */
const CREDITS: Type = {
  type: 'array',
  of: {
    type: 'object',
    fields: {
      name: { type: 'string', min: 1, max: 256, index: ['prefix', 'text'] },
      role: WORD,
      uri: URI,
    },
    required: ['name'],
  },
  max: 32,
};
/** What a work with credits mentions: fewer than a post may, as names are indexed too (03 §7.6). */
const WORK_MENTIONS: Type = { ...MENTIONS, max: 64 };

/** kinds/fields.md#identifiers: what a thing is known by elsewhere, as URIs. */
const IDENTIFIERS: Type = { type: 'array', of: { type: 'url', max: 2048 }, max: 16, unique: true, index: ['exact'] };

/** kinds/topic-follow.md: a topic its author wants to read about, known to them and their relays. Its slot is random, as deletions show it. */
export const TOPIC_FOLLOW_DEFINITION: Definition = {
  name: 'topic-follow',
  slot: RANDOM_SLOT,
  readers: ['author'],
  body: { type: 'object', fields: { topic: { ...TOPIC, index: ['exact'] } }, required: ['topic'] },
};

/** kinds/user-status.md: what its author is doing now. It always ends. */
export const USER_STATUS_DEFINITION: Definition = {
  name: 'user-status',
  slot: WORD,
  expires: 'required',
  maxLifetime: 2_592_000,
  types: { image: image('public'), emoji: emoji('public'), facet: facet({ link: LINK, emoji: EMOJI_FACET }) },
  body: {
    type: 'object',
    fields: {
      content: { type: 'string', max: 256, index: ['text'] },
      quote: URI,
      emojis: { ...EMOJIS, max: 8 },
      facets: { ...FACETS, max: 32 },
      refs: REFS,
    },
    required: ['content'],
  },
};

/** kinds/highlight.md: a passage of something, picked out by its author. */
export const HIGHLIGHT_DEFINITION: Definition = {
  name: 'highlight',
  slot: RANDOM_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      quote: URI,
      passage: { type: 'string', min: 1, max: 10000, index: ['text'] },
      before: { type: 'string', min: 1, max: 256 },
      after: { type: 'string', min: 1, max: 256 },
      startMs: { type: 'integer' },
      endMs: { type: 'integer', min: 1 },
      content: { type: 'string', max: 10000, index: ['text'] },
      mentions: FEW_MENTIONS,
      topics: TOPICS,
      languages: LANGUAGES,
      labels: LABELS,
      refs: REFS,
    },
    required: ['quote'],
    requiredAny: [['passage', 'startMs']],
  },
};

/** kinds/emoji-pack.md: the most custom emoji in a pack, so that a record of them is within what relays often take (10 §1.1). */
export const MAX_PACK_EMOJIS = 200;

/** kinds/emoji-pack.md: custom emoji to pick from, all in one record. Their `cid` is indexed, so a pack is found by an emoji seen elsewhere. */
export const EMOJI_PACK_DEFINITION: Definition = {
  name: 'emoji-pack',
  slot: NAMED_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      name: TITLE,
      emojis: {
        type: 'array',
        of: (({ fields, ...type }: Type): Type => ({ type: type.type, fields: { ...fields, cid: { type: 'cid', index: ['exact'] }, name: { ...fields!.name!, index: ['text'] } }, required: type.required }))(emoji('public')),
        min: 1,
        max: MAX_PACK_EMOJIS,
      },
      summary: SUMMARY,
      image: { type: 'ref', to: 'image' },
      links: LINKS,
      license: LICENSE,
      topics: TOPICS,
      labels: LABELS,
    },
    required: ['name', 'emojis'],
  },
};

/** kinds/quick-reactions.md: the reactions its author wants at hand, which only they can open. */
export const QUICK_REACTIONS_DEFINITION: Definition = {
  name: 'quick-reactions',
  slot: { type: 'string', max: 0 },
  readers: ['author'],
  types: { emoji: emoji('public') },
  body: {
    type: 'object',
    fields: {
      key: { type: 'cid' },
      quick: {
        type: 'encrypted',
        key: 'body.key',
        of: {
          type: 'object',
          fields: {
            reactions: { type: 'array', of: { type: 'string', min: 1, max: 128 }, max: 32, unique: true },
            emojis: EMOJIS,
          },
          required: ['reactions'],
          open: true,
        },
      },
    },
    required: ['key', 'quick'],
  },
};

/** kinds/badge.md: something its author awards: what it's called, looks like and is for. */
export const BADGE_DEFINITION: Definition = {
  name: 'badge',
  slot: NAMED_SLOT,
  types: { avatar: avatar('public'), image: image('public') },
  body: {
    type: 'object',
    fields: {
      name: TITLE,
      icon: { type: 'ref', to: 'avatar' },
      image: { type: 'ref', to: 'image' },
      summary: SUMMARY,
      content: MARKDOWN,
      labels: LABELS,
    },
    required: ['name', 'icon'],
  },
};

/** kinds/badge-award.md: that someone has earned a badge, as its author says. One for each of them, so each can be taken back. */
export const BADGE_AWARD_DEFINITION: Definition = {
  name: 'badge-award',
  slot: { type: 'cid', from: ['body.badge', 'body.recipient'] },
  body: {
    type: 'object',
    fields: {
      badge: { type: 'address', index: ['exact'] },
      recipient: URI,
      content: { type: 'string', max: 10000, index: ['text'] },
      mentions: FEW_MENTIONS,
      refs: PLAIN_REFS,
    },
    required: ['badge', 'recipient'],
  },
};

/** kinds/live-stream.md: something shown live. It's on until `liveUntil`, which whatever sends it keeps putting off. */
export const LIVE_STREAM_DEFINITION: Definition = {
  name: 'live-stream',
  slot: RANDOM_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      title: TITLE,
      start: { type: 'timestamp', index: ['exact', 'sort'] },
      liveUntil: { type: 'timestamp', index: ['exact'] },
      end: { type: 'timestamp', index: ['exact'] },
      streams: {
        type: 'array',
        of: { type: 'object', fields: { url: { type: 'url', max: 2048 }, type: { type: 'string', max: 255, pattern: FILE_TYPE_PATTERN } }, required: ['url', 'type'] },
        min: 1,
        max: 8,
      },
      recording: { type: 'url', max: 2048 },
      viewers: { type: 'integer' },
      summary: SUMMARY,
      content: MARKDOWN,
      image: { type: 'ref', to: 'image' },
      links: LINKS,
      mentions: MENTIONS,
      topics: TOPICS,
      languages: LANGUAGES,
      labels: LABELS,
      refs: REFS,
    },
    required: ['title', 'start'],
    open: true,
  },
};

/** kinds/live-chat-message.md: something said in a live stream's chat. */
export const LIVE_CHAT_MESSAGE_DEFINITION: Definition = {
  name: 'live-chat-message',
  slot: RANDOM_SLOT,
  types: { emoji: emoji('public'), facet: PLAIN_FACET },
  body: {
    type: 'object',
    fields: {
      stream: { type: 'address', index: ['exact'] },
      content: { type: 'string', min: 1, max: 2000, index: ['text'] },
      parent: URI,
      mentions: FEW_MENTIONS,
      emojis: EMOJIS,
      facets: { ...FACETS, max: 64 },
      refs: PLAIN_REFS,
    },
    required: ['stream', 'content'],
  },
};

/** kinds/media.md: a sound and a video, as fields of their own. */
const AUDIO: Type = media('public').variants!.audio!;
const VIDEO: Type = media('public').variants!.video!;

/** Music's `audio`. Its `cid` is indexed, so a song by itself and the album it's on are found from each other. */
const MUSIC: Type = { ...AUDIO, fields: { ...AUDIO.fields, cid: { type: 'cid', index: ['exact'] } } };

/** kinds/music-track.md: a song, or another piece of music, that came out by itself. */
export const MUSIC_TRACK_DEFINITION: Definition = {
  name: 'music-track',
  slot: RANDOM_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      title: TITLE,
      credits: { ...CREDITS, min: 1 },
      audio: MUSIC,
      image: { type: 'ref', to: 'image' },
      content: MARKDOWN,
      released: { type: 'timestamp', index: ['exact', 'sort'] },
      identifiers: IDENTIFIERS,
      license: LICENSE,
      links: LINKS,
      mentions: WORK_MENTIONS,
      topics: TOPICS,
      languages: LANGUAGES,
      labels: LABELS,
    },
    required: ['title', 'credits', 'audio'],
    open: true,
  },
};

/** kinds/album.md: songs that came out together, all in one record, in their order. */
export const ALBUM_DEFINITION: Definition = {
  name: 'album',
  slot: NAMED_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      title: TITLE,
      credits: { ...CREDITS, min: 1 },
      tracks: {
        type: 'array',
        of: {
          type: 'object',
          fields: { title: TITLE, audio: MUSIC, credits: { ...CREDITS, min: 1 }, identifiers: IDENTIFIERS, labels: LABELS },
          required: ['title', 'audio'],
        },
        min: 1,
        max: 200,
      },
      image: { type: 'ref', to: 'image' },
      content: MARKDOWN,
      released: { type: 'timestamp', index: ['exact', 'sort'] },
      identifiers: IDENTIFIERS,
      license: LICENSE,
      links: LINKS,
      mentions: WORK_MENTIONS,
      topics: TOPICS,
      languages: LANGUAGES,
      labels: LABELS,
    },
    required: ['title', 'credits', 'tracks'],
    open: true,
  },
};

/** kinds/podcast.md: a podcast: what it is, and nothing that an episode changes. */
export const PODCAST_DEFINITION: Definition = {
  name: 'podcast',
  slot: NAMED_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      title: TITLE,
      image: { type: 'ref', to: 'image' },
      summary: SUMMARY,
      content: MARKDOWN,
      credits: CREDITS,
      identifiers: IDENTIFIERS,
      links: LINKS,
      mentions: WORK_MENTIONS,
      topics: TOPICS,
      languages: LANGUAGES,
      labels: LABELS,
    },
    required: ['title', 'image'],
    open: true,
  },
};

/** kinds/podcast-episode.md: one episode of a podcast, or a trailer for it, to hear or to watch. */
export const PODCAST_EPISODE_DEFINITION: Definition = {
  name: 'podcast-episode',
  slot: RANDOM_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      podcast: { type: 'address', index: ['exact'] },
      title: TITLE,
      audio: AUDIO,
      video: VIDEO,
      type: { ...WORD, index: ['exact'] },
      season: { type: 'integer', min: 1, index: ['exact', 'sort'] },
      number: { type: 'integer', index: ['exact', 'sort'] },
      chapters: {
        type: 'array',
        of: { type: 'object', fields: { startMs: { type: 'integer' }, title: { type: 'string', min: 1, max: 256 }, url: { type: 'url', max: 2048 } }, required: ['startMs', 'title'] },
        min: 1,
        max: 200,
      },
      summary: SUMMARY,
      content: MARKDOWN,
      image: { type: 'ref', to: 'image' },
      credits: CREDITS,
      identifiers: IDENTIFIERS,
      links: LINKS,
      mentions: WORK_MENTIONS,
      topics: TOPICS,
      languages: LANGUAGES,
      labels: LABELS,
    },
    required: ['podcast', 'title'],
    requiredAny: [['audio', 'video']],
    open: true,
  },
};

/** kinds/publication.md: a book, an issue of a magazine, a paper, a comic: a work with pages, and its files. */
export const PUBLICATION_DEFINITION: Definition = {
  name: 'publication',
  slot: NAMED_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      title: TITLE,
      credits: CREDITS,
      files: {
        type: 'array',
        of: {
          type: 'object',
          fields: { ...fileFields('public', { type: 'string', max: 255, pattern: FILE_TYPE_PATTERN }, { type: 'integer', min: 1 }), name: { type: 'string', min: 1, max: 255 } },
          required: fileRequired('public', 'name'),
        },
        min: 1,
        max: 16,
      },
      image: { type: 'ref', to: 'image' },
      summary: SUMMARY,
      content: MARKDOWN,
      released: { type: 'timestamp', index: ['exact', 'sort'] },
      identifiers: IDENTIFIERS,
      license: LICENSE,
      links: LINKS,
      mentions: WORK_MENTIONS,
      topics: TOPICS,
      languages: LANGUAGES,
      labels: LABELS,
    },
    required: ['title'],
    open: true,
  },
};

/** kinds/torrent.md: files that people share by BitTorrent. */
export const TORRENT_DEFINITION: Definition = {
  name: 'torrent',
  slot: { type: 'cid', from: ['body.infoHashes'] },
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      title: TITLE,
      infoHashes: { type: 'array', of: { type: 'string', pattern: '[0-9a-f]{40}|[0-9a-f]{64}' }, min: 1, max: 2, unique: true, index: ['exact'] },
      size: { type: 'integer', min: 1 },
      files: { type: 'array', of: { type: 'object', fields: { path: { type: 'string', min: 1, max: 1024 }, size: { type: 'integer' } }, required: ['path', 'size'] }, min: 1, max: 500 },
      trackers: { type: 'array', of: { type: 'url', max: 2048 }, max: 32, unique: true },
      torrentFile: { type: 'object', fields: { url: { type: 'url', max: 2048 }, cid: { type: 'cid' }, size: { type: 'integer', min: 1 } }, required: ['url', 'cid', 'size'] },
      content: MARKDOWN,
      image: { type: 'ref', to: 'image' },
      identifiers: IDENTIFIERS,
      license: LICENSE,
      links: LINKS,
      topics: TOPICS,
      languages: LANGUAGES,
      labels: LABELS,
    },
    required: ['title', 'infoHashes'],
  },
};

/** kinds/review.md: what someone thinks of one thing, with or without a rating, in half stars. */
export const REVIEW_DEFINITION: Definition = {
  name: 'review',
  slot: { type: 'cid', from: ['body.subject'] },
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      subject: URI,
      rating: { type: 'integer', min: 1, max: 10, index: ['exact', 'sort'] },
      content: MARKDOWN,
      media: MEDIA_FOUND,
      mentions: FEW_MENTIONS,
      languages: LANGUAGES,
      labels: LABELS,
      refs: REFS,
    },
    required: ['subject'],
    requiredAny: [['rating', 'content']],
  },
};

/** kinds/classified-ad.md: something offered or wanted: a thing, a room, work. */
export const CLASSIFIED_AD_DEFINITION: Definition = {
  name: 'classified-ad',
  slot: RANDOM_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      title: TITLE,
      type: { ...WORD, index: ['exact'] },
      content: MARKDOWN,
      media: MEDIA_FOUND,
      price: money(undefined, { per: { type: 'string', values: ['hour', 'day', 'week', 'month', 'year'], index: ['exact'] } }),
      condition: { ...WORD, index: ['exact'] },
      state: { type: 'string', values: ['reserved', 'closed'], index: ['exact'] },
      ...PLACE,
      links: LINKS,
      topics: TOPICS,
      languages: LANGUAGES,
      labels: LABELS,
    },
    required: ['title', 'type'],
    open: true,
  },
};

/** kinds/fundraiser.md: what someone is raising money for. */
export const FUNDRAISER_DEFINITION: Definition = {
  name: 'fundraiser',
  slot: NAMED_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      title: TITLE,
      summary: SUMMARY,
      content: MARKDOWN,
      goal: money(1),
      end: { type: 'timestamp', index: ['exact', 'sort'] },
      methods: { type: 'array', of: { type: 'url', max: 2048 }, min: 1, max: 16, unique: true },
      image: { type: 'ref', to: 'image' },
      media: MEDIA_FOUND,
      ...PLACE,
      links: LINKS,
      mentions: MENTIONS,
      topics: TOPICS,
      languages: LANGUAGES,
      labels: LABELS,
      refs: REFS,
    },
    required: ['title'],
    open: true,
  },
};

/** kinds/tip.md: that its author paid someone, by whatever means. It's regular, as a payment is made once. */
export const TIP_DEFINITION: Definition = {
  name: 'tip',
  body: {
    type: 'object',
    fields: {
      subject: URI,
      recipient: URI,
      paid: money(1),
      method: { ...WORD, index: ['exact'] },
      transaction: { type: 'string', min: 1, max: 512, index: ['exact'] },
      proof: { type: 'string', min: 1, max: 10000 },
      content: { type: 'string', max: 10000, index: ['text'] },
      mentions: FEW_MENTIONS,
      refs: PLAIN_REFS,
    },
    required: ['subject', 'recipient', 'paid'],
  },
};

/** kinds/room.md: the bytes of a room's secret or locator, 32, in base64url: 43 characters. */
const LOCATOR: Type = { type: 'string', pattern: '[A-Za-z0-9_\\-]{43}' };

/**
 * kinds/room.md: a room, a conversation of up to 64 people: who is in it, and
 * the secret that opens it. It goes to each of them in a wrap, never published
 * by itself. Its slot is made from who is in it, so the same people's rooms have
 * the same one, whoever made them.
 */
export const ROOM_DEFINITION: Definition = {
  name: 'room',
  slot: { type: 'cid', from: ['body.members'] },
  publish: 'refuse',
  expires: 'forbidden',
  readers: ['body.members'],
  types: { avatar: avatar('secret') },
  body: {
    type: 'object',
    fields: {
      secret: { type: 'base64url', min: 43, max: 43 },
      members: { type: 'array', of: { type: 'identity' }, min: 1, max: 64, unique: true, index: ['exact'] },
      relays: { type: 'array', of: { type: 'url', max: 2048 }, min: 1, max: 3, unique: true },
      name: { type: 'string', min: 1, max: 128 },
      avatar: { type: 'ref', to: 'avatar' },
    },
    required: ['secret', 'members', 'relays'],
    open: true,
  },
};

/**
 * kinds/room-record.md: what relays see of anything said in a room: a record
 * by nobody, found only by who knows its room's locator, holding a signed one.
 */
export const ROOM_RECORD_DEFINITION: Definition = {
  name: 'room-record',
  key: 'null',
  deleters: ['body.deleter'],
  unlisted: 'body.locator',
  body: {
    type: 'object',
    fields: {
      locator: { ...LOCATOR, index: ['exact'] },
      deleter: { type: 'identity' },
      ciphertext: { type: 'ciphertext' },
    },
    required: ['locator', 'ciphertext'],
  },
};

/** kinds/connection-request.md: what an app that shows a pairing URI asks for, encrypted under the URI's secret, and found only by who has it. */
export const CONNECTION_REQUEST_DEFINITION: Definition = {
  name: 'connection-request',
  expires: 'required',
  maxLifetime: 86400,
  unlisted: 'body.locator',
  body: {
    type: 'object',
    fields: {
      locator: { ...LOCATOR, index: ['exact'] },
      ciphertext: { type: 'ciphertext' },
    },
    required: ['locator', 'ciphertext'],
  },
};

/** kinds/message.md: a message in a room. A later version is an edit, and one whose `state` is `deleted` is the last. */
export const MESSAGE_DEFINITION: Definition = {
  name: 'message',
  slot: RANDOM_SLOT,
  publish: 'refuse',
  types: {
    image: image('secret'),
    media: media('secret'),
    emoji: emoji('secret'),
    facet: PLAIN_FACET,
  },
  body: {
    type: 'object',
    fields: {
      locator: LOCATOR,
      content: { type: 'string', max: 100000 },
      state: { type: 'string', values: ['deleted'], ratchet: true },
      parent: { type: 'url', max: 2048 },
      mentions: { type: 'array', of: { type: 'url', max: 2048 }, max: 64, unique: true },
      media: { type: 'array', of: { type: 'ref', to: 'media' }, max: 20 },
      refs: REFS,
      emojis: EMOJIS,
      facets: FACETS,
    },
    required: ['locator', 'content'],
    open: true,
  },
};

/** kinds/message-reaction.md: someone's reactions to one message in a room. None takes them back. */
export const MESSAGE_REACTION_DEFINITION: Definition = {
  name: 'message-reaction',
  slot: { type: 'cid', from: ['body.subject'] },
  publish: 'refuse',
  types: { emoji: emoji('secret') },
  body: {
    type: 'object',
    fields: {
      locator: LOCATOR,
      subject: { type: 'url', max: 2048 },
      reactions: { type: 'array', of: { type: 'string', min: 1, max: 128 }, max: 16, unique: true },
      emojis: REACTION_EMOJIS,
    },
    required: ['locator', 'subject', 'reactions'],
  },
};

/** kinds/repository.md: the name of an object of Git's, by SHA-1 or SHA-256. */
export const GIT_OBJECT_PATTERN = '[0-9a-f]{40}|[0-9a-f]{64}';
const COMMIT: Type = { type: 'string', pattern: GIT_OBJECT_PATTERN, index: ['exact'] };
/** kinds/repository.md: a repository's name, which is its slot, and its state's. */
const REPOSITORY_SLOT: Type = { type: 'string', min: 1, max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*' };
/** kinds/site.md#mirrors: where files are, by their hashes. */
const MIRRORS: Type = { type: 'array', of: { type: 'string', max: 2048, pattern: MIRROR_PATTERN }, min: 1, max: 8, unique: true };

/** kinds/repository.md: a Git repository: what it is, and nothing that a push changes. */
export const REPOSITORY_DEFINITION: Definition = {
  name: 'repository',
  slot: REPOSITORY_SLOT,
  body: {
    type: 'object',
    fields: {
      name: { type: 'string', min: 1, max: 256, index: ['prefix', 'text'] },
      summary: { type: 'string', max: 1000, index: ['text'] },
      topics: TOPICS,
      labels: LABELS,
      url: { type: 'url', max: 2048 },
      license: { type: 'string', min: 1, max: 256, index: ['exact'] },
      clone: { type: 'array', of: { type: 'url', max: 2048 }, min: 1, max: 8, unique: true },
      firstCommit: COMMIT,
      copiedFrom: { type: 'url', max: 2048, index: ['exact'] },
    },
    required: ['name'],
  },
};

/** kinds/repository-state.md: where a repository's branches and tags are, and its packs, in a manifest (see git.ts). */
export const REPOSITORY_STATE_DEFINITION: Definition = {
  name: 'repository-state',
  slot: REPOSITORY_SLOT,
  body: {
    type: 'object',
    fields: {
      manifest: {
        type: 'object',
        fields: { cid: { type: 'cid', index: ['exact'] }, size: { type: 'integer', min: 1 } },
        required: ['cid', 'size'],
      },
      mirrors: MIRRORS,
      commit: COMMIT,
    },
    required: ['manifest', 'mirrors'],
  },
};

/** kinds/container-image.md: an image's name and its tag, as OCI's registries have them. */
export const IMAGE_NAME_PATTERN = '[a-z0-9]+((\\.|_|__|-+)[a-z0-9]+)*(/[a-z0-9]+((\\.|_|__|-+)[a-z0-9]+)*)*';
export const MAX_IMAGE_NAME = 128;
export const IMAGE_TAG_PATTERN = '[A-Za-z0-9_][A-Za-z0-9_.\\-]*';
export const MAX_IMAGE_TAG = 128;

/** kinds/container-image.md: what a name and tag of a container's image stand for: a manifest of OCI's (see containers.ts). */
export const CONTAINER_IMAGE_DEFINITION: Definition = {
  name: 'container-image',
  slot: { type: 'cid', from: ['body.name', 'body.tag'] },
  body: {
    type: 'object',
    fields: {
      name: { type: 'string', max: MAX_IMAGE_NAME, pattern: IMAGE_NAME_PATTERN, index: ['exact', 'prefix'] },
      tag: { type: 'string', max: MAX_IMAGE_TAG, pattern: IMAGE_TAG_PATTERN, index: ['exact'] },
      manifest: {
        type: 'object',
        fields: {
          cid: { type: 'cid', index: ['exact'] },
          size: { type: 'integer', min: 1 },
          type: { type: 'string', max: 255, pattern: FILE_TYPE_PATTERN },
        },
        required: ['cid', 'size', 'type'],
      },
      mirrors: MIRRORS,
      summary: { type: 'string', max: 1000, index: ['text'] },
      source: { type: 'url', max: 2048, index: ['exact'] },
    },
    required: ['name', 'tag', 'manifest', 'mirrors'],
  },
};

/** What an issue and a pull request both say (kinds/issue.md). */
const ISSUE_FIELDS: Record<string, Type> = {
  repository: { type: 'address', index: ['exact'] },
  title: { type: 'string', min: 1, max: 256, index: ['prefix', 'text'] },
  content: { type: 'string', max: 100000, index: ['text'] },
  mentions: MENTIONS,
  topics: TOPICS,
  media: MEDIA_FOUND,
  refs: REFS,
  withdrawn: { type: 'boolean', index: ['exact'] },
};

/** kinds/issue.md: something to do or discuss about a repository. */
export const ISSUE_DEFINITION: Definition = {
  name: 'issue',
  slot: RANDOM_SLOT,
  types: { image: image('public') },
  body: { type: 'object', fields: ISSUE_FIELDS, required: ['repository', 'title', 'content'] },
};

/** kinds/pull-request.md: commits for a repository to take, in packs of their own. */
export const PULL_REQUEST_DEFINITION: Definition = {
  name: 'pull-request',
  slot: RANDOM_SLOT,
  types: { image: image('public') },
  body: {
    type: 'object',
    fields: {
      ...ISSUE_FIELDS,
      draft: { type: 'boolean', index: ['exact'] },
      branch: { type: 'string', min: 1, max: 255, index: ['exact'] },
      base: COMMIT,
      commit: COMMIT,
      packs: {
        type: 'array',
        of: {
          type: 'object',
          fields: { cid: { type: 'cid' }, size: { type: 'integer', min: 1 } },
          required: ['cid', 'size'],
        },
        min: 1,
        max: 64,
        unique: true,
      },
      mirrors: MIRRORS,
    },
    required: ['repository', 'title', 'content', 'branch', 'base', 'commit'],
  },
};

/** kinds/issue-status.md: what became of an issue or a pull request, as its repository's author says. */
export const ISSUE_STATUS_DEFINITION: Definition = {
  name: 'issue-status',
  slot: { type: 'cid', from: ['body.subject'] },
  body: {
    type: 'object',
    fields: {
      subject: URI,
      repository: { type: 'address', index: ['exact'] },
      status: { type: 'string', values: ['open', 'closed', 'merged'], index: ['exact'] },
      commit: COMMIT,
      topics: TOPICS,
      mentions: MENTIONS,
    },
    required: ['subject', 'repository', 'status'],
  },
};

/** 03 §2: a kind's id, the CID of its definition. */
export function kindOf(definition: Definition): string {
  return cidOf(definition as unknown as Record<string, unknown>);
}

/** The protocol's own kinds (03 §9). */
export const SIGNING_KEY_KIND = kindOf(SIGNING_KEY_DEFINITION);
export const ENCRYPTION_KEY_KIND = kindOf(ENCRYPTION_KEY_DEFINITION);
export const DELETION_KIND = kindOf(DELETION_DEFINITION);
export const ERASURE_KIND = kindOf(ERASURE_DEFINITION);
export const AUTH_KIND = kindOf(AUTH_DEFINITION);
export const HOMES_KIND = kindOf(HOMES_DEFINITION);

/** The standard kinds, which nothing in the protocol depends on (kinds/README.md). */
export const PROFILE_KIND = kindOf(PROFILE_DEFINITION);
export const USER_STATUS_KIND = kindOf(USER_STATUS_DEFINITION);
export const FOLLOW_KIND = kindOf(FOLLOW_DEFINITION);
export const PRIVATE_FOLLOW_KIND = kindOf(PRIVATE_FOLLOW_DEFINITION);
export const TOPIC_FOLLOW_KIND = kindOf(TOPIC_FOLLOW_DEFINITION);
export const MUTE_KIND = kindOf(MUTE_DEFINITION);
export const MUTED_WORDS_KIND = kindOf(MUTED_WORDS_DEFINITION);
export const REPORT_KIND = kindOf(REPORT_DEFINITION);
export const STANDING_KIND = kindOf(STANDING_DEFINITION);
export const LABEL_KIND = kindOf(LABEL_DEFINITION);
export const POST_KIND = kindOf(POST_DEFINITION);
export const HIGHLIGHT_KIND = kindOf(HIGHLIGHT_DEFINITION);
export const ARTICLE_KIND = kindOf(ARTICLE_DEFINITION);
export const COMMENT_KIND = kindOf(COMMENT_DEFINITION);
export const REACTION_KIND = kindOf(REACTION_DEFINITION);
export const REPOST_KIND = kindOf(REPOST_DEFINITION);
export const EMOJI_PACK_KIND = kindOf(EMOJI_PACK_DEFINITION);
export const QUICK_REACTIONS_KIND = kindOf(QUICK_REACTIONS_DEFINITION);
export const LIST_KIND = kindOf(LIST_DEFINITION);
export const BADGE_KIND = kindOf(BADGE_DEFINITION);
export const BADGE_AWARD_KIND = kindOf(BADGE_AWARD_DEFINITION);
export const PRIVATE_BOOKMARK_KIND = kindOf(PRIVATE_BOOKMARK_DEFINITION);
export const DRAFT_KIND = kindOf(DRAFT_DEFINITION);
export const POLL_KIND = kindOf(POLL_DEFINITION);
export const POLL_VOTE_KIND = kindOf(POLL_VOTE_DEFINITION);
export const CALENDAR_EVENT_KIND = kindOf(CALENDAR_EVENT_DEFINITION);
export const RSVP_KIND = kindOf(RSVP_DEFINITION);
export const LIVE_STREAM_KIND = kindOf(LIVE_STREAM_DEFINITION);
export const LIVE_CHAT_MESSAGE_KIND = kindOf(LIVE_CHAT_MESSAGE_DEFINITION);
export const MUSIC_TRACK_KIND = kindOf(MUSIC_TRACK_DEFINITION);
export const ALBUM_KIND = kindOf(ALBUM_DEFINITION);
export const PODCAST_KIND = kindOf(PODCAST_DEFINITION);
export const PODCAST_EPISODE_KIND = kindOf(PODCAST_EPISODE_DEFINITION);
export const PUBLICATION_KIND = kindOf(PUBLICATION_DEFINITION);
export const TORRENT_KIND = kindOf(TORRENT_DEFINITION);
export const REVIEW_KIND = kindOf(REVIEW_DEFINITION);
export const CLASSIFIED_AD_KIND = kindOf(CLASSIFIED_AD_DEFINITION);
export const FUNDRAISER_KIND = kindOf(FUNDRAISER_DEFINITION);
export const LINKED_ACCOUNT_KIND = kindOf(LINKED_ACCOUNT_DEFINITION);
export const ACCOUNT_CHECK_KIND = kindOf(ACCOUNT_CHECK_DEFINITION);
export const KNOWN_ACCOUNTS_KIND = kindOf(KNOWN_ACCOUNTS_DEFINITION);
export const PAYMENT_METHODS_KIND = kindOf(PAYMENT_METHODS_DEFINITION);
export const TIP_KIND = kindOf(TIP_DEFINITION);
export const WRAP_KIND = kindOf(WRAP_DEFINITION);
export const ROOM_KIND = kindOf(ROOM_DEFINITION);
export const ROOM_RECORD_KIND = kindOf(ROOM_RECORD_DEFINITION);
export const MESSAGE_KIND = kindOf(MESSAGE_DEFINITION);
export const MESSAGE_REACTION_KIND = kindOf(MESSAGE_REACTION_DEFINITION);
export const SITE_KIND = kindOf(SITE_DEFINITION);
export const APP_KIND = kindOf(APP_DEFINITION);
export const APP_RELEASE_KIND = kindOf(APP_RELEASE_DEFINITION);
export const CONTAINER_IMAGE_KIND = kindOf(CONTAINER_IMAGE_DEFINITION);
export const REPOSITORY_KIND = kindOf(REPOSITORY_DEFINITION);
export const REPOSITORY_STATE_KIND = kindOf(REPOSITORY_STATE_DEFINITION);
export const ISSUE_KIND = kindOf(ISSUE_DEFINITION);
export const PULL_REQUEST_KIND = kindOf(PULL_REQUEST_DEFINITION);
export const ISSUE_STATUS_KIND = kindOf(ISSUE_STATUS_DEFINITION);
export const CONNECTION_MESSAGE_KIND = kindOf(CONNECTION_MESSAGE_DEFINITION);
export const CONNECTION_REQUEST_KIND = kindOf(CONNECTION_REQUEST_DEFINITION);

/** The protocol's own kinds by name, which every relay ships with (03 §9, 07 §4). */
export const PROTOCOL_DEFINITIONS: Readonly<Record<string, Definition>> = {
  'signing-key': SIGNING_KEY_DEFINITION,
  'encryption-key': ENCRYPTION_KEY_DEFINITION,
  deletion: DELETION_DEFINITION,
  erasure: ERASURE_DEFINITION,
  auth: AUTH_DEFINITION,
  homes: HOMES_DEFINITION,
};

/** The standard kinds by name, in the order of the groups that kinds/README.md has. */
export const STANDARD_DEFINITIONS: Readonly<Record<string, Definition>> = {
  profile: PROFILE_DEFINITION,
  'user-status': USER_STATUS_DEFINITION,
  follow: FOLLOW_DEFINITION,
  'private-follow': PRIVATE_FOLLOW_DEFINITION,
  'topic-follow': TOPIC_FOLLOW_DEFINITION,
  'linked-account': LINKED_ACCOUNT_DEFINITION,
  'account-check': ACCOUNT_CHECK_DEFINITION,
  'known-accounts': KNOWN_ACCOUNTS_DEFINITION,
  post: POST_DEFINITION,
  article: ARTICLE_DEFINITION,
  highlight: HIGHLIGHT_DEFINITION,
  comment: COMMENT_DEFINITION,
  reaction: REACTION_DEFINITION,
  repost: REPOST_DEFINITION,
  poll: POLL_DEFINITION,
  'poll-vote': POLL_VOTE_DEFINITION,
  draft: DRAFT_DEFINITION,
  'emoji-pack': EMOJI_PACK_DEFINITION,
  'quick-reactions': QUICK_REACTIONS_DEFINITION,
  list: LIST_DEFINITION,
  'private-bookmark': PRIVATE_BOOKMARK_DEFINITION,
  badge: BADGE_DEFINITION,
  'badge-award': BADGE_AWARD_DEFINITION,
  mute: MUTE_DEFINITION,
  'muted-words': MUTED_WORDS_DEFINITION,
  report: REPORT_DEFINITION,
  label: LABEL_DEFINITION,
  standing: STANDING_DEFINITION,
  'calendar-event': CALENDAR_EVENT_DEFINITION,
  rsvp: RSVP_DEFINITION,
  'live-stream': LIVE_STREAM_DEFINITION,
  'live-chat-message': LIVE_CHAT_MESSAGE_DEFINITION,
  'music-track': MUSIC_TRACK_DEFINITION,
  album: ALBUM_DEFINITION,
  podcast: PODCAST_DEFINITION,
  'podcast-episode': PODCAST_EPISODE_DEFINITION,
  publication: PUBLICATION_DEFINITION,
  torrent: TORRENT_DEFINITION,
  review: REVIEW_DEFINITION,
  'payment-methods': PAYMENT_METHODS_DEFINITION,
  tip: TIP_DEFINITION,
  fundraiser: FUNDRAISER_DEFINITION,
  'classified-ad': CLASSIFIED_AD_DEFINITION,
  room: ROOM_DEFINITION,
  message: MESSAGE_DEFINITION,
  'message-reaction': MESSAGE_REACTION_DEFINITION,
  'room-record': ROOM_RECORD_DEFINITION,
  wrap: WRAP_DEFINITION,
  app: APP_DEFINITION,
  'app-release': APP_RELEASE_DEFINITION,
  site: SITE_DEFINITION,
  'container-image': CONTAINER_IMAGE_DEFINITION,
  repository: REPOSITORY_DEFINITION,
  'repository-state': REPOSITORY_STATE_DEFINITION,
  issue: ISSUE_DEFINITION,
  'pull-request': PULL_REQUEST_DEFINITION,
  'issue-status': ISSUE_STATUS_DEFINITION,
  'connection-message': CONNECTION_MESSAGE_DEFINITION,
  'connection-request': CONNECTION_REQUEST_DEFINITION,
};

/** Every kind this repository defines, by name. */
export const ALL_DEFINITIONS: Readonly<Record<string, Definition>> = { ...PROTOCOL_DEFINITIONS, ...STANDARD_DEFINITIONS };

/** Finds a kind's definition, or undefined when the verifier has none (02 §8). */
export type KindLookup = (kind: string) => Definition | undefined;

/** A lookup for every kind this repository defines (kinds/README.md) and any others given. The definitions given must be valid. */
export function kinds(...definitions: Definition[]): KindLookup {
  const map = new Map([...Object.values(ALL_DEFINITIONS), ...definitions].map((d) => [kindOf(d), d]));
  return (kind) => map.get(kind);
}

/** Can deletions remove records of this kind (03 §3.6, 04 §5)? */
export function isDeletable(d: Definition): boolean {
  return deletersOf(d).length > 0;
}

/** Can records of this kind delete others, by a field with `deletes` (03 §6.2, 04 §5)? */
export function canDelete(d: Definition): boolean {
  return Object.values(d.body.fields).some((t) => (t.type === 'array' ? t.of! : t).deletes === true);
}

/** Are records of this kind signed by their author's root (03 §3.11)? */
export function isRootSigned(d: Definition | undefined): boolean {
  return d?.key === 'root';
}

/** Who may delete records of this kind, as its `deleters` names them: the author, unless it says otherwise (03 §3.6, 04 §5). */
export function deletersOf(d: Definition): readonly string[] {
  return d.deleters ?? ['author'];
}

/** What a record holds at a path as definitions write them (03 §4): a member, or `body.` and a field. Undefined if it has none. */
export function valueAt(path: string, e: { body: Record<string, unknown> }): unknown {
  const [o, name] = path.startsWith('body.') ? [e.body, path.slice('body.'.length)] : [e as Record<string, unknown>, path];
  return Object.hasOwn(o, name) ? o[name] : undefined;
}

/** The identities a record holds at `paths` (03 §4), as `readers` and `deleters` name them. Assumes the record follows its kind. */
export function identitiesAt(paths: readonly string[], e: { author: string; slot?: string; body: Record<string, unknown> }): string[] {
  return paths.flatMap((p) => {
    const v = valueAt(p, e);
    return Array.isArray(v) ? (v as string[]) : typeof v === 'string' ? [v] : [];
  });
}

/** The type of what a record of a kind holds at a path (03 §4): `author`, `slot` in an addressable kind, or `body.` and a field. Undefined for any other. */
function typeAt(d: Definition, path: string): Type | undefined {
  if (path === 'author') return { type: 'identity' };
  if (path === 'slot') return d.slot;
  const name = path.startsWith('body.') ? path.slice('body.'.length) : '';
  return Object.hasOwn(d.body.fields, name) ? d.body.fields[name] : undefined;
}

/** Does every record of a kind have something at a path `typeAt` knows? */
function alwaysAt(d: Definition, path: string): boolean {
  return !path.startsWith('body.') || (d.body.required ?? []).includes(path.slice('body.'.length));
}

/** 03 §8.2: check paths to identities, as `readers` and `deleters` take. */
function checkWho(d: Definition, paths: readonly string[], where: string): void {
  for (const p of paths) {
    if (p === 'slot' && d.slot === undefined) fail('invalid', `${where}: a regular kind has no slot`);
    const t = typeAt(d, p);
    if (t === undefined) fail('invalid', `${where}: ${p} is neither author, slot nor body. and a field`);
    if (p === 'author' && d.key === 'null') fail('invalid', `${where}: not author in a kind with key null, whose records are nobody's`);
    if (t.type !== 'identity' && !(t.type === 'array' && t.of!.type === 'identity')) fail('invalid', `${where}: ${p} is not of type identity, or an array of them`);
  }
}

/** What relays do with a record of this kind published to them (03 §3.9, 04 §4). */
export function publishOf(d: Definition): 'store' | 'pass' | 'refuse' {
  return d.publish ?? 'store';
}

/** 06 §2.1: are its records what sealed fields hold? They say who may read them, and relays refuse them bare. */
export function isSealable(d: Definition): boolean {
  return d.readers !== undefined && publishOf(d) === 'refuse';
}

/** Every kind this repository defines, alone. */
export const standardKinds: KindLookup = kinds();

// ---------------------------------------------------------------------------
// Values against types (03 §5, §8.1).

/**
 * 03 §5.10: a URL in its one form, or undefined if it isn't an absolute one: as
 * the WHATWG URL Standard serializes it, but with no `/` after an origin alone,
 * as relays' base URLs are written (07 §1.1).
 */
export function urlForm(x: string): string | undefined {
  // Without a base, the URL Standard parses only absolute URLs, which have a scheme.
  if (!URL.canParse(x)) return undefined;
  const { href, origin } = new URL(x);
  return href === `${origin}/` ? origin : href;
}

/** 03 §5.10: an absolute URL, in its one form. */
export function isUrl(x: unknown): x is string {
  return typeof x === 'string' && urlForm(x) === x;
}

/** 06 §2: the fewest bytes of something sealed: its type, an ML-KEM-768 ciphertext, a tag, and one byte. */
export const MIN_SEALED = 3 + 1088 + 16 + 1;

const chars = (s: string) => [...s].length;

/** Check a value against a type, all the way down (03 §8.1). Throws `invalid:` naming the path. */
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
    // Values a later version may write, an identity of another DID method, a CID of another hash function, need only be well-formed (03 §5).
    case 'identity':
      if (!isWellFormedIdentity(v)) no('must be an identity, a DID');
      return;
    case 'id':
      if (!isWellFormedCid(v)) no('must be a record id');
      return;
    case 'cid':
      if (!isWellFormedCid(v)) no('must be a CID');
      return;
    case 'address':
      if (!isAddress(v)) no('must be an address, ankh:<identity>/<kind>/<slot>');
      return;
    case 'key':
      if (!isWellFormedKey(v)) no('must be a key, u… (05 §5)');
      // A key of a type this version doesn't support passes: what it signs or receives is unsupported (05 §4).
      if (t.role !== undefined && !t.role.some((role) => isWellFormedKey(v, role))) no(`${keyTypeName(v as string)} is not allowed for ${t.role.join(' or ')} keys`);
      return;
    case 'url':
      if (!isUrl(v)) no('must be an absolute URL, as the URL Standard serializes it, without the / of an origin alone');
      if (t.max !== undefined && chars(v as string) > t.max) no(`must be at most ${t.max} characters`);
      return;
    case 'base64url':
      try {
        b64u.decode(v, path);
      } catch {
        no('must be base64url without padding');
      }
      if (t.min !== undefined && (v as string).length < t.min) no(`must be at least ${t.min} characters`);
      if (t.max !== undefined && (v as string).length > t.max) no(`must be at most ${t.max} characters`);
      return;
    case 'ciphertext':
    case 'encrypted':
    case 'sealed': {
      // What's in it is for whoever opens it to check (03 §5). One of a type this version doesn't support passes: opening it is unsupported.
      let bytes = new Uint8Array();
      try {
        bytes = Uint8Array.from(b64u.decode(v, path));
      } catch {
        no(`must be ${t.type}, base64url without padding`);
      }
      const c = readCiphertext(bytes);
      if (!c) no('must be a ciphertext, its type first (06 §2)');
      if (t.type !== 'ciphertext' && c!.alg && bytes.length < MIN_SEALED) no(`must be ${t.type}, at least ${MIN_SEALED} bytes`);
      return;
    }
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
        if (ft) checkValue(ft, x, `${path}.${k}`, types);
        else if (t.open) checkUnnamed(x, `${path}.${k}`, k);
        else no(`unknown member ${k}`);
      }
      for (const group of t.requiredAny ?? []) if (!group.some((f) => Object.hasOwn(o, f))) no(`must have at least one of ${group.join(', ')}`);
      return;
    }
    case 'union': {
      if (!isObject(v)) no('must be an object whose variant names what it is');
      const { variant: name, ...rest } = v as Record<string, unknown>;
      if (typeof name !== 'string') no('missing variant, which names what it is');
      const variant = Object.hasOwn(t.variants!, name as string) ? t.variants![name as string] : undefined;
      if (variant) return checkValue(variant, rest, path, types);
      if (!t.open) no(`variant must be one of ${Object.keys(t.variants!).map((x) => JSON.stringify(x)).join(', ')}`);
      // A variant the kind doesn't name, in an open union: its name a member name, as every variant's is, and any members (03 §5.16).
      if (!FIELD_NAME.test(name as string)) no('variant holds a variant\'s name, a member name: a lowercase letter, then letters and digits');
      for (const [k, x] of Object.entries(rest)) checkUnnamed(x, `${path}.${k}`, k);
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

/**
 * A member a definition doesn't name, in an open object or body
 * (03 §5.13): any value 02 §3 allows, whose member names, all the way down,
 * are member names. Its values and depth are checked with the body's (02 §3).
 */
function checkUnnamed(v: unknown, path: string, name?: string): void {
  if (name !== undefined && !FIELD_NAME.test(name)) {
    fail('invalid', `${path}: member names are a lowercase letter, then letters and digits (${JSON.stringify(name)})`);
  }
  if (Array.isArray(v)) v.forEach((x, i) => checkUnnamed(x, `${path}[${i}]`));
  else if (isObject(v)) for (const [k, x] of Object.entries(v)) checkUnnamed(x, `${path}.${k}`, k);
}

/**
 * 03 §7: the part of a valid body that its kind's types name, on paths
 * indexes reach: what relays index, and what conditions on body paths see.
 * Members a definition doesn't name are left out, and so is what's in a
 * variant the kind doesn't name, a `ref` or a `map`, but for a
 * union's `variant`, which is indexed whichever it names.
 */
export function indexedBody(body: unknown, d: Definition): Record<string, unknown> {
  return (named(d.body, body, d.types ?? {}) as Record<string, unknown> | undefined) ?? {};
}

function named(t: Type, v: unknown, types: Record<string, Type>): unknown {
  switch (t.type) {
    case 'object': {
      if (!isObject(v)) return undefined;
      const out: Record<string, unknown> = {};
      for (const [k, ft] of Object.entries(t.fields!)) {
        if (!Object.hasOwn(v, k)) continue;
        const x = named(ft, v[k], types);
        if (x !== undefined) out[k] = x;
      }
      return out;
    }
    case 'array':
      return Array.isArray(v) ? v.map((x) => named(t.of!, x, types)).filter((x) => x !== undefined) : undefined;
    case 'union': {
      if (!isObject(v) || typeof v.variant !== 'string') return undefined;
      const variant = Object.hasOwn(t.variants!, v.variant) ? t.variants![v.variant]! : undefined;
      // A ref variant, like one the kind doesn't name, gives only its name: a path doesn't go through a ref.
      const inner = variant?.type === 'object' ? (named(variant, v, types) as Record<string, unknown>) : {};
      return { ...inner, variant: v.variant };
    }
    case 'ref':
    case 'map':
      return undefined;
    default:
      return v;
  }
}

// ---------------------------------------------------------------------------
// Checking a definition (03 §8.2).

/** The members each type takes besides `type` and `index` (03 §5), and those it requires. */
const TAKES: Record<TypeName, { optional: string[]; required?: string[] }> = {
  string: { optional: ['min', 'max', 'values', 'pattern', 'ratchet'] },
  integer: { optional: ['min', 'max'] },
  boolean: { optional: [] },
  timestamp: { optional: [] },
  identity: { optional: ['deletes'] },
  id: { optional: ['deletes'] },
  address: { optional: ['deletes'] },
  cid: { optional: ['from'] },
  key: { optional: ['role'] },
  url: { optional: ['max'] },
  base64url: { optional: ['min', 'max'] },
  ciphertext: { optional: [] },
  encrypted: { optional: [], required: ['key', 'of'] },
  sealed: { optional: ['kind'], required: ['to', 'key'] },
  array: { optional: ['min', 'max', 'unique'], required: ['of'] },
  object: { optional: ['required', 'requiredAny', 'open'], required: ['fields'] },
  map: { optional: ['max'], required: ['of'] },
  ref: { optional: [], required: ['to'] },
  union: { optional: ['open'], required: ['variants'] },
  filter: { optional: ['max'] },
};

/** 03 §7: the types `exact` indexes, alone or in an array. */
const SCALARS: ReadonlySet<string> = new Set(['string', 'integer', 'boolean', 'timestamp', 'identity', 'id', 'address', 'cid', 'key', 'url']);
/** 03 §7.4: the types `sort` indexes, one value at a path. Not booleans: nothing is sorted true or false. */
const SORTABLE: ReadonlySet<string> = new Set(['string', 'integer', 'timestamp', 'identity', 'id', 'address', 'cid', 'key', 'url']);
/** 03 §3.2: what a slot may hold. */
const SLOT_TYPES: ReadonlySet<string> = new Set(['string', 'identity', 'id', 'address', 'cid']);
/** 03 §2: the members that are one way by default, and how, on each type that takes them. A definition doesn't write it. */
const DEFAULTS: Partial<Record<TypeName, Partial<Type>>> = {
  string: { min: 0, ratchet: false },
  integer: { min: 0, max: Number.MAX_SAFE_INTEGER },
  base64url: { min: 0 },
  array: { min: 0, unique: false },
  object: { open: false },
  union: { open: false },
};
/** The same of a definition's own members. */
const DEFINITION_DEFAULTS: Partial<Definition> = { expires: 'optional', deleters: ['author'], publish: 'store', types: {} };

/** 03 §2: refuse members that say what holds without them, so that no tool makes another kind by writing them out. */
function noDefaults(x: object, defaults: object, where: string): void {
  for (const [k, v] of Object.entries(defaults)) {
    if (Object.hasOwn(x, k) && canonical((x as Record<string, unknown>)[k]) === canonical(v)) fail('invalid', `${where}.${k}: ${canonical(v)} is the default, so it's left out`);
  }
}

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** 03 §7: a mode is a word of the letters a–z. */
const MODE = /^[a-z]+$/;
/** A type's name with its article: `a string`, `an integer`. */
const a = (name: string) => (/^[aeio]/.test(name) ? `an ${name}` : `a ${name}`);

/** Body paths, without `body.`, to the modes a kind indexes them in. */
export type IndexMap = ReadonlyMap<string, readonly string[]>;

/**
 * Can a type with these modes be indexed (03 §7)? Undefined if so, else why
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
  // A mode this document doesn't define: allowed on any type, if it is a lowercase word (03 §8.2).
  return MODE.test(mode) ? undefined : `modes are lowercase words, not ${JSON.stringify(mode)}`;
}

/**
 * The paths a definition indexes, as they are found. A path reached through
 * several variants of a union is one path, indexed in the same modes in each,
 * and of one type if it is sorted (03 §7).
 */
class Indexed {
  /** The paths indexed, with their modes. */
  readonly paths = new Map<string, string[]>();
  /** Every path a query reaches, with its modes, none if it isn't indexed. */
  private readonly seen = new Map<string, readonly string[]>();
  private readonly sorted = new Map<string, string>();

  /** A path queries reach, indexed in these modes or none. */
  add(path: string, t: Type, modes: readonly string[], where: string): void {
    const had = this.seen.get(path);
    if (had && (had.length !== modes.length || !modes.every((m) => had.includes(m)))) {
      const was = had.length > 0 ? `in ${had.join(', ')}` : 'not at all';
      fail('invalid', `${where}: ${path} is indexed ${was} elsewhere in its union, and a path is indexed one way`);
    }
    if (modes.includes('sort')) {
      const type = this.sorted.get(path);
      if (type !== undefined && type !== t.type) fail('invalid', `${where}: ${path} is sorted as ${a(type)} elsewhere in its union, so it can't be sorted as ${a(t.type)}`);
      this.sorted.set(path, t.type);
    }
    if (had) return;
    this.seen.set(path, [...modes]);
    if (modes.length > 0) this.paths.set(path, [...modes]);
  }
}

/** 03 §5.16: a union's variants are objects, or refs to named objects, without a field `variant`, which says which of them a value is. */
function checkUnion(t: Type, where: string, d: Definition): void {
  const variants = Object.entries(t.variants!);
  if (variants.length === 0) fail('invalid', `${where}: a union has at least one variant`);
  const types = d.types ?? {};
  for (const [name, v] of variants) {
    const named = v.type === 'ref' && Object.hasOwn(types, v.to!) ? types[v.to!] : v;
    if (named?.type !== 'object') fail('invalid', `${where}.variants.${name}: a union's variants are objects, or refs to named objects`);
    if (Object.hasOwn(named.fields!, 'variant')) fail('invalid', `${where}.variants.${name}: has a field variant, which says which variant a value is`);
  }
}

/**
 * Walk a type: check it follows 03 §5, and collect the paths it indexes.
 * `reachable` says whether a path reaches it (03 §7), and `indexable`
 * whether it is the type of a field or an object's member.
 */
function walk(t: Type, where: string, path: string, reachable: boolean, indexable: boolean, d: Definition, out: Indexed, single = true): void {
  const takes = TAKES[t.type];
  for (const k of Object.keys(t)) {
    if (k !== 'type' && k !== 'index' && !takes.optional.includes(k) && !takes.required?.includes(k)) {
      fail('invalid', `${where}: ${a(t.type)} takes no ${k}`);
    }
  }
  for (const k of takes.required ?? []) if (!(k in t)) fail('invalid', `${where}: ${a(t.type)} needs ${k}`);
  noDefaults(t, DEFAULTS[t.type] ?? {}, where);
  if (t.min !== undefined && t.max !== undefined && t.min > t.max) fail('invalid', `${where}: min is greater than max`);
  if (t.pattern !== undefined) {
    try {
      compilePattern(t.pattern);
    } catch (e) {
      fail('invalid', `${where}.${(e as Error).message.replace(/^invalid: /, '')}`);
    }
  }
  if (t.from !== undefined && where !== 'definition.slot') fail('invalid', `${where}: only a slot takes from`);
  if (t.type === 'encrypted') {
    if (!/^definition\.body\.fields\.[^.]+$/.test(where)) fail('invalid', `${where}: only a field's type is encrypted`);
    if (d.key === 'null') fail('invalid', `${where}: no encrypted in a kind with key null, as only a record's author opens it`);
  }
  if (t.type === 'sealed' && !/^definition\.body\.fields\.[^.]+$/.test(where)) fail('invalid', `${where}: only a field's type is sealed`);
  if (t.type === 'encrypted' || t.type === 'sealed') {
    // Whoever opens it looks here, so they're always there (03 §5.19).
    for (const [member, type] of [['to', 'identity'], ['key', 'cid'], ['kind', 'cid']] as const) {
      const p = t[member];
      if (p === undefined) continue;
      const at = p === 'slot' || p.startsWith('body.') ? typeAt(d, p) : undefined;
      if (at?.type !== type || !alwaysAt(d, p)) fail('invalid', `${where}.${member}: slot, or body. and a required field, of type ${type}`);
    }
  }
  const inField = /^definition\.body\.fields\.[^.]+(\.of)?$/.test(where);
  if (t.deletes !== undefined) {
    if ((t.deletes as boolean) === false) fail('invalid', `${where}.deletes: true, or absent`);
    if (!inField) fail('invalid', `${where}: only a field's type, or its array's elements', takes deletes`);
  }
  if (t.ratchet !== undefined) {
    if (!/^definition\.body\.fields\.[^.]+$/.test(where) || d.slot === undefined) fail('invalid', `${where}: only a field of an addressable kind takes ratchet`);
    if (t.values === undefined) fail('invalid', `${where}: ratchet orders values, so it needs them`);
  }
  if (t.type === 'ref' && !(d.types && Object.hasOwn(d.types, t.to!))) fail('invalid', `${where}: no type named ${JSON.stringify(t.to)} in types`);
  if (t.type === 'union') checkUnion(t, where, d);
  // A union's index is its `variant`'s, a string (03 §7.5).
  const at = t.type === 'union' ? `${path}.variant` : path;
  const indexed: Type = t.type === 'union' ? { type: 'string' } : t;
  if (t.index === undefined) {
    if (reachable && indexable) out.add(at, indexed, [], where);
  } else {
    if (!indexable || !reachable) {
      fail('invalid', `${where}: only the type of a field or an object's member, or a union an array holds, on a path that a query can reach, takes index`);
    }
    for (const mode of t.index) {
      const problem = modeProblem(indexed, mode, single);
      if (problem) fail('invalid', `${where}: ${problem}`);
    }
    out.add(at, indexed, t.index, where);
  }
  switch (t.type) {
    case 'union':
      // A path goes through a union into each variant, as if it were the union (03 §7.5).
      for (const [name, v] of Object.entries(t.variants!)) walk(v, `${where}.variants.${name}`, path, reachable, false, d, out, single);
      break;
    case 'array':
      // A union's index is its `variant`'s, at a path of its own, so one may be indexed as an array's elements too (03 §7).
      walk(t.of!, `${where}.of`, path, reachable, t.of!.type === 'union', d, out, false);
      break;
    case 'map':
      walk(t.of!, `${where}.of`, path, false, false, d, out);
      break;
    case 'encrypted':
      // Nobody but the author sees what's in it, so it's no field's: no path reaches it, and it takes no deletes (03 §6.2).
      walk(t.of!, `${where}.encrypted.of`, '', false, false, d, out);
      break;
    case 'object': {
      const fields = t.fields!;
      for (const r of t.required ?? []) if (!Object.hasOwn(fields, r)) fail('invalid', `${where}: required names ${r}, which is not in its fields`);
      for (const r of (t.requiredAny ?? []).flat()) if (!Object.hasOwn(fields, r)) fail('invalid', `${where}: requiredAny names ${r}, which is not in its fields`);
      for (const [name, ft] of Object.entries(fields)) walk(ft, `${where}.fields.${name}`, path ? `${path}.${name}` : name, reachable, true, d, out, single);
      break;
    }
  }
}

const checked = new WeakMap<object, IndexMap>();

/**
 * Check a definition (03 §8.2): that it follows the schema of definitions, and
 * the rules beyond it. Returns the paths it indexes, with their modes.
 * Throws `invalid:` saying why not.
 */
export function checkDefinition(x: unknown): IndexMap {
  if (isObject(x) && checked.has(x)) return checked.get(x)!;
  if (!isObject(x)) fail('invalid', 'a definition is an object');
  canonical(x); // JSON with integers only (05 §1)
  checkValue(DEFINITION_SCHEMA.body, x, 'definition', DEFINITION_SCHEMA.types);
  const d = x as unknown as Definition;
  if (!NAME.test(d.name)) fail('invalid', 'definition.name: lowercase letters and digits, in words joined by single hyphens');
  if (d.body.type !== 'object') fail('invalid', `definition.body: a body is an object, not ${a(d.body.type)}`);
  if (d.slot !== undefined && !SLOT_TYPES.has(d.slot.type)) fail('invalid', `definition.slot: a slot holds ${[...SLOT_TYPES].map(a).join(', ')}, not ${a(d.slot.type)}`);
  if (d.maxLifetime !== undefined && d.expires === 'forbidden') fail('invalid', 'definition.maxLifetime: not with expires forbidden');
  if (d.key === 'null') {
    // Nothing proves who made such a record, so nothing can be its author's (02 §6).
    if (d.slot !== undefined || d.deleters === undefined) fail('invalid', 'definition.key: null only without a slot, and with deleters');
    if (d.scope !== undefined) fail('invalid', 'definition.scope: not with key null, whose records no signer signs');
  }
  if (d.key === 'root') {
    // A signing key, which may be stolen, can't make these records, so it can't delete them either (03 §3.11).
    if (d.deleters?.length !== 0) fail('invalid', 'definition.key: root only with deleters []');
    if (d.scope !== undefined) fail('invalid', 'definition.scope: not with key root, which signers never sign with for a client');
  }
  const out = new Indexed();
  if (d.slot !== undefined) walk(d.slot, 'definition.slot', '', false, false, d, out);
  walk(d.body, 'definition.body', '', true, false, d, out);
  for (const [name, t] of Object.entries(d.types ?? {})) {
    if (t.type === 'ref') fail('invalid', `definition.types.${name}: a named type can't be only a ref`);
    walk(t, `definition.types.${name}`, '', false, false, d, out);
  }
  // One order of versions, so one ratchet (04 §1).
  if (Object.values(d.body.fields).filter((t) => t.ratchet).length > 1) fail('invalid', 'definition.body: only one field takes ratchet');
  checkWho(d, d.deleters ?? [], 'definition.deleters');
  // Versions of an address may name different people in their bodies, but all have its author and slot (04 §5).
  if (d.slot !== undefined && d.deleters?.some((p) => p.startsWith('body.'))) fail('invalid', 'definition.deleters: a body field only in a regular kind');
  if (d.readers !== undefined) {
    checkWho(d, d.readers, 'definition.readers');
    for (const p of d.readers) {
      if (!alwaysAt(d, p)) fail('invalid', `definition.readers: ${p} is not a required field`);
      if (p.startsWith('body.') && !typeAt(d, p)!.index?.includes('exact')) fail('invalid', `definition.readers: ${p} is not indexed exact`);
    }
  }
  if (d.unlisted !== undefined) {
    const t = d.unlisted.startsWith('body.') ? typeAt(d, d.unlisted) : undefined;
    if (t === undefined || !alwaysAt(d, d.unlisted)) fail('invalid', `definition.unlisted: ${d.unlisted} is not body. and a required field`);
    if ((t.type !== 'string' && t.type !== 'cid') || !t.index?.includes('exact')) fail('invalid', `definition.unlisted: ${d.unlisted} is not of type string or cid, indexed exact`);
    if (d.readers !== undefined) fail('invalid', 'definition.unlisted: not with readers');
  }
  for (const p of d.slot?.from ?? []) {
    if (p === 'slot' || typeAt(d, p) === undefined) fail('invalid', `definition.slot.from: ${p} is neither author nor body. and a field`);
  }
  for (const p of d.scope ?? []) {
    if (p === 'slot' && d.slot === undefined) fail('invalid', 'definition.scope: a regular kind has no slot');
    const t = p === 'slot' || p.startsWith('body.') ? typeAt(d, p) : undefined;
    const narrows = t !== undefined && (p === 'slot' || t.type === 'string' || t.type === 'url' || (t.type === 'array' && t.of?.type === 'cid'));
    if (!narrows) fail('invalid', `definition.scope: ${p} is neither slot nor body. and a field of type string or url, or an array of cid`);
  }
  if (canDelete(d)) {
    // What a record deleted stays deleted: it is never edited, deleted, expired, dropped or hidden, and someone made it (03 §6.2).
    const why = (rule: string) => fail('invalid', `definition: a kind with a field that deletes has ${rule}`);
    if (d.slot !== undefined) why('no slot');
    if (d.deleters?.length !== 0) why('deleters []');
    if (d.expires !== 'forbidden') why('expires forbidden');
    if (publishOf(d) !== 'store') why('publish store');
    if (d.key === 'null') why('an author, so not key null');
    if (d.readers !== undefined) why('no readers');
    if (d.unlisted !== undefined) why('no unlisted');
    // A signing key may be stolen, so none deletes everything (04 §5.1).
    if (d.key !== 'root' && Object.values(d.body.fields).some((t) => (t.type === 'array' ? t.of! : t).type === 'identity' && (t.type === 'array' ? t.of! : t).deletes)) why('key root, if what it deletes is an identity\'s');
  }
  noDefaults(d, DEFINITION_DEFAULTS, 'definition');
  if (out.paths.size > MAX_INDEX_PATHS) fail('invalid', `definition: indexes ${out.paths.size} paths, more than ${MAX_INDEX_PATHS}`);
  checked.set(x, out.paths);
  return out.paths;
}

/**
 * 03 §3.2: the slot a kind whose slot has `from` gives a record: D of the
 * record with only what is at the paths `from` names, and a `body` only if
 * any of that is in it. Undefined if the slot has no `from`.
 */
export function slotFrom(d: Definition, e: { author: string; body: Record<string, unknown> }): string | undefined {
  if (d.slot?.from === undefined) return undefined;
  const o: Record<string, unknown> = {};
  const body: Record<string, unknown> = {};
  for (const p of d.slot.from) {
    const v = valueAt(p, e);
    if (v === undefined) continue;
    if (p.startsWith('body.')) body[p.slice('body.'.length)] = v;
    else o[p] = v;
  }
  if (Object.keys(body).length > 0) o.body = body;
  return cidOf(o);
}

/** What a record names in a field with `deletes` (03 §6.2). */
export interface Named {
  value: string;
  type: 'id' | 'address' | 'identity';
}

/** 03 §6.2: what a valid body names in fields with `deletes`, as a field or a field's array's elements. */
export function namedToDelete(d: Definition, body: Record<string, unknown>): Named[] {
  const out: Named[] = [];
  for (const [name, t] of Object.entries(d.body.fields)) {
    if (!Object.hasOwn(body, name)) continue;
    const one = t.type === 'array' ? t.of! : t;
    if (one.deletes !== true) continue;
    const v = body[name];
    for (const x of Array.isArray(v) ? v : [v]) out.push({ value: x as string, type: one.type as Named['type'] });
  }
  return out;
}

/**
 * 04 §1: how far along its kind's ratchet a body is: 0 without one, or
 * without the field, and otherwise the place of its value in `values`, from 1.
 */
export function stepOf(d: Definition, body: Record<string, unknown>): number {
  for (const [name, t] of Object.entries(d.body.fields)) {
    if (t.ratchet) return Object.hasOwn(body, name) ? t.values!.indexOf(body[name] as string) + 1 : 0;
  }
  return 0;
}

/** Is this a valid definition (03 §8.2)? */
export function isDefinition(x: unknown): x is Definition {
  try {
    checkDefinition(x);
    return true;
  } catch {
    return false;
  }
}

/**
 * The bytes of a definition as relays serve it at `/files/<kind>.json` (07 §4.1): its
 * canonical form in UTF-8, the bytes its kind is the CID of (03 §2).
 */
export function definitionBytes(definition: Definition): Uint8Array {
  return utf8(canonical(definition));
}

/**
 * 07 §4: the definition some bytes hold, given as those of a kind: they hash
 * to it, they are a valid definition, and they are its canonical form.
 * Throws `invalid:` saying why not, and `unsupported:` for a CID of a codec
 * or hash function this version doesn't support.
 */
export function definitionFromBytes(kind: string, bytes: Uint8Array): Definition {
  if (!isWellFormedCid(kind)) fail('invalid', 'not a CID in the form 05 §2 allows');
  if (!isCid(kind)) fail('unsupported', 'this relay supports only raw CIDs of SHA-256, which it can check the bytes against');
  if (rawCid(bytes) !== kind) fail('invalid', 'the bytes don\'t hash to the CID');
  let x: unknown;
  try {
    x = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    fail('invalid', 'the bytes aren\'t JSON');
  }
  checkDefinition(x);
  // Other bytes for the same definition, indented, reordered or with a member twice, hash to a CID that is no kind (03 §2).
  if (!equalBytes(bytes, definitionBytes(x as Definition))) fail('invalid', 'the bytes aren\'t the definition\'s canonical form');
  return x as Definition;
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** The body paths a valid definition indexes, without `body.`, each with its modes (03 §7). */
export function indexOf(definition: Definition): IndexMap {
  return checkDefinition(definition);
}

/** The paths a definition indexes `text`, whose words `$text` searches together (08 §3). */
export function textPaths(definition: Definition): string[] {
  return [...indexOf(definition)].filter(([, modes]) => modes.includes('text')).map(([p]) => p);
}

/**
 * What a store that indexes only `supported` modes leaves out of a kind's
 * indexes (08 §13), as paths, with `body.`, and modes; undefined if nothing.
 */
export function unindexedOf(definition: Definition, supported: readonly string[] = INDEX_MODES): Record<string, string[]> | undefined {
  const out: Record<string, string[]> = {};
  for (const [path, modes] of indexOf(definition)) {
    const left = modes.filter((m) => !supported.includes(m));
    if (left.length > 0) out[`body.${path}`] = left;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
