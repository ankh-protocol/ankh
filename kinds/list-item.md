# List item

One thing on a [List](list.md): a person, a record, or anything else with a URI.
Its slot is made from the list and the thing, so nothing is on a list twice. To
take it off, delete the record.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<list-item>",
  "slot": "bafkreie5m…7hzq",
  "published": "2026-12-10T09:05:00.000Z",
  "updated": "2026-12-10T09:05:00.000Z",
  "body": {
    "list": "ankh:did:key:uoCQVf6g…tppw/<list>/cryptographers",
    "subject": "did:key:uoCQ1CJy…dKsw",
    "content": "Explains lattices with pictures.",
    "position": 1000000
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `list` | `address` | yes | The address of the list it's on |
| `subject` | URI | yes | What is on it, in its one form ([02 §5.2](../spec/02-records.md#52-referring-to-things)) |
| `position` | `integer` | no | Its place, lowest first ([Order](#order)) |
| `content` | `string` | no | What the author says of it there |
| `refs` | `array` of refs | no | Where to find it, the version seen, and a web page's preview ([References](fields.md#references)) |

There is no `mentions`, so nobody is told that they're on a list.

## Whose items count

| Its list is | Items that count are by |
| --- | --- |
| public | the list's author. Anyone can publish others, and clients MUST ignore them |
| in a space | the list's author, and whoever may publish in the space. The items are in the same space |

So queries for a public list name its author.

## Order

- Items with a `position` come first, the lowest first, and those that have the same go by
  `published`. The rest follow, newest first.
- Clients SHOULD start at 1,000,000, and leave gaps of 1,000 between positions. Then there's
  room before the first, and moving a thing changes only its own record.

## Queries

`<list>`'s address is `<uri>`, and its author `<them>`:

| Finds | Query |
| --- | --- |
| What's on it | `{"kind": <list-item>, "author": <them>, "body.list": <uri>}` |
| Whether something is | the same, with `"body.subject"` |
| Someone's lists with something on them | `{"kind": <list-item>, "author": <them>, "body.subject": <uri>}` |

A feed of those on a list of people:

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": {
      "$from": { "kind": "<list-item>", "author": "<them>", "body.list": "ankh:did:key:uoCQVf6g…tppw/<list>/cryptographers" },
      "$select": "body.subject" } } } }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "list-item",
  "slot": { "type": "cid", "from": ["body.list", "body.subject"] },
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
      "list": { "type": "address", "index": ["exact"] },
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "position": { "type": "integer", "index": ["exact", "sort"] },
      "content": { "type": "string", "max": 10000, "index": ["text"] },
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
    "required": ["list", "subject"]
  }
}
```
