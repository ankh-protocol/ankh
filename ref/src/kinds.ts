// 02: kinds. A kind is the CID of its definition, a schema in the
// language of 02 that says what a record's body holds, how relays
// index it, and whether its records are regular or addressable.

import { isAddress } from './address.ts';
import { isWellFormedIdentity, isWellFormedKey, keyTypeName, type Role } from './algs.ts';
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

/** A type (02 §5). */
export interface Type {
  type: TypeName;
  min?: number;
  max?: number;
  values?: string[];
  of?: Type;
  fields?: Record<string, Type>;
  required?: string[];
  /** An object's: groups of its fields, of each of which a value has at least one (02 §5.13). */
  requiredAny?: string[][];
  unique?: boolean;
  /** A ref's: the named type. A sealed's: the path to whom it's to (02 §4, §5.19). */
  to?: string;
  /** An encrypted's or sealed's: the path to the encryption key it's sealed to (02 §5.19). */
  key?: string;
  /** A sealed's: the path to the kind of the record in it, if one says (02 §5.19). */
  kind?: string;
  /** An I-Regexp the whole string matches (02 §5.1). */
  pattern?: string;
  /** A union's variants, by name (02 §5.16). */
  variants?: Record<string, Type>;
  /** The member of a tagged union's values that names their variant (02 §5.16). */
  tag?: string;
  /** `false` if an object takes members its `fields` doesn't name, or a tagged union tags it doesn't (02 §5.13). */
  closed?: boolean;
  /** A slot's: the paths it is the CID of (02 §3.3). */
  from?: string[];
  /** A key's: the roles, in one of which its type must be allowed (02 §5.9, 13 §4). */
  role?: Role[];
  /** A field's of an addressable kind, a string with values: the version whose value is last in them is current (04 §1). One in a kind. */
  ratchet?: boolean;
  /** An id's or address's, as a field or a field's array's elements: what the record it names must be (02 §6.2). */
  target?: Target;
  /** An id's or address's with a target in the same space, or an identity's: publishing the record deletes what it names, or an identity's records, which its author may delete (02 §6.3, 04 §5). */
  deletes?: true;
  index?: string[];
}

/** 02 §5: what the record an id or address names must be. */
export interface Target {
  /** Paths to identities, one of which wrote it (02 §3). */
  author?: string[];
  /** `same`: in the record's space, or public with it. */
  space?: 'same';
}

/** A definition (02 §3). */
export interface Definition {
  name: string;
  storage: 'regular' | 'addressable';
  slot?: Type;
  /** The body's type, an object. */
  body: Type & { type: 'object'; fields: Record<string, Type> };
  types?: Record<string, Type>;
  expires?: 'forbidden' | 'optional' | 'required';
  maxLifetime?: number;
  /** Who may delete its records, as paths to identities: `author`, `slot`, or in a regular kind a body field. The author, if absent; no one, if empty (02 §3.10, 04 §5). */
  deleters?: string[];
  /** What relays do with a record of the kind published to them: `store` it (the default), only `pass` it to live subscribers, or `refuse` it (02 §3.12, 04 §4). */
  publish?: 'store' | 'pass' | 'refuse';
  /** Whether records of the kind are in a space: `optional` (the default), `forbidden`, `required`, or `self`, being the space they're in (02 §3.11, 10 §2). */
  space?: 'optional' | 'forbidden' | 'required' | 'self';
  /**
   * `owner` if records of the kind are authored by the owner of their space
   * (02 §3.10, 10 §3); `null` if by nobody, `did:null:null`, unsigned (01 §6).
   */
  author?: 'owner' | 'null';
  /**
   * `root` if records of the kind are signed by their author's root (02 §3.14); by
   * one of its signing keys, if absent.
   */
  key?: 'root';
  /** Who may read its records, the only ones relays serve them to, as paths to identities. Anyone, if absent (02 §3.8, 06 §12). */
  readers?: string[];
  /** The path to a value that a filter must name to find its records (02 §3.9, 06 §12.1). Anyone who knows it may read them. */
  unlisted?: string;
  /** Paths to the values signers ask about and permissions narrow to: `slot`, or body fields (02 §3.13, 12 §2.5). */
  scope?: string[];
  /** `true` if signers ask the user every time they sign one, whatever was allowed (02 §3.13, 12 §2.5). */
  confirm?: boolean;
}

/** The modes 02 §7 defines. Definitions may name others, which stores leave out (06 §13). */
export const INDEX_MODES = ['exact', 'text', 'prefix', 'sort'] as const;
export type IndexMode = (typeof INDEX_MODES)[number];
/** 02 §7.6: the most paths a definition indexes. */
export const MAX_INDEX_PATHS = 32;
/** 02 §7.6: the most values a record indexes `exact` or `prefix`. */
export const MAX_INDEXED_VALUES = 256;
/** 01 §3: member names in a body. */
export const FIELD_NAME = /^[a-z][a-zA-Z0-9]{0,63}$/;

// ---------------------------------------------------------------------------
// The definitions the specification and kinds/ give, exactly as they write them.

/**
 * The schema of definitions (02 §8.2): what every definition holds, in the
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
          values: ['string', 'integer', 'boolean', 'timestamp', 'identity', 'id', 'address', 'cid', 'key', 'url', 'base64url', 'encrypted', 'sealed', 'array', 'object', 'map', 'ref', 'union', 'filter'],
        },
        min: { type: 'integer' },
        max: { type: 'integer' },
        values: { type: 'array', of: { type: 'string', max: 256 }, min: 1, max: 64, unique: true },
        of: { type: 'ref', to: 'type' },
        fields: { type: 'map', of: { type: 'ref', to: 'type' }, max: 64 },
        required: { type: 'array', of: { type: 'string', max: 64 }, max: 64, unique: true },
        requiredAny: { type: 'array', of: { type: 'array', of: { type: 'string', max: 64 }, min: 2, max: 16, unique: true }, min: 1, max: 8, unique: true },
        unique: { type: 'boolean' },
        to: { type: 'string', max: 69 },
        key: { type: 'string', max: 69 },
        kind: { type: 'string', max: 69 },
        pattern: { type: 'string', min: 1, max: 256 },
        variants: { type: 'map', of: { type: 'ref', to: 'type' }, max: 64 },
        tag: { type: 'string', max: 64 },
        closed: { type: 'boolean' },
        from: { type: 'array', of: { type: 'string', max: 69 }, min: 1, max: 16, unique: true },
        role: { type: 'array', of: { type: 'string', values: ['root', 'signing', 'encryption', 'file'] }, min: 1, max: 4, unique: true },
        ratchet: { type: 'boolean' },
        target: {
          type: 'object',
          fields: {
            author: { type: 'array', of: { type: 'string', max: 69 }, min: 1, max: 8, unique: true },
            space: { type: 'string', values: ['same'] },
          },
        },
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
      storage: { type: 'string', values: ['regular', 'addressable'] },
      slot: { type: 'ref', to: 'type' },
      body: { type: 'ref', to: 'type' },
      expires: { type: 'string', values: ['forbidden', 'optional', 'required'] },
      maxLifetime: { type: 'integer', min: 1 },
      deleters: { type: 'array', of: { type: 'string', max: 69 }, max: 8, unique: true },
      publish: { type: 'string', values: ['store', 'pass', 'refuse'] },
      space: { type: 'string', values: ['optional', 'forbidden', 'required', 'self'] },
      author: { type: 'string', values: ['owner', 'null'] },
      key: { type: 'string', values: ['root'] },
      types: { type: 'map', of: { type: 'ref', to: 'type' }, max: 64 },
      readers: { type: 'array', of: { type: 'string', max: 69 }, min: 1, max: 8, unique: true },
      unlisted: { type: 'string', max: 69 },
      scope: { type: 'array', of: { type: 'string', max: 69 }, max: 8, unique: true },
      confirm: { type: 'boolean' },
    },
    required: ['name', 'storage', 'body'],
  },
};

/** 03 §4: key records. */
export const KEY_DEFINITION: Definition = {
  name: 'key',
  storage: 'addressable',
  slot: { type: 'cid', from: ['author', 'body.allow', 'body.publicKey'] },
  key: 'root',
  expires: 'forbidden',
  deleters: [],
  space: 'forbidden',
  body: {
    type: 'object',
    fields: {
      publicKey: { type: 'key', role: ['signing'] },
      allow: { type: 'array', of: { type: 'filter', max: 1024 }, min: 1, max: 8 },
      name: { type: 'string' },
      until: { type: 'timestamp' },
      revoked: { type: 'string', values: ['compromised'], ratchet: true },
      content: { type: 'string' },
    },
    required: ['publicKey'],
  },
};

/** 04 §5: the kind made only to delete. Others may too, by a field with `deletes`. */
export const DELETION_DEFINITION: Definition = {
  name: 'deletion',
  storage: 'regular',
  expires: 'forbidden',
  deleters: [],
  body: {
    type: 'object',
    fields: {
      ids: { type: 'array', of: { type: 'id', target: { space: 'same' }, deletes: true }, min: 1, max: 256, unique: true, index: ['exact'] },
      addresses: { type: 'array', of: { type: 'address', target: { space: 'same' }, deletes: true }, min: 1, max: 256, unique: true, index: ['exact'] },
      identities: { type: 'array', of: { type: 'identity', deletes: true }, min: 1, max: 256, unique: true, index: ['exact'] },
      content: { type: 'string' },
    },
    requiredAny: [['ids', 'addresses', 'identities']],
  },
};

/** 07 §1: authentication, to relays (07 §7) and any other service. */
export const AUTH_DEFINITION: Definition = {
  name: 'auth',
  storage: 'regular',
  publish: 'refuse',
  space: 'forbidden',
  expires: 'required',
  maxLifetime: 600,
  body: {
    type: 'object',
    fields: {
      url: { type: 'url', max: 2048 },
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
  scope: ['body.url'],
};

/** kinds/media.md: the most bytes of a picture in a feed, and of one always shown small. */
export const MAX_IMAGE_BYTES = 524_288;
export const MAX_AVATAR_BYTES = 131_072;
/** kinds/media.md: the most bytes of a file of captions. */
export const MAX_CAPTIONS_BYTES = 524_288;

/** kinds/media.md: whether a kind's files may be encrypted (11 §3): never, each as its author chooses, or always. */
type Secrecy = 'public' | 'either' | 'secret';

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

/** kinds/fields.md: a BCP 47 tag (RFC 5646). */
const LANGUAGE: Type = { type: 'string', max: 35, pattern: '[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*' };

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

/** kinds/media.md: any other picture: a banner, a video's poster, or a post's image, with a larger copy to open. */
const image = (secrecy: Secrecy): Type => picture(secrecy, MAX_IMAGE_BYTES, { full: copyOf(secrecy, 'image') });

/** kinds/media.md: the media type of a file of any type, a site's among them (kinds/site.md#the-manifest). */
export const FILE_TYPE_PATTERN = '[a-z0-9!#$&^_.+\\-]+/[a-z0-9!#$&^_.+\\-]+';

/** kinds/media.md: a file attached to a post, an image, a video, a sound or any other file, its `variant` saying which. */
const media = (secrecy: Secrecy): Type => ({
  type: 'union',
  tag: 'variant',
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
        ...fileFields(secrecy, { type: 'string', max: 255, pattern: FILE_TYPE_PATTERN }, { type: 'integer', min: 0 }),
        name: { type: 'string', min: 1, max: 255 },
        alt: ALT,
      },
      required: fileRequired(secrecy, 'name'),
    },
  },
});

/** 10 §1: spaces, each defined by its owner's space record. */
export const SPACE_DEFINITION: Definition = {
  name: 'space',
  storage: 'addressable',
  space: 'self',
  slot: { type: 'string', min: 1, max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*' },
  types: { avatar: avatar('either') },
  body: {
    type: 'object',
    fields: {
      name: { type: 'string', max: 256, index: ['prefix', 'text'] },
      type: { type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*', index: ['exact'] },
      avatar: { type: 'ref', to: 'avatar' },
      relays: { type: 'array', of: { type: 'url', max: 2048 }, min: 1, max: 16, unique: true },
      visibility: { type: 'string', values: ['hidden', 'listed', 'public'] },
      content: { type: 'string', max: 10000, index: ['text'] },
    },
    required: ['relays'],
  },
};

/** 10 §3: a space's members, one record each, by its owner. */
export const MEMBER_DEFINITION: Definition = {
  name: 'member',
  storage: 'addressable',
  space: 'required',
  author: 'owner',
  slot: { type: 'identity' },
  body: {
    type: 'object',
    fields: {
      role: { type: 'string', values: ['reader', 'writer', 'moderator'], index: ['exact'] },
    },
    required: ['role'],
  },
};

/** kinds/follow.md: that its author follows an identity, its slot. */
export const FOLLOW_DEFINITION: Definition = {
  name: 'follow',
  storage: 'addressable',
  slot: { type: 'identity' },
  body: { type: 'object', fields: {} },
};

/** kinds/fields.md: related web pages, each with what to call it. */
const LINKS: Type = {
  type: 'array',
  of: { type: 'object', fields: { url: { type: 'url', max: 2048 }, title: { type: 'string', min: 1, max: 128 } }, required: ['url'] },
  max: 16,
};

/** kinds/fields.md#labels: what a record's author says it is, to hide or mark it by. */
const LABELS: Type = { type: 'array', of: { type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*' }, max: 16, unique: true, index: ['exact'] };

/** kinds/payment-methods.md: how to pay someone, as URIs of each scheme's own, the one to use first first. */
export const PAYMENT_METHODS_DEFINITION: Definition = {
  name: 'payment-methods',
  storage: 'addressable',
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
 * 09 §1: an identity's homes, the relays that each hold everything it publishes
 * and take what's meant for it. Relays keep it with its author's key records.
 */
export const HOMES_DEFINITION: Definition = {
  name: 'homes',
  storage: 'addressable',
  slot: { type: 'string', max: 0 },
  space: 'forbidden',
  confirm: true,
  expires: 'forbidden',
  body: {
    type: 'object',
    fields: {
      relays: { type: 'array', of: { type: 'url', max: 512 }, min: 1, max: 3, unique: true },
    },
    required: ['relays'],
  },
};

/** kinds/site.md: a static website, whose manifest lists its files (see sites.ts). */
export const SITE_DEFINITION: Definition = {
  name: 'site',
  storage: 'addressable',
  slot: { type: 'string', pattern: '([a-z0-9]+(-[a-z0-9]+)*)?' },
  types: { avatar: avatar('public') },
  body: {
    type: 'object',
    fields: {
      manifest: {
        type: 'object',
        fields: { cid: { type: 'cid', index: ['exact'] }, size: { type: 'integer', min: 1 } },
        required: ['cid', 'size'],
      },
      servers: { type: 'array', of: { type: 'url', max: 2048 }, min: 1, max: 8, unique: true },
      title: { type: 'string', min: 1, max: 256, index: ['prefix', 'text'] },
      summary: { type: 'string', max: 1000, index: ['text'] },
      icon: { type: 'ref', to: 'avatar' },
      source: { type: 'url', max: 2048 },
      copiedFrom: { type: 'url', max: 2048, index: ['exact'] },
    },
    required: ['manifest', 'servers'],
  },
};

/** kinds/kind-info.md: what people need to know about a kind. */
export const KIND_INFO_DEFINITION: Definition = {
  name: 'kind-info',
  storage: 'addressable',
  slot: { type: 'cid' },
  types: { avatar: avatar('public') },
  body: {
    type: 'object',
    fields: {
      title: { type: 'string', max: 128, index: ['prefix', 'text'] },
      summary: { type: 'string', max: 1000, index: ['text'] },
      content: { type: 'string', index: ['text'] },
      fields: { type: 'map', of: { type: 'string' } },
      definition: { type: 'string', max: 65536 },
      status: { type: 'string', values: ['active', 'deprecated'], index: ['exact'] },
      replaces: { type: 'array', of: { type: 'cid' }, unique: true, index: ['exact'] },
      replacedBy: { type: 'array', of: { type: 'cid' }, unique: true, index: ['exact'] },
      fallback: { type: 'array', of: { type: 'string', max: 69 }, min: 1, max: 8, unique: true },
      icon: { type: 'ref', to: 'avatar' },
      links: LINKS,
    },
  },
};

/**
 * 11 §1: encryption keys, one record each, at the CID that what's sealed to
 * them names. People encrypt to the one published last, so none is deleted or
 * expires, which would make an older one the last.
 */
export const ENCRYPTION_KEY_DEFINITION: Definition = {
  name: 'encryption-key',
  storage: 'addressable',
  slot: { type: 'cid', from: ['author', 'body.publicKey'] },
  key: 'root',
  expires: 'forbidden',
  deleters: [],
  space: 'forbidden',
  body: {
    type: 'object',
    fields: {
      publicKey: { type: 'key', role: ['encryption'] },
      name: { type: 'string' },
      revoked: { type: 'string', values: ['retired', 'compromised'], ratchet: true },
    },
    required: ['publicKey'],
  },
};

/** kinds/channel-message.md: a channel's messages, such as those between a client and a remote signer. `key` is the encryption key each side's first is sealed to (11 §2). */
export const CHANNEL_MESSAGE_DEFINITION: Definition = {
  name: 'channel-message',
  storage: 'regular',
  space: 'forbidden',
  expires: 'required',
  maxLifetime: 86400,
  readers: ['body.to'],
  body: {
    type: 'object',
    fields: {
      to: { type: 'identity', index: ['exact'] },
      key: { type: 'cid' },
      ciphertext: { type: 'base64url' },
    },
    required: ['to', 'ciphertext'],
  },
};

/**
 * kinds/wrap.md: a wrap, one record sealed to one reader, by nobody, so that relays
 * see whom it's for and the record's kind, but not who sent it. `key` is the
 * encryption key it's sealed to (11 §2).
 */
export const WRAP_DEFINITION: Definition = {
  name: 'wrap',
  storage: 'regular',
  author: 'null',
  space: 'forbidden',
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

/** 01 §5.2, kinds/fields.md: a URI that refers to something: a record's (01 §5.1), or a web page's, a Nostr event's, a book's. */
const URI: Type = { type: 'url', max: 2048, index: ['exact'] };

/**
 * 01 §5.2, kinds/fields.md: what a record says of the URIs its body names: of a record,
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
 * elsewhere (`nostr:npub1…`, an ActivityPub actor's id, a Bluesky DID).
 */
const MENTIONS: Type = { type: 'array', of: { type: 'url', max: 2048 }, max: 256, unique: true, index: ['exact'] };

/** kinds/fields.md: a hashtag, lowercase and without its `#`: letters of any script with their marks, digits and `_`. */
const TOPIC: Type = { type: 'string', max: 64, pattern: '[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_]+' };
const TOPICS: Type = { type: 'array', of: TOPIC, max: 32, unique: true, index: ['exact'] };

/**
 * kinds/fields.md#facets: a facet, which marks code points `start` to `end` of `content` as one
 * of its variants, or in some styles, or both. Not closed, so apps can add
 * features and styles without a new kind. Not indexed: `mentions` and `topics` are.
 */
const facet = (variants: Record<string, Type>): Type => ({
  type: 'object',
  fields: {
    start: { type: 'integer', max: 100000 },
    end: { type: 'integer', min: 1, max: 100000 },
    styles: { type: 'array', of: { type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*' }, min: 1, max: 8, unique: true },
    feature: { type: 'union', tag: 'variant', variants, closed: false },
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

const FACETS: Type = { type: 'array', of: { type: 'ref', to: 'facet' }, max: 256 };

/**
 * kinds/profile.md: profiles. Feeds load one for every author, so a bio mentions few: an
 * identity is some 1,200 characters.
 */
export const PROFILE_DEFINITION: Definition = {
  name: 'profile',
  storage: 'addressable',
  slot: { type: 'string', max: 0 },
  types: { avatar: avatar('either'), image: image('either'), emoji: emoji('either'), facet: FACET },
  body: {
    type: 'object',
    fields: {
      name: { type: 'string', max: 256, index: ['prefix', 'text'] },
      avatar: { type: 'ref', to: 'avatar' },
      banner: { type: 'ref', to: 'image' },
      content: { type: 'string', max: 10000, index: ['text'] },
      mentions: { ...MENTIONS, max: 8 },
      topics: TOPICS,
      emojis: { ...EMOJIS, max: 8 },
      facets: FACETS,
      links: LINKS,
      location: { type: 'string', max: 128 },
      labels: LABELS,
    },
  },
};

/** kinds/post.md: a short post, which starts a thread and answers nothing. */
export const POST_DEFINITION: Definition = {
  name: 'post',
  storage: 'addressable',
  slot: { type: 'string' },
  types: { image: image('either'), media: media('either'), emoji: emoji('either'), facet: FACET },
  body: {
    type: 'object',
    fields: {
      content: { type: 'string', max: 100000, index: ['text'] },
      mentions: MENTIONS,
      topics: TOPICS,
      quote: URI,
      languages: { type: 'array', of: LANGUAGE, max: 8, unique: true, index: ['exact'] },
      labels: LABELS,
      media: { type: 'array', of: { type: 'ref', to: 'media' }, max: 20 },
      refs: REFS,
      emojis: EMOJIS,
      facets: FACETS,
    },
    required: ['content'],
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
  storage: 'addressable',
  slot: { type: 'string' },
  types: { image: image('either'), media: media('either'), emoji: emoji('either'), facet: FACET },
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
      media: { type: 'array', of: { type: 'ref', to: 'media' }, max: 20 },
      refs: REFS,
      emojis: EMOJIS,
      facets: FACETS,
    },
    required: ['content', 'parent', 'ancestors', 'depth'],
  },
};

/**
 * kinds/reaction.md: an author's reactions to one thing, a record, a person or anything
 * else with a URI: each an emoji, or the `cid` of a custom one in `emojis`.
 */
export const REACTION_DEFINITION: Definition = {
  name: 'reaction',
  storage: 'addressable',
  slot: { type: 'cid', from: ['body.subject'] },
  types: { image: image('either'), emoji: emoji('either') },
  body: {
    type: 'object',
    fields: {
      subject: URI,
      reactions: { type: 'array', of: { type: 'string', min: 1, max: 128 }, min: 1, max: 16, unique: true, index: ['exact'] },
      emojis: EMOJIS,
      mentions: MENTIONS,
      refs: REFS,
    },
    required: ['subject', 'reactions'],
  },
};

/** kinds/repost.md: a repost of one thing, of whatever a reaction may be to. */
export const REPOST_DEFINITION: Definition = {
  name: 'repost',
  storage: 'addressable',
  slot: { type: 'cid', from: ['body.subject'] },
  types: { image: image('either') },
  body: {
    type: 'object',
    fields: { subject: URI, mentions: MENTIONS, refs: REFS },
    required: ['subject'],
  },
};

/** kinds/room.md: the bytes of a room's secret or locator, 32, in base64url: 43 characters. */
const LOCATOR: Type = { type: 'string', pattern: '[A-Za-z0-9_\\-]{43}' };

/**
 * kinds/room.md: a room, a conversation of up to 64 people: who is in it, and
 * the secret that opens it. It goes to each of them in a wrap, never published
 * by itself. Its slot is the other person of a chat between two, or random.
 */
export const ROOM_DEFINITION: Definition = {
  name: 'room',
  storage: 'addressable',
  slot: { type: 'string', min: 1, max: 256 },
  publish: 'refuse',
  space: 'forbidden',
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
    closed: false,
  },
};

/**
 * kinds/room-record.md: what relays see of anything said in a room: a record
 * by nobody, found only by who knows its room's locator, holding a signed one.
 */
export const ROOM_RECORD_DEFINITION: Definition = {
  name: 'room-record',
  storage: 'regular',
  author: 'null',
  space: 'forbidden',
  deleters: ['body.deleter'],
  unlisted: 'body.locator',
  body: {
    type: 'object',
    fields: {
      locator: { ...LOCATOR, index: ['exact'] },
      deleter: { type: 'identity' },
      ciphertext: { type: 'base64url' },
    },
    required: ['locator', 'ciphertext'],
  },
};

/** kinds/channel-request.md: what an app that shows a pairing URI asks for, encrypted under the URI's secret, and found only by who has it. */
export const CHANNEL_REQUEST_DEFINITION: Definition = {
  name: 'channel-request',
  storage: 'regular',
  space: 'forbidden',
  expires: 'required',
  maxLifetime: 86400,
  unlisted: 'body.locator',
  body: {
    type: 'object',
    fields: {
      locator: { ...LOCATOR, index: ['exact'] },
      ciphertext: { type: 'base64url' },
    },
    required: ['locator', 'ciphertext'],
  },
};

/** kinds/message.md: a message in a room. A later version is an edit, and one whose `state` is `deleted` is the last. */
export const MESSAGE_DEFINITION: Definition = {
  name: 'message',
  storage: 'addressable',
  slot: { type: 'string', min: 1 },
  publish: 'refuse',
  space: 'forbidden',
  types: {
    image: image('secret'),
    media: media('secret'),
    emoji: emoji('secret'),
    facet: facet({ mention: { type: 'object', fields: { uri: { type: 'url', max: 2048 } }, required: ['uri'] }, link: LINK, emoji: EMOJI_FACET }),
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
  },
};

/** kinds/message-reaction.md: someone's reactions to one message in a room. None takes them back. */
export const MESSAGE_REACTION_DEFINITION: Definition = {
  name: 'message-reaction',
  storage: 'addressable',
  slot: { type: 'cid', from: ['body.subject'] },
  publish: 'refuse',
  space: 'forbidden',
  types: { emoji: emoji('secret') },
  body: {
    type: 'object',
    fields: {
      locator: LOCATOR,
      subject: { type: 'url', max: 2048 },
      reactions: { type: 'array', of: { type: 'string', min: 1, max: 128 }, max: 16, unique: true },
      emojis: EMOJIS,
    },
    required: ['locator', 'subject', 'reactions'],
  },
};

/** kinds/room-leave.md: that its author has left a room, or, by its owner, that the group has ended. */
export const ROOM_LEAVE_DEFINITION: Definition = {
  name: 'room-leave',
  storage: 'regular',
  publish: 'refuse',
  space: 'forbidden',
  body: { type: 'object', fields: { locator: LOCATOR }, required: ['locator'] },
};

/** 02 §2: a kind's id, the CID of its definition. */
export function kindOf(definition: Definition): string {
  return cidOf(definition as unknown as Record<string, unknown>);
}

/** The protocol's own kinds (02 §9). */
export const KEY_KIND = kindOf(KEY_DEFINITION);
export const ENCRYPTION_KEY_KIND = kindOf(ENCRYPTION_KEY_DEFINITION);
export const DELETION_KIND = kindOf(DELETION_DEFINITION);
export const AUTH_KIND = kindOf(AUTH_DEFINITION);
export const SPACE_KIND = kindOf(SPACE_DEFINITION);
export const MEMBER_KIND = kindOf(MEMBER_DEFINITION);
export const HOMES_KIND = kindOf(HOMES_DEFINITION);

/** The standard kinds, which nothing in the protocol depends on (kinds/README.md). */
export const PROFILE_KIND = kindOf(PROFILE_DEFINITION);
export const FOLLOW_KIND = kindOf(FOLLOW_DEFINITION);
export const POST_KIND = kindOf(POST_DEFINITION);
export const COMMENT_KIND = kindOf(COMMENT_DEFINITION);
export const REACTION_KIND = kindOf(REACTION_DEFINITION);
export const REPOST_KIND = kindOf(REPOST_DEFINITION);
export const PAYMENT_METHODS_KIND = kindOf(PAYMENT_METHODS_DEFINITION);
export const WRAP_KIND = kindOf(WRAP_DEFINITION);
export const ROOM_KIND = kindOf(ROOM_DEFINITION);
export const ROOM_RECORD_KIND = kindOf(ROOM_RECORD_DEFINITION);
export const MESSAGE_KIND = kindOf(MESSAGE_DEFINITION);
export const MESSAGE_REACTION_KIND = kindOf(MESSAGE_REACTION_DEFINITION);
export const ROOM_LEAVE_KIND = kindOf(ROOM_LEAVE_DEFINITION);
export const SITE_KIND = kindOf(SITE_DEFINITION);
export const CHANNEL_MESSAGE_KIND = kindOf(CHANNEL_MESSAGE_DEFINITION);
export const CHANNEL_REQUEST_KIND = kindOf(CHANNEL_REQUEST_DEFINITION);
export const KIND_INFO_KIND = kindOf(KIND_INFO_DEFINITION);

/** The protocol's own kinds by name, which every relay ships with (02 §9, 05 §4). */
export const PROTOCOL_DEFINITIONS: Readonly<Record<string, Definition>> = {
  key: KEY_DEFINITION,
  'encryption-key': ENCRYPTION_KEY_DEFINITION,
  deletion: DELETION_DEFINITION,
  auth: AUTH_DEFINITION,
  space: SPACE_DEFINITION,
  member: MEMBER_DEFINITION,
  homes: HOMES_DEFINITION,
};

/** The standard kinds by name (kinds/README.md). */
export const STANDARD_DEFINITIONS: Readonly<Record<string, Definition>> = {
  profile: PROFILE_DEFINITION,
  follow: FOLLOW_DEFINITION,
  post: POST_DEFINITION,
  comment: COMMENT_DEFINITION,
  reaction: REACTION_DEFINITION,
  repost: REPOST_DEFINITION,
  'payment-methods': PAYMENT_METHODS_DEFINITION,
  wrap: WRAP_DEFINITION,
  room: ROOM_DEFINITION,
  'room-record': ROOM_RECORD_DEFINITION,
  message: MESSAGE_DEFINITION,
  'message-reaction': MESSAGE_REACTION_DEFINITION,
  'room-leave': ROOM_LEAVE_DEFINITION,
  site: SITE_DEFINITION,
  'channel-message': CHANNEL_MESSAGE_DEFINITION,
  'channel-request': CHANNEL_REQUEST_DEFINITION,
  'kind-info': KIND_INFO_DEFINITION,
};

/** Every kind this repository defines, by name. */
export const ALL_DEFINITIONS: Readonly<Record<string, Definition>> = { ...PROTOCOL_DEFINITIONS, ...STANDARD_DEFINITIONS };

/** Finds a kind's definition, or undefined when the verifier has none (01 §8). */
export type KindLookup = (kind: string) => Definition | undefined;

/** A lookup for every kind this repository defines (kinds/README.md) and any others given. The definitions given must be valid. */
export function kinds(...definitions: Definition[]): KindLookup {
  const map = new Map([...Object.values(ALL_DEFINITIONS), ...definitions].map((d) => [kindOf(d), d]));
  return (kind) => map.get(kind);
}

/** Can deletions remove records of this kind (02 §3.7, 04 §5)? */
export function isDeletable(d: Definition): boolean {
  return deletersOf(d).length > 0;
}

/** Can records of this kind delete others, by a field with `deletes` (02 §6.3, 04 §5)? */
export function canDelete(d: Definition): boolean {
  return Object.values(d.body.fields).some((t) => (t.type === 'array' ? t.of! : t).deletes === true);
}

/** Are records of this kind signed by their author's root (02 §3.14)? */
export function isRootSigned(d: Definition | undefined): boolean {
  return d?.key === 'root';
}

/** Are records of this kind written by their space's owner alone, so that only the owner removes them (02 §3.10, 10 §4)? */
export function isOwnerOnly(d: Definition): boolean {
  return d.author === 'owner' || d.space === 'self';
}

/** Who may delete records of this kind, as its `deleters` names them: the author, unless it says otherwise (02 §3.7, 04 §5). */
export function deletersOf(d: Definition): readonly string[] {
  return d.deleters ?? ['author'];
}

/** What a record holds at a path as definitions write them (02 §4): a member, or `body.` and a field. Undefined if it has none. */
export function valueAt(path: string, e: { body: Record<string, unknown> }): unknown {
  const [o, name] = path.startsWith('body.') ? [e.body, path.slice('body.'.length)] : [e as Record<string, unknown>, path];
  return Object.hasOwn(o, name) ? o[name] : undefined;
}

/** The identities a record holds at `paths` (02 §4), as `readers`, `deleters` and `target` name them. Assumes the record follows its kind. */
export function identitiesAt(paths: readonly string[], e: { author: string; slot?: string; body: Record<string, unknown> }): string[] {
  return paths.flatMap((p) => {
    const v = valueAt(p, e);
    return Array.isArray(v) ? (v as string[]) : typeof v === 'string' ? [v] : [];
  });
}

/** The type of what a record of a kind holds at a path (02 §4): `author`, `space`, `slot` in an addressable kind, or `body.` and a field. Undefined for any other. */
function typeAt(d: Definition, path: string): Type | undefined {
  if (path === 'author') return { type: 'identity' };
  if (path === 'space') return { type: 'address' };
  if (path === 'slot') return d.slot;
  const name = path.startsWith('body.') ? path.slice('body.'.length) : '';
  return Object.hasOwn(d.body.fields, name) ? d.body.fields[name] : undefined;
}

/** Does every record of a kind have something at a path `typeAt` knows? */
function alwaysAt(d: Definition, path: string): boolean {
  if (path === 'space') return d.space === 'required' || d.space === 'self';
  return !path.startsWith('body.') || (d.body.required ?? []).includes(path.slice('body.'.length));
}

/** 02 §8.2: check paths to identities, as `readers`, `deleters` and `target` take. */
function checkWho(d: Definition, paths: readonly string[], where: string): void {
  for (const p of paths) {
    if (p === 'slot' && d.slot === undefined) fail('invalid', `${where}: a regular kind has no slot`);
    const t = p === 'space' ? undefined : typeAt(d, p);
    if (t === undefined) fail('invalid', `${where}: ${p} is neither author, slot nor body. and a field`);
    if (p === 'author' && d.author === 'null') fail('invalid', `${where}: not author in a kind with author null, whose records are nobody's`);
    if (t.type !== 'identity' && !(t.type === 'array' && t.of!.type === 'identity')) fail('invalid', `${where}: ${p} is not of type identity, or an array of them`);
  }
}

/** What relays do with a record of this kind published to them (02 §3.12, 04 §4). */
export function publishOf(d: Definition): 'store' | 'pass' | 'refuse' {
  return d.publish ?? 'store';
}

/** 11 §2.1: are its records what sealed fields hold? They say who may read them, and relays refuse them bare. */
export function isSealable(d: Definition): boolean {
  return d.readers !== undefined && publishOf(d) === 'refuse';
}

/** Every kind this repository defines, alone. */
export const standardKinds: KindLookup = kinds();

// ---------------------------------------------------------------------------
// Values against types (02 §5, §8.1).

/** 02 §5: an absolute URL, with a scheme, that the WHATWG URL Standard can parse. */
export function isUrl(x: unknown): x is string {
  // Without a base, the URL Standard parses only absolute URLs, which have a scheme.
  return typeof x === 'string' && URL.canParse(x);
}

/** 11 §2: the fewest bytes of something sealed: an X-Wing ciphertext, a nonce, a tag, and one byte. */
export const MIN_SEALED = 1120 + 24 + 16 + 1;

const chars = (s: string) => [...s].length;

/** Check a value against a type, all the way down (02 §8.1). Throws `invalid:` naming the path. */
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
    // Values a later version may write, an identity of another DID method, a CID of another hash function, need only be well-formed (02 §5).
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
      if (!isWellFormedKey(v)) no('must be a key, u… (13 §5)');
      // A key of a type this version doesn't support passes: what it signs or receives is unsupported (13 §4).
      if (t.role !== undefined && !t.role.some((role) => isWellFormedKey(v, role))) no(`${keyTypeName(v as string)} is not allowed for ${t.role.join(' or ')} keys`);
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
      if (t.min !== undefined && (v as string).length < t.min) no(`must be at least ${t.min} characters`);
      if (t.max !== undefined && (v as string).length > t.max) no(`must be at most ${t.max} characters`);
      return;
    case 'encrypted':
    case 'sealed': {
      // What's in it is for whoever opens it to check (02 §5).
      let length = 0;
      try {
        length = b64u.decode(v, path).length;
      } catch {
        no(`must be ${t.type}, base64url without padding`);
      }
      if (length < MIN_SEALED) no(`must be ${t.type}, at least ${MIN_SEALED} bytes`);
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
        else if (t.closed === false) checkUnnamed(x, `${path}.${k}`, k);
        else no(`unknown member ${k}`);
      }
      for (const group of t.requiredAny ?? []) if (!group.some((f) => Object.hasOwn(o, f))) no(`must have at least one of ${group.join(', ')}`);
      return;
    }
    case 'union': {
      if (t.tag !== undefined) {
        if (!isObject(v)) no(`must be an object whose ${t.tag} names its variant`);
        const o = v as Record<string, unknown>;
        const name = o[t.tag];
        if (typeof name !== 'string') no(`missing ${t.tag}, which names its variant`);
        const variant = Object.hasOwn(t.variants!, name as string) ? t.variants![name as string] : undefined;
        const { [t.tag]: _, ...rest } = o;
        if (variant) return checkValue(variant, rest, path, types);
        if (t.closed !== false) no(`${t.tag} must be one of ${Object.keys(t.variants!).map((x) => JSON.stringify(x)).join(', ')}`);
        // A variant the kind doesn't name, in a union that isn't closed: its name a member name, as every
        // variant's is, and any members (02 §5).
        if (!FIELD_NAME.test(name as string)) no(`${t.tag} holds a variant's name, a member name: a lowercase letter, then letters and digits`);
        for (const [k, x] of Object.entries(rest)) checkUnnamed(x, `${path}.${k}`, k);
        return;
      }
      // An untagged union's variants hold different JSON types, so a value's own picks the one to check it against (02 §5.16).
      const kind = valueKind(v);
      for (const variant of Object.values(t.variants!)) {
        if (typeKind(variant, types) === kind) return checkValue(variant, v, path, types);
      }
      return no(`must be ${Object.values(t.variants!).map((x) => a(typeKind(x, types)!)).join(' or ')}`);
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
 * A member a definition doesn't name, in an object or body that isn't closed
 * (02 §5.13): any value 01 §3 allows, whose member names, all the way down,
 * are member names. Its values and depth are checked with the body's (01 §3).
 */
function checkUnnamed(v: unknown, path: string, name?: string): void {
  if (name !== undefined && !FIELD_NAME.test(name)) {
    fail('invalid', `${path}: member names are a lowercase letter, then letters and digits (${JSON.stringify(name)})`);
  }
  if (Array.isArray(v)) v.forEach((x, i) => checkUnnamed(x, `${path}[${i}]`));
  else if (isObject(v)) for (const [k, x] of Object.entries(v)) checkUnnamed(x, `${path}.${k}`, k);
}

/** The JSON types an untagged union's variants are told apart by (02 §5.16). */
type Kind = 'string' | 'integer' | 'boolean' | 'array' | 'object';

function valueKind(v: unknown): Kind | undefined {
  if (typeof v === 'string') return 'string';
  if (typeof v === 'number') return 'integer';
  if (typeof v === 'boolean') return 'boolean';
  if (Array.isArray(v)) return 'array';
  if (isObject(v)) return 'object';
  return undefined;
}

/** The JSON type a type's values have; undefined for an untagged union, which can't be a variant (02 §5.16). */
function typeKind(t: Type, types: Record<string, Type>): Kind | undefined {
  switch (t.type) {
    case 'integer':
    case 'boolean':
    case 'array':
      return t.type;
    case 'object':
    case 'map':
    case 'filter':
      return 'object';
    case 'union':
      return t.tag === undefined ? undefined : 'object';
    case 'ref': {
      const named = Object.hasOwn(types, t.to!) ? types[t.to!] : undefined;
      return named && named.type !== 'ref' ? typeKind(named, types) : undefined;
    }
    default:
      return 'string';
  }
}

/**
 * 02 §7: the part of a valid body that its kind's types name, on paths
 * indexes reach: what relays index, and what conditions on body paths see.
 * Members a definition doesn't name are left out, and so is what's in a
 * variant the kind doesn't name, a `ref` or a `map`, but for a tagged
 * union's tag, which is indexed whichever variant it names.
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
      if (t.tag !== undefined) {
        if (!isObject(v) || typeof v[t.tag] !== 'string') return undefined;
        const name = v[t.tag] as string;
        const variant = Object.hasOwn(t.variants!, name) ? t.variants![name]! : undefined;
        // A ref variant, like one the kind doesn't name, gives only its tag: a path doesn't go through a ref.
        const inner = variant?.type === 'object' ? (named(variant, v, types) as Record<string, unknown>) : {};
        return { ...inner, [t.tag]: name };
      }
      const kind = valueKind(v);
      const variant = Object.values(t.variants!).find((x) => typeKind(x, types) === kind);
      return variant ? named(variant, v, types) : undefined;
    }
    case 'ref':
    case 'map':
      return undefined;
    default:
      return v;
  }
}

// ---------------------------------------------------------------------------
// Checking a definition (02 §8.2).

/** The members each type takes besides `type` and `index` (02 §5), and those it requires. */
const TAKES: Record<TypeName, { optional: string[]; required?: string[] }> = {
  string: { optional: ['min', 'max', 'values', 'pattern', 'ratchet'] },
  integer: { optional: ['min', 'max'] },
  boolean: { optional: [] },
  timestamp: { optional: [] },
  identity: { optional: ['deletes'] },
  id: { optional: ['target', 'deletes'] },
  address: { optional: ['target', 'deletes'] },
  cid: { optional: ['from'] },
  key: { optional: ['role'] },
  url: { optional: ['max'] },
  base64url: { optional: ['min', 'max'] },
  encrypted: { optional: [], required: ['key', 'of'] },
  sealed: { optional: ['kind'], required: ['to', 'key'] },
  array: { optional: ['min', 'max', 'unique'], required: ['of'] },
  object: { optional: ['required', 'requiredAny', 'closed'], required: ['fields'] },
  map: { optional: ['max'], required: ['of'] },
  ref: { optional: [], required: ['to'] },
  union: { optional: ['tag', 'closed'], required: ['variants'] },
  filter: { optional: ['max'] },
};

/** 02 §7: the types `exact` indexes, alone or in an array. */
const SCALARS: ReadonlySet<string> = new Set(['string', 'integer', 'boolean', 'timestamp', 'identity', 'id', 'address', 'cid', 'key', 'url']);
/** 02 §7.4: the types `sort` indexes, one value at a path. Not booleans: nothing is sorted true or false. */
const SORTABLE: ReadonlySet<string> = new Set(['string', 'integer', 'timestamp', 'identity', 'id', 'address', 'cid', 'key', 'url']);
/** 02 §3.3: what a slot may hold. */
const SLOT_TYPES: ReadonlySet<string> = new Set(['string', 'identity', 'id', 'address', 'cid']);
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** 02 §7: a mode is a lowercase word. */
const MODE = /^[a-z]+$/;
/** A type's name with its article: `a string`, `an integer`. */
const a = (name: string) => (/^[aeio]/.test(name) ? `an ${name}` : `a ${name}`);

/** Body paths, without `body.`, to the modes a kind indexes them in. */
export type IndexMap = ReadonlyMap<string, readonly string[]>;

/**
 * Can a type with these modes be indexed (02 §7)? Undefined if so, else why
 * not. `single` says whether its path holds one value, going through no array.
 */
function modeProblem(t: Type, mode: string, single: boolean): string | undefined {
  // An array of an untagged union: each element is one of its variants, so each must allow the mode, as an array's elements (02 §7.5).
  if (t.type === 'array' && t.of!.type === 'union' && t.of!.tag === undefined && MODE.test(mode)) {
    if (mode === 'sort') return 'sort indexes a path with one value, not one through an array';
    for (const v of Object.values(t.of!.variants!)) {
      if (v.type === 'array') return `${mode} indexes an array's elements, not arrays in it`;
      const problem = modeProblem(v, mode, false);
      if (problem) return problem;
    }
    return undefined;
  }
  const elem = t.type === 'array' ? t.of!.type : t.type;
  const scalar = SCALARS.has(elem) && (t.type !== 'array' || SCALARS.has(t.of!.type));
  if (mode === 'exact') return scalar ? undefined : `exact indexes ${[...SCALARS].join(', ')} and arrays of them`;
  if (mode === 'text' || mode === 'prefix') return elem === 'string' ? undefined : `${mode} indexes strings and arrays of strings`;
  if (mode === 'sort') {
    if (!SORTABLE.has(t.type)) return `sort indexes one value of ${[...SORTABLE].join(', ')}, not ${a(t.type)}`;
    return single ? undefined : 'sort indexes a path with one value, not one through an array';
  }
  // A mode this document doesn't define: allowed on any type, if it is a lowercase word (02 §8.2).
  return MODE.test(mode) ? undefined : `modes are lowercase words, not ${JSON.stringify(mode)}`;
}

/**
 * The paths a definition indexes, as they are found. A path reached through
 * several variants of a union is one path, indexed in the same modes in each,
 * and of one type if it is sorted (02 §7).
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

/**
 * 02 §5.16: a union's variants. A tagged union's are objects, or refs to named
 * objects, which don't name the tag; an untagged union's hold different JSON
 * types, and none is an untagged union.
 */
function checkUnion(t: Type, where: string, d: Definition): void {
  const variants = Object.entries(t.variants!);
  if (variants.length === 0) fail('invalid', `${where}: a union has at least one variant`);
  const types = d.types ?? {};
  if (t.tag === undefined) {
    if (t.closed !== undefined) fail('invalid', `${where}: only a tagged union takes closed`);
    const seen = new Map<Kind, string>();
    for (const [name, v] of variants) {
      const kind = typeKind(v, types);
      if (kind === undefined) fail('invalid', `${where}.variants.${name}: an untagged union's variants are no untagged unions`);
      const other = seen.get(kind);
      if (other !== undefined) fail('invalid', `${where}.variants.${name}: holds ${a(kind)}, as ${other} does, so without a tag nothing tells them apart`);
      seen.set(kind, name);
    }
    return;
  }
  if (!FIELD_NAME.test(t.tag)) fail('invalid', `${where}.tag: a member name, a lowercase letter, then letters and digits`);
  for (const [name, v] of variants) {
    const named = v.type === 'ref' && Object.hasOwn(types, v.to!) ? types[v.to!] : v;
    if (named?.type !== 'object') fail('invalid', `${where}.variants.${name}: a tagged union's variants are objects, or refs to named objects`);
    if (Object.hasOwn(named.fields!, t.tag)) fail('invalid', `${where}.variants.${name}: names ${t.tag}, which is the union's tag`);
  }
}

/**
 * Walk a type: check it follows 02 §5, and collect the paths it indexes.
 * `reachable` says whether a path reaches it (02 §7), and `indexable`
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
    if (d.author === 'null') fail('invalid', `${where}: no encrypted in a kind with author null, as only a record's author opens it`);
  }
  if (t.type === 'sealed' && !/^definition\.body\.fields\.[^.]+$/.test(where)) fail('invalid', `${where}: only a field's type is sealed`);
  if (t.type === 'encrypted' || t.type === 'sealed') {
    // Whoever opens it looks here, so they're always there (02 §5.18).
    for (const [member, type] of [['to', 'identity'], ['key', 'cid'], ['kind', 'cid']] as const) {
      const p = t[member];
      if (p === undefined) continue;
      const at = p === 'slot' || p.startsWith('body.') ? typeAt(d, p) : undefined;
      if (at?.type !== type || !alwaysAt(d, p)) fail('invalid', `${where}.${member}: slot, or body. and a required field, of type ${type}`);
    }
  }
  const inField = /^definition\.body\.fields\.[^.]+(\.of)?$/.test(where);
  if (t.target !== undefined && !inField) fail('invalid', `${where}: only a field's type, or its array's elements', takes target`);
  if (t.target?.author !== undefined) checkWho(d, t.target.author, `${where}.target.author`);
  if (t.deletes !== undefined) {
    if ((t.deletes as boolean) === false) fail('invalid', `${where}.deletes: true, or absent`);
    if (!inField) fail('invalid', `${where}: only a field's type, or its array's elements', takes deletes`);
    // A record named one by one is in the deletion's space (10 §2). An identity is in none.
    if (t.type !== 'identity' && t.target?.space !== 'same') fail('invalid', `${where}.deletes: only with a target whose space is same`);
  }
  if (t.ratchet !== undefined) {
    if (!/^definition\.body\.fields\.[^.]+$/.test(where) || d.storage !== 'addressable') fail('invalid', `${where}: only a field of an addressable kind takes ratchet`);
    if (t.values === undefined) fail('invalid', `${where}: ratchet orders values, so it needs them`);
  }
  if (t.type === 'ref' && !(d.types && Object.hasOwn(d.types, t.to!))) fail('invalid', `${where}: no type named ${JSON.stringify(t.to)} in types`);
  if (t.type === 'union') checkUnion(t, where, d);
  // A tagged union's index is its tag's, a string; an untagged union's is its value's, whichever variant holds it (02 §7.5).
  const tagged = t.type === 'union' && t.tag !== undefined;
  const at = tagged ? `${path}.${t.tag}` : path;
  const indexed: Type = tagged ? { type: 'string' } : t;
  if (t.index === undefined) {
    if (reachable && indexable) out.add(at, indexed, [], where);
  } else {
    if (!indexable || !reachable) {
      fail('invalid', `${where}: only the type of a field or an object's member, or a tagged union an array holds, on a path that a query can reach, takes index`);
    }
    for (const mode of t.index) {
      if (t.type === 'union' && !tagged) {
        if (mode === 'sort') fail('invalid', `${where}: sort indexes one type, not an untagged union`);
        for (const [name, v] of Object.entries(t.variants!)) {
          const problem = modeProblem(v, mode, single);
          if (problem) fail('invalid', `${where}.variants.${name}: ${problem}`);
        }
      } else {
        const problem = modeProblem(indexed, mode, single);
        if (problem) fail('invalid', `${where}: ${problem}`);
      }
    }
    out.add(at, indexed, t.index, where);
  }
  switch (t.type) {
    case 'union':
      // A path goes through a union into each variant, as if it were the union (02 §7.5).
      for (const [name, v] of Object.entries(t.variants!)) walk(v, `${where}.variants.${name}`, path, reachable, false, d, out, single);
      break;
    case 'array':
      // A tagged union's index is its tag's, at a path of its own, so one may be indexed as an array's elements too (02 §5.12).
      walk(t.of!, `${where}.of`, path, reachable, t.of!.type === 'union' && t.of!.tag !== undefined, d, out, false);
      break;
    case 'map':
      walk(t.of!, `${where}.of`, path, false, false, d, out);
      break;
    case 'encrypted':
      // Nobody but the author sees what's in it, so it's no field's: no path reaches it, and it takes no target or deletes (02 §6.3).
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
 * Check a definition (02 §8.2): that it follows the schema of definitions, and
 * the rules beyond it. Returns the paths it indexes, with their modes.
 * Throws `invalid:` saying why not.
 */
export function checkDefinition(x: unknown): IndexMap {
  if (isObject(x) && checked.has(x)) return checked.get(x)!;
  if (!isObject(x)) fail('invalid', 'a definition is an object');
  canonical(x); // JSON with integers only (13 §1)
  checkValue(DEFINITION_SCHEMA.body, x, 'definition', DEFINITION_SCHEMA.types);
  const d = x as unknown as Definition;
  if (!NAME.test(d.name)) fail('invalid', 'definition.name: lowercase letters and digits, in words joined by single hyphens');
  if (d.body.type !== 'object') fail('invalid', `definition.body: a body is an object, not ${a(d.body.type)}`);
  if (d.storage === 'addressable') {
    if (d.slot === undefined) fail('invalid', 'definition.slot: an addressable kind says what its slot holds');
    if (!SLOT_TYPES.has(d.slot.type)) fail('invalid', `definition.slot: a slot holds ${[...SLOT_TYPES].map(a).join(', ')}, not ${a(d.slot.type)}`);
  } else if (d.slot !== undefined) {
    fail('invalid', 'definition.slot: a regular kind has no slot');
  }
  if (d.maxLifetime !== undefined && d.expires === 'forbidden') fail('invalid', 'definition.maxLifetime: not with expires forbidden');
  if (d.space === 'self' && d.storage !== 'addressable') fail('invalid', 'definition.space: self only in an addressable kind, whose records have addresses');
  if (d.author === 'owner' && d.space !== 'required' && d.space !== 'self') fail('invalid', 'definition.author: owner only with space required or self');
  if (d.confirm === false) fail('invalid', 'definition.confirm: only true');
  if (d.author === 'null') {
    // Nothing proves who made such a record, so nothing can be its author's (01 §6).
    if (d.storage !== 'regular' || d.space !== 'forbidden' || d.deleters === undefined) fail('invalid', 'definition.author: null only with storage regular, space forbidden and deleters');
    if (d.scope !== undefined) fail('invalid', 'definition.scope: not with author null, whose records no signer signs');
    if (d.confirm !== undefined) fail('invalid', 'definition.confirm: not with author null, whose records no signer signs');
    if (d.key !== undefined) fail('invalid', 'definition.key: not with author null, who has no root');
  }
  if (d.key === 'root') {
    // A signing key, which may be stolen, can't make these records, so it can't delete them either (02 §3.14).
    if (d.deleters?.length !== 0) fail('invalid', 'definition.key: root only with deleters []');
    if (d.scope !== undefined) fail('invalid', 'definition.scope: not with key root, which signers never sign with for a client');
    if (d.confirm !== undefined) fail('invalid', 'definition.confirm: not with key root, which signers never sign with for a client');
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
  if (d.storage === 'addressable' && d.deleters?.some((p) => p.startsWith('body.'))) fail('invalid', 'definition.deleters: a body field only in a regular kind');
  if (d.readers !== undefined) {
    checkWho(d, d.readers, 'definition.readers');
    for (const p of d.readers) {
      if (!alwaysAt(d, p)) fail('invalid', `definition.readers: ${p} is not a required field`);
      if (p.startsWith('body.') && !typeAt(d, p)!.index?.includes('exact')) fail('invalid', `definition.readers: ${p} is not indexed exact`);
    }
    if (d.space !== 'forbidden') fail('invalid', 'definition.readers: only with space forbidden');
  }
  if (d.unlisted !== undefined) {
    const t = d.unlisted.startsWith('body.') ? typeAt(d, d.unlisted) : undefined;
    if (t === undefined || !alwaysAt(d, d.unlisted)) fail('invalid', `definition.unlisted: ${d.unlisted} is not body. and a required field`);
    if ((t.type !== 'string' && t.type !== 'cid') || !t.index?.includes('exact')) fail('invalid', `definition.unlisted: ${d.unlisted} is not of type string or cid, indexed exact`);
    if (d.space !== 'forbidden') fail('invalid', 'definition.unlisted: only with space forbidden');
    if (d.readers !== undefined) fail('invalid', 'definition.unlisted: not with readers');
  }
  for (const p of d.slot?.from ?? []) {
    if (p === 'slot' || typeAt(d, p) === undefined) fail('invalid', `definition.slot.from: ${p} is neither author, space nor body. and a field`);
    // Such a record's space is its own address, which its slot is in.
    if (p === 'space' && d.space === 'self') fail('invalid', 'definition.slot.from: not space in a kind with space self');
  }
  for (const p of d.scope ?? []) {
    if (p === 'slot' && d.slot === undefined) fail('invalid', 'definition.scope: a regular kind has no slot');
    const t = p === 'slot' || p.startsWith('body.') ? typeAt(d, p) : undefined;
    if (t === undefined || (p !== 'slot' && t.type !== 'string' && t.type !== 'url')) fail('invalid', `definition.scope: ${p} is neither slot nor body. and a field of type string or url`);
  }
  if (canDelete(d)) {
    // What a record deleted stays deleted: it is never edited, deleted, expired, dropped or hidden, and someone made it (02 §6.3).
    const why = (rule: string) => fail('invalid', `definition: a kind with a field that deletes has ${rule}`);
    if (d.storage !== 'regular') why('storage regular');
    if (d.deleters?.length !== 0) why('deleters []');
    if (d.expires !== 'forbidden') why('expires forbidden');
    if (publishOf(d) !== 'store') why('publish store');
    if (d.author === 'null') why('an author, not null');
    if (d.readers !== undefined) why('no readers');
    if (d.unlisted !== undefined) why('no unlisted');
  }
  if (out.paths.size > MAX_INDEX_PATHS) fail('invalid', `definition: indexes ${out.paths.size} paths, more than ${MAX_INDEX_PATHS}`);
  checked.set(x, out.paths);
  return out.paths;
}

/**
 * 02 §3.3: the slot a kind whose slot has `from` gives a record: D of the
 * record with only what is at the paths `from` names, and a `body` only if
 * any of that is in it. Undefined if the slot has no `from`.
 */
export function slotFrom(d: Definition, e: { author: string; space?: string; body: Record<string, unknown> }): string | undefined {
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

/** What a record names in a field with `target` or `deletes` (02 §6.2). An identity has no target. */
export interface Named {
  value: string;
  type: 'id' | 'address' | 'identity';
  target: Target;
  deletes: boolean;
}

/**
 * 02 §6.2: what a valid body names in fields with `target` or `deletes`, each
 * with its target and whether the record deletes it, as a field or a field's
 * array's elements.
 */
export function targetsOf(d: Definition, body: Record<string, unknown>): Named[] {
  const out: Named[] = [];
  for (const [name, t] of Object.entries(d.body.fields)) {
    if (!Object.hasOwn(body, name)) continue;
    const one = t.type === 'array' ? t.of! : t;
    if ((one.target === undefined && one.deletes !== true) || (one.type !== 'id' && one.type !== 'address' && one.type !== 'identity')) continue;
    const v = body[name];
    for (const x of Array.isArray(v) ? v : [v]) out.push({ value: x as string, type: one.type, target: one.target ?? {}, deletes: one.deletes === true });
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

/** Is this a valid definition (02 §8.2)? */
export function isDefinition(x: unknown): x is Definition {
  try {
    checkDefinition(x);
    return true;
  } catch {
    return false;
  }
}

/**
 * The bytes of a definition as relays serve it at `/kinds/<kind>` (05 §4): its
 * canonical form in UTF-8, the bytes its kind is the CID of (02 §2).
 */
export function definitionBytes(definition: Definition): Uint8Array {
  return utf8(canonical(definition));
}

/**
 * 05 §4: the definition some bytes hold, given as those of a kind: they hash
 * to it, they are a valid definition, and they are its canonical form.
 * Throws `invalid:` saying why not, and `unsupported:` for a CID of a codec
 * or hash function this version doesn't support.
 */
export function definitionFromBytes(kind: string, bytes: Uint8Array): Definition {
  if (!isWellFormedCid(kind)) fail('invalid', 'not a CID in the form 13 §2 allows');
  if (!isCid(kind)) fail('unsupported', 'this relay supports only raw CIDs of SHA-256, which it can check the bytes against');
  if (rawCid(bytes) !== kind) fail('invalid', 'the bytes don\'t hash to the CID');
  let x: unknown;
  try {
    x = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    fail('invalid', 'the bytes aren\'t JSON');
  }
  checkDefinition(x);
  // Other bytes for the same definition, indented, reordered or with a member twice, hash to a CID that is no kind (02 §2).
  if (!equalBytes(bytes, definitionBytes(x as Definition))) fail('invalid', 'the bytes aren\'t the definition\'s canonical form');
  return x as Definition;
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** The body paths a valid definition indexes, without `body.`, each with its modes (02 §7). */
export function indexOf(definition: Definition): IndexMap {
  return checkDefinition(definition);
}

/** The paths a definition indexes `text`, whose words `$text` searches together (06 §3). */
export function textPaths(definition: Definition): string[] {
  return [...indexOf(definition)].filter(([, modes]) => modes.includes('text')).map(([p]) => p);
}

/**
 * What a store that indexes only `supported` modes leaves out of a kind's
 * indexes (06 §13), as paths, with `body.`, and modes; undefined if nothing.
 */
export function unindexedOf(definition: Definition, supported: readonly string[] = INDEX_MODES): Record<string, string[]> | undefined {
  const out: Record<string, string[]> = {};
  for (const [path, modes] of indexOf(definition)) {
    const left = modes.filter((m) => !supported.includes(m));
    if (left.length > 0) out[`body.${path}`] = left;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
