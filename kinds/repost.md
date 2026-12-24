# Repost

Passes something on to its author's followers: a record of any kind, or
anything else with a URI. Each author reposts a thing once.

| Kind | `repost` |
| --- | --- |
| Id | `bafkreicvhr7h7ugwfjxc647sr3pevmiij2e6gmdbb7255muumjium3wpym` |
| Storage | addressable |
| Slot | made from `subject` |
| In a space | may be |
| Read by | anyone |
| Deleted by | its author |

```json
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<repost>",
  "slot": "bafkreic7t…9wqa",
  "published": "2026-12-14T18:25:00.000Z",
  "updated": "2026-12-14T18:25:00.000Z",
  "body": {
    "subject": "ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4",
    "mentions": ["did:key:uoCQ1CJy…dKsw"],
    "refs": [{ "uri": "ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4", "relays": ["https://relay.example.com"] }]
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | What it passes on |
| `mentions` | `array` of URI | no | SHOULD have the subject's author, so they are told ([Mentions](fields.md#mentions)) |
| `refs` | `array` of refs | no | Where to find the subject, or a web page's preview ([References](fields.md#references)) |

It holds nothing of the subject: a reader fetches that, by the relays in
`refs` if need be, or shows a web page by its preview there
([Previews](fields.md#previews)).

- To take it back, delete it. To repost it again, as new, delete it and
  publish another: feeds go by `published`, which edits keep
  ([04 §3](../spec/04-versions.md#3-order)).
- A repost with something to say is a [Post](post.md) with a `quote`.

## Definition

The exact definition, whose hash is the kind's id
([02 §2](../spec/02-definitions.md#2-kind-ids)):

<details>
<summary>Show it</summary>

```json
{
  "name": "repost",
  "storage": "addressable",
  "slot": { "type": "cid", "from": ["body.subject"] },
  "types": {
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
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 256, "unique": true, "index": ["exact"] },
      "refs": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "uri": { "type": "url", "max": 2048 },
            "id": { "type": "id" },
            "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true },
            "protocol": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
            "title": { "type": "string", "min": 1, "max": 256 },
            "summary": { "type": "string", "max": 1000 },
            "image": { "type": "ref", "to": "image" }
          },
          "required": ["uri"]
        },
        "max": 64
      }
    },
    "required": ["subject"]
  }
}
```

</details>
