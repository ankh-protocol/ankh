# Profile

Who an identity is: a name, pictures and a bio, in their own words.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<profile>",
  "slot": "",
  "published": "2026-12-01T09:00:00.000Z",
  "updated": "2026-12-14T18:02:11.000Z",
  "body": {
    "name": "Heidi",
    "avatar": {
      "url": "https://files.example.com/files/bafkrei….webp", "type": "image/webp", "cid": "bafkrei…", "size": 21408, "width": 256, "height": 256,
      "thumbhash": "1QcSHQRnh493V4dIh4eXh1h4kJUI", "alt": "Heidi in front of a mountain"
    },
    "banner": {
      "url": "https://files.example.com/files/bafkrei….webp", "type": "image/webp", "cid": "bafkrei…", "size": 164220, "width": 1500, "height": 500,
      "thumbhash": "3OcRJYB4d3h_iIeHeEh3eIhw-j3A", "alt": "Mountains at sunset"
    },
    "content": "Mountains, mostly. Works on #ankh.",
    "topics": ["ankh"],
    "facets": [{ "start": 28, "end": 33, "feature": { "variant": "topic", "topic": "ankh" } }],
    "links": [{ "url": "https://heidi.example" }],
    "account": "acct:heidi@heidi.example",
    "location": "Chur"
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | no | What to call them |
| `avatar` | `avatar` | no | Their picture, always shown small ([Media and emoji](media.md)) |
| `banner` | `image` | no | A wide picture for the top of their page |
| `content` | `string` | no | Their bio |
| `facets`, `mentions`, `topics`, `emojis` | as in [Shared fields](fields.md) | no | For the bio, as a post has. At most 8 mentions, and 8 custom emoji |
| `links` | `array` of `{url, title}` | no | Their web pages, the main one first. That they're theirs is only what they say |
| `account` | URI | no | The account elsewhere to show beside their name, such as a name on a domain: whichever they choose ([Account](account.md)). Shown only once checked ([below](#the-account-shown)) |
| `location` | `string` | no | Where they are, in their own words |
| `labels` | `array` of `string` | no | What the account is, such as `bot` ([Labels](fields.md#labels)) |

Feeds load a profile for every author, so it stays small. How to pay someone is
in their [Payment methods](payment-methods.md).

Apps may add fields of their own ([An app's own fields](fields.md#an-apps-own-fields)).

## The account shown

`account` is one of the author's accounts, by its URI
([Which accounts](account.md#which-accounts)), so people can tell them from
others with the same `name`.

- It's a claim, as `name` is. Clients MUST NOT show it unless it's linked
  ([Checking](account.md#checking)), by their own check or that of a verifier
  the reader chose ([Account check](account-check.md)). Otherwise they show the
  profile as if it had none.
- Clients MUST show where the account is, not only what it's called there:
  `heidi on GitHub`, as `heidi` elsewhere may be someone else. For a name,
  `heidi@heidi.example` says it.
- An account that needs a signature is also in an [Account](account.md) record,
  which has it. The others SHOULD be too, to be found.
- To unlink one, delete that record and take it out of here.

## In a space

A member MAY have another profile in a space, at an address of its own
([12 §2](../spec/12-spaces.md#2-records-in-a-space)).

- In the space, clients SHOULD show it in place of the public one. For someone
  without one there, such as a `reader`, who can't publish it, they show the
  public one.
- It replaces the public one whole. Clients MUST NOT fill in what it lacks from
  the public one: it may have been left out on purpose.
- Clients MUST NOT show it outside the space.
- Its pictures are encrypted as any file in a space is
  ([06 §3](../spec/06-encryption.md#3-encrypted-files)).

Payment methods ([Payment methods](payment-methods.md)) in a space work the same way.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "profile",
  "slot": { "type": "string", "max": 0 },
  "types": {
    "avatar": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 131072 },
        "secret": { "type": "key", "role": ["file"] },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "thumbhash": { "type": "base64url", "min": 23, "max": 48 },
        "alt": { "type": "string", "max": 4000 }
      },
      "required": ["url", "type", "cid", "size", "width", "height", "thumbhash"]
    },
    "image": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 524288 },
        "secret": { "type": "key", "role": ["file"] },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "thumbhash": { "type": "base64url", "min": 23, "max": 48 },
        "alt": { "type": "string", "max": 4000 },
        "full": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "secret": { "type": "key", "role": ["file"] },
            "width": { "type": "integer", "min": 1 },
            "height": { "type": "integer", "min": 1 }
          },
          "required": ["url", "type", "cid", "size", "width", "height"]
        }
      },
      "required": ["url", "type", "cid", "size", "width", "height", "thumbhash"]
    },
    "emoji": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 131072 },
        "secret": { "type": "key", "role": ["file"] },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "name": { "type": "string", "min": 1, "max": 64, "pattern": "[\\p{L}\\p{M}\\p{N}_\\-]+" }
      },
      "required": ["url", "type", "cid", "size", "width", "height", "name"]
    },
    "facet": {
      "type": "object",
      "fields": {
        "start": { "type": "integer", "max": 100000 },
        "end": { "type": "integer", "min": 1, "max": 100000 },
        "styles": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "min": 1, "max": 8, "unique": true },
        "feature": {
          "type": "union",
          "variants": {
            "mention": { "type": "object", "fields": { "uri": { "type": "url", "max": 2048 } }, "required": ["uri"] },
            "link": { "type": "object", "fields": { "uri": { "type": "url", "max": 2048 } }, "required": ["uri"] },
            "topic": { "type": "object", "fields": { "topic": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" } }, "required": ["topic"] },
            "emoji": { "type": "object", "fields": { "cid": { "type": "cid" } }, "required": ["cid"] }
          },
          "open": true
        }
      },
      "required": ["start", "end"],
      "requiredAny": [["styles", "feature"]]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "name": { "type": "string", "max": 256, "index": ["prefix", "text"] },
      "avatar": { "type": "ref", "to": "avatar" },
      "banner": { "type": "ref", "to": "image" },
      "content": { "type": "string", "max": 10000, "index": ["text"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 8, "unique": true, "index": ["exact"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" }, "max": 32, "unique": true, "index": ["exact"] },
      "emojis": { "type": "array", "of": { "type": "ref", "to": "emoji" }, "max": 8 },
      "facets": { "type": "array", "of": { "type": "ref", "to": "facet" }, "max": 256 },
      "links": { "type": "array", "of": { "type": "object", "fields": { "url": { "type": "url", "max": 2048 }, "title": { "type": "string", "min": 1, "max": 128 } }, "required": ["url"] }, "max": 16 },
      "account": { "type": "url", "max": 2048 },
      "location": { "type": "string", "max": 128 },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] }
    },
    "open": true
  }
}
```
