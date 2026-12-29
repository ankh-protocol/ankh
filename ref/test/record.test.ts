import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress, parseAddress } from '../src/address.ts';
import { CONTEXT, formatKey, keySlot, type Context } from '../src/algs.ts';
import { b32, b64u, cidOf, isTimestamp, timestamp } from '../src/codec.ts';
import { checkEnvelope, createKeyRecord, createRecord, deletedTargets, timeOf, type Body } from '../src/record.ts';
import { operationKind, RELAY_OPERATIONS } from '../src/auth.ts';
import { AUTH_KIND, DELETION_DEFINITION, DELETION_KIND, FIELD_NAME, KEY_KIND, MAX_AVATAR_BYTES, MAX_CAPTIONS_BYTES, MAX_IMAGE_BYTES, kindOf, kinds, COMMENT_KIND, POST_KIND, SPACE_KIND, type Definition } from '../src/kinds.ts';
import { validateRecord } from '../src/validate.ts';
import { at, DEFINITIONS, record, K, makeIdentity, on, ref, subjectSlot, testKinds, text, uri } from './helpers.ts';

const dave = makeIdentity('dave');

/** Two kinds of these tests' own: a recursive tree, and tags indexed exact. */
const TREE: Definition = {
  name: 'tree',
  types: { node: { type: 'object', fields: { d: { type: 'ref', to: 'node' }, leaf: { type: 'string' } } } },
  body: { type: 'object', fields: { d: { type: 'ref', to: 'node' }, leaf: { type: 'string' } } },
};
const TAGS: Definition = {
  name: 'tags',
  body: {
    type: 'object',
    fields: {
      tags: { type: 'array', of: { type: 'string' }, index: ['exact'] },
      names: { type: 'array', of: { type: 'string' }, index: ['prefix'] },
      content: { type: 'string', index: ['text'] },
    },
  },
};
const lookup = kinds(...Object.values(DEFINITIONS), TREE, TAGS);
const keys = () => [dave.issue(0)];
const check = (e: unknown) => validateRecord(e, keys(), lookup);
const reason = (v: ReturnType<typeof validateRecord>) => (v.valid ? '' : v.reason);

/** Re-id and re-sign a record after changing it, so the check under test is the one that fails. */
const reid = (e: Record<string, unknown>) => {
  const { id, sig, ...rest } = e;
  void id;
  void sig;
  for (const k of Object.keys(rest)) if (rest[k] === undefined) delete rest[k];
  const newId = cidOf(rest);
  return { ...rest, id: newId, sig: dave.signing(0).sign(newId, CONTEXT.record) };
};

test('timestamps have one form: UTC, milliseconds, four-digit years', () => {
  for (const s of ['2026-12-11T21:13:20.123Z', '2024-02-29T00:00:00.000Z', '0000-01-01T00:00:00.000Z']) assert.ok(isTimestamp(s), s);
  for (const s of [
    '2026-12-11T21:13:20Z',
    '2026-12-11T21:13:20.1Z',
    '2026-12-11T21:13:20.123+00:00',
    '2026-12-11t21:13:20.123z',
    '2026-12-11 21:13:20.123Z',
    '2025-02-29T00:00:00.000Z',
    '2026-12-31T23:59:60.000Z',
    '+012026-12-11T21:13:20.123Z',
    1765065600000,
  ]) {
    assert.equal(isTimestamp(s), false, String(s));
  }
  assert.equal(timestamp(0), '1970-01-01T00:00:00.000Z');
  // In this form, string order is time order.
  assert.ok(timestamp(999) < timestamp(1_000) && timestamp(9_999_999_999) < timestamp(10_000_000_000));
});

test('a kind is the CID of its definition, which the verifier needs', () => {
  const post = record(dave, { body: text('hi') });
  assert.equal(post.kind, K.statement);
  assert.equal(post.kind, kindOf(DEFINITIONS.statement));
  assert.equal(check(post).valid, true);
  // Without the definition, the record is neither valid nor invalid until it turns up.
  const v = validateRecord(post, keys());
  assert.deepEqual(v, { valid: false, unresolved: true, code: 'kind-missing', reason: `need the definition of ${K.statement}`, kind: K.statement });
  for (const kind of ['post', 'pub.ditto.tip-split', K.statement.toUpperCase(), K.statement.slice(0, -2), 1]) {
    assert.match(reason(check(reid({ ...post, kind }))), /kind must be a CID/, String(kind));
  }
  // A CID of other bytes, such as a key record's slot, has the form of a kind, but no definition hashes to it.
  assert.equal((validateRecord(reid({ ...post, kind: keySlot(dave.identity, dave.root.key) }), keys()) as { code?: string }).code, 'kind-missing');
  // The same definition is the same kind, whoever publishes it and however its JSON is written.
  const reordered = Object.fromEntries(Object.entries(DEFINITIONS.statement).reverse()) as unknown as Definition;
  assert.equal(kindOf(reordered), K.statement);
  assert.notEqual(kindOf({ ...DEFINITIONS.statement, name: 'short-statement' }), K.statement, 'a change is a new kind');
});

test('regular records have no slot or updated; addressable records have slot and updated', () => {
  const post = record(dave, { body: text('hi') });
  assert.deepEqual(Object.keys(post).sort(), ['author', 'body', 'id', 'key', 'kind', 'published', 'sig']);
  assert.equal(timeOf(post), post.published);
  const essay = record(dave, { slot: 'why', at: 5 });
  assert.equal(essay.updated, essay.published);
  assert.equal(timeOf(essay), essay.updated);

  assert.match(reason(check(reid({ ...post, slot: 'x', updated: post.published }))), /kind statement is regular/);
  assert.match(reason(check(reid({ ...essay, slot: undefined, updated: undefined }))), /kind essay is addressable/);
  assert.match(reason(check(reid({ ...post, slot: 'x' }))), /both slot and updated/);
  assert.match(reason(check(reid({ ...post, updated: post.published }))), /both slot and updated/);
  assert.throws(() => createRecord({ author: dave.identity, signer: dave.signing(0), kind: K.statement, updated: at(), body: text('') }), /regular record has no updated/);
});

test('a post is addressable, at a random slot, and answers nothing; a comment names what it answers and what is above it by URI (kinds/post.md, kinds/comment.md)', () => {
  const post = record(dave, { kind: POST_KIND, slot: 'nhtbebcwhozq4', body: text('hi') });
  assert.equal(check(post).valid, true);
  const comment = record(dave, { kind: COMMENT_KIND, slot: 'p6yqcueapkm3x', body: text('yes', { ...on(post), refs: [ref(post, ['https://relay.example.com'])] }) });
  assert.equal(comment.body.parent, formatAddress(dave.identity, POST_KIND, post.slot!));
  assert.deepEqual(comment.body.ancestors, [comment.body.parent]);
  assert.deepEqual(comment.body.refs, [{ uri: comment.body.parent, id: post.id, relays: ['https://relay.example.com'] }], 'refs pin the version seen, with relays as hints');
  assert.equal(check(comment).valid, true);
  const commentOn = (b: Body) => check(record(dave, { kind: COMMENT_KIND, slot: 'jjspjlyblwqvr', body: text('yes', b) }));
  assert.match(reason(commentOn({ parent: uri(post) })), /body: missing ancestors/, 'a comment names its thread');
  assert.match(reason(commentOn({ ancestors: [uri(post)] })), /body: missing parent/);
  assert.match(reason(commentOn({ ...on(post), ancestors: [] })), /body.ancestors: must have at least 1/);
  assert.match(reason(commentOn({ parent: uri(post), ancestors: [uri(post)] })), /body: missing depth/);
  assert.match(reason(commentOn({ ...on(post), depth: 0 })), /body.depth: must be at least 1/);
  assert.equal(commentOn({ ...on(post), depth: 40 }).valid, true, 'deeper than ancestors can say, once they are cut to 32');
  assert.match(reason(commentOn({ ...on(post), ancestors: [uri(post), uri(post)] })), /body.ancestors: has an element twice/);
  assert.match(reason(commentOn({ ...on(post), ancestors: Array.from({ length: 33 }, (_, i) => `https://example.com/${i}`) })), /body.ancestors: must have at most 32/);
  // What it answers is a record's URI (02 §5.1), regular records' too, or something outside Ankh: a web page, a book, a Nostr event.
  const statement = record(dave, { kind: K.statement, body: text('x') });
  assert.equal(uri(statement), `ankh:${dave.identity}/${statement.id}`);
  for (const u of [uri(statement), 'https://example.com/essay', 'urn:isbn:9780765382030', 'geo:41.88,-87.62', 'nostr:note1qqqsyqcyq5rqwzqfpg9scrgwpugpzysnzs23v9ccrydpk8qarc0jqgcm73f']) assert.equal(commentOn(on(u)).valid, true, u);
  assert.match(reason(commentOn(on('example.com/essay'))), /body.parent: must be an absolute URL/);
  assert.match(reason(commentOn({ ...on(post), parent: ref(post) })), /body.parent: must be an absolute URL/, 'a URI, not a reference');
  assert.match(reason(commentOn({ ...on(post), refs: [ref(post, [])] })), /body.refs\[0\].relays: must have at least 1/);
  assert.match(reason(commentOn({ ...on(post), refs: [ref(post, ['wss://a/', 'wss://b/', 'wss://c/', 'wss://d/', 'wss://e/'])] })), /body.refs\[0\].relays: must have at most 4/);
  assert.match(reason(commentOn({ ...on(post), refs: [{ id: post.id }] })), /body.refs\[0\]: missing uri/);
  assert.match(reason(check(reid({ ...post, slot: undefined, updated: undefined }))), /kind post is addressable/);
});

test('slot is covered by the id, and holds what the kind says; expires is optional', () => {
  const ev = record(dave, { slot: 'a' });
  assert.match(reason(check({ ...ev, slot: 'other' })), /wrong id/);
  assert.equal(check(record(dave, { slot: 'é'.repeat(512) })).valid, true, 'a slot of 512 characters');
  assert.match(reason(check(record(dave, { slot: 'x'.repeat(513) }))), /slot must be a string of at most 512/);
  assert.equal(check(record(dave, { slot: 'a', at: 1, edits: ev })).valid, true);
  // A nickname's slot is an identity, a profile's is empty, a bookmark's an address.
  assert.equal(check(record(dave, { kind: K.nickname, slot: makeIdentity('ed').identity })).valid, true);
  assert.match(reason(check(record(dave, { kind: K.nickname, slot: 'ed' }))), /slot: must be an identity/);
  assert.equal(check(record(dave, { kind: K.profile, slot: '' })).valid, true);
  assert.match(reason(check(record(dave, { kind: K.profile, slot: 'x' }))), /slot: must be at most 0 characters/);
  assert.match(reason(check(record(dave, { kind: K.bookmark, slot: ev.id }))), /slot: must be an address/, 'a bare id');
  assert.match(reason(check(record(dave, { kind: K.bookmark, slot: dave.identity }))), /slot: must be an address/, 'an identity');
  assert.equal(check(record(dave, { kind: K.bookmark, slot: formatAddress(dave.identity, K.essay, 'a') })).valid, true);
  assert.match(reason(check(record(dave, { kind: K.bookmark, slot: 'https://example.com' }))), /slot: must be an address/);
});

test('expires: later than the record\'s time, and as the kind allows', () => {
  const typing = (expires: number | undefined, at = 0) => record(dave, { kind: K.typing, at, expires, body: {} });
  assert.equal(check(typing(30_000)).valid, true);
  assert.equal(check(typing(60_000)).valid, true, 'maxLifetime 60: exactly a minute is allowed');
  assert.match(reason(check(typing(60_001))), /more than 60 seconds/);
  assert.match(reason(check(typing(0))), /expires must be a timestamp later than the record's time/);
  assert.match(reason(check(typing(undefined))), /must have expires/);
  assert.equal(check(record(dave, { slot: 'e', expires: 1 })).valid, true, 'optional by default');
  assert.match(reason(check(reid({ ...dave.issue(0), expires: at(1) }))), /cannot expire/);
});

test('client: any well-formed address, and the claim of each version for itself (02 §2.10)', () => {
  const app = formatAddress(dave.identity, K.essay, 'lantern');
  const ev = record(dave, { slot: 'c', client: app });
  assert.equal(check(ev).valid, true);
  assert.equal(check(record(dave, { client: app })).valid, true, 'in a regular record');
  assert.match(reason(check({ ...ev, client: formatAddress(dave.identity, K.essay, 'other') })), /wrong id/);
  assert.equal(check(record(dave, { slot: 'c', at: 1, edits: ev })).valid, true, 'an edit by an app that gives none');
  // Of an identity and a kind this version doesn't support: only its form is checked.
  assert.equal(check(record(dave, { client: 'ankh:did:web:example.com/' + K.essay + '/lantern' })).valid, true);
  for (const client of ['', 'Lantern', 'https://lantern.example', dave.identity, ev.id, uri(record(dave))]) {
    assert.match(reason(check(record(dave, { client }))), /client must be the address/, client);
  }
  for (const client of [null, { name: 'Lantern' }, [app]]) assert.match(reason(check(reid({ ...ev, client }))), /client must be the address/);
});

test('source: any URI in its one form, and the claim of each version for itself (02 §2.11)', () => {
  const note = 'nostr:note1w4rtufgajx5wdn5vyrqzllyhlgtslrxu8sdeqeu7kegjwuqwzx7qlqj5a2';
  const ev = record(dave, { slot: 's', source: note });
  assert.equal(check(ev).valid, true);
  assert.match(reason(check({ ...ev, source: 'https://example.com/1' })), /wrong id/, 'the id covers it');
  assert.equal(check(record(dave, { slot: 's', at: 1, edits: ev })).valid, true, 'an edit without it');
  for (const source of [dave.identity, uri(ev), 'https://example.com', 'urn:isbn:9780131103627']) assert.equal(check(record(dave, { source })).valid, true, source);
  const long = (n: number) => 'https://example.com/'.padEnd(n, 'x');
  assert.equal(check(record(dave, { source: long(2_048) })).valid, true);
  for (const source of ['', 'example.com/1', 'HTTPS://example.com/1', 'https://example.com/', long(2_049)]) assert.match(reason(check(record(dave, { source }))), /source must be a URI/, source);
  for (const source of [null, 7, [note], { uri: note }]) assert.match(reason(check(reid({ ...ev, source }))), /source must be a URI/);
});

test('a member of a later version is unsupported, whether the id covers it or not; meta and names of no form are invalid (02 §8)', () => {
  const ev = record(dave);
  const verdict = (x: unknown) => {
    const v = check(x);
    return v.valid ? 'valid' : v.code;
  };
  assert.equal(verdict(reid({ ...ev, later: 1 })), 'unsupported');
  assert.equal(verdict({ ...ev, later: 1 }), 'unsupported', 'before the id is checked');
  assert.equal(verdict({ later: 1 }), 'invalid', 'no record at all');
  assert.equal(verdict({ ...ev, later: { a: null, b: 1.5 } }), 'unsupported', 'whatever is in it');
  for (const more of [{ meta: {} }, { _later: 1 }, { created_at: 1 }, { Later: 1 }]) {
    assert.equal(verdict({ ...ev, ...more }), 'invalid', Object.keys(more)[0]);
    assert.equal(verdict(reid({ ...ev, ...more })), 'invalid', Object.keys(more)[0]);
  }
});

test('published and updated: one form, and a version is never updated before it was published', () => {
  const ev = record(dave, { slot: 'a' });
  assert.equal(ev.published, at(0));
  assert.equal(ev.updated, ev.published);
  const edit = record(dave, { slot: 'a', at: 5_000, edits: ev });
  assert.equal(edit.published, ev.published);
  assert.equal(edit.updated, at(5_000));
  assert.match(reason(check(reid({ ...edit, updated: at(-1) }))), /earlier than published/);
  assert.match(reason(check(reid({ ...ev, published: 1765065600000, updated: 1765065600000 }))), /published: must be a timestamp/);
  assert.match(reason(check(reid({ ...ev, created_at: 1 }))), /unknown member created_at/);
  assert.match(reason(check(reid({ ...ev, index: { content: 'text' } }))), /unsupported: record: this version doesn't support the member index/, 'indexes are the kind\'s');
});

test('the body: named fields with no null, at most 8 levels deep', () => {
  const tree = (body: unknown) => check(reid({ ...record(dave, { kind: kindOf(TREE), body: {} }), body }));
  assert.equal(tree({}).valid, true);
  assert.match(reason(tree([])), /body must be an object/);
  assert.match(reason(tree('hi')), /body must be an object/);
  assert.match(reason(tree({ leaf: null })), /null/);
  assert.match(reason(check({ ...record(dave, { kind: kindOf(TREE), body: {} }), body: { n: 1.5 } })), /integers/);
  // Every name a definition gives is camelCase, so a name that isn't is no member of it, and a map's names are checked as such.
  for (const name of ['Title', 'a.b', '$or', '_x', '1x', '', 'x'.repeat(65), 'reply_version', 'reply-version', 'replyVersion!']) {
    assert.match(reason(tree({ [name]: 'v' })), /unknown member/, JSON.stringify(name));
  }
  // Member names are camelCase: a lowercase letter, then letters and digits.
  for (const name of ['replyVersion', 'x', 'distanceM', 'h2', 'a'.repeat(64)]) assert.ok(FIELD_NAME.test(name), name);
  for (const name of ['reply_version', 'reply-version', 'ReplyVersion']) assert.equal(FIELD_NAME.test(name), false, name);
  assert.match(reason(tree({ replyVersion: 'v' })), /body: unknown member replyVersion/, 'a valid name, which the kind doesn\'t have');
  let deep: Body = { leaf: 'x' };
  for (let i = 0; i < 6; i++) deep = { d: deep };
  assert.equal(tree(deep).valid, true, '8 levels, counting the body and the leaf');
  assert.match(reason(tree({ d: deep })), /levels of nesting/);
});

test('the body follows its kind: required fields, no others, each of its type all the way down', () => {
  const post = (body: unknown) => check(reid({ ...record(dave, { body: text('') }), body }));
  assert.equal(post(text('hi', { topics: ['a', 'b'] })).valid, true);
  assert.match(reason(post({})), /body: missing content/);
  assert.match(reason(check(record(dave, { kind: K.repost, slot: subjectSlot(dave.identity), body: { subject: dave.identity, title: 'x' } }))), /body: unknown member title/);
  // The bodies people read are open to what apps add, which only follows 02 §3 (kinds/fields.md#an-apps-own-fields).
  assert.equal(post(text('hi', { exampleVia: { app: 'Lantern' } })).valid, true);
  assert.match(reason(post(text('hi', { 'example-via': 'x' }))), /example-via/);
  assert.match(reason(post({ content: 1 })), /body.content: must be a string/);
  assert.match(reason(post(text('hi', { topics: ['a', 'a'] }))), /body.topics: has an element twice/);
  assert.match(reason(post(text('hi', { topics: ['x'.repeat(65)] }))), /body.topics\[0\]: must be at most 64 characters/);
  assert.match(reason(post(text('hi', { topics: 'a' }))), /body.topics: must be an array/);
  // Media (kinds/media.md): an image, a video, a sound or any other file, by variant, checked all the way down.
  const file = (name: string, type: string, size: number) => ({ url: `https://example.com/${name}`, type, cid: cidOf({ file: name }), size });
  const photo = { variant: 'image', ...file('a.jpg', 'image/jpeg', 48_213), width: 1200, height: 800, alt: 'A cat', thumbhash: '1QcSHQRnh493V4dIh4eXh1h4kJUI' };
  const full = { ...file('a-full.jpg', 'image/jpeg', 9_400_000), width: 6000, height: 4000 };
  const poster = { ...file('b.jpg', 'image/jpeg', 61_020), width: 1280, height: 720, thumbhash: '3OcRJYB4d3h_iIeHeEh3eIhw-j3A' };
  const small = { ...file('b-480.mp4', 'video/mp4', 900_000), width: 854, height: 480 };
  const clip = { variant: 'video', ...file('b.mp4', 'video/mp4', 60_000_000), width: 1920, height: 1080, durationMs: 12_000, poster };
  const song = { variant: 'audio', ...file('c.opus', 'audio/ogg', 2_900_000), durationMs: 180_000 };
  const paper = { variant: 'file', ...file('d.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 183_204), name: 'Minutes, May.docx', alt: 'Minutes' };
  const media = (m: unknown) => post(text('hi', { media: [m] } as Body));
  assert.equal(post(text('hi', { media: [photo, clip, song, paper] })).valid, true);
  assert.equal(media({ ...photo, full }).valid, true, 'a larger copy may be of any size');
  assert.equal(media({ ...clip, renditions: [small] }).valid, true);
  const words = { language: 'en', ...file('b.vtt', 'text/vtt', 2_048) };
  assert.equal(media({ ...clip, loop: true, captions: [words, { ...words, language: 'pt-BR' }] }).valid, true);
  assert.equal(media({ ...song, captions: [words] }).valid, true);
  assert.match(reason(media({ ...song, loop: true })), /body.media\[0\]: unknown member loop/);
  assert.match(reason(media({ ...clip, captions: [file('b.vtt', 'text/vtt', 2_048)] })), /captions\[0\]: missing language/);
  assert.match(reason(media({ ...clip, captions: [{ ...words, size: MAX_CAPTIONS_BYTES + 1 }] })), /captions\[0\].size: must be at most 524288/);
  assert.match(reason(media({ ...clip, captions: [{ ...words, type: 'application/x-subrip' }] })), /captions\[0\].type: must match the pattern/);
  // Each says all a client needs before loading it: nothing but alt, full, renditions, captions and loop may be left out.
  for (const m of [photo, clip, song, paper]) {
    for (const k of Object.keys(m).filter((k) => k !== 'variant' && k !== 'alt')) {
      const { [k]: _, ...rest } = m as Record<string, unknown>;
      assert.match(reason(media(rest)), new RegExp(`body.media\\[0\\]: missing ${k}`), `${m.variant} without ${k}`);
    }
  }
  for (const k of Object.keys(full)) {
    const { [k]: _, ...rest } = full as Record<string, unknown>;
    assert.match(reason(media({ ...photo, full: rest })), new RegExp(`full: missing ${k}`));
    const { [k]: __, ...less } = small as Record<string, unknown>;
    assert.match(reason(media({ ...clip, renditions: [less] })), new RegExp(`renditions\\[0\\]: missing ${k}`));
  }
  // An image is small enough to load unasked, a poster too; a file is the way to send one that isn't.
  assert.equal(media({ ...photo, size: MAX_IMAGE_BYTES }).valid, true);
  assert.match(reason(media({ ...photo, size: MAX_IMAGE_BYTES + 1 })), /body.media\[0\].size: must be at most 524288/);
  assert.match(reason(media({ ...photo, size: 0 })), /body.media\[0\].size: must be at least 1/);
  assert.match(reason(media({ ...clip, poster: { ...poster, size: MAX_IMAGE_BYTES + 1 } })), /body.media\[0\].poster.size: must be at most 524288/);
  assert.equal(media({ variant: 'file', ...file('raw.png', 'image/png', 48_000_000), name: 'raw.png' }).valid, true, 'a file is of any type and size');
  assert.match(reason(media({ ...photo, thumbhash: '' })), /body.media\[0\].thumbhash: must be at least 23/);
  assert.match(reason(media({ ...clip, renditions: [] })), /renditions: must have at least 1/);
  assert.match(reason(media({ ...photo, bytes: 3 })), /body.media\[0\]: unknown member bytes/);
  // An avatar is smaller still, and has no larger copy.
  const { variant: _, ...face } = photo;
  const profile = (avatar: unknown) => check(record(dave, { kind: K.profile, slot: '', body: { avatar } as Body }));
  assert.equal(profile({ ...face, size: MAX_AVATAR_BYTES }).valid, true);
  assert.match(reason(profile({ ...face, size: MAX_AVATAR_BYTES + 1 })), /body.avatar.size: must be at most 131072/);
  assert.match(reason(profile({ ...face, full })), /body.avatar: unknown member full/);
  // A profile may be in a space, so its pictures may be encrypted (kinds/profile.md#in-a-space).
  const secret = formatKey('chacha20poly1305', new Uint8Array(32));
  const banner = { ...face, secret, full: { ...full, secret } };
  assert.equal(check(record(dave, { kind: K.profile, slot: '', body: { avatar: { ...face, size: 1_000, secret }, banner } })).valid, true);
  assert.match(reason(post(text('hi', { media: [{ ...paper, type: 'docx' }] }))), /body.media\[0\].type: must match the pattern/);
  for (const [k, v] of Object.entries({ width: 3, durationMs: 1000, thumbhash: photo.thumbhash, poster })) assert.match(reason(post(text('hi', { media: [{ ...paper, [k]: v }] }))), new RegExp(`unknown member ${k}`));
  assert.match(reason(post(text('hi', { media: [{ ...photo, name: 'a.jpg' }] }))), /body.media\[0\]: unknown member name/);
  assert.match(reason(post(text('hi', { media: [{ ...photo, type: 'JPEG' }] }))), /body.media\[0\].type: must match the pattern/);
  assert.match(reason(post(text('hi', { media: [{ ...photo, type: 'video/mp4' }] }))), /body.media\[0\].type: must match the pattern/);
  assert.match(reason(post(text('hi', { media: [{ ...clip, type: 'image/gif' }] }))), /body.media\[0\].type: must match the pattern/);
  assert.match(reason(post(text('hi', { media: [{ ...photo, cid: 'abc' }] }))), /body.media\[0\].cid: must be a CID/);
  assert.match(reason(post(text('hi', { media: [{ ...photo, thumbhash: '1QcSHQRnh493V4dIh4eXh1h4kJUI==' }] }))), /body.media\[0\].thumbhash/);
  assert.match(reason(post(text('hi', { media: [{ ...photo, durationMs: 1000 }] }))), /body.media\[0\]: unknown member durationMs/);
  assert.match(reason(post(text('hi', { media: [{ ...song, width: 3 }] }))), /body.media\[0\]: unknown member width/);
  assert.match(reason(post(text('hi', { media: [{ ...clip, poster: { ...poster, type: 'video/mp4' } }] }))), /body.media\[0\].poster.type: must match the pattern/);
  assert.match(reason(post(text('hi', { media: [{ url: 'https://example.com/a.jpg' }] }))), /body.media\[0\]/, 'media needs its variant');
  // parent, ancestors and quote are URIs, and refs say what version was seen (kinds/fields.md#references).
  const statement = record(dave, { kind: K.statement, body: text('x') });
  const essay = record(dave, { kind: K.essay, slot: 'why-ankh', body: { title: 'Why' } });
  assert.equal(post(text('hi', { ...on(statement, [essay]), quote: uri(essay), refs: [ref(statement), ref(essay)], languages: ['pt-BR', 'en'], labels: ['spoiler'] })).valid, true);
  assert.match(reason(post(text('hi', { refs: [{ ...ref(statement), id: dave.identity }] }))), /body.refs\[0\].id: must be a record id/);
  assert.match(reason(post(text('hi', { refs: [{ ...ref(statement), author: dave.identity }] }))), /body.refs\[0\]: unknown member author/);
  assert.match(reason(post(text('hi', { languages: ['pt_BR'] }))), /body.languages\[0\]: must match the pattern/);
  assert.match(reason(post(text('hi', { media: [{ ...photo, url: 'example.com/a.jpg' }] }))), /body.media\[0\].url: must be an absolute URL/);
  assert.match(reason(post(text('x'.repeat(100_001)))), /body.content: must be at most 100000 characters/);
  assert.equal(post(text('hi', { topics: ['𠮷'.repeat(64)] })).valid, true, 'lengths are in code points');
  for (const t of ['Quantum', '#quantum', '$btc', 'post-quantum', '🦀']) assert.match(reason(post(text('hi', { topics: [t] }))), /body.topics\[0\]: must match the pattern/, t);
  for (const l of ['Spoiler', 'graphic media', '']) assert.match(reason(post(text('hi', { labels: [l] }))), /body.labels\[0\]: must match the pattern/, l);
  // A web page's preview is in its ref: what it's called, and a picture small enough to load unasked (kinds/fields.md#previews).
  const page = (o: object) => post(text('hi', { quote: 'https://example.com', refs: [{ uri: 'https://example.com', ...o }] }));
  const { variant: _v, ...picture } = photo;
  assert.equal(page({ title: 'Example', summary: 'A page.', image: picture }).valid, true);
  assert.match(reason(page({ title: '' })), /body.refs\[0\].title: must be at least 1/);
  assert.match(reason(page({ title: 'Example', image: { ...picture, size: MAX_IMAGE_BYTES + 1 } })), /body.refs\[0\].image.size: must be at most 524288/);
});

test('strings and slots match their patterns, whole', () => {
  const ticket = (slot: string, body: Body) => check(record(dave, { kind: K.ticket, slot, body }));
  assert.equal(ticket('ANKH-42', { title: 'Patterns', commit: 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3', labels: ['spec', 'linear-time', 'čeština'] }).valid, true);
  assert.match(reason(ticket('ankh-42', { title: 'x' })), /slot: must match the pattern/);
  assert.match(reason(ticket('ANKH-42 ', { title: 'x' })), /slot: must match the pattern/, 'the whole slot');
  assert.match(reason(ticket('ANKH-42', { title: 'two\nlines' })), /body.title: must match the pattern ".\+"/);
  assert.match(reason(ticket('ANKH-42', { title: 'x', commit: 'A94A8FE5CCB19BA61C4C0873D391E987982FBBD3' })), /body.commit: must match/);
  assert.match(reason(ticket('ANKH-42', { title: 'x', labels: ['ok', 'Not-ok'] })), /body.labels\[1\]: must match/);
});

test('a record indexes at most 256 values exact or prefix, each distinct value at a path once', () => {
  const ok = (body: Body) => check(record(dave, { kind: kindOf(TAGS), body }));
  const values = (n: number, p = 't') => Array.from({ length: n }, (_, i) => `${p}${i}`);
  assert.equal(ok({ tags: values(256), content: 'x '.repeat(5_000) }).valid, true, 'text doesn\'t count toward the limit');
  assert.match(reason(ok({ tags: values(257) })), /more than 256 values/);
  assert.equal(ok({ tags: [...values(256), 't0', 't1'] }).valid, true, 'a repeated value counts once');
  assert.match(reason(ok({ tags: values(200), names: values(57, 'n') })), /more than 256/, 'prefix counts too');
  assert.match(reason(ok({ tags: values(200), names: values(57) })), /more than 256/, 'the same value at two paths counts twice');
});

test('addresses are ankh: URIs of an identity, a kind and a slot percent-encoded in one way', () => {
  const s = formatAddress(dave.identity, K.essay, 'a:b/c d?é');
  assert.equal(s, `ankh:${dave.identity}/${K.essay}/a:b%2Fc%20d%3F%C3%A9`);
  assert.deepEqual(parseAddress(s), { author: dave.identity, kind: K.essay, slot: 'a:b/c d?é' });
  assert.deepEqual(parseAddress(`ankh:${dave.identity}/${K.profile}/`), { author: dave.identity, kind: K.profile, slot: '' });
  // An address in a slot, as a bookmark of an essay has.
  const essay = formatAddress(dave.identity, K.essay, 'why-ankh');
  assert.equal(parseAddress(formatAddress(dave.identity, K.bookmark, essay))?.slot, essay);
  const k = K.essay;
  for (const bad of [
    `ankh:${dave.identity}/${k}`,
    `ankh://${dave.identity}/${k}/x`, // the old form, with //
    `ankh:${dave.identity}/${k}/x/y`,
    `ankh:${dave.identity}/essay/x`, // a kind is a CID, not a name
    `ankh:${dave.identity}/${k.toUpperCase()}/x`,
    `ankh:DAVE/${k}/x`,
    `ankh:${dave.signing(0).key}/${k}/x`, // a signing key isn't an identity
    `${dave.identity}:${k}:x`,
    `ankh:${dave.identity}/${k}/a%2fb`, // lowercase hex
    `ankh:${dave.identity}/${k}/%61`, // an unreserved character encoded
    `ankh:${dave.identity}/${k}/a b`, // not encoded
    `ankh:${dave.identity}/${k}/%C3`, // not UTF-8
  ]) {
    assert.equal(parseAddress(bad), undefined, bad);
  }
});

test('an ordinary record names its signing key by its key record\'s slot', () => {
  const ev = record(dave, { body: text('hi') });
  assert.equal(ev.key, dave.signing(0).id);
  const { key, ...noKey } = ev;
  void key;
  assert.match(reason(check(noKey)), /missing key/);
  assert.match(reason(check({ ...ev, key: dave.signing(0).key })), /key must be the CID that names the key that signed it/);
  // Only a record of a kind with key root may name the root, and only by its CID.
  assert.match(reason(check(reid({ ...ev, key: keySlot(dave.identity, dave.root.key) }))), /signed by a signing key, not the root/);
  assert.match(reason(check(reid({ ...ev, key: dave.identity }))), /key must be the CID that names the key that signed it/);
});

test('signatures: tampering, the wrong context and the wrong key are refused', () => {
  const ev = record(dave, { body: text('hi') });
  assert.match(reason(check({ ...ev, body: text('bye') })), /wrong id/);
  assert.match(reason(check({ ...ev, sig: dave.signing(0).sign(ev.id, 'ankh/v1/other' as Context) })), /bad signature/);
  // Signed by key 1, but claiming key 0.
  assert.match(reason(check({ ...ev, sig: dave.signing(1).sign(ev.id, CONTEXT.record) })), /bad signature/);
});

test('deletions are regular, and name their author\'s records by id and address, never others\', key records or, outside a space, all of an identity\'s', () => {
  const post = record(dave, { body: text('oops') });
  const addr = (kind: string, slot: string, who = dave.identity) => formatAddress(who, kind, slot);
  const del = (body: Record<string, unknown>) => record(dave, { kind: DELETION_KIND, at: 10, body: body as Body });
  const ok = del({ ids: [post.id], addresses: [addr(K.essay, 'x')], content: 'oops' });
  assert.equal(check(ok).valid, true);
  assert.deepEqual(deletedTargets(ok, DELETION_DEFINITION), { ids: [post.id], addresses: [addr(K.essay, 'x')], identities: [] });
  assert.equal(check(del({ ids: [post.id] })).valid, true, 'ids alone');
  assert.equal(check(del({ addresses: [addr(K.essay, 'x')] })).valid, true, 'addresses alone');
  assert.match(reason(check(del({ identities: [dave.identity] }))), /only a record that the root signs/);
  assert.match(reason(check(del({ identities: [makeIdentity('dave-impostor').identity] }))), /outside spaces, a record deletes only its author's records/);
  assert.match(reason(check(del({}))), /must have at least one of ids, addresses, identities/);
  assert.match(reason(check(del({ content: 'nothing' }))), /must have at least one of ids, addresses/);
  assert.match(reason(check(del({ ids: [] }))), /body.ids: must have at least 1 elements/);
  assert.match(reason(check(del({ ids: [post.id], why: 'no' }))), /unknown member why/);
  assert.match(reason(check(del({ ids: [post.id, post.id] }))), /twice/);
  assert.match(reason(check(del({ ids: Array.from({ length: 257 }, (_, i) => cidOf({ i })) }))), /at most 256 elements/);
  const many = (n: number) => Array.from({ length: n }, (_, i) => addr(K.essay, `a${i}`));
  assert.equal(check(del({ ids: Array.from({ length: 256 }, (_, i) => cidOf({ i })), addresses: many(256) })).valid, true, 'none is indexed in the body, so 256 of each fit: meta.deletes finds them');
  assert.match(reason(check(del({ addresses: [addr(K.essay, 'x', makeIdentity('dave-impostor').identity)] }))), /its author/);
  // Each field holds one kind of thing.
  for (const t of [dave.identity, addr(K.essay, 'x')]) assert.match(reason(check(del({ ids: [t] }))), /body.ids\[0\]: must be a record id/, t);
  for (const t of [post.id, addr(K.essay, 'x')]) assert.match(reason(check(del({ identities: [t] }))), /body.identities\[0\]: must be an identity/, t);
  for (const t of [dave.identity, post.id]) assert.match(reason(check(del({ addresses: [t] }))), /body.addresses\[0\]: must be an address/, t);
  assert.match(reason(check(del({ delete: [post.id] }))), /unknown member delete/);
  assert.match(reason(check(del({ addresses: [addr(KEY_KIND, dave.signing(0).id)] }))), /records of kind key can't be deleted/);
  assert.match(reason(check(record(dave, { kind: DELETION_KIND, slot: 'd', body: { ids: [post.id] } }))), /kind deletion is regular/);
  // An id names a record the verifier may not have, so another author's record, or a key record, by id is still a valid deletion.
  assert.equal(check(del({ ids: [dave.issue(0).id] })).valid, true);
});

test('key records are signed by the root and checked for their shape', () => {
  const k = dave.issue(0);
  assert.deepEqual(validateRecord(k), { valid: true, signer: 'root' });
  assert.equal(k.kind, KEY_KIND);
  assert.equal(k.slot, keySlot(dave.identity, dave.signing(0).key));
  assert.equal(k.key, keySlot(dave.identity, dave.root.key), 'a key record names the author\'s root as any record names its key');
  assert.equal(`did:key:${dave.root.key}`, dave.identity, 'a did:key identity is did:key: and its root');
  assert.deepEqual(k.body, { publicKey: dave.signing(0).key });

  const typed = dave.signing(0).key;
  // Signed in another context.
  assert.match(reason(validateRecord({ ...k, sig: dave.root.sign(k.id, 'ankh/v1/other' as Context) })), /bad root signature/);
  // Another root can't issue keys for Dave.
  const other = makeIdentity('dave-impostor');
  assert.match(reason(validateRecord({ ...k, sig: other.root.sign(k.id, CONTEXT.record) })), /bad root signature/);

  // Shape is checked before the signature, so the signature doesn't matter here.
  const shaped = (patch: Record<string, unknown>) => validateRecord(reid({ ...k, ...patch }));
  assert.match(reason(shaped({ slot: 'phone' })), /slot: must be a CID/);
  assert.match(reason(shaped({ slot: dave.signing(1).id })), /slot must be the CID of the record's author, body.allow, body.publicKey/);
  assert.match(reason(shaped({ key: dave.signing(0).id })), /their key is the CID that names it/);
  assert.match(reason(shaped({ key: keySlot(other.identity, other.root.key) })), /their key is the CID that names it/);
  assert.match(reason(shaped({ key: dave.root.key })), /key must be the CID that names the key that signed it/);
  assert.match(reason(shaped({ expires: at(1) })), /cannot expire/);
  assert.match(reason(shaped({ body: {} })), /missing publicKey/);
  assert.match(reason(shaped({ slot: keySlot(dave.identity, dave.root.key), body: { publicKey: dave.root.key } })), /not allowed for signing keys/);
  assert.match(reason(shaped({ body: { publicKey: typed, revoked: 'lost' } })), /body.revoked: must be one of "compromised"/);
  assert.match(reason(shaped({ body: { publicKey: typed, until: '2026' } })), /body.until: must be a timestamp/);
  assert.match(reason(shaped({ body: { publicKey: typed, endorsed: [] } })), /unknown member endorsed/);
  assert.match(reason(shaped({ body: { publicKey: typed, device: 'x' } })), /unknown member device/);
  // Key records are addressable.
  assert.match(reason(shaped({ slot: undefined, updated: undefined })), /kind key is addressable/);
});

test('auth records: a service\'s base URL, and an expires at most ten minutes after published', () => {
  const auth = (body: Body, expires?: number) => record(dave, { kind: AUTH_KIND, body, expires });
  for (const url of ['https://relay.example.com', 'https://example.com/ankh']) assert.equal(check(auth({ url }, 600_000)).valid, true, url);
  assert.match(reason(check(auth({ url: 'https://relay.example.com' }, 600_001))), /more than 600 seconds/);
  assert.match(reason(check(auth({ url: 'https://relay.example.com' }))), /must have expires/);
  assert.match(reason(check(auth({ url: 'relay.example.com' }, 60_000))), /body.url: must be an absolute URL/);
  assert.match(reason(check(auth({}, 60_000))), /missing url/);
  const url = 'https://relay.example.com';
  const query = RELAY_OPERATIONS.query;
  assert.equal(check(auth({ url, kinds: [query] }, 60_000)).valid, true);
  for (const kinds of [[], [query, query], ['relay-query'], Array.from({ length: 33 }, (_, i) => operationKind(`op-${i}`))]) assert.match(reason(check(auth({ url, kinds }, 60_000))), /body\.kinds/);
});

test('forms a later version adds: values in a body, and a record unsupported, not invalid, in its own members (02 §8, 03 §5)', () => {
  const later = (...prefix: number[]) => 'b' + b32.encode(new Uint8Array([...prefix, ...new Array(32).fill(7)]));
  const sha3 = later(0x01, 0x55, 0x16, 0x20);
  const json = later(0x01, 0x80, 0x04, 0x12, 0x20);
  const web = 'did:web:alice.example';
  const mldsa = `u${b64u.encode(new Uint8Array([0x90, 0x24, ...new Array(1312).fill(1)]))}`;
  const code = (v: ReturnType<typeof validateRecord>) => (v.valid ? 'valid' : v.code);

  // In a body, what a later version adds is a value like any other.
  assert.equal(code(check(record(dave, { body: text('hi', { mentions: [web] }) }))), 'valid', 'a mention of a did:web identity');
  assert.equal(code(check(record(dave, { body: text('hi', { ...on(`ankh:${web}/${sha3}`), refs: [{ uri: `ankh:${web}/${sha3}`, id: sha3 }] }) }))), 'valid', 'a reply to a record SHA3-256 made');
  assert.equal(code(check(record(dave, { kind: K.nickname, slot: web, body: {} }))), 'valid', 'a nickname for a did:web identity');
  assert.equal(code(check(record(dave, { kind: K.bookmark, slot: formatAddress(web, sha3, 'x') }))), 'valid');
  // What isn't well-formed is still invalid.
  assert.equal(code(check(record(dave, { kind: K.nickname, slot: 'did:Web:alice.example', body: {} }))), 'invalid');
  assert.equal(code(check(record(dave, { body: text('hi', { refs: [{ uri: `ankh:${dave.identity}/${json}`, id: json }] }) }))), 'valid', 'a reply to a record whose id is of the json codec');
  assert.equal(code(check(record(dave, { body: text('hi', { refs: [{ uri: `ankh:${dave.identity}/${json}`, id: 'z3v8Aua' }] }) }))), 'invalid', 'an id that isn\'t a CID');

  // In a record's own members, it can't be checked: unsupported.
  const signer = dave.signing(0);
  assert.match(reason(check(createRecord({ author: web, signer, kind: K.statement, published: at(), body: text('hi') }))), /^unsupported: .*did:web:alice\.example/);
  assert.equal(code(check(createRecord({ author: 'did:Web:alice.example', signer, kind: K.statement, published: at(), body: text('hi') }))), 'invalid');
  assert.equal(code(check(record(dave, { kind: sha3, body: text('hi') }))), 'unsupported', 'a kind SHA3-256 made');
  assert.equal(code(check(record(dave, { kind: json, body: text('hi') }))), 'unsupported', 'a kind of the json codec');
  assert.equal(code(check(reid({ ...record(dave, { body: text('hi') }), key: sha3 }))), 'unsupported', 'a key record slot SHA3-256 made');
  const ev = record(dave, { body: text('hi') });
  assert.match(reason(check({ ...ev, id: sha3 })), /^unsupported: id: .*raw\/sha3-256/);
  assert.equal(code(check(record(dave, { space: formatAddress(web, SPACE_KIND, 'club'), body: text('hi') }))), 'unsupported', 'a space a did:web identity owns');
  assert.equal(code(check(record(dave, { space: formatAddress(dave.identity, sha3, 'club'), body: text('hi') }))), 'unsupported', 'a space of a kind a later version may call space');
  // A key record may issue a key of a type a later version adds (01 §4): valid, and what the key signs unsupported.
  const issuesMldsa = createKeyRecord({ root: dave.root, key: mldsa, updated: at() });
  assert.deepEqual(validateRecord(issuesMldsa), { valid: true, signer: 'root' });
  const byMldsa = record(dave, { signer: { key: mldsa, sign: () => 'AAAA' }, body: text('hi') });
  assert.equal(code(validateRecord(byMldsa, [issuesMldsa], lookup)), 'unsupported');
  assert.equal(code(validateRecord(reid({ ...issuesMldsa, body: { publicKey: dave.root.key } }))), 'invalid', 'a root key, of a type this version knows, is no signing key');
});

test('a record can\'t be signed with the root', () => {
  const ev = createRecord({ author: dave.identity, signer: dave.root, published: at(), kind: K.statement, body: text('') });
  // No key record is at the slot the root would have, so there's nothing to check it against.
  assert.equal(validateRecord(ev, keys(), lookup).valid, false);
});
