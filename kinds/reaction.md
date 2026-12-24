# Reaction

All of an author's reactions to one thing: a record of any kind, an identity,
or anything else with a URI. There is one record per author and subject, so a
count of them counts people.

| Kind | `reaction` |
| --- | --- |
| Id | `bafkreifysyg4dqvgkcjd6oavpf5z2euyulnvinlscvtdwdsqivrqjemz2a` |
| Storage | addressable |
| Slot | made from `subject` |
| In a space | may be |
| Read by | anyone |
| Deleted by | its author |

```json
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<reaction>",
  "slot": "bafkreic7t…9wqa",
  "published": "2026-12-14T18:21:30.000Z",
  "updated": "2026-12-14T18:21:30.000Z",
  "body": {
    "subject": "ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4",
    "reactions": ["❤️", "bafkreiddd4…k2"],
    "emojis": [{ "name": "blobcat", "url": "https://emoji.example/blobcat.webp", "type": "image/webp", "cid": "bafkreiddd4…k2", "size": 8412, "width": 128, "height": 128 }],
    "mentions": ["did:key:uoCQ1CJy…dKsw"],
    "refs": [{ "uri": "ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4", "id": "bafkreiaaa3…a4" }]
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | What it's to, in its one form ([01 §5.2](../spec/01-records.md#52-referring-to-things)). An identity's is its DID |
| `reactions` | `array` of `string` | yes | 1 to 16 different ones, as below |
| `emojis` | `array` of `emoji` | no | The custom emoji among them ([Custom emoji](media.md#custom-emoji)) |
| `mentions` | `array` of URI | no | SHOULD have the subject's author, or the subject if it's an identity, so they are told ([Mentions](fields.md#mentions)) |
| `refs` | `array` of refs | no | Which version was reacted to: its author may edit it later ([References](fields.md#references)) |

Each of `reactions` is either:

- an emoji: one, and nothing else, as Unicode's
  [emoji-test.txt](https://unicode.org/Public/emoji/latest/emoji-test.txt)
  writes it fully qualified, so that equal emoji are equal strings (`❤️` is
  U+2764 U+FE0F, not U+2764 alone); or
- the `cid` of a custom emoji in `emojis`.

## Writing

- An app with one button to like something writes `❤️`.
- To add or take back one of several, publish the record again with the rest,
  and with `prev` ([04 §1](../spec/04-versions.md#1-addresses-and-versions)),
  so that one from another device isn't lost. To take back the last, delete
  it.
- To react as others have with a custom emoji, copy their entry of `emojis`
  whole. The same picture from elsewhere has the same `cid` only if its bytes
  are the same.

Reactions to messages need a kind of their own
([to do](../docs/todo.md#messages)): these are public, or a space's.

## Reading

Relays can't check what's in `reactions`. Clients SHOULD NOT show an element
that is neither an emoji nor in `emojis`. An app that shows only one reaction
per person shows the first.

## Queries

| Finds | Query |
| --- | --- |
| Reactions to something | `{"kind": <reaction>, "body.subject": <uri>}`; counted, the people who reacted |
| One reaction to it | the same with `"body.reactions": "❤️"`, or a custom emoji's `cid`; counted, the people who chose it |
| What someone reacted to | `{"kind": <reaction>, "author": …}` |
| One's own, to a page of posts | an include by `body.subject` ([06 §9](../spec/06-queries.md#9-includes)) |

## Definition

The exact definition, whose hash is the kind's id
([02 §2](../spec/02-definitions.md#2-kind-ids)):

<details>
<summary>Show it</summary>

```json
{
  "name": "reaction",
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
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "reactions": { "type": "array", "of": { "type": "string", "min": 1, "max": 128 }, "min": 1, "max": 16, "unique": true, "index": ["exact"] },
      "emojis": { "type": "array", "of": { "type": "ref", "to": "emoji" }, "max": 32 },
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
    "required": ["subject", "reactions"]
  }
}
```

</details>
