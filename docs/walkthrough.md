# A post, end to end

Heidi says something, a relay takes it, and Ivy reads and answers
it. That passes through most of the protocol once. Each step says where its
rules are.

```diagram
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

The root signs only the identity's other keys. A **key record** issues one that
signs everything else, such as this one for her phone:

```json record
{
  "id": "bafkreif2w…",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreia0r…",
  "kind": "<key>",
  "slot": "bafkreig3y…3ekm",
  "published": "2026-12-01T09:00:00.000Z",
  "updated": "2026-12-01T09:00:00.000Z",
  "body": { "publicKey": "usCQ…", "name": "Phone" },
  "sig": "…"
}
```

`slot` is the new key's name, and `key` the root's. If the phone is stolen, the
root revokes its key, and she is still the same identity.

*Rules: [03 §1](../spec/03-keys.md#1-the-identity),
[03 §4](../spec/03-keys.md#4-key-records).*

## 2. A definition says what a post is

This is some of it. The [whole one](../kinds/post.md#definition) has more
fields:

```json definition
{
  "name": "post",
  "storage": "addressable",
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

`addressable` means she can edit a post. `index` means relays can find posts by
topic, and by the words in them. The definition's hash is the **kind**:

```notation
<post> = bafkreid722xttif4wbmwtltb3gzghvqoztq7cxay4z26no7fbsegixeisu
```

Nobody registers it, and nobody can change what it means.

*Rules: [02 §1](../spec/02-definitions.md#1-from-definition-to-query),
[02 §2](../spec/02-definitions.md#2-kind-ids). All the kinds there are:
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
  "nonce": 48213,
  "body": {
    "content": "Falcon signatures are 666 bytes. Worth it.",
    "topics": ["quantum"]
  }
}
```

- `slot` tells this post from her others. The app made it at random.
- `nonce` was tried until the id had 16 bits of work, which the relay asks.

Her **signer** gets that, with the kind's definition, so it can check the post,
and say what it is if it has to ask her. It adds `id`, the hash of all that, and
`sig`, her phone key's signature of the id. The app never sees the key.

*Rules: [01 §2](../spec/01-records.md#2-the-envelope),
[01 §7](../spec/01-records.md#7-proof-of-work),
[12 §2.3](../spec/12-signers.md#23-definitions),
[12 §3.3](../spec/12-signers.md#33-sign).*

## 4. The app publishes it

To each of her **homes**, the relays that hold everything she publishes
([09 §1](../spec/09-homes.md#1-the-homes-record)):

```http publish
POST /records HTTP/1.1
Host: relay.example.com
Content-Type: application/json

{ "record": { "id": "bafkreiaaab7…q4", "author": "did:key:uoCQVf6g…tppw", … },
  "definitions": [{ "name": "post", "storage": "addressable", … }] }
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
HTTP/1.1 201 Created

{ "id": "bafkreiaaab7…q4" }
```

*Rules: [05 §2](../spec/05-relays.md#2-publishing-records),
[01 §8](../spec/01-records.md#8-validation),
[08 §1.1](../spec/08-policy.md#11-which-records-it-takes).*

## 5. The relay knows more than the record says

It indexes what the definition marks, and notes when the record came, and where
that puts it among all it has stored. Nobody signed any of this, so it's kept
apart, in **`meta`**:

```json result
"meta": {
  "seq": 1797271800000000,
  "received": "2026-12-14T18:10:00.000Z",
  "bytes": 1342,
  "work": 16,
  …
}
```

*Rules: [01 §4](../spec/01-records.md#4-meta),
[02 §7](../spec/02-definitions.md#7-indexes).*

## 6. Ivy finds it

Her app asks a relay for posts by those she follows, with their profiles:

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "did:key:uoCQ1CJy…dKsw" }, "$select": "slot" } } },
  "limit": 20,
  "include": [
    { "where": { "kind": "<profile>", "slot": "", "author": { "$in": { "$select": "author" } } } } ] }
```

in the URL of one `GET`, so that anyone's cache can answer it again:

```http
GET /query?q=%7B%22include%22%3A… HTTP/1.1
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

*Rules: [06 §1](../spec/06-queries.md#1-a-query),
[06 §8](../spec/06-queries.md#8-joins),
[06 §9](../spec/06-queries.md#9-includes),
[06 §10](../spec/06-queries.md#10-subscriptions). More such queries:
[Feeds and notifications](../kinds/feeds.md).*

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

*Rules: [01 §5](../spec/01-records.md#5-uris-and-references),
[09 §3](../spec/09-homes.md#3-publishing),
[Mentions](../kinds/fields.md#mentions).*

## 8. Heidi changes it, or takes it back

**To edit it**, she publishes another version at the same address: the same
`author`, `kind` and `slot`, the same `published`, and a later `updated`. Every
relay, whatever order they arrive in, agrees that it's the current one. Ivy's
comment still points at it. The app tells each relay which version hers
replaces, so an edit from her other phone isn't lost
([05 §2.1](../spec/05-relays.md#21-replacing-a-version)).

**To delete it**, she publishes a record that names it:

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<deletion>",
  "body": { "addresses": ["ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x"] },
  …
}
```

Relays remove it, and refuse it if someone publishes it again.

*Rules: [04 §1](../spec/04-versions.md#1-addresses-and-versions),
[04 §5](../spec/04-versions.md#5-deletion).*

## Where to go from here

| To | Read |
| --- | --- |
| Write a client | [01](../spec/01-records.md), [06](../spec/06-queries.md), then [All kinds](../kinds/README.md) |
| Write a relay | [05](../spec/05-relays.md), and [05 §5](../spec/05-relays.md#5-what-every-relay-supports) for all it must do |
| Make a new kind | [02](../spec/02-definitions.md), then [Designing a kind](../kinds/design.md) |
| Keep something from others | [10](../spec/10-spaces.md) for groups, [11](../spec/11-encryption.md) for what relays shouldn't read |
| Sign people in to a website | [07](../spec/07-authentication.md) |
| Look up a field, operator or error | [Index](index.md) |
