// The kinds of the records that a relay is tested with. Their names say so, for whoever finds one.

import { kindOf, type Definition } from '../kinds.ts';

const TITLE = { type: 'string', max: 200, index: ['exact', 'autocomplete'] } as const;

const NOTE_BODY = {
  type: 'object',
  fields: {
    content: { type: 'string', max: 2000, index: ['text'] },
    title: { type: 'string', max: 200, index: ['exact', 'autocomplete'] },
    topics: { type: 'array', of: { type: 'string', max: 64 }, max: 32, unique: true, index: ['exact'] },
    count: { type: 'integer', index: ['exact', 'sort'] },
    levels: { type: 'array', of: { type: 'integer' }, max: 32, index: ['exact'] },
    subject: { type: 'url', max: 2048, index: ['exact'] },
    parts: {
      type: 'array',
      max: 8,
      of: { type: 'object', fields: { name: { type: 'string', max: 64, index: ['exact'] }, size: { type: 'integer', index: ['exact'] } }, required: ['name', 'size'] },
    },
    /** In no index. */
    aside: { type: 'string' },
  },
  required: ['content'],
} as const;

/** What the queries are about. Nothing else is published of this kind, so that what one test did wrong is no trouble to them. */
export const NOTE = { name: 'relay-test-note', body: NOTE_BODY } as unknown as Definition;
/** The same, for every other test. */
export const ENTRY = { name: 'relay-test-entry', body: NOTE_BODY } as unknown as Definition;

/** An addressable kind, whose `state` only goes forward (03 §6.1). */
export const PAGE = {
  name: 'relay-test-page',
  slot: { type: 'string' },
  body: { type: 'object', fields: { title: TITLE, state: { type: 'string', values: ['draft', 'done'], ratchet: true, index: ['exact'] } } },
} as unknown as Definition;

/** Someone its author follows. */
export const FOLLOW: Definition = { name: 'relay-test-follow', slot: { type: 'identity' }, body: { type: 'object', fields: {} } };

/** Something its author marked, with a slot made of what that is (03 §3.2). */
export const MARK: Definition = {
  name: 'relay-test-mark',
  slot: { type: 'cid', from: ['body.subject'] },
  body: { type: 'object', fields: { subject: { type: 'url', max: 2048, index: ['exact'] } }, required: ['subject'] },
};

/** A kind with readers (03 §3.7). */
export const LETTER: Definition = {
  name: 'relay-test-letter',
  readers: ['body.to'],
  body: { type: 'object', fields: { to: { type: 'identity', index: ['exact'] }, content: { type: 'string', max: 200 } }, required: ['to'] },
};

/** An unlisted one (03 §3.8). */
export const SECRET: Definition = {
  name: 'relay-test-secret',
  unlisted: 'body.locator',
  body: { type: 'object', fields: { locator: { type: 'string', max: 64, index: ['exact'] } }, required: ['locator'] },
};

/** One by nobody (02 §6), which whom it's to deletes. */
export const DROP: Definition = {
  name: 'relay-test-drop',
  key: 'null',
  deleters: ['body.to'],
  body: { type: 'object', fields: { to: { type: 'identity', index: ['exact'] } }, required: ['to'] },
};

/** One that's passed on, and not kept (03 §3.9). */
export const SIGNAL: Definition = {
  name: 'relay-test-signal',
  publish: 'pass',
  expires: 'required',
  maxLifetime: 600,
  body: { type: 'object', fields: { topic: { type: 'string', max: 64, index: ['exact'] } } },
};

/** One with an index mode that no version has (08 §13). */
export const ODD: Definition = {
  name: 'relay-test-odd',
  body: { type: 'object', fields: { title: { type: 'string', max: 200, index: ['exact', 'zigzag'] } } },
};

export const DEFINITIONS = [NOTE, ENTRY, PAGE, FOLLOW, MARK, LETTER, SECRET, DROP, SIGNAL, ODD];

export const K = {
  note: kindOf(NOTE),
  entry: kindOf(ENTRY),
  page: kindOf(PAGE),
  follow: kindOf(FOLLOW),
  mark: kindOf(MARK),
  letter: kindOf(LETTER),
  secret: kindOf(SECRET),
  drop: kindOf(DROP),
  signal: kindOf(SIGNAL),
  odd: kindOf(ODD),
};
