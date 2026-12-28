# 15 Files

Records name pictures, videos and other files by URL, with their CID. A
**file server** is where people put them. It keeps bytes, gives them to anyone
by their CID, and never changes them. A relay may be one too, but needn't.

```diagram files
app ── uploads a file ──▶ file server ── sends it, by its CID ──▶ readers
```

Reading needs no file server in particular: a file is the same wherever it's
from, and whoever has its CID can check it.

## 1. A file server

It's an HTTPS base URL, in the form of [07 §1.1](07-relays.md#11-relay-urls),
and paths append to it:

| Method | Path | Token | Does |
| --- | --- | --- | --- |
| `GET`, `HEAD` | `/files/<cid>` | none | Gives a file (§2) |
| `PUT` | `/files/<cid>` | `file-upload` | Uploads one (§3) |
| `POST` | `/files` | `file-upload` | Keeps files without sending them (§4) |
| `GET` | `/files` | `file-list` | Lists the identity's files (§5) |
| `DELETE` | `/files/<cid>` | `file-delete` | Keeps one no longer (§6) |
| `GET` | `/info` | none | Says what it takes (§7) |
| `POST` | `/records` | none | Takes key records ([09 §3.1](09-authentication.md#31-key-records)) |

File servers MUST serve all of them. What a relay has at the same paths is the
same, so one base URL can be both. A relay that isn't a file server still gives
the definitions of kinds at `/files/<cid>.json`, as each is a file whose CID is the kind
([07 §4.1](07-relays.md#41-serving-definitions)).

**A file is kept for identities.** Whoever uploads one keeps it there, and so
may others, each for themselves. The server has the bytes once.

- **Its name is its CID**, which MUST be supported
  ([05 §2](05-encoding.md#2-hashing)): `unsupported` if it's only well-formed,
  `invalid` if it isn't that. Nothing may follow it in the URL but, to read it, an
  extension (§2.1), nor a query string: that's `invalid` too.
- **HTTP:** TLS and its key exchange are as a relay's
  ([07 §1.1](07-relays.md#11-relay-urls)), and so are errors
  ([07 §1.6](07-relays.md#16-errors)), but for those about tokens (§8). Its answers
  SHOULD link to their schemas as a relay's do ([07 §1.7](07-relays.md#17-schemas)),
  but not the files it gives.
- **CORS:** every answer, errors too, has `Access-Control-Allow-Origin: *`, and
  exposes `Location`, `ETag`, `Accept-Ranges`, `Content-Length`,
  `Content-Range`, `Retry-After` and `WWW-Authenticate`. `OPTIONS` gets `204`,
  and allows `GET`, `HEAD`, `PUT`, `POST` and `DELETE`, with `Authorization`,
  `Content-Type`, `Content-Encoding`, `Range`, `If-Range` and `If-None-Match`.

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

- **Anyone may read any file.** A server MUST NOT ask for a token, and ignores
  one that is sent. What isn't for everyone is encrypted
  ([06 §3](06-encryption.md#3-encrypted-files)).
- It MUST answer `HEAD`, and `Range` of one range
  ([RFC 9110 §14](https://www.rfc-editor.org/rfc/rfc9110#section-14)), so that a
  player can seek. `ETag` is the CID, and `If-None-Match` gets `304`.
- **Compression:** a server MAY compress a file for whoever's `Accept-Encoding`
  allows it. `ETag` then starts with `W/`, as a range of the file can't go on
  from those bytes, and ranges themselves are never compressed.
- **The bytes never change**, so answers can be cached for good, as above. A
  server MUST NOT resize, convert or strip a file.
- **`Content-Type` is what the extension says** (§2.1), or else what an uploader
  said, or `application/octet-stream`. Only the CID is sure. Clients go by the type in the record, and by its `size`
  ([Media and emoji](../kinds/media.md#reading)).
- **A file is someone else's**, and may be a web page. Every answer with one
  MUST have the last three headers above, so that a browser that opens it runs
  no script in the server's origin.
- A file it doesn't have is `not-found`. That MUST NOT be cached for more than a
  minute, as it may be uploaded yet. A server MUST NOT look for it elsewhere.

### 2.1 Extensions

`GET` and `HEAD` also take a file's CID with an extension: a `.`, and 1 to 8 of
`a`–`z` and `0`–`9`. One in this table says what `Content-Type` the answer MUST
have, whatever an uploader said:

| Extension | `Content-Type` |
| --- | --- |
| `avif` | `image/avif` |
| `gif` | `image/gif` |
| `jpg`, `jpeg` | `image/jpeg` |
| `jxl` | `image/jxl` |
| `png` | `image/png` |
| `webp` | `image/webp` |
| `mov` | `video/quicktime` |
| `mp4` | `video/mp4` |
| `webm` | `video/webm` |
| `flac` | `audio/flac` |
| `m4a` | `audio/mp4` |
| `mp3` | `audio/mpeg` |
| `ogg`, `opus` | `audio/ogg` |
| `wav` | `audio/wav` |
| `apk` | `application/vnd.android.package-archive` |
| `bin` | `application/octet-stream` |
| `flatpak` | `application/vnd.flatpak` |
| `json` | `application/json` |
| `pdf` | `application/pdf` |
| `txt` | `text/plain` |
| `vtt` | `text/vtt` |
| `zip` | `application/zip` |

- **Any other changes nothing**: the answer is as without it. A server MUST NOT
  give it a meaning of its own.
- The rest of the answer is the same with any extension, `ETag` too. The server
  doesn't check that the file is what the extension says.
- A kind's definition is `application/json` with any
  ([07 §4.1](07-relays.md#41-serving-definitions)).
- Everything else goes by the CID alone: uploading, deleting, `Location`, and
  requests to keep files.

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
| `too-large` | It's over `maxBytes` (§7), or more than the server keeps for the identity |
| `refused` | It's of a type the server doesn't take (§7) |
| `restricted` | The server doesn't let the identity upload |
| `blocked` | The server won't have this file |

- **The server MUST check the CID** before it answers `201`, or gives the file
  to anyone.
- A file may be empty.
- **Clients SHOULD ask first** (§4), which costs a small request. A server may
  have the file already, and one that refuses an upload in the middle often
  can't tell a browser why.
- Clients SHOULD send `Content-Length`, and a server MAY refuse an upload
  without it, with `411`.
- **What a token is good for is checked as the upload starts.** One that expires
  before it's done is still good for it.
- `uploaded` is when the file was first kept for the identity.

**Resuming:** a server MAY let an upload that broke off go on from where it was,
by [Resumable Uploads for HTTP](https://datatracker.ietf.org/doc/draft-ietf-httpbis-resumable-upload/),
of which this `PUT` is the start. `/info` then says `resumable`. The upload's URL
MUST be one nobody can guess, and is all it takes to go on: a token would expire
first. The answer to the whole is as above.

## 4. Keeping files without sending them

`POST /files` names files to keep, 1 to 1,000, and says which of them have to be
sent. An app does it before it uploads, to put files on a second server, and to
publish a site of which few files changed:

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
| `from` | no | Where the server may get those it lacks: 1 to 8 URLs to put a hash in, as a site's `mirrors` ([Mirrors](../kinds/site.md#mirrors)) |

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
| `kept` | The server has it, and keeps it for the identity now |
| `fetching` | The server is getting it from one of `from`. Ask again, without `from`, after a few seconds |
| `missing` | The server doesn't have it, and isn't getting it: upload it (§3) |
| `refused` | It wouldn't take it, for the reason in `error`, a code as an upload's (§3) |

- **It takes no more than the CID**, as anyone who knows that can read the file
  already.
- A file that is refused doesn't stop the others.
- If the server has the file, and it isn't of that `size`, it's `refused`, as
  `invalid`.
- `missing` reserves nothing. The upload may still be refused.

**Fetching.** A server MAY ignore `from`. One that fetches:

- MUST NOT connect to private or loopback addresses, after a redirect either,
  nor to anything but `https`.
- MUST stop at `size`, and check the CID.
- Tries each of `from` in order. If none has the file, it's `missing` when asked
  for again.
- MAY forget what it was getting when it restarts, so that it's `missing`.

## 5. Listing

`GET /files` lists what the server keeps for the identity that asks, the latest
first:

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
| `files` | A page of them, of the server's choice of length |
| `next` | Where the next page starts: `GET /files?after=<next>`. Absent on the last. It's made of unreserved characters |
| `used` | Bytes of all that's kept for the identity |
| `quota` | The most the server keeps for it. Absent: it doesn't say |

- **Nobody can list another's files.** It needs a token, and the list is of its
  `author`.
- Its answers MUST have `Cache-Control: no-store`.

## 6. Deleting

`DELETE /files/<cid>` answers `204`, or `not-found` if the file isn't kept for
the identity. Whoever else keeps it still does. Once nobody does, the server
SHOULD stop giving it to anyone, and drop it.

- **Caches and other servers may still have it.** Clients SHOULD say so to
  whoever deletes something, as with records
  ([04 §5](04-versions.md#5-deletion)).
- **Deleting a record doesn't delete its files**, and nor does an erasure
  ([04 §5.1](04-versions.md#51-deleting-everything)). A client SHOULD delete
  those that nothing else of the user's names, and with an erasure, all that §5
  lists.
- A server MAY drop a file, or refuse one, for reasons of its own, such as the
  law. It answers `not-found` to readers and `blocked` to uploaders.

## 7. What it says of itself

`GET /info` is as a relay's ([10 §1](10-policy.md#1-relay-information)), with a
member `files`:

```json info
{
  "name": "Example Files",
  "operator": "did:key:uoCQVf6g…tppw",
  "terms": "https://files.example.com/terms",
  "publish": [{ "where": { "kind": "<key>" } }],
  "files": { "maxBytes": 104857600, "types": ["image/*", "video/*"], "restricted": true, "keep": 365 }
}
```

| Member | Meaning | Absent |
| --- | --- | --- |
| `maxBytes` | The largest file it takes, at least 16,777,216 | 16,777,216 (16 MiB) |
| `types` | The media types it takes, by an upload's `Content-Type`, each whole or with `*` after the `/`. Those it fetches (§4) go by what they come with | all |
| `restricted` | Whether only those it lets in may upload | `false` |
| `keep` | Days it keeps a file after it's uploaded, at least, or `"forever"` | `"forever"` |
| `resumable` | Whether uploads can be resumed (§3) | `false` |

- `files` is there if it's a file server, and may be `{}`. Clients MUST ignore
  members of it that they don't know.
- One that isn't a relay takes only key records, as the `publish` above says.
- **Encrypted files are `application/octet-stream`**
  ([06 §3](06-encryption.md#3-encrypted-files)), so a server whose `types` don't
  have that takes none.
- After `keep`, uploading a file or keeping it again (§4) starts over.

## 8. Who may upload

A request that needs a token (§1) carries it as to any service
([09 §2](09-authentication.md#2-the-token)), and is refused as
[09 §5](09-authentication.md#5-refusals) says: a missing key record gets `401`
too, not a relay's `409`. `keys` is the server's own base URL, and the body is an
error as in [07 §1.6](07-relays.md#16-errors), with the same code.

It names these operations ([09 §8](09-authentication.md#8-operations)):

| Operation | Requests |
| --- | --- |
| `file-upload` | `PUT /files/<cid>`, `POST /files` |
| `file-list` | `GET /files` |
| `file-delete` | `DELETE /files/<cid>` |

- **One token does for many files**, for up to 10 minutes: an album is one
  signature.
- **A token can be for one file**, bound to its request
  ([09 §4](09-authentication.md#4-one-request)). The `cid` there is the one in
  the path, unless the file is empty.
- A file is its uploader's by the token's `author`, not its key, so it stays
  theirs when they change keys.
- **Challenges:** a server MAY ask for one as a relay does
  ([10 §2](10-policy.md#2-challenges)), such as a page to pay on.

## 9. What clients do

**Where files go** is in the user's `homes` record, as `files`, 1 to 3 file
servers ([11 §1](11-homes.md#1-the-homes-record)). To upload to them:

1. Ask the first to keep the file (§4), and upload it if it's `missing`. If it's
   refused, go on to the next.
2. Publish the record, with the file's URL there: `<base URL>/files/<cid>`, and
   SHOULD add the extension of its `type`, the first if §2.1 has two. Not if it's
   encrypted ([06 §3](06-encryption.md#3-encrypted-files)).
3. Ask each of the others to keep it, `from` the first, and upload it to those
   that don't fetch it.

In that order, no reader finds a record whose file isn't there yet.

- A user without `files` uploads where the app suggests, and the client SHOULD
  offer to add that to their homes.
- **Finding a file whose URL is dead:** its author's `files`, in order, each at
  `/files/<cid>`, with an extension as in 2. That's for authors of the record that names it, not for who
  first uploaded it.
- **To move**, ask the new server to keep all that the old one lists (§5), `from`
  the old one, then publish the new `homes`. Records still name the old URL, and
  readers find the file by the new.

**Files in private messages** would tell the server who sends them. A client
SHOULD upload those of rooms ([Room](../kinds/room.md)) as an identity made for
that server, as it does for relays
([10 §3](10-policy.md#3-identities-for-one-relay)), if the server lets it. It MAY
make that identity's keys from a secret that `derive` gives it
([13 §3.5](13-signers.md#35-derive)), so that the user's other devices, with the
same app, can list and delete the files.

## 10. Security considerations

- **A server can't change a file unnoticed**, but only if the reader checks its
  CID. That takes the whole file: part of a video can't be checked by itself,
  unless it's encrypted, where each chunk is
  ([06 §3](06-encryption.md#3-encrypted-files)).
- **It sees who reads what**: network addresses, and which files are fetched
  together. Clients SHOULD NOT send it a `Referer`.
- **It's asked to fetch URLs that strangers give** (§4), so where it may connect
  matters, and how much it fetches at once for one identity.
- **Anyone can read all it has**, if they know the CID. A CID can't be guessed,
  but whoever has the same file knows it, and can ask with `HEAD` whether the
  server has it. An encrypted file has a secret of its own, so nobody else has
  the same.
- **A stolen signing key** can delete files, if it may sign `auth` records for
  the server. An app that only uploads SHOULD ask for `file-upload` alone.
