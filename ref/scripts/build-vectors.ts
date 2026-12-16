// Builds the test vectors in ref/vectors deterministically. See ref/vectors/README.md.

import { CONTEXT, MULTICODEC, parseKey, type Alg } from '../src/algs.ts';
import { canonical, digest, digestOf, encodeSlot, hex, isTimestamp, utf8, varint } from '../src/codec.ts';
import { createEvent, formatAddress, type Body, type Event, type Index } from '../src/event.ts';
import { hllAdd, hllEncode, hllEstimate, hllHash, hllNew } from '../src/hll.ts';
import { percentEncode, queryTarget } from '../src/http.ts';
import { resolveKey } from '../src/keys.ts';
import { Store } from '../src/store.ts';
import { validateEvent } from '../src/validate.ts';
import { at, kem, key, makeIdentity, root, seed, T0 } from '../test/helpers.ts';

function encodingVectors() {
  const canonicalCases = [
    { b: 2, a: 1 },
    { body: { topics: ['x'], content: 'é 🦀 "quoted" \\  ' }, n: 9007199254740991 },
    { nested: { z: [], y: {}, x: null, w: true } },
  ].map((input) => ({ input, canonical: canonical(input), digest: digestOf(input) }));

  const timestamps = [
    '2026-12-11T21:13:20.123Z',
    '2024-02-29T00:00:00.000Z',
    '2026-12-11T21:13:20Z',
    '2026-12-11T21:13:20.123+00:00',
    '2026-12-11t21:13:20.123z',
    '2025-02-29T00:00:00.000Z',
    '2026-12-31T23:59:60.000Z',
  ].map((input) => ({ input, valid: isTimestamp(input) }));

  const message = digest(utf8('ankh test message'));
  const r = root('vector/root');
  const f = key('vector/falcon512');
  const prefix = (alg: Alg) => hex(varint(MULTICODEC[alg]));
  const signatures = [
    {
      alg: 'slh128s',
      multicodec_varint_hex: prefix('slh128s'),
      label: 'vector/root',
      key: r.key,
      key_digest: r.id,
      digest: message,
      context: CONTEXT.event,
      deterministic_sig: r.sign(message, CONTEXT.event),
    },
    {
      alg: 'falcon512',
      multicodec_varint_hex: prefix('falcon512'),
      label: 'vector/falcon512',
      key: f.key,
      key_digest: f.id,
      digest: message,
      context: CONTEXT.event,
      deterministic_sig: f.sign(message, CONTEXT.event),
    },
  ];
  const k = kem('vector');

  const article = formatAddress(r.identity, 'article', 'why-ankh');
  const address = (name: string, kind: string, slot: string) => ({ name, valid: true, author: r.identity, kind, slot, uri: formatAddress(r.identity, kind, slot) });
  const invalid = (name: string, uri: string) => ({ name, valid: false, uri });
  const base = `ankh:${r.identity}`;
  const addresses = [
    address('a ULID slot', 'post', '01kbx4m2qzc2v8d0h7w3n5r9tf'),
    address('the empty slot', 'profile', ''),
    address('an identity in the slot: colons stay as they are', 'follow', r.identity),
    address('an address in the slot', 'reaction', article),
    address('an extension kind, and a slot with a space, a slash and non-ASCII', 'pub.ditto.zap-split', 'a b/é🦀'),
    invalid('no slot', `${base}/post`),
    invalid('lowercase hex in an escape', `${base}/post/a%2fb`),
    invalid('an unreserved character escaped', `${base}/post/%61`),
    invalid('a character that must be escaped, unescaped', `${base}/post/a b`),
    invalid('escapes that are not UTF-8', `${base}/post/%C3`),
    invalid('a signing key as the author', `ankh:${f.key}/post/x`),
    invalid('the old <author>:<kind>:<slot> form', `${r.identity}:post:x`),
    invalid('the old ankh:// form, with a //', `ankh://${r.identity}/post/x`),
  ];

  // The one URL of each query (05 §2.2), as the query string after `/query?`.
  const queryUrl = (name: string, query: unknown, after?: string) => ({ name, valid: true, query, ...(after ? { after } : {}), target: queryTarget('/query', query, after) });
  const badUrl = (name: string, search: string) => ({ name, valid: false, search });
  const topics = { where: { kind: 'post', 'body.topics': 'ankh' }, limit: 20 };
  const queryUrls = [
    queryUrl('members sorted, no whitespace, and only unreserved characters left as they are', topics),
    queryUrl('an event by id, any version', { where: { id: '1220ccc3' }, versions: 'all' }),
    queryUrl('an address: the slot is itself an address, so its colons and slashes are escaped', { where: { author: r.identity, kind: 'reaction', slot: article } }),
    queryUrl('non-ASCII text and a space', { where: { $text: 'café 🦀' } }),
    queryUrl('the next page', topics, 'c2FtcGxl'),
    badUrl('members out of order', `q=${percentEncode('{"where":{"kind":"post","body.topics":"ankh"},"limit":20}')}`),
    badUrl('whitespace outside strings', `q=${percentEncode('{"limit": 20,"where":{"body.topics":"ankh","kind":"post"}}')}`),
    badUrl('a colon left unescaped', `q=${percentEncode(canonical(topics)).replaceAll('%3A', ':')}`),
    badUrl('lowercase hex in an escape', `q=${percentEncode(canonical(topics)).replaceAll('%7B', '%7b')}`),
    badUrl('an unreserved character escaped', `q=${percentEncode(canonical(topics)).replace('limit', '%6Cimit')}`),
    badUrl('a space as +', `q=${percentEncode(canonical({ where: { $text: 'a b' } })).replace('%20', '+')}`),
    badUrl('after before q', `after=c2FtcGxl&q=${percentEncode(canonical(topics))}`),
    badUrl('another parameter', `q=${percentEncode(canonical(topics))}&limit=5`),
  ];
  return {
    description: 'Canonical form, timestamps, keys as did:key, key digests, signatures with fixed randomness, an identity, addresses (01, 02), and query URLs (05 §2.2).',
    seed_derivation: 'seed(label, n) = first n bytes of SHA-256("<label>:0") || SHA-256("<label>:1") ...; keys use label "<alg>/<label>"',
    canonical: canonicalCases,
    timestamps,
    signatures,
    kem: { label: 'vector', multicodec_varint_hex: prefix('mlkem768'), key: k.key, key_digest: k.id },
    identity: {
      identity: r.identity,
      public_key_hex: hex(parseKey(r.identity, 'root').publicKey),
    },
    addresses,
    query_urls: queryUrls,
    hll: hllVectors(article),
  };
}

/** HyperLogLog registers (05 §2.7): item hashes, registers and estimates for counts of made-up addresses. */
function hllVectors(target: string) {
  const query = { where: { kind: 'reaction', slot: target } };
  const address = (i: number) => `ankh:did:key:z${i}/reaction/${encodeSlot(target)}`;
  const items = [0, 1, 2].map((i) => ({ address: address(i), hash: hex(hllHash(query, address(i))) }));
  const sets = [0, 1, 100, 1_000, 10_000].map((n) => {
    const r = hllNew();
    for (let i = 0; i < n; i++) hllAdd(r, query, address(i));
    return { addresses: n, hll: hllEncode(r), estimate: hllEstimate(r) };
  });
  return {
    description:
      'Registers for counts under query. Set n holds n addresses: item i is "ankh:did:key:z" + i + "/reaction/" + the percent-encoded slot, for i from 0 to n - 1; items lists the first three with their hashes. The made-up identities are not valid did:key, which the registers don\'t need.',
    query,
    items,
    sets,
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
  const chess = heidi.issue(4, {
    name: 'Chess',
    scope: [{ kind: 'post', where: [{ path: 'topics', all: ['chess'], only: ['chess', 'go'] }] }],
  });
  const keyEvents = [phone, laptop, tablet, phoneLost, laptopRenewed, tabletRetired, ivyKey, chess];
  const chessPost = (topics: string[], slot?: string) =>
    createEvent({ author: id, signer: heidi.signing(4), updated: at(430_000), kind: 'post', slot, body: { topics } });

  const postIndex: Index = { content: 'text', topics: 'exact' };
  const post = (n: number, o: { at: number; slot: string; body: Body; prev?: Event | Event[]; kind?: string; index?: Index | null }): Event =>
    createEvent({
      author: id,
      signer: heidi.signing(n),
      published: o.prev === undefined ? undefined : (Array.isArray(o.prev) ? o.prev : [o.prev]).map((p) => p.published).sort()[0],
      updated: at(o.at),
      kind: o.kind ?? 'post',
      slot: o.slot,
      prev: o.prev === undefined ? undefined : (Array.isArray(o.prev) ? o.prev : [o.prev]).map((p) => p.id),
      body: o.body,
      index: o.index === null ? undefined : (o.index ?? ((o.kind ?? 'post') === 'post' ? postIndex : undefined)),
    });

  const fromLaptop = post(1, { at: 180_000, slot: '01kbx4q8w2e6r0t4y8v2j6k0p4', body: { content: 'Helo from my laptop.', topics: ['ankh'] } });
  const fromTablet = post(2, { at: 200_000, slot: '01kbx4p0c6v2b8n4m0k6j2h8g4', body: { content: 'Written on the tablet before I retired it.' } });
  const laptopEdit = post(1, { at: 200_000, slot: fromLaptop.slot, prev: fromLaptop, body: { content: 'Hello from my laptop.', topics: ['ankh'] } });
  const laptopFork = post(1, { at: 190_000, slot: fromLaptop.slot, prev: fromLaptop, body: { content: 'Helo from my laptop.', topics: ['ankh', 'pq'] } });
  const wrongKey = post(1, { at: 410_000, slot: '01kbx4z2x6c0v4b8n2m6k0j4h8', body: { content: 'Wrong key.' } });
  const cases = [
    {
      name: 'phone post, with topics but no index: valid, but the key was later revoked as compromised, so clients warn',
      event: post(0, { at: 60_000, slot: '01kbx4m2qzc2v8d0h7w3n5r9tf', index: null, body: { content: 'Written before my phone was stolen.', topics: ['ankh'] } }),
    },
    { name: 'laptop post: valid', event: fromLaptop },
    { name: 'an edit of the laptop post (prev, the same published): valid', event: laptopEdit },
    { name: 'another edit of the laptop post, made without seeing the first, so the address forks: valid', event: laptopFork },
    {
      name: 'a merge of the two edits (prev names both): valid',
      event: post(1, { at: 210_000, slot: fromLaptop.slot, prev: [laptopEdit, laptopFork], body: { content: 'Hello from my laptop.', topics: ['ankh', 'pq'] } }),
    },
    { name: 'tablet post: valid; the key was retired, so no warning', event: fromTablet },
    { name: 'deletion of the tablet post, from the laptop: valid', event: post(1, { at: 360_000, kind: 'deletion', slot: '01kbx4v0n4m8b2v6c0x4z8a2s6', body: { delete: [formatAddress(id, 'post', fromTablet.slot)] } }) },
    {
      name: 'profile, from the laptop, with a profile\'s index: valid',
      event: post(1, {
        at: 400_000,
        kind: 'profile',
        slot: '',
        body: { name: 'Heidi', websites: ['https://heidi.example'], content: 'Testing Ankh.' },
        index: { name: ['prefix', 'text'], name_address: 'prefix', content: 'text' },
      }),
    },
    {
      name: 'an index naming a path that holds an object: invalid',
      event: post(1, { at: 401_000, kind: 'article', slot: 'cover', body: { title: 'Cover', image: { url: 'https://heidi.example/c.jpg' } }, index: { image: 'exact' } }),
    },
    { name: 'a follow: the slot is the identity followed, and the body is empty: valid', event: post(1, { at: 405_000, kind: 'follow', slot: ivy.identity, body: {} }) },
    { name: 'names the laptop key but is signed by the phone key: invalid', event: { ...wrongKey, sig: heidi.signing(0).sign(wrongKey.id, CONTEXT.event) } },
    { name: 'names a key the verifier has no key event for: unresolved', event: post(3, { at: 420_000, slot: '01kbx5a0b4c8d2e6f0g4h8j2k6', body: { content: 'From a key nobody has seen.' } }) },
    { name: 'a key event: valid, signed by the root', event: laptopRenewed },
    {
      name: 'another identity: valid',
      event: createEvent({ author: ivy.identity, signer: ivy.signing(0), updated: at(), kind: 'post', slot: '01kbx5b8c2d6e0f4g8h2j6k0m4', body: { content: 'Hi from Ivy.' } }),
    },
    { name: 'scoped post with a digest slot and allowed topics: valid', event: chessPost(['go', 'chess']) },
    { name: 'scoped post without the required topic: invalid', event: chessPost(['go']) },
    { name: 'scoped post with an extra topic: invalid', event: chessPost(['chess', 'news']) },
    { name: 'scoped post at another post’s slot: invalid', event: chessPost(['chess'], fromLaptop.slot) },
  ].map((c) => ({ ...c, expected: validateEvent(c.event, keyEvents) }));

  const states = [0, 1, 2, 4].map((n) => resolveKey(id, heidi.signing(n).id, keyEvents)!);

  // Queries over the valid events above, as a store holds them (05 §2.2–2.3).
  const store = new Store(() => T0 + 20_000_000_000);
  const stored = [...keyEvents, ...cases.filter((c) => c.expected.valid).map((c) => c.event as Event)];
  for (const e of stored) store.put(e);
  const follows = { $from: { kind: 'follow', author: id }, $select: 'slot' };
  const queries = [
    { name: 'current posts, newest published first', query: { where: { kind: 'post' } } },
    { name: 'every version of the laptop post', query: { where: { kind: 'post', slot: fromLaptop.slot }, versions: 'all' } },
    { name: 'a body array field: only events that index it, so not the phone post', query: { where: { 'body.topics': 'ankh' } } },
    { name: 'a negation on a body path: still only events that index it', query: { where: { kind: 'post', 'body.topics': { $ne: 'nostr' } } } },
    { name: 'several authors and kinds', query: { where: { author: { $in: [id, ivy.identity] }, kind: { $in: ['post', 'profile'] } }, sort: { updated: 1 } } },
    { name: 'published in a window', query: { where: { kind: { $ne: 'key' }, published: { $gte: at(150_000), $lt: at(390_000) } } } },
    { name: 'autocomplete on a profile name', query: { where: { kind: 'profile', 'body.name': { $prefix: 'hei' } } } },
    { name: 'a home feed: posts by the identities Heidi follows', query: { where: { kind: 'post', author: { $in: follows } } } },
    { name: 'full text over every kind\'s text paths: words in a profile\'s bio', query: { where: { $text: 'testing ankh' } } },
    { name: 'full text: a quoted phrase, its words together and in order', query: { where: { $text: '"testing ankh"' } } },
    { name: 'full text: the same words in another order are not the phrase', query: { where: { $text: '"ankh testing"' } } },
    { name: 'full text: a word excluded with -, here the typo of an earlier version', query: { where: { $text: 'laptop -helo' } } },
    { name: 'full text: a phrase excluded', query: { where: { $text: 'laptop -"hello from"' } } },
    { name: 'full text, with an exact condition, best matches first', query: { where: { kind: 'post', 'body.topics': 'ankh', $text: 'laptop' }, sort: { score: -1 } } },
  ].map((q) => ({ ...q, expected: store.query(q.query).map((e) => e.id) }));
  // Counts over the same store (05 §2.6).
  const counts = [
    { name: 'current posts: one per address', query: { where: { kind: 'post' } } },
    { name: 'every version of the laptop post', query: { where: { kind: 'post', slot: fromLaptop.slot }, versions: 'all' } },
    { name: 'posts by the identities Heidi follows', query: { where: { kind: 'post', author: { $in: follows } } } },
  ].map((q) => {
    const expected = store.count(q.query);
    if (q.query.versions === 'all') return { ...q, expected };
    const hll = store.hll(q.query);
    return { ...q, expected, hll: hllEncode(hll), estimate: hllEstimate(hll) };
  });
  return {
    keysFile: {
      description: 'An slh128s identity with four falcon512 keys: one compromised, one renewed, one retired and one scoped to chess posts; and another identity with one key (02, 03).',
      identity: id,
      key_events: keyEvents,
      resolved: states,
    },
    eventsFile: {
      description: 'Events validated against the key events in keys.json (04).',
      cases,
    },
    queriesFile: {
      description:
        'Queries (05 §2.2–2.3) over a store holding the key events in keys.json and the valid events in events.json, with the ids each returns, in order, and counts (05 §2.6) over the same store.',
      now: at(20_000_000_000),
      queries,
      counts,
    },
  };
}

export function buildVectors(): Record<string, unknown> {
  const { keysFile, eventsFile, queriesFile } = keyVectors();
  return {
    'encoding.json': encodingVectors(),
    'keys.json': keysFile,
    'events.json': eventsFile,
    'queries.json': queriesFile,
  };
}
