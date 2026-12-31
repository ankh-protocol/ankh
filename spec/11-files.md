# 11 Files

Records name pictures, videos and other files by URL, with their CID. A relay may store those
too, and gives them to anyone by their CID.

```diagram files
app ── uploads a file ──▶ relay ── sends it, by its CID ──▶ readers
```

## 1. Relays that store files

A relay stores records, files or both. **It SHOULD store both.** One that stores files MUST
serve all of these, beside what [07 §1.2](07-relays.md#12-endpoints) lists:

| Method | Path | Token | Does |
| --- | --- | --- | --- |
| `GET`, `HEAD` | `/files/<cid>` | none | Gives a file (§2) |
| `PUT` | `/files/<cid>` | `file-upload` | Uploads one (§3) |
| `POST` | `/files` | `file-upload` | Keeps files without sending them (§4) |
| `GET` | `/files` | `file-list` | Lists the identity's files (§5) |
| `DELETE` | `/files/<cid>` | `file-delete` | Keeps one no longer (§6) |

All of [07 §1](07-relays.md#1-http) holds for them, but a file's own bytes link to no schema. A
relay that stores no files still gives the definitions of kinds at `/files/<cid>`
([07 §4.1](07-relays.md#41-serving-definitions)), and answers `unsupported` to the rest.

**A file is kept for identities.** Whoever uploads one keeps it there, and so may others, each
for themselves.

**Its name is its CID**, which MUST be supported ([05 §2](05-encoding.md#2-hashing)):
`unsupported` if it's only well-formed, `invalid` if it isn't that, or if anything follows it in
the URL, such as an extension or a query string.

## 2. Reading

```http
GET /files/bafkreiamd4ndlah753jr4vlfh3yxmk6uk4auyd2x32vkwaizywn7wjqpd4 HTTP/2
Host: files.example.com
Range: bytes=0-65535

HTTP/2 206
Content-Type: image/webp
Content-Length: 65536
Content-Range: bytes 0-65535/183412
Accept-Ranges: bytes
Cache-Control: public, max-age=31536000, immutable
ETag: "bafkreiamd4ndlah753jr4vlfh3yxmk6uk4auyd2x32vkwaizywn7wjqpd4"
X-Content-Type-Options: nosniff
Content-Security-Policy: sandbox
Cross-Origin-Resource-Policy: cross-origin
```

- **Anyone may read any file.** A relay MUST NOT ask for a token, and ignores one that is sent.
  What isn't for everyone is encrypted ([06 §3](06-encryption.md#3-encrypted-files)).
- It MUST answer `HEAD`, and `Range` of one range ([RFC
  9110 §14](https://www.rfc-editor.org/rfc/rfc9110#section-14)). `ETag` is the CID, and
  `If-None-Match` gets `304`.
- A relay MAY compress a file for whoever's `Accept-Encoding` allows it. `ETag` then starts with
  `W/`. Ranges are never compressed.
- A relay MUST NOT resize, convert or strip a file.
- **`Content-Type` is what the file's first bytes show** (§2.1), and never what an uploader
  said. Clients go by the type and `size` in the record ([Media and
  emoji](../kinds/media.md#reading)).
- Every answer with a file MUST have the last three headers above, so that a browser that opens
  it runs no script in the relay's origin.
- A file it doesn't have is `not-found`. That MUST NOT be cached for more than a minute. A relay
  MUST NOT look for it elsewhere.

### 2.1 Types

A file that starts as this table says MUST have that `Content-Type`, and any other MUST have
`application/octet-stream`:

| `Content-Type` | Starts with |
| --- | --- |
| `image/avif` | `.. .. .. .. "ftypavif"`, `.. .. .. .. "ftypavis"` |
| `image/gif` | `"GIF87a"`, `"GIF89a"` |
| `image/jpeg` | `FF D8 FF` |
| `image/jxl` | `00 00 00 0C "JXL " 0D 0A 87 0A` |
| `image/png` | `89 "PNG" 0D 0A 1A 0A` |
| `image/webp` | `"RIFF" .. .. .. .. "WEBP"` |
| `video/mp4` | `.. .. .. .. "ftypiso"`, `.. .. .. .. "ftypmp4"`, `.. .. .. .. "ftypavc1"`, `.. .. .. .. "ftypdash"`, `.. .. .. .. "ftypM4V "` |
| `video/quicktime` | `.. .. .. .. "ftypqt" 20 20` |
| `video/webm` | `1A 45 DF A3 … 42 82 .. "webm"` |
| `audio/flac` | `"fLaC"` |
| `audio/mp4` | `.. .. .. .. "ftypM4A "`, `.. .. .. .. "ftypM4B "` |
| `audio/mpeg` | `"ID3"`, `FF FB`, `FF FA`, `FF F3`, `FF F2`, `FF E3`, `FF E2` |
| `audio/ogg` | `"OggS" … "OpusHead"`, `"OggS" … 01 "vorbis"` |
| `audio/wav` | `"RIFF" .. .. .. .. "WAVE"` |
| `application/pdf` | `"%PDF-"` |
| `application/zip` | `"PK" 03 04` |
| `text/vtt` | `"WEBVTT"`, `EF BB BF "WEBVTT"` |

- Two digits are a byte in hexadecimal, and what's in quotes is ASCII. `..` is any one byte, and
  `…` any number of them, or none. All of it MUST be in the file's first 64 bytes.
- The first row that fits is the one.
- A range of a file has the type of the whole.
- A kind's definition is `application/json`, though its bytes don't show it.

## 3. Uploading

```http
PUT /files/bafkreiamd4ndlah753jr4vlfh3yxmk6uk4auyd2x32vkwaizywn7wjqpd4 HTTP/2
Host: files.example.com
Authorization: Ankh eyJpZCI6ImJhZmty…
Content-Type: image/webp
Content-Length: 183412
```

The body is the file, as it is: with `Content-Encoding` it's refused, with `415`.

```json file
{
  "cid": "bafkreiamd4ndlah753jr4vlfh3yxmk6uk4auyd2x32vkwaizywn7wjqpd4",
  "size": 183412,
  "type": "image/webp",
  "uploaded": "2026-12-27T15:20:00.000Z"
}
```

| Answer | When |
| --- | --- |
| `201`, the above, and `Location`, the file's URL | It's kept for the identity now |
| `200`, the above | It was kept for the identity already |
| `invalid` | The body doesn't have the CID in the path |
| `too-large` | It's over `maxBytes` (§7), or more than the relay keeps for the identity |
| `refused` | It's of a type the relay doesn't take (§7) |
| `restricted` | The relay doesn't let the identity upload |
| `blocked` | The relay won't have this file |

- **The relay MUST check the CID** before it answers `201`, or gives the file to anyone.
- **Clients SHOULD ask first** (§4). One that refuses an upload in the middle often can't tell a
  browser why.
- Clients SHOULD send `Content-Length`, and a relay MAY refuse an upload without it, with `411`.
- A token is checked as the upload starts. One that expires before it's done is still good for
  it.
- The upload's `Content-Type` says only whether the relay takes it (§7). `type` is what the file
  is read as (§2.1).

## 4. Keeping files without sending them

`POST /files` names files to keep, 1 to 1,000, and says which of them have to be sent:

```json keep-request
{
  "files": [
    { "cid": "bafkreiamd4ndlah753jr4vlfh3yxmk6uk4auyd2x32vkwaizywn7wjqpd4", "size": 183412 },
    { "cid": "bafkreifo7whj2czoiu75cp73diegwew2wlgtg6pdj5fnnlqgj6hmsqyzcu", "size": 2210 }
  ],
  "from": ["https://files.example.org/files/{cid}"]
}
```

| Member | Required | Meaning |
| --- | --- | --- |
| `files` | yes | The files, each with its `cid`, once, and its `size` in bytes |
| `from` | no | Where the relay may get those it lacks: 1 to 8 `https:` URLs, each once, with one variable after its host: `{cid}` for the file's CID, or `{sha256}` for the SHA-256 in it, in lowercase hex, as [Blossom](https://github.com/hzrd149/blossom/blob/master/buds/01.md) has files by |

It answers `200`, with every file in the order asked:

```json kept
{
  "files": [
    { "cid": "bafkreiamd4ndlah753jr4vlfh3yxmk6uk4auyd2x32vkwaizywn7wjqpd4", "state": "kept" },
    { "cid": "bafkreifo7whj2czoiu75cp73diegwew2wlgtg6pdj5fnnlqgj6hmsqyzcu", "state": "missing" }
  ]
}
```

| `state` | Meaning |
| --- | --- |
| `kept` | The relay has it, and keeps it for the identity now |
| `fetching` | The relay is getting it from one of `from`. Ask again, without `from`, after a few seconds |
| `missing` | The relay doesn't have it, and isn't getting it: upload it (§3) |
| `refused` | It wouldn't take it, for the reason in `error`, whose `code` is as an upload's (§3) |

- **It takes no more than the CID**, as anyone who knows that can read the file already.
- If the relay has the file, and it isn't of that `size`, it's `refused`, as `invalid`.
- `missing` reserves nothing. The upload may still be refused.

**Fetching.** A relay MAY ignore `from`. One that fetches:

- MUST NOT connect to private or loopback addresses, after a redirect either, nor to anything
  but `https`.
- MUST stop at `size`, and check the CID.
- Tries each of `from` in order. If none has the file, or it forgets when it restarts, it's
  `missing` when asked for again.

## 5. Listing

`GET /files` lists what the relay keeps for the identity that asks, the latest first:

```json file-list
{
  "files": [
    {
      "cid": "bafkreiamd4ndlah753jr4vlfh3yxmk6uk4auyd2x32vkwaizywn7wjqpd4",
      "size": 183412,
      "type": "image/webp",
      "uploaded": "2026-12-27T15:20:00.000Z"
    }
  ],
  "next": "4811",
  "used": 73400320,
  "quota": 1073741824
}
```

| Member | Meaning |
| --- | --- |
| `files` | A page of them, of the relay's choice of length |
| `next` | Where the next page starts: `GET /files?after=<next>`. Absent on the last. It's made of unreserved characters |
| `used` | Bytes of all that's kept for the identity, and maybe of what it deleted lately (§6) |
| `quota` | The most the relay keeps for it. Absent: it doesn't say |

Its answers MUST have `Cache-Control: no-store`.

## 6. Deleting

`DELETE /files/<cid>` answers `204`, or `not-found` if the file isn't kept for the identity.
Whoever else keeps it still does. Once nobody does, the relay SHOULD stop giving it to anyone.

**Whoever deleted a file can have it kept again for 30 days**, by asking for that (§4), as a
thief may have deleted it. So a relay MUST have the file until then, and SHOULD then drop it,
unless someone keeps it.

- To anyone else it's `not-found`, or `missing`.
- It MAY count toward what the relay keeps for the identity until then.
- An erasure ([04 §5.1](04-versions.md#51-deleting-everything)) that the relay takes ends it:
  the relay MUST drop what its author had deleted, unless someone else keeps it.
- **Deleting a record doesn't delete its files**, and nor does an erasure. A client SHOULD
  delete those that nothing else of the user's names, and before an erasure, all that §5 lists.
- A relay MAY drop a file, or refuse one, for reasons of its own, such as the law, and at once.
  It answers `not-found` to readers and `blocked` to uploaders.

## 7. What it says of itself

A relay that stores files has a member `files` in its information document
([10 §1](10-policy.md#1-relay-information)), which may be `{}`:

```json info
{
  "path": "",
  "name": "Example Relay",
  "files": { "maxBytes": 104857600, "types": ["image/*", "video/*"], "restricted": true, "keep": 365 }
}
```

| Member | Meaning | Absent |
| --- | --- | --- |
| `maxBytes` | The largest file it takes, at least 16,777,216 | 16,777,216 (16 MiB) |
| `types` | The media types it takes, by an upload's `Content-Type`, each whole or with `*` after the `/`. Those it fetches (§4) go by what they come with | all |
| `restricted` | Whether only those it lets in may upload | `false` |
| `keep` | Days it keeps a file after it's uploaded, at least, or `"forever"` | `"forever"` |

Clients MUST ignore members of `files` that they don't know. Encrypted files are
`application/octet-stream`, so a relay whose `types` don't have that takes none. After `keep`,
uploading a file or keeping it again (§4) starts over.

Which records it takes is in `publish`, as for any relay. One for files alone
([07 §5.1](07-relays.md#51-relays-for-files-alone)) takes only key records:

```json info
{
  "path": "",
  "name": "Example Files",
  "publish": [{ "where": { "kind": "<signing-key>" } }],
  "files": {}
}
```

## 8. Who may upload

A request that needs a token (§1) carries it as any to a relay does
([09 §7](09-authentication.md#7-relays)), and may be challenged as any may. Without one, it gets
`auth-required`.

- One token does for many files, or for one, bound to its request
  ([09 §4](09-authentication.md#4-one-request)). The `cid` there is the one in the path, unless
  the file is empty.
- A file is its uploader's by the token's `author`, not its key, so it stays theirs when they
  change keys.

## 9. What clients do

**Files go to the user's homes** ([13 §1](13-homes.md#1-the-homes-record)): each file SHOULD be
on every one that takes it. One is enough to publish. To upload to them:

1. Ask the first to keep the file (§4), and upload it if it's `missing`. If it's refused, go on
   to the next.
2. Publish the record, with the file's URL there: `<base URL>/files/<cid>`
   ([07 §1.2](07-relays.md#12-endpoints)).
3. Ask each of the others to keep it, `from` the first, and upload it to those that don't fetch
   it.

- If none of a user's homes stores files, they upload where the app suggests, and the client
  SHOULD offer to make that a home.
- **Finding a file whose URL is dead:** ask the homes of the author of the record that names it,
  in order, each at `/files/<cid>`.
- **To move**, ask the new relay to keep all that the old one lists (§5), `from` the old one,
  then publish the new `homes` record. Records still name the old URL, and readers find the file
  by the new.

**Files in private messages** would tell the relay who sends them. A client SHOULD upload those
of rooms ([Room](../kinds/room.md)) as an identity made for that relay
([10 §3](10-policy.md#3-identities-for-one-relay)), if the relay lets it. It MAY make that
identity's keys from a secret that `derive` gives it ([14 §3.5](14-signers.md#35-derive)), so
that the user's other devices can list and delete the files.

## 10. Security considerations

- **A relay can't change a file unnoticed**, but only if the reader checks its CID. That takes
  the whole file, unless it's encrypted.
- **It sees who reads what**: network addresses, and which files are fetched together. Clients
  SHOULD NOT send it a `Referer`.
- **Anyone can read all it has**, if they know the CID. Whoever has the same file knows it, and
  can ask with `HEAD` whether the relay has it.
- **A stolen signing key** can delete files, if it may sign `auth` records for the relay. An app
  that only uploads SHOULD ask for `file-upload` alone.
