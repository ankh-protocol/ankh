// Builds the test vectors in ref/vectors deterministically. See ref/vectors/README.md.

import { CONTEXT } from '../src/algs.ts';
import { canonical, digestOf, encodeIdentity, H, hex, utf8 } from '../src/codec.ts';
import { createEvent, type Event } from '../src/event.ts';
import { resolveKey } from '../src/keys.ts';
import { createEnvelope, seal } from '../src/seal.ts';
import { validateEvent } from '../src/validate.ts';
import { kem, key, makeIdentity, root, seed, T0 } from '../test/helpers.ts';

function encodingVectors() {
  const canonicalCases = [
    { b: 2, a: 1 },
    { tags: [['p', 'x']], content: 'é 🦀 "quoted" \\  ', n: 9007199254740991 },
    { nested: { z: [], y: {}, x: null, w: true } },
  ].map((input) => ({ input, canonical: canonical(input), digest: digestOf(input) }));

  const message = hex(H(utf8('ankh test message')));
  const r = root('vector/root');
  const f = key('vector/falcon512');
  const signatures = [
    { alg: 'slh128s', label: 'vector/root', key: r.key, key_digest: r.id, digest: message, context: CONTEXT.key, deterministic_sig: r.sign(message, CONTEXT.key) },
    { alg: 'falcon512', label: 'vector/falcon512', key: f.key, key_digest: f.id, digest: message, context: CONTEXT.event, deterministic_sig: f.sign(message, CONTEXT.event) },
  ];
  const k = kem('vector');
  return {
    description: 'Canonical form, key digests, signatures with fixed randomness, an identity (01, 02).',
    seed_derivation: 'seed(label, n) = first n bytes of SHA-256("<label>:0") || SHA-256("<label>:1") ...; keys use label "<alg>/<label>"',
    canonical: canonicalCases,
    signatures,
    kem: { label: 'vector', key: k.key, key_digest: k.id },
    identity: {
      root_key: r.key,
      identity: r.identity,
      bech32m: encodeIdentity(r.identity),
    },
  };
}

function keyVectors() {
  const heidi = makeIdentity('vector/heidi');
  const id = heidi.identity;

  // Key 0 (phone) is issued, then revoked as compromised. Key 1 (laptop) is issued
  // with an until time and renewed. Key 2 (tablet) is issued and retired.
  const phone = heidi.issue(0, { at: 0, name: 'Phone' });
  const laptop = heidi.issue(1, { at: 1_000, name: 'Laptop', until: T0 + 7_776_000_000 });
  const tablet = heidi.issue(2, { at: 2_000, name: 'Tablet' });
  const phoneLost = heidi.issue(0, { at: 120_000, prev: phone, name: 'Phone', revoked: 'compromised' });
  const laptopRenewed = heidi.issue(1, { at: 7_000_000_000, prev: laptop, name: 'Laptop', until: T0 + 14_776_000_000 });
  const tabletRetired = heidi.issue(2, { at: 300_000, prev: tablet, name: 'Tablet', revoked: 'retired' });
  const ivy = makeIdentity('vector/ivy');
  const ivyKey = ivy.issue(0, { name: 'Ivy\'s phone' });
  const keyEvents = [phone, laptop, tablet, phoneLost, laptopRenewed, tabletRetired, ivyKey];

  const note = (n: number, o: { at: number; slot: string; content: string; prev?: string; kind?: string; tags?: string[][] }): Event =>
    createEvent({
      author: id,
      signer: heidi.signing(n),
      createdAt: T0 + o.at,
      kind: o.kind ?? 'note',
      slot: o.slot,
      prev: o.prev,
      tags: o.tags,
      content: o.content,
    });

  const fromLaptop = note(1, { at: 180_000, slot: '01kbx4q8w2e6r0t4y8v2j6k0p4', content: 'Helo from my laptop.' });
  const fromTablet = note(2, { at: 200_000, slot: '01kbx4p0c6v2b8n4m0k6j2h8g4', content: 'Written on the tablet before I retired it.' });
  const wrongKey = note(1, { at: 410_000, slot: '01kbx4z2x6c0v4b8n2m6k0j4h8', content: 'Wrong key.' });
  const cases = [
    { name: 'phone note: valid, but the key was later revoked as compromised, so clients warn', event: note(0, { at: 60_000, slot: '01kbx4m2qzc2v8d0h7w3n5r9tf', content: 'Written before my phone was stolen.' }) },
    { name: 'laptop note: valid', event: fromLaptop },
    { name: 'an edit of the laptop note (prev): valid', event: note(1, { at: 200_000, slot: fromLaptop.slot, prev: fromLaptop.id, content: 'Hello from my laptop.' }) },
    { name: 'tablet note: valid; the key was retired, so no warning', event: fromTablet },
    { name: 'deletion of the tablet note, from the laptop: valid', event: note(1, { at: 360_000, kind: 'deletion', slot: '01kbx4v0n4m8b2v6c0x4z8a2s6', content: '', tags: [['a', id, 'note', fromTablet.slot]] }) },
    { name: 'profile, from the laptop: valid', event: note(1, { at: 400_000, kind: 'profile', slot: '', tags: [['name', 'Heidi']], content: 'Testing Ankh.' }) },
    { name: 'names the laptop key but is signed by the phone key: invalid', event: { ...wrongKey, sig: heidi.signing(0).sign(wrongKey.id, CONTEXT.event) } },
    { name: 'names a key the verifier has no key event for: unresolved', event: note(3, { at: 420_000, slot: '01kbx5a0b4c8d2e6f0g4h8j2k6', content: 'From a key nobody has seen.' }) },
    { name: 'a key event: valid, signed by the root', event: laptopRenewed },
    {
      name: 'another identity: valid',
      event: createEvent({ author: ivy.identity, signer: ivy.signing(0), createdAt: T0, kind: 'note', slot: '01kbx5b8c2d6e0f4g8h2j6k0m4', content: 'Hi from Ivy.' }),
    },
  ].map((c) => ({ ...c, expected: validateEvent(c.event, keyEvents) }));

  const states = [heidi.signing(0), heidi.signing(1), heidi.signing(2)].map((k) => resolveKey(id, k.id, keyEvents)!);
  return {
    keysFile: {
      description: 'An slh128s identity with three falcon512 keys: one revoked as compromised, one with an until time that is renewed, one retired; and another identity with one key (02, 03).',
      identity: id,
      identity_bech32m: encodeIdentity(id),
      root_key: heidi.root.key,
      key_events: keyEvents,
      resolved: states,
    },
    eventsFile: {
      description: 'Events validated against the key events in keys.json (04).',
      cases,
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
  const to = digestOf({ example: 'ivan' });
  const letter = createEvent({
    author: judy.identity,
    signer: judy.signing(0),
    createdAt: T0,
    kind: 'chat',
    slot: '01kbx3w8e2r6t0y4v8j2k6p0a4',
    tags: [['p', to]],
    content: 'Lunch?',
  });
  const envelope = createEnvelope(to, letter, [phone.key, laptop.key], T0 - 7_200_000, random);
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
    envelope,
    letter,
    letter_key_event: judy.issue(0),
  };
}

export function buildVectors(): Record<string, unknown> {
  const { keysFile, eventsFile } = keyVectors();
  return {
    'encoding.json': encodingVectors(),
    'keys.json': keysFile,
    'events.json': eventsFile,
    'seal.json': sealVectors(),
  };
}
