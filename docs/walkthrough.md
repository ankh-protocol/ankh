# A post, end to end

Heidi says something, a relay takes it, and Ivy reads and answers
it. That passes through most of the protocol once. Each step says where its
rules are.

```diagram walkthrough
definition ──hash──▶ kind ─┐
                           ├─make──▶ record ──POST──▶ relay ──GET──▶ reader
identity ──issues──▶ key ──┘
```

Long values are shortened with `…`, and `<post>` stands for the id of the kind
`post`.

## 1. Heidi has an identity

It's a [DID](https://www.w3.org/TR/did-core/) with a root key in it, which
never changes:

```identity
did:key:uoCQVf6g…tppw
```

The root signs the identity's other keys, and hardly anything else. A **key record** issues one that
signs everything else, such as this one for her phone:

```json record
{
  "id": "bafkreif2w…",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreia5r…",
  "kind": "<signing-key>",
  "slot": "bafkreig3y…3ekm",
  "published": "2026-12-01T09:00:00.000Z",
  "updated": "2026-12-01T09:00:00.000Z",
  "body": { "publicKey": "usCQ…" },
  "sig": "…"
}
```

`slot` is the new key's name, and `key` the root's. If the phone is stolen, the
root revokes its key, and she is still the same identity.

*Rules: [01 §1](../spec/01-keys.md#1-the-identity),
[01 §4](../spec/01-keys.md#4-key-records).*

## 2. A definition says what a post is

This is some of it. The [whole one](../kinds/post.md#definition) has more
fields:

```json definition
{
  "name": "post",
  "slot": { "type": "string" },
  "body": {
    "type": "object",
    "fields": {
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64 }, "max": 32, "unique": true, "index": ["exact"] }
    },
    "required": ["content"]
  }
}
```

Having a `slot` means she can edit a post. `index` means relays can find posts by
topic, and by the words in them. The definition's hash is the **kind**:

```notation
<post> = bafkreih6b7uqxia4fio66euivxan4mstxqs43sakb5yz7ji4hvfqwx5h5q
```

Nobody registers it, and nobody can change what it means.

*Rules: [03 §1](../spec/03-definitions.md#1-from-definition-to-query),
[03 §2](../spec/03-definitions.md#2-kind-ids). All the kinds there are:
[All kinds](../kinds/README.md).*

## 3. She writes a record

Her app fills in the body, which the kind defines, and the envelope, which is
the same for every kind:

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<post>",
  "slot": "p6yqcueapkm3x",
  "published": "2026-12-14T18:09:58.412Z",
  "updated": "2026-12-14T18:09:58.412Z",
  "body": {
    "content": "Falcon signatures are 666 bytes. Worth it.",
    "topics": ["quantum"]
  }
}
```

- `slot` tells this post from her others. The app made it at random.

Her **signer** gets that, with the kind's definition, so it can check the post,
and say what it is if it has to ask her. It adds `id`, the hash of all that, and
`sig`, her phone key's signature of the id. The app never sees the key.

Her relay asks for 16 bits of work. So the app tries one number after another until
the post has that, and adds it, under the name of the way that it did the work, HashWX. The id and the signature stay as they are:

```json record
"work": { "hashwx": 48213 }
```

*Rules: [02 §2](../spec/02-records.md#2-the-envelope),
[02 §7](../spec/02-records.md#7-proof-of-work),
[14 §2.3](../spec/14-signers.md#23-definitions),
[14 §3.3](../spec/14-signers.md#33-sign).*

## 4. The app publishes it

To each of her **homes**, the relays that hold every record she publishes
([13 §1](../spec/13-homes.md#1-the-homes-record)):

```http publish
POST /records HTTP/2
Host: relay.example.com
Content-Type: application/json

{ "record": { "id": "bafkreiaaab7…q4", "author": "did:key:uoCQVf6g…tppw", … },
  "definitions": [{ "name": "post", … }] }
```

The definition goes with it, so a relay that never saw a post before can take
this one. The relay then checks, in short:

1. The definition hashes to the record's `kind`, and the body follows it.
2. `id` is the record's hash.
3. `sig` was made by the key that `key` names, and a key record of hers issued
   that key. If the relay lacks the key record, it answers `key-missing`, and
   the app publishes that first.
4. The relay's own rules take it: who may write, how large, how much work.

```http published
HTTP/2 201

{ "id": "bafkreiaaab7…q4" }
```

*Rules: [07 §2](../spec/07-relays.md#2-publishing-records),
[02 §8](../spec/02-records.md#8-validation),
[10 §1.1](../spec/10-policy.md#11-which-records-it-takes).*

## 5. The relay knows more than the record says

It indexes what the definition marks, and notes when the record came, and where
that puts it among all it has stored. Nobody signed any of this, so it's kept
apart, in **`meta`**:

```json result
"meta": {
  "seq": 1797271800000000,
  "received": "2026-12-14T18:10:00.000Z",
  "bytes": 1353,
  "work": { "hashwx": 17 },
  …
}
```

*Rules: [02 §4](../spec/02-records.md#4-meta),
[03 §7](../spec/03-definitions.md#7-indexes).*

## 6. Ivy finds it

Her app asks one of her homes for posts by those she follows, with their profiles. Heidi
published to homes of her own, and Ivy's got the post from one of those
([13 §4.1](../spec/13-homes.md#41-what-a-home-gets-for-its-users)):

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "did:key:uoCQ1CJy…dKsw", "body.subject": { "$gte": "did:key:", "$lt": "did:key;" } }, "$select": "body.subject" } } },
  "limit": 20,
  "include": [
    { "where": { "kind": "<profile>", "slot": "", "author": { "$in": { "$select": "author" } } } } ] }
```

The range on `body.subject` is of all that begins with `did:key:`, so of people on Ankh, as
she may follow blogs and accounts elsewhere too. The query goes in the URL of one `GET`, so
that anyone's cache can answer it again:

```http
GET /query?q=%7B%22include%22%3A… HTTP/2
```

```json page
{ "records": [{ "id": "bafkreiaaab7…q4", "author": "did:key:uoCQVf6g…tppw", … }, …],
  "included": [{ "kind": "<profile>", "body": { "name": "Heidi", … }, … }, …],
  "next": "c2FtcGxl" }
```

With `Accept: text/event-stream`, the same query stays open, and new posts
arrive as they're published.

She needn't trust the relay for what a post says: her app checks its id and
signature, with Heidi's key record, which it gets once and keeps. The relay
could only leave something out, which is why there are other relays.

*Rules: [08 §1](../spec/08-queries.md#1-a-query),
[08 §8](../spec/08-queries.md#8-joins),
[08 §9](../spec/08-queries.md#9-includes),
[08 §10](../spec/08-queries.md#10-subscriptions). More such queries:
[Feeds and notifications](feeds.md).*

## 7. She answers

With a [comment](../kinds/comment.md), which names the post by its URI, and
Heidi in `mentions`:

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<comment>",
  "slot": "yhyykxfpcx3d7",
  "body": {
    "content": "And they verify in microseconds.",
    "parent": "ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x",
    "ancestors": ["ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x"],
    "depth": 1,
    "mentions": ["did:key:uoCQVf6g…tppw"]
  },
  …
}
```

Her app publishes it to her own homes, and to Heidi's, where Heidi's app has
this open:

```json query
{ "where": { "body.mentions": "did:key:uoCQVf6g…tppw" } }
```

That finds anything that mentions her, of any kind, those made next year
included.

*Rules: [02 §5](../spec/02-records.md#5-uris-and-references),
[13 §3](../spec/13-homes.md#3-publishing),
[Mentions](../kinds/fields.md#mentions).*

## 8. Heidi changes it, or takes it back

**To edit it**, she publishes another version at the same address: the same
`author`, `kind` and `slot`, the same `published`, and a later `updated`. Every
relay, whatever order they arrive in, agrees that it's the current one. Ivy's
comment still points at it. The app tells each relay which version hers
replaces, so an edit from her other phone isn't lost
([07 §2.1](../spec/07-relays.md#21-replacing-a-version)).

**To delete it**, she publishes a record that names it:

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<deletion>",
  "body": { "addresses": ["ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x"] },
  …
}
```

Relays remove it, and refuse it if someone publishes it again. If a thief had done that
with her phone's key, her root could undo it for 30 days
([01 §8.1](../spec/01-keys.md#81-undoing-what-a-stolen-key-did)).

*Rules: [04 §1](../spec/04-versions.md#1-addresses-and-versions),
[04 §5](../spec/04-versions.md#5-deletion).*

## Where to go from here

| To | Read |
| --- | --- |
| Write a client | [02](../spec/02-records.md), [08](../spec/08-queries.md), then [All kinds](../kinds/README.md) |
| Write a relay | [07](../spec/07-relays.md), and [07 §5](../spec/07-relays.md#5-what-every-relay-supports) for all it must do |
| Make a new kind | [03](../spec/03-definitions.md), then [Designing a kind](design.md) |
| Keep something from others | [08 §12](../spec/08-queries.md#12-readers) for who may read, [06](../spec/06-encryption.md) for what relays shouldn't |
| Show a feed | [Feeds and notifications](feeds.md) |
| Sign people in to a website | [Sign in with Ankh](sign-in.md) |
| Look up a field, operator or error | [Index](index.md) |
