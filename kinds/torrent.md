# Torrent

Files that people share among themselves by [BitTorrent](https://www.bittorrent.org/beps/bep_0003.html),
and how to join in.

```json record
{
  "author": "did:key:uoCQQb8w…k2lQ",
  "kind": "<torrent>",
  "slot": "bafkreif3m…8yta",
  "published": "2026-12-16T09:00:00.000Z",
  "updated": "2026-12-16T09:00:00.000Z",
  "body": {
    "title": "Maps of the Alps, 1870 to 1920",
    "content": "Scanned from the originals, which nobody owns any more.",
    "infoHashes": ["f7a1c3e95b2d4860a9ce17f3052b8d64e1f09a7c"],
    "size": 5368709120,
    "files": [
      { "path": "Maps/1870.tif", "size": 2952790016 },
      { "path": "Maps/1920.tif", "size": 2415919104 }
    ],
    "trackers": ["udp://tracker.example:6969/announce"],
    "torrentFile": { "url": "https://files.example.com/files/bafkrei….torrent", "cid": "bafkrei…", "size": 41233 },
    "topics": ["maps"]
  },
  …
}
```

The slot is made `from` `infoHashes` ([03 §3.2](../spec/03-definitions.md#32-slot)), so
someone has one record of each torrent.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | `string` | yes | What it is |
| `infoHashes` | `array` of `string` | yes | What the torrent is known by, in lowercase hex ([below](#info-hashes)) |
| `size` | `integer` | no | Bytes, of all its files together |
| `files` | `array` of `{path, size}` | no | What's in it, up to 500: each one's path, its folders separated by `/`, and bytes |
| `trackers` | `array` of `url` | no | Up to 32 servers that know who has it, the best first |
| `torrentFile` | `{url, cid, size}` | no | Its `.torrent` file, on any server. SHOULD be there |
| `content` | `string` | no | About it, in Markdown, as an [Article](article.md#the-text) has it |
| `image` | `image` | no | The one picture that stands for it ([Media and emoji](media.md)) |
| `identifiers` | `array` of URI | no | What the work in it is known by ([Identifiers](fields.md#identifiers)) |
| `license` | `string` | no | How it may be used, as an [SPDX](https://spdx.org/licenses/) expression: `CC0-1.0` |
| `links` | `array` of `{url, title}` | no | Web pages, the main one first |
| `topics` | `array` of `string` | no | What it is and is about: lowercase, no `#` |
| `languages` | `array` of `string` | no | What it's in |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as ([Labels](fields.md#labels)) |

## Info hashes

- 40 characters are the SHA-1 of a torrent of version 1, and 64 the SHA-256 of one of
  [version 2](https://www.bittorrent.org/beps/bep_0052.html). One that's both has the two,
  **that of version 1 first**, or its slot would differ.
- A client opens it by a magnet link that it makes of them, `trackers` and `title`:
  `magnet:?xt=urn:btih:<40>&xt=urn:btmh:1220<64>&dn=<title>&tr=<tracker>`.
- **With `torrentFile`**, it needn't find someone who has the torrent only to learn what's in
  it. It MUST check that the file's info hash is one of these.

## Reading

- `title`, `size` and `files` are its author's claims, until a client has the `.torrent`.
- **Whoever joins in shows their IP address** to all others who have. Clients MUST NOT
  do so until the reader asks.

## Queries

| Finds | Query |
| --- | --- |
| Records of one torrent | `{"kind": <torrent>, "body.infoHashes": "f7a1c3e95b2d4860a9ce17f3052b8d64e1f09a7c"}` |
| Torrents with these words | `{"kind": <torrent>, "$text": "maps alps"}` |
| On a topic | `{"kind": <torrent>, "body.topics": "maps"}` |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "torrent",
  "slot": { "type": "cid", "from": ["body.infoHashes"] },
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
      "title": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
      "infoHashes": { "type": "array", "of": { "type": "string", "pattern": "[0-9a-f]{40}|[0-9a-f]{64}" }, "min": 1, "max": 2, "unique": true, "index": ["exact"] },
      "size": { "type": "integer", "min": 1 },
      "files": {
        "type": "array",
        "of": { "type": "object", "fields": { "path": { "type": "string", "min": 1, "max": 1024 }, "size": { "type": "integer" } }, "required": ["path", "size"] },
        "min": 1,
        "max": 500
      },
      "trackers": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 32, "unique": true },
      "torrentFile": {
        "type": "object",
        "fields": { "url": { "type": "url", "max": 2048 }, "cid": { "type": "cid" }, "size": { "type": "integer", "min": 1 } },
        "required": ["url", "cid", "size"]
      },
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "image": { "type": "ref", "to": "image" },
      "identifiers": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 16, "unique": true, "index": ["exact"] },
      "license": { "type": "string", "min": 1, "max": 256, "index": ["exact"] },
      "links": {
        "type": "array",
        "of": { "type": "object", "fields": { "url": { "type": "url", "max": 2048 }, "title": { "type": "string", "min": 1, "max": 128 } }, "required": ["url"] },
        "max": 16
      },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" }, "max": 32, "unique": true, "index": ["exact"] },
      "languages": { "type": "array", "of": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" }, "max": 8, "unique": true, "index": ["exact"] },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] }
    },
    "required": ["title", "infoHashes"]
  }
}
```
