# Kind info

What people should know of a kind: what it's for, what its fields mean, and
what replaced it. Anyone may publish one, for any kind.

| Kind | `kind-info` |
| --- | --- |
| Id | `bafkreihm76hrdtgx625qsn7akakzjc7lq2ojkj3s3syr3webftqpxcdpoe` |
| Storage | addressable |
| Slot | the kind it describes |
| In a space | may be |
| Read by | anyone |
| Deleted by | its author |

```json
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<kind-info>",
  "slot": "<rating>",
  "published": "2026-12-14T18:30:00.000Z",
  "updated": "2026-12-14T18:30:00.000Z",
  "body": {
    "title": "Ratings",
    "summary": "One to five stars, for anything with a URL.",
    "fields": { "body.subject": "What is rated", "body.stars": "1 is worst, 5 is best" },
    "status": "active",
    "fallback": ["body.content", "body.subject"]
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title`, `summary` | `string` | no | What it's called, and what it's for |
| `content` | `string` | no | Everything else about it |
| `fields` | `map` of `string` | no | What its fields mean, by name |
| `definition` | `string` | no | Its definition, in canonical form ([13 §1](../spec/13-encoding.md#1-json-and-canonical-form)) |
| `status` | `string` | no | `active` or `deprecated` |
| `replaces`, `replacedBy` | `array` of `cid` | no | The kinds before and after it |
| `fallback` | `array` of `string` | no | Paths ([02 §4](../spec/02-definitions.md#4-paths)), the first of which that a record has is what to show of it where its kind is unknown |
| `icon` | `avatar` | no | A picture for it ([Media and emoji](media.md)) |
| `links` | `array` of `{url, title}` | no | Web pages about it |

`definition` is how to find those of kinds that relays never hold a record of,
such as ones only published sealed
([11 §2.1](../spec/11-encryption.md#21-sealed-fields)), and SHOULD be given
for them. Whoever uses it MUST check that its CID is the slot, and otherwise
ignore it; relays don't check.

## Queries

| Finds | Query |
| --- | --- |
| What's said of a kind | `{"kind": <kind-info>, "slot": <the kind>}` |
| Kinds by name | `{"kind": <kind-info>, "body.title": {"$prefix": "Post"}}` |

## Definition

The exact definition, whose hash is the kind's id
([02 §2](../spec/02-definitions.md#2-kind-ids)):

<details>
<summary>Show it</summary>

```json
{
  "name": "kind-info",
  "storage": "addressable",
  "slot": { "type": "cid" },
  "types": {
    "avatar": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 131072 },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "thumbhash": { "type": "base64url", "min": 23, "max": 48 },
        "alt": { "type": "string", "max": 4000 }
      },
      "required": ["url", "type", "cid", "size", "width", "height", "thumbhash"]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "title": { "type": "string", "max": 128, "index": ["prefix", "text"] },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "content": { "type": "string", "index": ["text"] },
      "fields": { "type": "map", "of": { "type": "string" } },
      "definition": { "type": "string", "max": 65536 },
      "status": { "type": "string", "values": ["active", "deprecated"], "index": ["exact"] },
      "replaces": { "type": "array", "of": { "type": "cid" }, "unique": true, "index": ["exact"] },
      "replacedBy": { "type": "array", "of": { "type": "cid" }, "unique": true, "index": ["exact"] },
      "fallback": { "type": "array", "of": { "type": "string", "max": 69 }, "min": 1, "max": 8, "unique": true },
      "icon": { "type": "ref", "to": "avatar" },
      "links": { "type": "array", "of": { "type": "object", "fields": { "url": { "type": "url", "max": 2048 }, "title": { "type": "string", "min": 1, "max": 128 } }, "required": ["url"] }, "max": 16 }
    }
  }
}
```

</details>
