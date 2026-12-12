// Builds the test vectors in ref/vectors deterministically. See ref/vectors/README.md.

import { CONTEXT } from '../src/algs.ts';
import { canonical, cbor, H, hex, identifier, parseTimestamp, timestamp, utf8 } from '../src/codec.ts';
import { createEvent, encodeEvent, eventToJson, formatAddress, type Body, type Event } from '../src/event.ts';
import { resolveKey } from '../src/keys.ts';
import { queryToJson, type Query } from '../src/query.ts';
import { createEnvelope, encodeEnvelope, envelopeToJson, seal } from '../src/seal.ts';
import { Store } from '../src/store.ts';
import { validateEvent } from '../src/validate.ts';
import { at, kem, key, makeIdentity, root, seed } from '../test/helpers.ts';

function encodingVectors() {
  const canonicalCases = [
    { b: 2, a: 1 },
    { body: { topics: ['x'], content: 'é 🦀 "quoted" \\  ' }, n: 9007199254740991 },
    { nested: { z: [], y: {}, x: false, w: true } },
  ].map((input) => ({ input, canonical: canonical(input), cbor_hex: hex(cbor(input)) }));

  const timestamps = [
    ...[
      '0000-01-01T00:00:00.000Z',
      '1969-12-31T23:59:59.999Z',
      '2024-02-29T00:00:00.000Z',
      '2026-12-11T21:13:20.123Z',
      '9999-12-31T23:59:59.999Z',
    ].map((input) => ({ input, valid: true, unix_ms: parseTimestamp(input) })),
    ...[
      '2026-12-11T21:13:20Z',
      '2026-12-11T21:13:20.123+00:00',
      '2026-12-11t21:13:20.123z',
      '2025-02-29T00:00:00.000Z',
      '2026-12-31T23:59:60.000Z',
    ].map((input) => ({ input, valid: false })),
  ];

  const message = identifier('aevt', H(utf8('ankh test message')));
  const r = root('vector/root');
  const f = key('vector/falcon512');
  const signatures = [
    { alg: 'slh128s', label: 'vector/root', key: r.key, key_digest: r.id, digest: message, context: CONTEXT.key, deterministic_sig: r.sign(message, CONTEXT.key) },
    { alg: 'falcon512', label: 'vector/falcon512', key: f.key, key_digest: f.id, digest: message, context: CONTEXT.event, deterministic_sig: f.sign(message, CONTEXT.event) },
  ];
  const k = kem('vector');
  return {
    description: 'JCS and deterministic CBOR, timestamps, key digests, signatures with fixed randomness, and an identity (01, 02).',
    seed_derivation: 'seed(label, n) = first n bytes of SHA-256("<label>:0") || SHA-256("<label>:1") ...; keys use label "<alg>/<label>"',
    canonical: canonicalCases,
    timestamps,
    signatures,
    kem: { label: 'vector', key: k.key, key_digest: k.id },
    identity: {
      root_key: r.key,
      identity: r.identity,
    },
  };
}

function keyVectors() {
  const heidi = makeIdentity('vector/heidi');
  const id = heidi.identity;

  // Key 0 (phone) is issued, then revoked as compromised. Key 1 (laptop) is issued
  // with an until time and renewed. Key 2 (tablet) is issued and retired.
  const phone = heidi.issue(0, { at: 0, name: 'Phone' });
  const laptop = heidi.issue(1, { at: 1_000, name: 'Laptop', until: 7_776_000_000 });
  const tablet = heidi.issue(2, { at: 2_000, name: 'Tablet' });
  const phoneLost = heidi.issue(0, { at: 120_000, prev: phone, name: 'Phone', revoked: 'compromised' });
  const laptopRenewed = heidi.issue(1, { at: 7_000_000_000, prev: laptop, name: 'Laptop', until: 14_776_000_000 });
  const tabletRetired = heidi.issue(2, { at: 300_000, prev: tablet, name: 'Tablet', revoked: 'retired' });
  const ivy = makeIdentity('vector/ivy');
  const ivyKey = ivy.issue(0, { name: 'Ivy\'s phone' });
  const keyEvents = [phone, laptop, tablet, phoneLost, laptopRenewed, tabletRetired, ivyKey];

  const note = (n: number, o: { at: number; slot: string; body: Body; prev?: Event; expires?: number; kind?: string }): Event =>
    createEvent({
      author: id,
      signer: heidi.signing(n),
      published: o.prev?.published,
      updated: at(o.at),
      expires: o.expires,
      kind: o.kind ?? 'note',
      slot: o.slot,
      prev: o.prev?.id,
      body: o.body,
    });

  const fromLaptop = note(1, { at: 180_000, slot: '01kbx4q8w2e6r0t4y8v2j6k0p4', body: { content: 'Helo from my laptop.', topics: ['ankh'] } });
  const edit = note(1, { at: 200_000, slot: fromLaptop.slot, prev: fromLaptop, expires: at(21_000_000_000), body: { content: 'Hello from my laptop.', topics: ['ankh'] } });
  const fromTablet = note(2, { at: 200_000, slot: '01kbx4p0c6v2b8n4m0k6j2h8g4', body: { content: 'Written on the tablet before I retired it.' } });
  const wrongKey = note(1, { at: 410_000, slot: '01kbx4z2x6c0v4b8n2m6k0j4h8', body: { content: 'Wrong key.' } });
  const cases = [
    { name: 'phone note: valid, but the key was later revoked as compromised, so clients warn', event: note(0, { at: 60_000, slot: '01kbx4m2qzc2v8d0h7w3n5r9tf', body: { content: 'Written before my phone was stolen.' } }) },
    { name: 'laptop note: valid', event: fromLaptop },
    { name: 'an edit of the laptop note (prev, same published, expires): valid', event: edit, wire_hex: hex(encodeEvent(edit)) },
    { name: 'tablet note: valid; the key was retired, so no warning', event: fromTablet },
    { name: 'deletion of the tablet note, from the laptop: valid', event: note(1, { at: 360_000, kind: 'deletion', slot: '01kbx4v0n4m8b2v6c0x4z8a2s6', body: { delete: [formatAddress(id, 'note', fromTablet.slot)] } }) },
    { name: 'profile, from the laptop: valid', event: note(1, { at: 400_000, kind: 'profile', slot: '', body: { name: 'Heidi', websites: ['https://heidi.example'], content: 'Testing Ankh.' } }) },
    { name: 'a follow: the slot is the identity followed, and the body is empty: valid', event: note(1, { at: 405_000, kind: 'follow', slot: ivy.identity, body: {} }) },
    { name: 'names the laptop key but is signed by the phone key: invalid', event: { ...wrongKey, sig: heidi.signing(0).sign(wrongKey.id, CONTEXT.event) } },
    { name: 'names a key the verifier has no key event for: unresolved', event: note(3, { at: 420_000, slot: '01kbx5a0b4c8d2e6f0g4h8j2k6', body: { content: 'From a key nobody has seen.' } }) },
    { name: 'a key event: valid, signed by the root', event: laptopRenewed },
    {
      name: 'another identity: valid',
      event: createEvent({ author: ivy.identity, signer: ivy.signing(0), updated: at(), kind: 'note', slot: '01kbx5b8c2d6e0f4g8h2j6k0m4', body: { content: 'Hi from Ivy.' } }),
    },
  ].map((c) => ({ ...c, expected: validateEvent(c.event, keyEvents) }));

  const states = [0, 1, 2].map((n) => {
    const state = resolveKey(id, heidi.signing(n).id, keyEvents)!;
    return state.until === undefined ? state : { ...state, until: timestamp(state.until) };
  });

  // Queries over the valid events above, as a store holds them (05 §2.2–2.3).
  const now = at(20_000_000_000);
  const store = new Store(() => now);
  for (const e of keyEvents) store.put(e);
  for (const c of cases) if (c.expected.valid) store.put(c.event);
  const follows = { $from: { kind: 'follow', author: id }, $select: 'slot' };
  const queries: { name: string; query: Query }[] = [
    { name: 'current notes, newest published first', query: { where: { kind: 'note' } } },
    { name: 'every version of the laptop note', query: { where: { kind: 'note', slot: fromLaptop.slot }, versions: 'all' } },
    { name: 'a body array field', query: { where: { 'body.topics': 'ankh' } } },
    { name: 'several authors and kinds', query: { where: { author: { $in: [id, ivy.identity] }, kind: { $in: ['note', 'profile'] } }, sort: { updated: 1 } } },
    { name: 'published in a window', query: { where: { kind: { $ne: 'key' }, published: { $gte: at(150_000), $lt: at(390_000) } } } },
    { name: 'autocomplete on a profile name', query: { where: { kind: 'profile', 'body.name': { $prefix: 'hei' } } } },
    { name: 'a home feed: notes by the identities Heidi follows', query: { where: { kind: 'note', author: { $in: follows } } } },
    { name: 'key events with a revocation', query: { where: { kind: 'key', 'body.revoked': { $exists: true } }, sort: { updated: 1 } } },
    { name: 'key events tied on kind, in raw id order', query: { where: { kind: 'key' }, sort: { kind: 1 } } },
  ];
  return {
    keysFile: {
      description: 'An slh128s identity with three falcon512 keys: one revoked as compromised, one with an until time that is renewed, one retired; and another identity with one key (02, 03).',
      identity: id,
      root_key: heidi.root.key,
      key_events: keyEvents.map(eventToJson),
      resolved: states,
    },
    eventsFile: {
      description: 'Events validated against the key events in keys.json (04).',
      cases: cases.map((c) => ({ ...c, event: eventToJson(c.event) })),
    },
    queriesFile: {
      description:
        'Queries (05 §2.2–2.3) over a store holding the key events in keys.json and the valid events in events.json, with the ids each returns, in order.',
      now: timestamp(now),
      queries: queries.map(({ name, query }) => ({
        name,
        query: queryToJson(query),
        expected: store.query(query).map((e) => e.id),
      })),
    },
  };
}

function sealVectors() {
  const phone = kem('vector/ivan-phone');
  const laptop = kem('vector/ivan-laptop');
  const random = { contentKey: seed('vector/content-key', 32), encaps: [seed('vector/encaps0', 32), seed('vector/encaps1', 32)] };
  const plaintext = 'Hello, Ivan.';
  const sealed = seal(utf8(plaintext), [phone.key, laptop.key], random);

  const judy = makeIdentity('vector/judy');
  const to = makeIdentity('vector/ivan').identity;
  const letter = createEvent({
    author: judy.identity,
    signer: judy.signing(0),
    updated: at(),
    kind: 'chat',
    slot: '01kbx3w8e2r6t0y4v8j2k6p0a4',
    body: { participants: [to], content: 'Lunch?' },
  });
  const envelope = createEnvelope(to, letter, [phone.key, laptop.key], at(-7_200_000), random);
  return {
    description: 'Sealing and envelopes with fixed randomness (06). ML-KEM randomness is the FIPS 203 encapsulation seed m.',
    recipients: [
      { label: 'vector/ivan-phone', key: phone.key, key_digest: phone.id },
      { label: 'vector/ivan-laptop', key: laptop.key, key_digest: laptop.id },
    ],
    content_key_hex: hex(random.contentKey),
    encaps_seeds_hex: random.encaps.map(hex),
    plaintext,
    sealed,
    envelope: envelopeToJson(envelope),
    envelope_hex: hex(encodeEnvelope(envelope)),
    letter: eventToJson(letter),
    letter_key_event: eventToJson(judy.issue(0)),
  };
}

export function buildVectors(): Record<string, unknown> {
  const { keysFile, eventsFile, queriesFile } = keyVectors();
  return {
    'encoding.json': encodingVectors(),
    'keys.json': keysFile,
    'events.json': eventsFile,
    'queries.json': queriesFile,
    'seal.json': sealVectors(),
  };
}
