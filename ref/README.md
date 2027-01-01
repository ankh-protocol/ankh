# Ankh in TypeScript

The reference implementation of [Ankh](https://ankh.social), a post-quantum social
protocol: identities and their keys, records, kinds, queries, signers, and a client of
relays. It runs in browsers, in workers and on Node 24.

> **Ankh is a draft**, and so is this. Until 1.0, a new minor version can change anything:
> functions, wire formats, and kinds, which are hashes of their definitions. Apps with
> other definitions of a kind don't see each other's records of it, so depend on an exact
> version.

```sh
npm install --save-exact @ankh-protocol/ankh
```

## A post

```ts
import { b32, createKeyRecord, createRecord, POST_KIND, RelayClient, signer, standardKinds, timestamp, validateRecord } from '@ankh-protocol/ankh';
import { keySeeds } from '@ankh-protocol/ankh/derive';
import { formatSecret, newSeed } from '@ankh-protocol/ankh/seed';

// An identity is a root key, made from a seed. The user keeps it, as their secret code.
const seed = newSeed();
const secretCode = formatSecret(seed);
const root = signer('slh128s', keySeeds.root(seed));

const now = timestamp(Date.now());

// The root issues a key that signs everything else. In a browser this takes some
// seconds, so do it in a worker.
const key = signer('falcon512');
const keyRecord = createKeyRecord({ root, key: key.key, updated: now });

// A post's slot is random, and keeps its address the same when it's edited.
const post = createRecord({
  author: root.identity,
  signer: key,
  kind: POST_KIND,
  slot: b32.encode(crypto.getRandomValues(new Uint8Array(10))).slice(0, 13),
  published: now,
  updated: now,
  body: { content: 'Hello, world' },
});

// Check every record that comes from elsewhere.
const { valid } = validateRecord(post, [keyRecord]);

// Publishing takes the key's record first. A relay may ask for proof of work: see `workFor`.
async function publish(url: string) {
  const relay = new RelayClient(url);
  await relay.publish(keyRecord, standardKinds);
  await relay.publish(post, standardKinds);
  return relay.query({ where: { kind: POST_KIND, author: root.identity } });
}
```

Everything can be imported from `@ankh-protocol/ankh`, or from the module it's in, such as
`@ankh-protocol/ankh/record`. The [specification](https://ankh.social/spec/) says what it
all means, and comments name its sections: `02 §8` is section 8 of chapter 02.

## License

Public domain, under the Unlicense.
