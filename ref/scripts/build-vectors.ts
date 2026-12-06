// Builds the test vectors in ref/vectors deterministically. See ref/vectors/README.md.

import { CONTEXT, signer, type SigAlg } from '../src/algs.ts';
import { canonical, digestOf, encodeIdentity, H, hex, utf8 } from '../src/codec.ts';
import { checkpointBlob, createEvent, validateEvent } from '../src/event.ts';
import {
  applyKeyEvent,
  deviceChange,
  inception,
  interaction,
  rotation,
  signKeyEvent,
  type KeyEvent,
  type State,
} from '../src/kel.ts';
import { createEnvelope, seal } from '../src/seal.ts';
import { makeReceipt, resolveKel, type KelEntry } from '../src/witness.ts';
import { device, kem, key, seed, T0, witnessObj } from '../test/helpers.ts';

function stateSummary(s: State) {
  return {
    seq: s.seq,
    digest: s.digest,
    keys: s.keys,
    threshold: s.threshold,
    next: s.next,
    next_threshold: s.nextThreshold,
    witnesses: s.witnesses.map((w) => w.key),
    witness_threshold: s.witnessThreshold,
    devices: [...s.devices.keys()].sort(),
    removed: Object.fromEntries([...s.removed].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, r]) => [id, r])),
    checkpoints: s.checkpoints.map((c) => c.blob),
  };
}

function encodingVectors() {
  const canonicalCases = [
    { b: 2, a: 1 },
    { tags: [['p', 'x']], content: 'é 🦀 "quoted" \\  ', n: 9007199254740991 },
    { nested: { z: [], y: {}, x: null, w: true } },
  ].map((input) => ({ input, canonical: canonical(input), digest: digestOf(input) }));

  const algs: SigAlg[] = ['slh128s', 'mldsa44', 'mldsa65'];
  const message = hex(H(utf8('ankh test message')));
  const signatures = algs.map((alg) => {
    const label = `vector/${alg}`;
    const s = key(alg, label);
    return {
      alg,
      label,
      key: s.key,
      key_digest: s.id,
      digest: message,
      context: CONTEXT.event,
      deterministic_sig: s.sign(message, CONTEXT.event),
    };
  });
  const k = kem('vector');
  const identity = digestOf({ example: 'identity' });
  return {
    description: 'Canonical form, key digests, deterministic signatures (01).',
    seed_derivation: 'seed(label, n) = first n bytes of SHA-256("<label>:0") || SHA-256("<label>:1") ...; keys use label "<alg>/<label>"',
    canonical: canonicalCases,
    signatures,
    kem: { label: 'vector', key: k.key, key_digest: k.id },
    identity_display: { hex: identity, bech32m: encodeIdentity(identity) },
  };
}

function kelVectors() {
  const cur = [0, 1, 2].map((i) => key('slh128s', `vector/heidi/c${i}`));
  const nxt = [0, 1, 2].map((i) => key('slh128s', `vector/heidi/n${i}`));
  const nxt2 = [0, 1].map((i) => key('slh128s', `vector/heidi/m${i}`));
  const wit = [0, 1, 2].map((i) => key('mldsa44', `vector/witness${i}`));
  const witnesses = wit.map((w, i) => witnessObj(w, i));

  const events: KeyEvent[] = [];
  const states: State[] = [];
  const push = (ev: KeyEvent) => {
    states.push(applyKeyEvent(states.at(-1) ?? null, ev));
    events.push(ev);
  };

  push(
    signKeyEvent(
      inception({
        keys: cur.map((k) => k.key),
        threshold: 2,
        next: nxt.map((k) => k.id),
        nextThreshold: 2,
        witnesses,
        witnessThreshold: 2,
        devices: [device('vector/heidi-phone')],
        createdAt: T0,
      }),
      [[0, cur[0]!], [1, cur[1]!]],
    ),
  );
  push(
    signKeyEvent(deviceChange(states[0]!, { add: [device('vector/heidi-laptop')], createdAt: T0 + 60_000 }), [
      [0, cur[0]!],
      [2, cur[2]!],
    ]),
  );

  const phone = key('mldsa44', 'vector/heidi-phone');
  const laptop = key('mldsa44', 'vector/heidi-laptop');
  const kept = createEvent({
    author: states[0]!.identity,
    device: phone,
    kel: [1, states[1]!.digest],
    createdAt: T0 + 120_000,
    kind: 1,
    content: 'Written on my phone, and checkpointed.',
  });
  const cp = checkpointBlob([kept.id]);
  push(
    signKeyEvent(interaction(states[1]!, { anchors: [{ type: 'checkpoint', blob: cp.hash, count: cp.count }], createdAt: T0 + 180_000 }), [
      [1, cur[1]!],
      [2, cur[2]!],
    ]),
  );
  push(
    signKeyEvent(
      rotation(states[2]!, {
        keys: [nxt[0]!.key, nxt[1]!.key],
        threshold: 2,
        next: [nxt[2]!.id, ...nxt2.map((k) => k.id)],
        nextThreshold: 2,
        witnesses,
        witnessThreshold: 2,
        createdAt: T0 + 240_000,
      }),
      [[0, nxt[0]!], [1, nxt[1]!]],
    ),
  );
  push(
    signKeyEvent(
      deviceChange(states[3]!, { remove: [{ device: phone.id, reason: 'compromised' }], createdAt: T0 + 300_000 }),
      [[0, nxt[0]!], [1, nxt[1]!]],
    ),
  );

  const entries: KelEntry[] = events.map((ev, i) => ({
    event: ev,
    receipts: [wit[0]!, wit[1]!].map((w) => makeReceipt(w, ev, T0 + i * 60_000 + 5_000)),
  }));
  const identity = states[0]!.identity;
  const resolved = resolveKel(identity, entries);

  const at = (seq: number): [number, string] => [seq, states[seq]!.digest];
  const blobs = (h: string) => (h === cp.hash ? cp.blob : undefined);
  const eventCases = [
    { name: 'laptop note, valid', event: createEvent({ author: identity, device: laptop, kel: at(4), createdAt: T0 + 400_000, kind: 1, content: 'Hello from the laptop.' }) },
    { name: 'checkpointed phone note, valid after compromise', event: kept },
    { name: 'phone note missing from the checkpoint, invalid', event: createEvent({ author: identity, device: phone, kel: at(1), createdAt: T0 + 100_000, kind: 1, content: 'A thief backdated this.' }) },
    { name: 'phone note after removal, invalid', event: createEvent({ author: identity, device: phone, kel: at(4), createdAt: T0 + 400_000, kind: 1, content: 'Too late.' }) },
    { name: 'refers to a seq the KEL does not have, unresolved', event: createEvent({ author: identity, device: laptop, kel: [9, 'ab'.repeat(32)], createdAt: T0 + 400_000, kind: 1, content: 'From the future.' }) },
  ].map((c) => ({ ...c, expected: validateEvent(c.event, resolved, blobs) }));

  const kelFile = {
    description: 'A KEL with 2-of-3 controllers and witnesses: icp, dev, ixn (checkpoint), rot, dev (compromised) (02, 03).',
    identity,
    identity_bech32m: encodeIdentity(identity),
    entries,
    states: states.map(stateSummary),
  };
  const eventsFile = {
    description: 'Events validated against kel.json, with the checkpoint blob (04).',
    identity,
    checkpoint_blob_hex: hex(cp.blob),
    cases: eventCases,
  };
  return { kelFile, eventsFile };
}

function sealVectors() {
  const phone = kem('vector/ivan-phone');
  const laptop = kem('vector/ivan-laptop');
  const random = { contentKey: seed('vector/content-key', 32), encaps: [seed('vector/encaps0', 32), seed('vector/encaps1', 32)] };
  const plaintext = 'Hello, Ivan.';
  const sealed = seal(utf8(plaintext), [phone.key, laptop.key], random);

  const author = digestOf({ example: 'judy' });
  const to = digestOf({ example: 'ivan' });
  const letter = createEvent({
    author,
    device: signer('mldsa44', seed('mldsa44/vector/judy-phone', 32), { deterministic: true }),
    kel: [0, digestOf({ example: 'judy icp' })],
    createdAt: T0,
    kind: 14,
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
  const { kelFile, eventsFile } = kelVectors();
  return {
    'encoding.json': encodingVectors(),
    'kel.json': kelFile,
    'events.json': eventsFile,
    'seal.json': sealVectors(),
  };
}
