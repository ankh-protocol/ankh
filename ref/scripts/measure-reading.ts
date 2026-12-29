// Measures what a page of a feed costs a client, by how much of it it asks for,
// and what asking a second relay for ids alone does (docs/several-relays.md).
//
//   node scripts/measure-reading.ts

import { bytes, keys, page, posts, profiles, store } from './feed.ts';

const kb = (answer: object) => ({ KB: Number((bytes(answer) / 1000).toFixed(1)) });

const { records } = page();
console.log(`A page of ${records.length} posts by ${new Set(records.map((r) => r.author)).size} people. No headers.`);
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
