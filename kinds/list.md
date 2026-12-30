# List

A list of things with URIs: people to read together, bookmarks, pinned posts, an
app store's choice, the chapters of a book. This record says what the list is.
What's on it are [List item](list-item.md)s, a record for each.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<list>",
  "slot": "cryptographers",
  "published": "2026-12-10T09:00:00.000Z",
  "updated": "2026-12-10T09:00:00.000Z",
  "body": {
    "name": "Cryptographers",
    "type": "people",
    "summary": "Who to read on post-quantum signatures.",
    "topics": ["quantum"]
  },
  …
}
```

- **The slot is a name its author chooses**, 1 to 128 letters, digits, `-`, `.`,
  `_` and `~`. It stays when `name` changes.
- **Things are added and removed one at a time**, so two devices never undo each
  other's, and a list has no largest size.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | yes | What it's called |
| `type` | `string` | yes | What it's of, as below: lowercase words of letters and digits, joined by hyphens |
| `summary` | `string` | no | A sentence or two about it |
| `image` | `image` | no | The one picture that stands for it ([Media and emoji](media.md)) |
| `topics` | `array` of `string` | no | What it's about: lowercase, no `#` |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as ([Labels](fields.md#labels)) |

| `type` | A list of | A client may |
| --- | --- | --- |
| `people` | people, by their URIs ([Mentions](fields.md#mentions)) | make a feed of it |
| `bookmarks` | what its author wants to find again | add to it from anything it shows |
| `pinned` | what its author wants seen first of their own | show it at the top of their profile |
| `apps` | [App](app.md)s | show it as a store |
| `reading` | articles, books and web pages, in order | go from one to the next |
| `events` | [Calendar event](calendar-event.md)s | show it as a calendar |
| `album`, `playlist` | [Music track](music-track.md)s, in order ([Albums and playlists](music-track.md#albums-and-playlists)) | play it |
| `series` | [Publication](publication.md)s, such as a magazine's issues | tell of new ones |
| `books` | books, by their [identifiers](fields.md#identifiers) or as [Publication](publication.md)s | show it as a shelf |
| `emoji-packs` | [Emoji pack](emoji-pack.md)s | add it all to what its user picks from |
| `badges` | [Badge award](badge-award.md)s | show them on its author's profile |

Others may be used. A client that doesn't know one shows each thing on it as it
would elsewhere.

## Slots that apps share

Each person has one list of each of these, at a slot that every app knows:

| Slot | `type` | Is |
| --- | --- | --- |
| `bookmarks` | `bookmarks` | Where an app puts a bookmark, unless told where |
| `pinned` | `pinned` | What their profile shows first. Items by someone else are ignored |
| `top-people` | `people` | Whom they want seen first on their profile, in order. Clients show the first eight, or as many as they have room for |
| `emoji-packs` | `emoji-packs` | The custom emoji that they pick from ([The packs someone uses](emoji-pack.md#the-packs-someone-uses)) |
| `badges` | `badges` | The badges that they wear ([Wearing them](badge-award.md#wearing-them)) |
| `books-to-read`, `books-reading`, `books-read` | `books` | Their shelves. A book goes from one to the next |

## Private bookmarks

A list is public, and says what someone reads. So clients SHOULD keep bookmarks as
[Private bookmark](private-bookmark.md)s, unless the user wants them seen.

## Queries

| Finds | Query |
| --- | --- |
| Someone's lists | `{"kind": <list>, "author": <them>}` |
| Lists of apps | `{"kind": <list>, "body.type": "apps"}` |
| What's on one | in [List item](list-item.md#queries) |

To follow a list, [follow](follow.md) its URI.

## Deleting

Deleting the list leaves its items, which then mean nothing. Clients SHOULD
delete those too, up to 256 to a deletion ([04 §5](../spec/04-versions.md#5-deletion)).

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "list",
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
      "type": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*", "index": ["exact"] },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "image": { "type": "ref", "to": "image" },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" }, "max": 32, "unique": true, "index": ["exact"] },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] }
    },
    "required": ["name", "type"]
  }
}
```
