# Emoji pack

[Custom emoji](media.md#custom-emoji) to pick from, made or collected by someone. A pack
is one record, so a picker has all of it at once.

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<emoji-pack>",
  "slot": "blobcats",
  "published": "2026-12-05T09:00:00.000Z",
  "updated": "2026-12-19T09:00:00.000Z",
  "body": {
    "name": "Blobcats",
    "summary": "Cats, but rounder.",
    "emojis": [
      { "name": "blobcat", "url": "https://emoji.example/blobcat.webp", "type": "image/webp", "cid": "bafkreiddd4…k2", "size": 8412, "width": 128, "height": 128 },
      { "name": "blobcat-nap", "url": "https://emoji.example/blobcat-nap.webp", "type": "image/webp", "cid": "bafkreieee5…m7", "size": 7930, "width": 128, "height": 128 }
    ],
    "license": "Apache-2.0",
    "topics": ["cats"]
  },
  …
}
```

The slot is a name its author chooses, 1 to 128 letters, digits, `-`, `.`, `_` and `~`.
It stays when `name` changes.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | yes | What the pack is called |
| `emojis` | `array` of `emoji` | yes | 1 to 200 custom emoji, in the order to show them. Each is an entry as a post has it |
| `summary` | `string` | no | A sentence or two about it |
| `image` | `image` | no | The one picture that stands for it. Without it, clients show its first emoji |
| `links` | `array` of `{url, title}` | no | Web pages, the main one first: whoever drew them, if someone else did |
| `license` | `string` | no | How they may be used, as an [SPDX](https://spdx.org/licenses/) expression: `CC-BY-4.0` |
| `topics` | `array` of `string` | no | What they're of: lowercase, no `#` |
| `labels` | `array` of `string` | no | What to hide them for, or mark them as ([Labels](fields.md#labels)) |

200 fit in the 65,536 bytes that relays often take
([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)). Those of a larger set go in
several packs.

## Using one

- **A client copies the entry whole** into the `emojis` of what its user writes, and names it
  there by its `cid`. So a post needs no pack to be shown, and stays as it was when the
  pack changes or is deleted.
- **Two emoji with one `name`** are told apart by the packs they're from, which a picker
  shows.
- To keep the files, clients MAY upload them to their user's homes, and use that `url`
  in the copy. The `cid` stays the same ([14 §3](../spec/14-files.md#3-uploading)).

## The packs someone uses

They are a [List](list.md) of type `emoji-packs`, at the slot `emoji-packs`, which all their
apps share. One query gets every pack on it, which is all that a picker needs:

```json query
{ "where": {
    "kind": "<emoji-pack>",
    "meta.uri": { "$in": {
      "$from": { "kind": "<list-item>", "author": "<me>", "body.list": "ankh:did:key:uoCQVf6g…tppw/<list>/emoji-packs" },
      "$select": "body.subject" } } } }
```

- An emoji that someone wants by itself goes in a pack of their own, on the same list.
- The list is public, as all lists are, and so shows which packs are liked.

## Writing

An edit is a new version of the whole pack, so say which it replaces
([07 §2.1](../spec/07-relays.md#21-replacing-a-version)). Otherwise two devices that each
add an emoji keep only one of them.

## Queries

| Finds | Query |
| --- | --- |
| **Packs with an emoji** seen in a post | `{"kind": <emoji-pack>, "body.emojis.cid": <cid>}` |
| Packs by a word in their name, or an emoji's | `{"kind": <emoji-pack>, "$text": "blobcat"}` |
| How many use one | `{"kind": <list-item>, "body.subject": <uri>}`, counted |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "emoji-pack",
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
  "types": {
    "image": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 524288 },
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
            "width": { "type": "integer", "min": 1 },
            "height": { "type": "integer", "min": 1 }
          },
          "required": ["url", "type", "cid", "size", "width", "height"]
        }
      },
      "required": ["url", "type", "cid", "size", "width", "height", "thumbhash"]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "name": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
      "emojis": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid", "index": ["exact"] },
            "size": { "type": "integer", "min": 1, "max": 131072 },
            "width": { "type": "integer", "min": 1 },
            "height": { "type": "integer", "min": 1 },
            "name": { "type": "string", "min": 1, "max": 64, "pattern": "[\\p{L}\\p{M}\\p{N}_\\-]+", "index": ["text"] }
          },
          "required": ["url", "type", "cid", "size", "width", "height", "name"]
        },
        "min": 1,
        "max": 200
      },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "image": { "type": "ref", "to": "image" },
      "links": {
        "type": "array",
        "of": { "type": "object", "fields": { "url": { "type": "url", "max": 2048 }, "title": { "type": "string", "min": 1, "max": 128 } }, "required": ["url"] },
        "max": 16
      },
      "license": { "type": "string", "min": 1, "max": 256, "index": ["exact"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" }, "max": 32, "unique": true, "index": ["exact"] },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] }
    },
    "required": ["name", "emojis"]
  }
}
```
