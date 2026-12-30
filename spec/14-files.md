# 14 Files

Records name pictures, videos and other files by URL, with their CID. A relay
may store those too. It keeps their bytes, gives them to anyone by their CID, and
never changes them.

```diagram files
app ── uploads a file ──▶ relay ── sends it, by its CID ──▶ readers
```

Reading needs no relay in particular: a file is the same wherever it's
from, and whoever has its CID can check it.

## 1. Relays that store files

A relay stores records, files or both. **It SHOULD store both**, so that people have
one place for all that they publish. Which it does is in its `/info` (§7).

A relay that stores files MUST serve all of these, beside what
[07 §1.2](07-relays.md#12-endpoints) lists:

| Method | Path | Token | Does |
| --- | --- | --- | --- |
| `GET`, `HEAD` | `/files/<cid>` | none | Gives a file (§2) |
| `PUT` | `/files/<cid>` | `file-upload` | Uploads one (§3) |
| `POST` | `/files` | `file-upload` | Keeps files without sending them (§4) |
| `GET` | `/files` | `file-list` | Lists the identity's files (§5) |
| `DELETE` | `/files/<cid>` | `file-delete` | Keeps one no longer (§6) |

All of [07 §1](07-relays.md#1-http) holds for them, but a file's own bytes link to no
schema, and are compressed only as §2 says. A relay that stores no files
still gives the definitions of kinds at `/files/<cid>.json`, as each is a file whose
CID is the kind ([07 §4.1](07-relays.md#41-serving-definitions)). It answers
`unsupported` to the rest.

**A file is kept for identities.** Whoever uploads one keeps it there, and so
may others, each for themselves. The relay has the bytes once.

- **Its name is its CID**, which MUST be supported
  ([05 §2](05-encoding.md#2-hashing)): `unsupported` if it's only well-formed,
  `invalid` if it isn't that. Nothing may follow it in the URL but, to read it, an
  extension (§2.1), nor a query string: that's `invalid` too.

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

- **Anyone may read any file.** A relay MUST NOT ask for a token, and ignores
  one that is sent. What isn't for everyone is encrypted
  ([06 §3](06-encryption.md#3-encrypted-files)).
- It MUST answer `HEAD`, and `Range` of one range
  ([RFC 9110 §14](https://www.rfc-editor.org/rfc/rfc9110#section-14)), so that a
  player can seek. `ETag` is the CID, and `If-None-Match` gets `304`.
- **Compression:** a relay MAY compress a file for whoever's `Accept-Encoding`
  allows it. `ETag` then starts with `W/`, as a range of the file can't go on
  from those bytes, and ranges themselves are never compressed.
- **The bytes never change**, so answers can be cached for good, as above. A
  relay MUST NOT resize, convert or strip a file.
- **`Content-Type` is what the extension says** (§2.1). Without one that's listed
  there, it's what the file's own bytes show, if the relay can tell, or else
  `application/octet-stream`:
  - A relay SHOULD tell the types of that table that start with bytes of their own,
    such as `image/png`. It MUST NOT give any type that isn't in the table.
  - It MUST NOT be what an uploader said.
- Only the CID is sure. Clients go by the type in the record, and by its `size`
  ([Media and emoji](../kinds/media.md#reading)).
- **A file is someone else's**, and may be a web page. Every answer with one
  MUST have the last three headers above, so that a browser that opens it runs
  no script in the relay's origin.
- A file it doesn't have is `not-found`. That MUST NOT be cached for more than a
  minute, as it may be uploaded yet. A relay MUST NOT look for it elsewhere.

### 2.1 Extensions

`GET` and `HEAD` also take a file's CID with an extension: a `.`, and 1 to 8 of
`a`–`z` and `0`–`9`. One in this table says what `Content-Type` the answer MUST
have, whatever the bytes show:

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

- **Any other changes nothing**: the answer is as without it. A relay MUST NOT
  give it a meaning of its own.
- The rest of the answer is the same with any extension, `ETag` too. The relay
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
| `too-large` | It's over `maxBytes` (§7), or more than the relay keeps for the identity |
| `refused` | It's of a type the relay doesn't take (§7) |
| `restricted` | The relay doesn't let the identity upload |
| `blocked` | The relay won't have this file |

- **The relay MUST check the CID** before it answers `201`, or gives the file
  to anyone.
- A file may be empty.
- **Clients SHOULD ask first** (§4), which costs a small request. A relay may
  have the file already, and one that refuses an upload in the middle often
  can't tell a browser why.
- Clients SHOULD send `Content-Length`, and a relay MAY refuse an upload
  without it, with `411`.
- **What a token is good for is checked as the upload starts.** One that expires
  before it's done is still good for it.
- **The upload's `Content-Type` says only whether the relay takes it** (§7). The
  relay keeps it for nothing else.
- `type` is what the file is read as without an extension (§2), so it may not be
  what was sent.
- `uploaded` is when the file was first kept for the identity.

**Resuming:** a relay MAY let an upload that broke off go on from where it was,
by [Resumable Uploads for HTTP](https://datatracker.ietf.org/doc/draft-ietf-httpbis-resumable-upload/),
of which this `PUT` is the start. `/info` then says `resumable`. The upload's URL
MUST be one nobody can guess, and is all it takes to go on: a token would expire
first. The answer to the whole is as above.

## 4. Keeping files without sending them

`POST /files` names files to keep, 1 to 1,000, and says which of them have to be
sent. An app does it before it uploads, to put files on a second relay, and to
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
| `from` | no | Where the relay may get those it lacks: 1 to 8 URLs to put a hash in, as a site's `mirrors` ([Mirrors](../kinds/site.md#mirrors)) |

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

- **It takes no more than the CID**, as anyone who knows that can read the file
  already.
- A file that is refused doesn't stop the others.
- If the relay has the file, and it isn't of that `size`, it's `refused`, as
  `invalid`.
- `missing` reserves nothing. The upload may still be refused.

**Fetching.** A relay MAY ignore `from`. One that fetches:

- MUST NOT connect to private or loopback addresses, after a redirect either,
  nor to anything but `https`.
- MUST stop at `size`, and check the CID.
- Tries each of `from` in order. If none has the file, it's `missing` when asked
  for again.
- MAY forget what it was getting when it restarts, so that it's `missing`.

## 5. Listing

`GET /files` lists what the relay keeps for the identity that asks, the latest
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
| `files` | A page of them, of the relay's choice of length |
| `next` | Where the next page starts: `GET /files?after=<next>`. Absent on the last. It's made of unreserved characters |
| `used` | Bytes of all that's kept for the identity, and maybe of what it deleted lately (§6) |
| `quota` | The most the relay keeps for it. Absent: it doesn't say |

- **Nobody can list another's files.** It needs a token, and the list is of its
  `author`.
- Its answers MUST have `Cache-Control: no-store`.

## 6. Deleting

`DELETE /files/<cid>` answers `204`, or `not-found` if the file isn't kept for
the identity. Whoever else keeps it still does. Once nobody does, the relay
SHOULD stop giving it to anyone.

**Whoever deleted a file can have it kept again for 30 days**, by asking for that (§4)
without uploading it, as a thief may have deleted it with their key. So a relay MUST have
the file until then, and SHOULD then drop it, unless someone keeps it.

- To anyone else it's as if the relay hadn't got it: it's `not-found`, or `missing`.
- It MAY count toward what the relay keeps for the identity until then, in `used` too
  (§5).
- An erasure ([04 §5.1](04-versions.md#51-deleting-everything)) that the relay takes ends
  it: the relay MUST drop what its author had deleted, unless someone else keeps it. So who
  wants all gone at once SHOULD delete the files, and then publish the erasure.
- **Caches and other relays may still have it.** Clients SHOULD say so to
  whoever deletes something, as with records
  ([04 §5](04-versions.md#5-deletion)).
- **Deleting a record doesn't delete its files**, and nor does an erasure
  ([04 §5.1](04-versions.md#51-deleting-everything)). A client SHOULD delete
  those that nothing else of the user's names, and with an erasure, all that §5
  lists.
- A relay MAY drop a file, or refuse one, for reasons of its own, such as the
  law, and at once. It answers `not-found` to readers and `blocked` to uploaders.

## 7. What it says of itself

A relay that stores files has a member `files` in its `/info`
([10 §1](10-policy.md#1-relay-information)), which may be `{}`:

```json info
{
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
| `resumable` | Whether uploads can be resumed (§3) | `false` |

Which records it takes is in `publish`, as for any relay
([10 §1.1](10-policy.md#11-which-records-it-takes)). One for files alone takes only
key records, by which it checks tokens:

```json info
{
  "name": "Example Files",
  "publish": [{ "where": { "kind": "<signing-key>" } }],
  "files": {}
}
```

- Such a relay leaves out most of what others do
  ([07 §5.1](07-relays.md#51-relays-for-files-alone)).
- Between the two are others, such as one for files and profiles.
- Clients MUST ignore members of `files` that they don't know.
- **Encrypted files are `application/octet-stream`**
  ([06 §3](06-encryption.md#3-encrypted-files)), so a relay whose `types` don't
  have that takes none.
- After `keep`, uploading a file or keeping it again (§4) starts over.

## 8. Who may upload

A request that needs a token (§1) carries it as any to a relay does, and is refused
in the same way ([09 §7](09-authentication.md#7-relays)). Without one, it gets
`auth-required`. These are the operations
([09 §8](09-authentication.md#8-operations)):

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
- **Challenges:** a relay MAY ask for one ([10 §2](10-policy.md#2-challenges)),
  such as a page to pay on.

## 9. What clients do

**Files go to the user's homes** ([11 §1](11-homes.md#1-the-homes-record)): each file
SHOULD be on every one that stores files, as its `/info` says, and takes this one. One is
enough to publish. To upload to them:

1. Ask the first to keep the file (§4), and upload it if it's `missing`. If it's
   refused, go on to the next.
2. Publish the record, with the file's URL there: `<base URL>/files/<cid>`, and
   SHOULD add the extension of its `type`, the first if §2.1 has two. Not if it's
   encrypted ([06 §3](06-encryption.md#3-encrypted-files)).
3. Ask each of the others to keep it, `from` the first, and upload it to those
   that don't fetch it.

In that order, no reader finds a record whose file isn't there yet.

- If none of a user's homes stores files, they upload where the app suggests, and the
  client SHOULD offer to make that a home, if there's room for one.
- **Finding a file whose URL is dead:** ask the homes of the author of the record that
  names it, in order, each at `/files/<cid>`, with an extension as in 2. One that
  hasn't got it, or stores no files, says so at once, so readers needn't ask for
  `/info`. Not every home has every file: one may have been full, or not have taken
  its type.
- **To move**, ask the new relay to keep all that the old one lists (§5), `from`
  the old one, then publish the new `homes` record. Records still name the old URL, and
  readers find the file by the new. Do the same, without a new record, once a home
  starts to store files.

**Files in private messages** would tell the relay who sends them. A client
SHOULD upload those of rooms ([Room](../kinds/room.md)) as an identity made for
that relay ([10 §3](10-policy.md#3-identities-for-one-relay)), if the relay lets it. It MAY
make that identity's keys from a secret that `derive` gives it
([12 §3.5](12-signers.md#35-derive)), so that the user's other devices, with the
same app, can list and delete the files.

## 10. Security considerations

- **A relay can't change a file unnoticed**, but only if the reader checks its
  CID. That takes the whole file: part of a video can't be checked by itself,
  unless it's encrypted, where each chunk is
  ([06 §3](06-encryption.md#3-encrypted-files)).
- **It sees who reads what**: network addresses, and which files are fetched
  together. Clients SHOULD NOT send it a `Referer`.
- **It's asked to fetch URLs that strangers give** (§4), so where it may connect
  matters, and how much it fetches at once for one identity.
- **Anyone can read all it has**, if they know the CID. A CID can't be guessed,
  but whoever has the same file knows it, and can ask with `HEAD` whether the
  relay has it. An encrypted file has a secret of its own, so nobody else has
  the same.
- **A stolen signing key** can delete files, if it may sign `auth` records for
  the relay. An app that only uploads SHOULD ask for `file-upload` alone.
