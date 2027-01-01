# Build with TypeScript

How to make an app with `@ankh-protocol/ankh`, the reference implementation of Ankh: read posts
and check them, have the user's signer sign one, publish it, and show what's new as it comes.

It runs in browsers, in workers and on Node 24. The code here is one program, in order.

## 1. Install it

```sh
npm install --save-exact @ankh-protocol/ankh
```

**Ankh is a draft, and so is this**, so depend on an exact version. Until 1.0, a new minor version
can change anything, kinds too. Apps with other definitions of a kind don't see each other's
records of it.

## 2. Read posts

Reading takes no account. Ask a relay for the newest posts, and with them the key records of
whoever wrote them ([08 §9](../spec/08-queries.md#9-includes)):

```ts
import {
  POST_KIND, RelayClient, SIGNING_KEY_KIND, validateRecord,
} from '@ankh-protocol/ankh'

const relay = new RelayClient('https://relay.ditto.pub/')

const { records, included } = await relay.page({
  where: { kind: POST_KIND },
  limit: 20,
  include: [
    {
      where: { kind: SIGNING_KEY_KIND, slot: { $in: { $select: 'key' } } },
    },
  ],
})

// A relay can send anything, so check every record before it's used.
const posts = records.filter((post) => validateRecord(post, included).valid)
for (const post of posts) console.log(post.author, post.body.content)
```

- **`where` is a filter** ([08 §2](../spec/08-queries.md#2-filters)). This finds posts on a topic:
  `{ kind: POST_KIND, 'body.topics': 'cats' }`.
- **`validateRecord` checks all that [02 §8](../spec/02-records.md#8-validation) says**: the
  record's form, its id, its signature, and that its author issued the key. It takes the key
  records you have, and finds the right one.
- **Never show a record that isn't valid.** If it's `unresolved`, something is missing, such as the
  key record: get that, and check again.
- Each [kind](../kinds/README.md) has a constant, such as `PROFILE_KIND`, and a definition, such as
  `PROFILE_DEFINITION`. Its page says what its fields are.

## 3. Connect to the user's signer

An app needs no keys, and never asks for a secret code. The user has a signer, mostly a browser
extension, which a page finds at `window.ankh` ([14](../spec/14-signers.md)):

```ts
import {
  POST_DEFINITION, type AnkhRecord, type CallSigner,
} from '@ankh-protocol/ankh'

declare global {
  interface Window {
    ankh?: { signer: CallSigner }
  }
}

if (!window.ankh) throw new Error('This browser has no signer for Ankh')
const { signer } = window.ankh

// The user picks an identity, and may let the app sign without asking.
const { identity, keyRecord } = (await signer({
  method: 'connect',
  params: {
    permissions: [{ method: 'sign', kind: POST_KIND }],
    definitions: [POST_DEFINITION],
  },
})) as { identity: string; keyRecord: AnkhRecord }
```

Keep both. `identity` is who the user is, and `keyRecord` lets others check what they sign.

## 4. Write a post

The app writes the record, the signer signs it, and the app publishes it:

```ts
import {
  b32, RelayError, standardKinds, timestamp, withWork, workFor,
} from '@ankh-protocol/ankh'

const randomSlot = () =>
  b32.encode(crypto.getRandomValues(new Uint8Array(10))).slice(0, 13)

/** Publishes a record, with as much proof of work as the relay asks for. */
async function publish(record: AnkhRecord) {
  const work = await workFor(record, [relay], standardKinds)
  await relay.publish(withWork(record, work), standardKinds)
}

async function post(content: string): Promise<AnkhRecord> {
  const now = timestamp(Date.now())
  const signed = (await signer({
    method: 'sign',
    params: {
      identity,
      record: {
        kind: POST_KIND,
        // Random, and the same in every later version of this post.
        slot: randomSlot(),
        published: now,
        updated: now,
        body: { content },
      },
      definition: POST_DEFINITION,
    },
  })) as AnkhRecord

  try {
    await publish(signed)
  } catch (e) {
    if (!(e instanceof RelayError) || e.code !== 'key-missing') throw e
    // The relay hasn't seen this key before.
    await publish(keyRecord)
    await publish(signed)
  }
  return signed
}

await post('Hello from TypeScript')
```

- **Publish to each of the user's homes**, and not to one relay as here. They're in a record of
  their own ([13 §3](../spec/13-homes.md#3-publishing)).
- **To edit a post**, sign another with the same `slot` and `published`, and a later `updated`
  ([04 §1](../spec/04-versions.md#1-addresses-and-versions)).
- **A `RelayError` has the relay's `code`**, such as `rate-limited`, and `retryAfter` in seconds if
  it said when to try again ([07 §1.6](../spec/07-relays.md#16-errors)).

## 5. Show what's new

`follow` gives each record that matches, those there are and then new ones, until it's stopped:

```ts
const keys = new Map<string, AnkhRecord>()

/** Is a record valid? If its key is new, this gets the key record. */
async function isValid(record: AnkhRecord): Promise<boolean> {
  if (record.key && !keys.has(record.key)) {
    const where = { kind: SIGNING_KEY_KIND, slot: record.key }
    const [found] = await relay.query({ where, limit: 1 })
    if (found) keys.set(record.key, found)
  }
  return validateRecord(record, [...keys.values()]).valid
}

async function watch(
  show: (post: AnkhRecord) => void,
  signal: AbortSignal,
) {
  while (!signal.aborted) {
    await relay.follow(
      { where: { kind: POST_KIND }, limit: 20 },
      async (post) => {
        if (await isValid(post)) show(post)
      },
      { signal },
    )
    // The connection broke. Wait a little, and open it again.
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
}
```

After a break, some posts come again. They have the same `id`, so show each once. A feed of whom
the user follows, from several relays, is in [Feeds and notifications](feeds.md).

## 6. Make a kind

A definition says what a record holds, and what it can be found by
([03](../spec/03-definitions.md)). Its hash is the kind, so there's nobody to ask:

```ts
import { kindOf, kinds, type Definition } from '@ankh-protocol/ankh'

const RECIPE_DEFINITION: Definition = {
  name: 'recipe',
  slot: { type: 'string', max: 64 },
  body: {
    type: 'object',
    fields: {
      title: { type: 'string', max: 200, index: ['text'] },
      steps: { type: 'array', of: { type: 'string', max: 2000 }, max: 50 },
    },
    required: ['title'],
  },
}
const RECIPE_KIND = kindOf(RECIPE_DEFINITION)

// The kinds the library has, and this one.
const myKinds = kinds(RECIPE_DEFINITION)
```

Sign recipes as posts are signed, with this kind and definition. Then give `myKinds` wherever the
code above has `standardKinds`, and to `validateRecord` after the key records. A relay needs no
change to store them.

**Any change to a definition makes another kind**, so read
[Designing a kind](design.md) before you publish records of it.

## 7. Keep the page quick

All of it is plain functions, which block whatever thread they run on. In a browser, have these in
a [worker](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API):

- **Proof of work**, `withWork`. It can take a minute, if a relay asks for much.
- **Checking many records** at once.
- **Anything with a root key.** To make one, or sign with it, takes seconds. Only signers do that.

Keep the key records and profiles you have, and don't ask for them again: most of what a relay sends
is proof, not text.

## What else there is

| To | Use | See |
| --- | --- | --- |
| Sign people in to a website | `checkToken`, `ServiceKeys` | [Sign in with Ankh](sign-in.md#with-typescript) |
| Show a feed from several relays | `RelayClient`, `currentOf` | [Feeds and notifications](feeds.md#with-typescript) |
| Send private messages | `createRoomRecord`, `openRoomRecord`, `createWrap` | [Direct messages](messages.md#with-typescript) |
| Keep a copy in step | `findMissing`, `fingerprint` | [Syncing](syncing.md#with-typescript) |
| Show bold text, links and mentions | `facetsOf` | [Facets](../kinds/fields.md#facets) |
| Read or make links to people and records | `parseLink`, `formatLink` | [02 §5.3](../spec/02-records.md#53-links) |

The source is [on GitHub](https://github.com/ankh-protocol/ankh/tree/main/ref), and its comments say
which section of the specification each part is from.

**For another language**, the [specification](../spec/README.md) is all you need, and the
[test vectors](../ref/vectors/README.md) show whether your code agrees with it.
