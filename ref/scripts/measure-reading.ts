// Measures what a page of a feed costs a client, by how much of it it asks for,
// and what asking a second relay for ids alone does (docs/several-relays.md).
//
//   node scripts/measure-reading.ts

import { zstdCompressSync } from 'node:zlib';
import type { Signer } from '../src/algs.ts';
import { b64u, utf8 } from '../src/codec.ts';
import { KEY_KIND } from '../src/kinds.ts';
import type { Query } from '../src/query.ts';
import type { AnkhRecord } from '../src/record.ts';
import { K, makeIdentity, record, seed, storeWith, T0, text, type TestIdentity } from '../test/helpers.ts';

const POSTS = 200;
const PAGE = 20;
const MINUTE = 60_000;

/** A deterministic generator, so every run measures the same records. */
let state = 7;
const random = () => (state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
const pick = <T>(of: ArrayLike<T>) => of[Math.floor(random() * of.length)]!;

const WORDS = (
  'the of and to in is you that it he was for on are as with his they at be this have from or one had by word but not what all were we when your can said there use ' +
  'an each which she do how their if will up other about out many then them these so some her would make like him into time has look two more write go see number no ' +
  'way could people my than first water been call who oil its now find long down day did get come made may part'
).split(' ');
const words = (count: number) => Array.from({ length: count }, () => pick(WORDS)).join(' ');
const slot = () => Array.from({ length: 13 }, () => pick('234567abcdefghijklmnopqrstuvwxyz')).join('');

// Nothing here checks signatures, so they are as many random bytes, which
// compress no better than real ones.
let signed = 0;
const blank = (who: TestIdentity): Signer => ({ ...who.signing(0), sign: () => b64u.encode(seed(`reading/${signed++}`, 666)) });

const people = Array.from({ length: 12 }, (_, i) => makeIdentity(`reading/${i}`));
const store = storeWith(T0 + 1_000 * MINUTE, people);
const put = (r: AnkhRecord) => {
  const stored = store.put(r);
  if (!stored.ok) throw new Error(stored.message);
};
for (const who of people) put(record(who, { signer: blank(who), kind: K.profile, slot: '', at: 0, body: { name: words(2), about: words(20) } }));
for (let i = 0; i < POSTS; i++) {
  const who = pick(people);
  put(record(who, { signer: blank(who), kind: K.post, slot: slot(), at: Math.floor((i + random()) * MINUTE), body: text(words(10 + Math.floor(random() * 40))) }));
}

/** An answer as relays compress it, if it's over 1 KB (07 §1.3). */
const kb = (answer: object) => {
  const json = utf8(JSON.stringify(answer));
  return { KB: Number(((json.length > 1024 ? zstdCompressSync(json).length : json.length) / 1000).toFixed(1)) };
};
const posts = { where: { kind: K.post } };
const page = (more: Partial<Query> = {}) => store.page({ ...posts, limit: PAGE, ...more });
const profiles = { where: { kind: K.profile, slot: '', author: { $in: { $select: 'author' } } } };
const keys = { where: { kind: KEY_KIND, slot: { $in: { $select: 'key' } } } };

const authors = new Set(page().records.map((r) => r.author)).size;
console.log(`A page of ${PAGE} posts by ${authors} people. No headers.`);
console.table({
  'posts, profiles and keys': kb(page({ include: [profiles, keys] })),
  'posts and profiles': kb(page({ include: [profiles] })),
  posts: kb(page()),
  'posts without sig': kb(page({ fields: { sig: 0 } })),
  'what is shown of posts': kb(page({ fields: { author: 1, published: 1, 'body.content': 1 } })),
  'ids and times': kb(page({ fields: { published: 1 } })),
  'ids and times of 100': kb(page({ fields: { published: 1 }, limit: 100 })),
  'fingerprints of 200': kb(store.split({ ...posts, split: 2 })),
});
