// Builds the test vectors in ref/vectors deterministically. See ref/vectors/README.md.

import { CONTEXT, type SigAlg } from '../src/algs.ts';
import { canonical, digestOf, encodeIdentity, H, hex, utf8 } from '../src/codec.ts';
import { checkpointBlob, createEvent, createRotation, type Event } from '../src/event.ts';
import { identityOf, resolveRotations, type Rotations } from '../src/identity.ts';
import { createEnvelope, seal } from '../src/seal.ts';
import { validateEvent } from '../src/validate.ts';
import { kem, key, makeIdentity, seed, T0 } from '../test/helpers.ts';

function rotationsSummary(r: Rotations) {
  return {
    generations: r.generations.map((g) => ({ key: g.key ?? null, key_digest: g.keyDigest, next: g.next, rotation: g.rotation ?? null, compromised: g.compromised })),
    checkpoints: r.checkpoints,
    disputed_at: r.disputedAt ?? null,
    closed: r.closed,
  };
}

function encodingVectors() {
  const canonicalCases = [
    { b: 2, a: 1 },
    { tags: [['p', 'x']], content: 'é 🦀 "quoted" \\  ', n: 9007199254740991 },
    { nested: { z: [], y: {}, x: null, w: true } },
  ].map((input) => ({ input, canonical: canonical(input), digest: digestOf(input) }));

  const algs: SigAlg[] = ['slh128s', 'slh128f', 'slh256s'];
  const message = hex(H(utf8('ankh test message')));
  const signatures = algs.map((alg) => {
    const label = `vector/${alg}`;
    const s = key(alg, label);
    const context = alg === 'slh256s' ? CONTEXT.rotation : CONTEXT.event;
    return { alg, label, key: s.key, key_digest: s.id, digest: message, context, deterministic_sig: s.sign(message, context) };
  });
  const k = kem('vector');
  const s0 = key('slh128s', 'vector/identity/signing/0');
  const r1 = key('slh256s', 'vector/identity/rotation/1');
  const identity = identityOf(s0.id, r1.id);
  return {
    description: 'Canonical form, key digests, deterministic signatures, the identity hash (01, 02).',
    seed_derivation: 'seed(label, n) = first n bytes of SHA-256("<label>:0") || SHA-256("<label>:1") ...; keys use label "<alg>/<label>"',
    canonical: canonicalCases,
    signatures,
    kem: { label: 'vector', key: k.key, key_digest: k.id },
    identity: {
      signing_key: s0.key,
      signing_key_digest: s0.id,
      rotation_key: r1.key,
      commitment: r1.id,
      identity,
      bech32m: encodeIdentity(identity),
    },
  };
}

function identityVectors() {
  const heidi = makeIdentity('vector/heidi', 'slh128s');
  const id = heidi.identity;
  const note = (o: { generation: number; rotation?: string; at: number; slot: string; content: string; prev?: string; kind?: string; tags?: string[][] }): Event =>
    createEvent({
      author: id,
      signer: heidi.signing(o.generation),
      ...(o.generation === 0 ? { next: heidi.next } : { rotation: o.rotation }),
      createdAt: T0 + o.at,
      kind: o.kind ?? 'note',
      slot: o.slot,
      prev: o.prev,
      tags: o.tags,
      content: o.content,
    });

  // Generation 0: a note Heidi checkpoints, and one a thief signs after her key leaks.
  const kept = note({ generation: 0, at: 60_000, slot: '01kbx4m2qzc2v8d0h7w3n5r9tf', content: 'Written before my phone was stolen.' });
  const forged = note({ generation: 0, at: 90_000, slot: '01kbx4j6h0g4f8d2s6a0q4w8e2', content: 'A thief backdated this.' });
  const cp = checkpointBlob([kept.id]);

  // Rotation 1 marks signing key 0 compromised; rotation 2 retires signing key 1.
  const r1 = createRotation({
    author: id, rotationKey: heidi.rotationKey(1), signing: heidi.signing(1).key, next: heidi.rotationKey(2).id,
    createdAt: T0 + 120_000, from: heidi.signing(0).id, compromised: true, checkpoints: [{ hash: cp.hash, count: cp.count }],
    content: 'Lost my phone.',
  });
  const r2 = createRotation({
    author: id, rotationKey: heidi.rotationKey(2), signing: heidi.signing(2).key, next: heidi.rotationKey(3).id,
    createdAt: T0 + 300_000, prev: r1.id,
  });
  const rotations = resolveRotations(id, [r1, r2]);
  const blobs = (h: string) => (h === cp.hash ? cp.blob : undefined);

  const gen1 = note({ generation: 1, rotation: r1.id, at: 180_000, slot: '01kbx4q8w2e6r0t4y8v2j6k0p4', content: 'Helo from my new phone.' });
  const fast = makeIdentity('vector/ivy', 'slh128f');
  const cases = [
    { name: 'generation 0 note, checkpointed: valid after the compromise', event: kept },
    { name: 'generation 0 note, not checkpointed: refused after the compromise', event: forged },
    { name: 'generation 1 note: valid', event: gen1 },
    {
      name: 'an edit of the generation 1 note (prev): valid',
      event: note({ generation: 1, rotation: r1.id, at: 200_000, slot: gen1.slot, prev: gen1.id, content: 'Hello from my new phone.' }),
    },
    {
      name: 'generation 1 note after its key was retired: still valid',
      event: note({ generation: 1, rotation: r1.id, at: 240_000, slot: '01kbx4r4t8y2v6j0k4p8a2s6d0', content: 'Signed before rotating again.' }),
    },
    {
      name: 'deletion of the generation 1 note, by generation 2: valid',
      event: note({ generation: 2, rotation: r2.id, at: 360_000, kind: 'deletion', slot: '01kbx4v0n4m8b2v6c0x4z8a2s6', content: '', tags: [['a', id, 'note', gen1.slot]] }),
    },
    {
      name: 'profile, generation 2: valid',
      event: note({ generation: 2, rotation: r2.id, at: 400_000, kind: 'profile', slot: '', tags: [['name', 'Heidi']], content: 'Testing Ankh.' }),
    },
    {
      name: 'generation 2 key used with the generation 1 rotation: invalid',
      event: createEvent({ author: id, signer: heidi.signing(2), rotation: r1.id, createdAt: T0 + 410_000, kind: 'note', slot: '01kbx4z2x6c0v4b8n2m6k0j4h8', content: 'Wrong rotation.' }),
    },
    {
      name: 'names a rotation the verifier lacks: unresolved',
      event: createEvent({ author: id, signer: heidi.signing(2), rotation: 'ab'.repeat(32), createdAt: T0 + 420_000, kind: 'note', slot: '01kbx5a0b4c8d2e6f0g4h8j2k6', content: 'From the future.' }),
    },
    {
      name: 'another identity, slh128f, generation 0: valid on its own',
      event: createEvent({ author: fast.identity, signer: fast.signing(0), next: fast.next, createdAt: T0, kind: 'note', slot: '01kbx5b8c2d6e0f4g8h2j6k0m4', content: 'Fast signing.' }),
    },
  ].map((c) => ({ ...c, expected: validateEvent(c.event, c.event.author === id ? rotations : undefined, blobs) }));

  return {
    identityFile: {
      description: 'An slh128s identity that rotates twice: rotation 1 marks key 0 compromised with a checkpoint, rotation 2 retires key 1 (02, 03).',
      identity: id,
      identity_bech32m: encodeIdentity(id),
      first_signing_key: heidi.signing(0).key,
      commitment: heidi.next,
      rotations: [r1, r2],
      resolved: rotationsSummary(rotations),
    },
    eventsFile: {
      description: 'Events validated against identity.json, with the checkpoint blob (04).',
      identity: id,
      checkpoint_blob_hex: hex(cp.blob),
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

  const judy = makeIdentity('vector/judy', 'slh128f');
  const to = digestOf({ example: 'ivan' });
  const letter = createEvent({
    author: judy.identity,
    signer: judy.signing(0),
    next: judy.next,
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
  };
}

export function buildVectors(): Record<string, unknown> {
  const { identityFile, eventsFile } = identityVectors();
  return {
    'encoding.json': encodingVectors(),
    'identity.json': identityFile,
    'events.json': eventsFile,
    'seal.json': sealVectors(),
  };
}
