import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT, keyDigest } from '../src/algs.ts';
import { canonical, H, hex, identifier, identifierBytes, isTimestamp, parseCanonical, parseTimestamp, timestamp } from '../src/codec.ts';
import {
  createEvent, decodeEvent, encodeEvent, eventFromJson, eventToJson, formatAddress, MAX_EVENT_BYTES, parseAddress, type Body,
} from '../src/event.ts';
import { validateEvent } from '../src/validate.ts';
import { at, event, kem, makeIdentity, T0, text } from './helpers.ts';

const dave = makeIdentity('dave');
const keys = () => [dave.issue(0)];
const check = (e: unknown) => validateEvent(e, keys());
const reason = (v: ReturnType<typeof validateEvent>) => (v.valid ? '' : v.reason);

test('protocol times are Unix milliseconds with exactly one JSON spelling', () => {
  for (const s of ['2026-12-11T21:13:20.123Z', '2024-02-29T00:00:00.000Z', '0000-01-01T00:00:00.000Z', '9999-12-31T23:59:59.999Z']) {
    assert.equal(timestamp(parseTimestamp(s)), s);
  }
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
    assert.throws(() => parseTimestamp(s), /timestamp/, String(s));
  }
  assert.equal(timestamp(0), '1970-01-01T00:00:00.000Z');
  for (const x of [-62167219200001, 253402300800000, 0.1, NaN, '1970-01-01T00:00:00.000Z']) assert.equal(isTimestamp(x), false);
});

test('the event id hashes the binary header and CBOR, excluding the raw id and signature', () => {
  const ev = createEvent({
    author: dave.identity, signer: dave.signing(0), kind: 'note', slot: 'é', updated: -1, expires: 0, body: { z: 2, a: 1 },
  });
  const wire = encodeEvent(ev);
  assert.equal(hex(wire.subarray(0, 2)), '0105');
  assert.deepEqual(wire.subarray(2, 34), identifierBytes('ankh', ev.author));
  assert.deepEqual(wire.subarray(34, 66), identifierBytes('akey', ev.key));
  assert.equal(hex(wire.subarray(66, 90)), 'ff'.repeat(16) + '00'.repeat(8));
  assert.equal(hex(wire.subarray(90, -698)), '046e6f746502c3a907a2616101617a02');
  assert.deepEqual(wire.subarray(-698, -666), H(wire.subarray(0, -698)));
  assert.equal(identifier('aevt', wire.subarray(-698, -666)), ev.id);
  assert.deepEqual(decodeEvent(wire), ev);
  const json = eventToJson(ev);
  assert.equal(json.updated, '1969-12-31T23:59:59.999Z');
  assert.equal(json.expires, '1970-01-01T00:00:00.000Z');
  const source = canonical(json);
  assert.deepEqual(encodeEvent(eventFromJson(parseCanonical(source))), wire);
  for (const spelling of ['1.0', '1e0', '0,"a":1']) {
    assert.throws(() => eventFromJson(parseCanonical(source.replace('"a":1', `"a":${spelling}`))), /non-canonical JSON/);
  }
  assert.throws(() => eventFromJson(ev), /timestamp/);
  assert.throws(() => decodeEvent(Buffer.from(canonical(json))), /version/);
  assert.throws(() => decodeEvent(wire.subarray(0, 100)), /truncated/);
  for (const index of [0, 1, 66, 99, wire.length - 698]) {
    const corrupt = wire.slice();
    corrupt[index] = corrupt[index]! ^ 128;
    assert.throws(() => decodeEvent(corrupt));
  }
});

test('kind, slot and body lengths use minimal unsigned LEB128 byte counts', () => {
  for (const [n, prefix] of [[127, '7f'], [128, '8001']] as const) {
    const kind = 'x'.repeat(n);
    const slot = 'é'.repeat(63) + 'a'.repeat(n - 126);
    const ev = event(dave, { kind, slot, body: text('x'.repeat(n - 11)) });
    const wire = encodeEvent(ev);
    let offset = 82;
    for (let i = 0; i < 3; i++) {
      assert.equal(hex(wire.subarray(offset, offset + prefix.length / 2)), prefix);
      offset += prefix.length / 2 + n;
    }
    assert.deepEqual(decodeEvent(wire), ev);
  }
  for (const [n, prefix] of [[16383, 'ff7f'], [16384, '808001']] as const) {
    const ev = event(dave, { slot: '', body: text('x'.repeat(n - 12)) });
    const wire = encodeEvent(ev);
    assert.equal(hex(wire.subarray(87, 88 + prefix.length / 2)), '00' + prefix);
    assert.deepEqual(decodeEvent(wire), ev);
  }
});

test('event lengths cannot be overlong, truncated or shift the trailer', () => {
  const wire = encodeEvent(event(dave, { slot: '', body: {} }));
  for (const offset of [82, 87, 88]) {
    const bad = wire.slice();
    bad[offset] = bad[offset]! | 0x80;
    bad[offset + 1] = 0;
    assert.throws(() => decodeEvent(bad), /non-minimal/);
    assert.throws(() => decodeEvent(bad.subarray(0, offset + 1)), /truncated/);
  }
  assert.throws(() => decodeEvent(wire.slice().fill(0x80, 88, 91)), /too long/);
  for (const length of [0, 2]) {
    const bad = wire.slice();
    bad[88] = length;
    assert.throws(() => decodeEvent(bad), /trailer length/);
  }
});

test('both kinds of typed key and an edited note round-trip through binary and JSON', () => {
  const first = event(dave, { slot: '' });
  for (const ev of [
    dave.issue(0, { at: -T0 - 2, until: -T0 - 1 }),
    event(dave, { kind: 'encryption-key', slot: '', body: { kem: kem('dave').key } }),
    event(dave, { slot: '', prev: first, at: 1, body: { until: 'not a protocol time' } }),
  ]) {
    const wire = encodeEvent(ev);
    assert.deepEqual(decodeEvent(wire), ev);
    assert.deepEqual(eventFromJson(eventToJson(ev)), ev);
    if (ev.kind === 'key') assert.equal(eventToJson(ev).body.until, timestamp(-1));
  }
});

test('the size limit counts the binary event including its trailer', () => {
  const note = (n: number) => event(dave, { slot: '', body: text('x'.repeat(n)) });
  const n = 65536 + MAX_EVENT_BYTES - encodeEvent(note(65536)).length;
  assert.equal(encodeEvent(note(n)).length, MAX_EVENT_BYTES);
  assert.throws(() => note(n + 1), /too large/);
});

test('kinds are core names or domain/name', () => {
  const make = (kind: string) => event(dave, {
    kind, slot: '', body: kind === 'encryption-key' ? { kem: kem('dave').key } : {},
  });
  for (const kind of ['note', 'encryption-key', 'ditto.pub/zap-split', 'a.b-c.example/x1']) {
    assert.equal(check(make(kind)).valid, true, kind);
  }
  for (const kind of ['', 'Note', 'note-', '-note', 'two--hyphens', 'nodomain/x', 'ditto.pub/', 'ditto.pub/Zap', 'a/b/c', 'x'.repeat(129)]) {
    assert.match(reason(check({ ...make('note'), kind })), /kind/, JSON.stringify(kind));
  }
  assert.match(reason(check({ ...event(dave, { slot: 'x' }), kind: 1 })), /kind/);
});

test('slot is required and covered by the id; prev and expires are optional', () => {
  const ev = event(dave, { slot: 'a' });
  const { slot, ...noSlot } = ev;
  void slot;
  assert.match(reason(check(noSlot)), /missing slot/);
  assert.match(reason(check({ ...ev, slot: 'other' })), /wrong id/);
  assert.equal(check(event(dave, { slot: 'a', at: 1, prev: ev })).valid, true);
  assert.equal(check(event(dave, { kind: 'typing', slot: 't', expires: 30_000 })).valid, true);
  assert.throws(() => event(dave, { kind: 'typing', slot: 't', expires: 0 }), /expires/);
});

test('published and updated: one form, and a first version is updated when published', () => {
  const ev = event(dave, { slot: 'a' });
  assert.equal(ev.published, at(0));
  assert.equal(ev.updated, ev.published);
  const edit = event(dave, { slot: 'a', at: 5_000, prev: ev });
  assert.equal(edit.published, ev.published);
  assert.equal(edit.updated, at(5_000));
  assert.match(reason(check({ ...ev, updated: at(1) })), /first version/);
  assert.match(reason(check({ ...edit, updated: at(-1) })), /earlier than published/);
  assert.match(reason(check({ ...ev, published: timestamp(at()) })), /published: must be a timestamp/);
  const { updated, ...noUpdated } = ev;
  void updated;
  assert.match(reason(check(noUpdated)), /missing updated/);
  assert.match(reason(check({ ...ev, created_at: 1 })), /unknown member created_at/);
});

test('the body: an object of named fields, with no null, mixed arrays or deep nesting', () => {
  const note = event(dave, { slot: 'b' });
  const invalid = (body: unknown) => reason(check({ ...note, body }));
  assert.equal(check(note).valid, true);
  const body = { content: 'hi', topics: ['a', 'b'], image: { url: 'https://x', width: 3 }, bot: true, zap: [{ to: 'ab', weight: 1 }] };
  assert.equal(check(event(dave, { slot: 'b', body })).valid, true);
  assert.throws(() => event(dave, { slot: 'b', body: { n: -1 } }), /integers/);
  assert.match(invalid({ n: -1 }), /integers/);
  assert.match(invalid([]), /body must be an object/);
  assert.match(invalid('hi'), /body must be an object/);
  assert.match(invalid({ content: null }), /null/);
  assert.match(invalid({ n: 1.5 }), /integers/);
  assert.match(invalid({ mixed: ['a', 1] }), /one type/);
  for (const name of ['Title', 'a.b', '$or', '_x', '1x', '', 'x'.repeat(65)]) {
    assert.match(invalid({ [name]: 'v' }), /field names/, JSON.stringify(name));
  }
  let deep: Body = { d: 'leaf' };
  for (let i = 1; i < 7; i++) deep = { d: deep };
  assert.equal(check(event(dave, { slot: 'b', body: deep })).valid, true, '8 levels, counting the body');
  assert.match(invalid({ d: deep }), /levels of nesting/);
});

test('addresses are <author>:<kind>:<slot>, and the slot may contain colons', () => {
  const s = formatAddress(dave.identity, 'ditto.pub/zap-split', 'a:b:c');
  assert.deepEqual(parseAddress(s), { author: dave.identity, kind: 'ditto.pub/zap-split', slot: 'a:b:c' });
  assert.deepEqual(parseAddress(`${dave.identity}:profile:`), { author: dave.identity, kind: 'profile', slot: '' });
  assert.equal(parseAddress(`${dave.identity}:note`), undefined);
  assert.equal(parseAddress(`DAVE:note:x`), undefined);
  assert.equal(parseAddress(`${dave.identity}:Note:x`), undefined);
});

test('an ordinary event names its signing key by digest', () => {
  const ev = event(dave, { slot: 'a' });
  assert.equal(ev.key, dave.signing(0).id);
  const { key, ...noKey } = ev;
  void key;
  assert.match(reason(check(noKey)), /key must be the key digest/);
  assert.match(reason(check({ ...ev, key: dave.signing(0).key })), /akey/);
});

test('signatures: tampering, the wrong context and the wrong key are refused', () => {
  const ev = event(dave, { slot: 'a', body: text('hi') });
  assert.match(reason(check({ ...ev, body: text('bye') })), /wrong id/);
  assert.match(reason(check({ ...ev, sig: dave.signing(0).sign(ev.id, CONTEXT.key) })), /bad signature/);
  // Signed by key 1, but claiming key 0.
  assert.match(reason(check({ ...ev, sig: dave.signing(1).sign(ev.id, CONTEXT.event) })), /bad signature/);
});

test('deletions name their own addresses, and can\'t delete deletions or key events', () => {
  const addr = (kind: string, slot: string, who = dave.identity) => formatAddress(who, kind, slot);
  const deletion = event(dave, { kind: 'deletion', slot: 'd', body: { delete: [addr('note', 'x')], content: 'oops' } });
  const del = (body: Record<string, unknown>, prev?: boolean) => ({ ...deletion, body, ...(prev && { prev: deletion.id }) });
  assert.equal(check(deletion).valid, true);
  assert.match(reason(check(del({ delete: [] }))), /at least one address/);
  assert.match(reason(check(del({}))), /missing delete/);
  assert.match(reason(check(del({ delete: [addr('note', 'x')], why: 'no' }))), /unknown member why/);
  assert.match(reason(check(del({ delete: [addr('note', 'x'), addr('note', 'x')] }))), /once/);
  assert.match(reason(check(del({ delete: [addr('note', 'x', identifier('ankh', new Uint8Array(32)))] }))), /its author/);
  assert.match(reason(check(del({ delete: [`${dave.identity}:note`] }))), /names addresses/);
  assert.match(reason(check(del({ delete: [addr('deletion', 'x')] }))), /cannot be deleted/);
  assert.match(reason(check(del({ delete: [addr('key', dave.signing(0).id)] }))), /cannot be deleted/);
  assert.match(reason(check(del({ delete: [addr('note', 'x')] }, true))), /cannot replace/);
});

test('key events are signed by the root and checked for their shape', () => {
  const k = dave.issue(0);
  assert.deepEqual(validateEvent(k), { valid: true, signer: 'root' });
  assert.equal(k.slot, keyDigest(dave.signing(0).key));
  assert.equal(k.key, undefined);
  assert.deepEqual(k.body, { key: dave.signing(0).key });

  const typed = dave.signing(0).key;
  // Signed in the event context instead of the key context.
  assert.match(reason(validateEvent({ ...k, sig: dave.root.sign(k.id, CONTEXT.event) })), /bad root signature/);
  // Another root can't issue keys for Dave.
  const other = makeIdentity('dave-impostor');
  assert.match(reason(validateEvent({ ...k, sig: other.root.sign(k.id, CONTEXT.key) })), /bad root signature/);

  // Shape is checked before the signature, so the signature doesn't matter here.
  const shaped = (patch: Record<string, unknown>) => validateEvent({ ...k, ...patch });
  assert.match(reason(shaped({ slot: 'phone' })), /slot is the key digest/);
  assert.match(reason(shaped({ key: dave.signing(0).id })), /no key member/);
  assert.match(reason(shaped({ expires: at(1) })), /cannot expire/);
  assert.match(reason(shaped({ body: {} })), /missing key/);
  assert.match(reason(shaped({ slot: keyDigest(dave.root.key), body: { key: dave.root.key } })), /not allowed for signing keys/);
  assert.match(reason(shaped({ body: { key: typed, revoked: 'lost' } })), /revoked is/);
  assert.match(reason(shaped({ body: { key: typed, until: '2026' } })), /until: must be a timestamp/);
  assert.match(reason(shaped({ body: { key: typed, device: 'x' } })), /unknown member device/);
});

test('an event can\'t be signed with the root', () => {
  assert.throws(
    () => createEvent({ author: dave.identity, signer: dave.root, updated: at(), kind: 'note', slot: 'x' }),
    /slh128s is not allowed for signing keys/,
  );
});
