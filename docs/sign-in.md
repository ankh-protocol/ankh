# Sign in with Ankh

How a website lets people in with the identity they have already. There's no password, and
nothing of theirs for the site to keep secret. It needn't be a social app, or have a relay.

1. The page asks the user's signer who they are.
2. The signer signs a record that says "this is me, at this site, now".
3. The site checks it, and starts a session as it would after any other login.

The site here is `https://example.com/`. All the rules are in
[09](../spec/09-authentication.md).

## 1. In the page

A signer is a browser extension, mostly, and a page finds it at `window.ankh`
([14 §5.2](../spec/14-signers.md#52-browsers)). `AUTH` is the kind of [Auth](../kinds/auth.md), and
the two definitions are on the pages of Auth and [Signing key](../kinds/signing-key.md):

```ts
const url = 'https://example.com/'
const { signer } = window.ankh

// The user picks an identity.
const { identity, keyRecord } = await signer({
  method: 'connect',
  params: {
    permissions: [{ method: 'sign', kind: AUTH, body: { url } }],
    definitions: [authDefinition],
  },
})

// Good for this site alone, for ten minutes.
const now = Date.now()
const record = await signer({
  method: 'sign',
  params: {
    identity,
    record: {
      kind: AUTH,
      published: new Date(now).toISOString(),
      expires: new Date(now + 600_000).toISOString(),
      body: { url },
    },
    definition: authDefinition,
  },
})

// The record, in base64url.
const token = btoa(JSON.stringify(record))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const signIn = () =>
  fetch(url + 'session', { method: 'POST', headers: { Authorization: `Ankh ${token}` } })

let answer = await signIn()
if (answer.headers.get('WWW-Authenticate')?.includes('error="key-missing"')) {
  // The first time, the site lacks the key that signed it.
  await fetch(url + 'ankh/records', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ record: keyRecord, definition: signingKeyDefinition }),
  })
  answer = await signIn()
}
```

- **Ask for that permission alone.** With it, the signer can tell the user that all the site can
  do is sign them in there.
- **Without `window.ankh`**, show a QR code for a signer on their phone
  ([Remote signers](../kinds/connection-message.md#remote-signers)).

## 2. On the server

**Check the token**, by each step of [09 §3](../spec/09-authentication.md#3-what-a-service-checks).
What the page says of who the user is proves nothing without it. Mind these:

- `url` is the site's own, from its configuration, not from the request's `Host`. A token for
  another site is one that the other site got, and passed on.
- `expires` is still to come, and `published` is at most 10 minutes from now.
- The key record is signed by the identity's root, and the key isn't revoked.
- A token that begins a session is needed once, so refuse a record `id` that was used before.

The [test vectors](../ref/vectors/auth.json) have tokens to try it with.

**If the site lacks the key record**, it says where to send it
([09 §5](../spec/09-authentication.md#5-refusals)):

```http
HTTP/2 401
WWW-Authenticate: Ankh url="https://example.com/", keys="https://example.com/ankh", error="key-missing", key="bafkreig3y…3ekm"
```

Then it takes the record at `/ankh/records`, checks it, and keeps the current version of each
([09 §3.1](../spec/09-authentication.md#31-key-records)). That's the only thing of Ankh's that it
has to store.

### With TypeScript

[`@ankh-protocol/ankh`](typescript.md) does those checks. This answers the page's two requests, in a
server that has `Request` and `Response`, as most now do:

```ts
import {
  authenticateHeader, checkBoundBody, checkToken, ServiceKeys,
  type BoundRequest,
} from '@ankh-protocol/ankh'

const url = 'https://example.com/'
// Both in memory. A real site stores the key records, and the ids until
// they expire.
const keys = new ServiceKeys()
const used = new Set<string>()

export async function handle(request: Request): Promise<Response> {
  const { pathname, search } = new URL(request.url)
  const body = new Uint8Array(await request.arrayBuffer())

  if (request.method === 'POST' && pathname === '/ankh/records') {
    try {
      const sent: unknown = JSON.parse(new TextDecoder().decode(body))
      const { result } = keys.receive(sent)
      return new Response(null, { status: result.ok ? 201 : 400 })
    } catch {
      return new Response(null, { status: 400 })
    }
  }

  const header = request.headers.get('Authorization') ?? undefined
  const token = checkToken(header, {
    url,
    now: Date.now(),
    request: { method: request.method, target: pathname + search },
    keyRecords: keys.keyRecords,
  })
  // A token may be for one request alone, body and all.
  const isFor = (bound?: BoundRequest) => !bound || checkBoundBody(bound, body)
  if (token?.ok && isFor(token.request) && !used.has(token.record.id)) {
    used.add(token.record.id)
    // Start a session for `token.author` here.
    return new Response(token.author)
  }

  const lacksKey = token?.ok === false && token.code === 'key-missing'
  const ask = authenticateHeader({
    url,
    keys: url + 'ankh',
    ...(lacksKey ? { error: token.code, key: token.key } : {}),
  })
  return new Response(null, {
    status: 401,
    headers: { 'WWW-Authenticate': ask },
  })
}
```

## 3. The account

**An account is its identity**: the record's `author`, a string that never changes. Keep that, and
not the key, which does.

- **Then it's a session like any other**, with a cookie. An API for programs can do without: each
  request has a token, and one is good for many until it expires.
- **Keep which key began each session**, the record's `key`. When a version of its key record
  comes that revokes it, end those sessions.
- **There's nothing to reset.** If someone's key is stolen, they revoke it with their root, make
  another, and are still the same identity to the site.
- **For people who have an account already**, let them add their identity to it while they're
  signed in.

## 4. Their name

An identity is no name to show. Most people have a [Profile](../kinds/profile.md), on their homes.
Ask a relay you know for the [homes](../kinds/homes.md)
([13 §2](../spec/13-homes.md#2-finding-them)), then one of those for the profile:

```json query
{ "where": { "kind": "<profile>", "slot": "", "author": "did:key:uoCQVf6g…tppw" }, "limit": 1 }
```

Check it as any record ([02 §8](../spec/02-records.md#8-validation)), and let people choose another
name for the site.

**A name is only a claim.** Anyone can call themselves anything, and have as many identities as
they like. So let nobody do anything because of their name, and limit new accounts as you would
without Ankh.
