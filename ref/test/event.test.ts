import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT, keyDigest, type Context } from '../src/algs.ts';
import { digestOf, isTimestamp, timestamp } from '../src/codec.ts';
import { createEvent, formatAddress, parseAddress } from '../src/event.ts';
import { validateEvent } from '../src/validate.ts';
import { at, event, makeIdentity, text } from './helpers.ts';

const dave = makeIdentity('dave');
const keys = () => [dave.issue(0)];
const check = (e: unknown) => validateEvent(e, keys());
const reason = (v: ReturnType<typeof validateEvent>) => (v.valid ? '' : v.reason);

/** Re-id and re-sign an event after changing it, so the check under test is the one that fails. */
const reid = (e: Record<string, unknown>) => {
  const { id, sig, ...rest } = e;
  void id;
  void sig;
  const newId = digestOf(rest);
  return { ...rest, id: newId, sig: dave.signing(0).sign(newId, CONTEXT.event) };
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

test('kinds are core names or a reversed domain and a name', () => {
  const make = (kind: string) => event(dave, { kind, slot: '' });
  for (const kind of ['note', 'encryption-key', 'pub.ditto.zap-split', 'example.b-c.a.x1']) {
    assert.equal(check(make(kind)).valid, true, kind);
  }
  for (const kind of [
    '',
    'Note',
    'note-',
    '-note',
    'two--hyphens',
    'pub.x',
    'pub.ditto.',
    'pub.ditto.Zap',
    'pub..ditto.x',
    'ditto.pub/zap-split',
    'x'.repeat(129),
  ]) {
    assert.match(reason(check(make(kind))), /kind/, JSON.stringify(kind));
  }
  assert.match(reason(check({ ...event(dave, { slot: 'x' }), kind: 1 })), /kind/);
});

test('slot is required and covered by the id; prev and expires are optional', () => {
  const ev = event(dave, { slot: 'a' });
  const { slot, ...noSlot } = ev;
  void slot;
  assert.match(reason(check(noSlot)), /missing slot/);
  assert.match(reason(check({ ...ev, slot: 'other' })), /wrong id/);
  assert.equal(check(event(dave, { slot: 'é'.repeat(512) })).valid, true, 'a slot of 512 characters');
  assert.match(reason(check(event(dave, { slot: 'x'.repeat(513) }))), /slot/);
  assert.equal(check(event(dave, { slot: 'a', at: 1, prev: ev })).valid, true);
  const edit = event(dave, { slot: 'a', at: 1, prev: ev });
  for (const prev of [ev.id, [], [ev.id, ev.id], ['x'], Array.from({ length: 17 }, (_, i) => event(dave, { slot: 'a', at: i }).id)]) {
    assert.match(reason(check(reid({ ...edit, prev }))), /prev/, JSON.stringify(prev).slice(0, 40));
  }
  assert.equal(check(event(dave, { kind: 'typing', slot: 't', expires: 30_000 })).valid, true);
  assert.match(reason(check(event(dave, { kind: 'typing', slot: 't', expires: 0 }))), /expires/);
});

test('published and updated: one form, and a first version is updated when published', () => {
  const ev = event(dave, { slot: 'a' });
  assert.equal(ev.published, at(0));
  assert.equal(ev.updated, ev.published);
  const edit = event(dave, { slot: 'a', at: 5_000, prev: ev });
  assert.equal(edit.published, ev.published);
  assert.equal(edit.updated, at(5_000));
  assert.match(reason(check(reid({ ...ev, updated: at(1) }))), /first version/);
  assert.match(reason(check(reid({ ...edit, updated: at(-1) }))), /earlier than published/);
  assert.match(reason(check(reid({ ...ev, published: 1765065600000, updated: 1765065600000 }))), /published: must be a timestamp/);
  const { updated, ...noUpdated } = ev;
  void updated;
  assert.match(reason(check(noUpdated)), /missing updated/);
  assert.match(reason(check(reid({ ...ev, created_at: 1 }))), /unknown member created_at/);
});

test('the body: an object of named fields, with no null, mixed arrays or deep nesting', () => {
  const ok = (body: unknown) => check(reid({ ...event(dave, { slot: 'b' }), body }));
  assert.equal(ok({}).valid, true);
  assert.equal(ok({ content: 'hi', topics: ['a', 'b'], image: { url: 'https://x', width: 3 }, bot: true, zap: [{ to: 'ab', weight: 1 }] }).valid, true);
  assert.match(reason(ok([])), /body must be an object/);
  assert.match(reason(ok('hi')), /body must be an object/);
  assert.match(reason(ok({ content: null })), /null/);
  assert.match(reason(check({ ...event(dave, { slot: 'b' }), body: { n: 1.5 } })), /integers/);
  assert.match(reason(ok({ mixed: ['a', 1] })), /one type/);
  for (const name of ['Title', 'a.b', '$or', '_x', '1x', '', 'x'.repeat(65)]) {
    assert.match(reason(ok({ [name]: 'v' })), /field names/, JSON.stringify(name));
  }
  let deep: unknown = 'leaf';
  for (let i = 0; i < 7; i++) deep = { d: deep };
  assert.equal(ok(deep).valid, true, '8 levels, counting the body');
  assert.match(reason(ok({ d: deep })), /levels of nesting/);
});

test('the index: body paths, each with a mode or several, within limits', () => {
  const body = {
    title: 'Ridge Loop',
    topics: ['hiking', 'maps'],
    distance_m: 19312,
    elevation_m: [112, 118, 131],
    image: { url: 'https://x', width: 3 },
    media: [{ url: 'https://a' }, { url: 'https://b' }],
    track: [[1, 2], [3, 4]],
    content: 'Twelve miles.',
  };
  const ok = (index: unknown, b: unknown = body) => check(reid({ ...event(dave, { slot: 'i' }), body: b, index }));
  assert.equal(ok({}).valid, true);
  assert.equal(
    ok({ title: ['prefix', 'text'], topics: 'exact', distance_m: 'exact', 'image.url': 'exact', 'media.url': 'exact', content: 'text' }).valid,
    true,
  );
  assert.equal(ok({ subtitle: 'text', 'image.alt': 'text' }).valid, true, 'optional fields the body lacks can be listed');
  assert.equal(ok({ content: 'geo' }).valid, true, 'unknown modes are allowed, and ignored');
  assert.match(reason(ok([])), /index must be an object/);
  assert.match(reason(ok({ Title: 'text' })), /not a body path/);
  assert.match(reason(ok({ ['a.'.repeat(7) + 'b']: 'exact' })), /not a body path/, 'deeper than a body can go');
  assert.match(reason(ok({ title: [] })), /a mode, or an array of modes/);
  assert.match(reason(ok({ title: 'Text' })), /a mode, or an array of modes/);
  assert.match(reason(ok({ title: ['text', 'text'] })), /each mode at most once/);
  assert.match(reason(ok({ image: 'exact' })), /holds an object/);
  assert.match(reason(ok({ media: 'exact' })), /array of objects or arrays/);
  assert.match(reason(ok({ track: 'exact' })), /array of objects or arrays/);
  assert.match(reason(ok({ distance_m: 'text' })), /text and prefix index strings/);
  assert.match(reason(ok({ elevation_m: 'prefix' })), /text and prefix index strings/);

  const many = Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`f${i}`, 'exact']));
  assert.match(reason(ok(many)), /at most 32 paths/);
  const values = (n: number) => ({ tags: Array.from({ length: n }, (_, i) => `t${i}`), content: 'x '.repeat(5_000) });
  assert.equal(ok({ tags: 'exact', content: 'text' }, values(256)).valid, true, 'text doesn\'t count toward the limit');
  assert.match(reason(ok({ tags: 'exact' }, values(257))), /more than 256 values/);
  assert.equal(ok({ tags: 'exact' }, { tags: [...values(256).tags, 't0', 't1'] }).valid, true, 'a repeated value counts once');
  assert.match(reason(ok({ tags: ['exact', 'prefix'], other: 'prefix' }, { tags: values(200).tags, other: values(57).tags.map((t) => `o${t}`) })), /more than 256/);
});

test('addresses are ankh: URIs with the slot percent-encoded in one way', () => {
  const s = formatAddress(dave.identity, 'pub.ditto.zap-split', 'a:b/c d?é');
  assert.equal(s, `ankh:${dave.identity}/pub.ditto.zap-split/a:b%2Fc%20d%3F%C3%A9`);
  assert.deepEqual(parseAddress(s), { author: dave.identity, kind: 'pub.ditto.zap-split', slot: 'a:b/c d?é' });
  assert.deepEqual(parseAddress(`ankh:${dave.identity}/profile/`), { author: dave.identity, kind: 'profile', slot: '' });
  // An address in a slot, as a reaction to an article has.
  const article = formatAddress(dave.identity, 'article', 'why-ankh');
  assert.equal(parseAddress(formatAddress(dave.identity, 'reaction', article))?.slot, article);
  for (const bad of [
    `ankh:${dave.identity}/note`,
    `ankh://${dave.identity}/note/x`, // the old form, with //
    `ankh:${dave.identity}/note/x/y`,
    `ankh:${dave.identity}/Note/x`,
    `ankh:DAVE/note/x`,
    `ankh:${dave.signing(0).key}/note/x`, // a signing key isn't an identity
    `${dave.identity}:note:x`,
    `ankh:${dave.identity}/note/a%2fb`, // lowercase hex
    `ankh:${dave.identity}/note/%61`, // an unreserved character encoded
    `ankh:${dave.identity}/note/a b`, // not encoded
    `ankh:${dave.identity}/note/%C3`, // not UTF-8
  ]) {
    assert.equal(parseAddress(bad), undefined, bad);
  }
});

test('an ordinary event names its signing key by digest', () => {
  const ev = event(dave, { slot: 'a' });
  assert.equal(ev.key, dave.signing(0).id);
  const { key, ...noKey } = ev;
  void key;
  assert.match(reason(check(noKey)), /missing key/);
  assert.match(reason(check({ ...ev, key: dave.signing(0).key })), /key must be the key digest/);
  // Only a key event may name the root.
  assert.match(reason(check(reid({ ...ev, key: dave.identity }))), /key must be the key digest/);
});

test('signatures: tampering, the wrong context and the wrong key are refused', () => {
  const ev = event(dave, { slot: 'a', body: text('hi') });
  assert.match(reason(check({ ...ev, body: text('bye') })), /wrong id/);
  assert.match(reason(check({ ...ev, sig: dave.signing(0).sign(ev.id, 'ankh/v1/other' as Context) })), /bad signature/);
  // Signed by key 1, but claiming key 0.
  assert.match(reason(check({ ...ev, sig: dave.signing(1).sign(ev.id, CONTEXT.event) })), /bad signature/);
});

test('deletions name their own addresses, and can\'t delete deletions or key events', () => {
  const addr = (kind: string, slot: string, who = dave.identity) => formatAddress(who, kind, slot);
  const del = (body: Record<string, unknown>, prev?: boolean) =>
    event(dave, { kind: 'deletion', slot: 'd', body: body as never, prev: prev ? event(dave, { kind: 'deletion', slot: 'd' }) : undefined });
  assert.equal(check(del({ delete: [addr('note', 'x')], content: 'oops' })).valid, true);
  assert.match(reason(check(del({ delete: [] }))), /at least one address/);
  assert.match(reason(check(del({}))), /missing delete/);
  assert.match(reason(check(del({ delete: [addr('note', 'x')], why: 'no' }))), /unknown member why/);
  assert.match(reason(check(del({ delete: [addr('note', 'x'), addr('note', 'x')] }))), /once/);
  assert.match(reason(check(del({ delete: [addr('note', 'x', makeIdentity('dave-impostor').identity)] }))), /its author/);
  assert.match(reason(check(del({ delete: [`${dave.identity}:note`] }))), /names addresses/);
  assert.match(reason(check(del({ delete: [addr('deletion', 'x')] }))), /cannot be deleted/);
  assert.match(reason(check(del({ delete: [addr('key', dave.signing(0).id)] }))), /cannot be deleted/);
  assert.match(reason(check(del({ delete: [addr('note', 'x')] }, true))), /cannot replace/);
});

test('key events are signed by the root and checked for their shape', () => {
  const k = dave.issue(0);
  assert.deepEqual(validateEvent(k), { valid: true, signer: 'root' });
  assert.equal(k.slot, keyDigest(dave.signing(0).key));
  assert.equal(k.key, dave.root.key, 'the key that signs a key event is the author\'s root');
  assert.equal(dave.root.key, dave.identity, 'a did:key identity is its own root');
  assert.deepEqual(k.body, { key: dave.signing(0).key });

  const typed = dave.signing(0).key;
  // Signed in another context.
  assert.match(reason(validateEvent({ ...k, sig: dave.root.sign(k.id, 'ankh/v1/other' as Context) })), /bad root signature/);
  // Another root can't issue keys for Dave.
  const other = makeIdentity('dave-impostor');
  assert.match(reason(validateEvent({ ...k, sig: other.root.sign(k.id, CONTEXT.event) })), /bad root signature/);

  // Shape is checked before the signature, so the signature doesn't matter here.
  const shaped = (patch: Record<string, unknown>) => validateEvent(reid({ ...k, ...patch }));
  assert.match(reason(shaped({ slot: 'phone' })), /slot is the key digest/);
  assert.match(reason(shaped({ key: dave.signing(0).id })), /its key is that root/);
  assert.match(reason(shaped({ key: other.identity })), /its key is that root/);
  assert.match(reason(shaped({ expires: at(1) })), /cannot expire/);
  assert.match(reason(shaped({ body: {} })), /missing key/);
  assert.match(reason(shaped({ slot: keyDigest(dave.root.key), body: { key: dave.root.key } })), /not allowed for signing keys/);
  assert.match(reason(shaped({ body: { key: typed, revoked: 'lost' } })), /revoked is/);
  assert.match(reason(shaped({ body: { key: typed, until: '2026' } })), /until: must be a timestamp/);
  assert.match(reason(shaped({ body: { key: typed, device: 'x' } })), /unknown member device/);
});

test('an event can\'t be signed with the root', () => {
  const ev = createEvent({ author: dave.identity, signer: dave.root, updated: at(), kind: 'note', slot: 'x' });
  // The root's key digest names no key event, so there's nothing to check it against.
  assert.equal(validateEvent(ev, keys()).valid, false);
});
