# Site

A static website is a record that names a **manifest** by its CID.
The manifest lists the site's files: the path, CID, size and type of each.
The record stays small however large the site is, and one signature covers
all of it.

```diagram site
site record ──CID──▶ manifest ──CIDs──▶ files
```

The record is on relays. The manifest and the files are on its
mirrors ([below](#mirrors)).

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<site>",
  "slot": "blog",
  "published": "2026-12-23T12:00:00.000Z",
  "updated": "2026-12-23T12:00:00.000Z",
  "body": {
    "manifest": { "cid": "bafkrei…", "size": 4210 },
    "mirrors": ["https://files.example.com/files/{cid}", "https://ipfs.example/ipfs/{cid}"],
    "title": "Notes on signatures",
    "summary": "What it takes to sign things for good.",
    "icon": {
      "url": "https://files.example.com/files/bafkrei…", "type": "image/webp", "cid": "bafkrei…", "size": 9120, "width": 192, "height": 192,
      "thumbhash": "1QcSHQRnh493V4dIh4eXh1h4kJUI", "alt": "A fountain pen"
    },
    "source": "https://git.example/notes"
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `manifest` | object | yes | The manifest's `cid`, and its `size` in bytes, exactly ([The manifest](#the-manifest)) |
| `mirrors` | `array` of `string` | yes | Where its manifest and files are, 1 to 8 URLs to put a hash in, the best first ([Mirrors](#mirrors)) |
| `title`, `summary` | `string` | no | As in [Shared fields](fields.md) |
| `icon` | `avatar` | no | Its picture, to show without opening it ([Media and emoji](media.md)) |
| `source` | `url` | no | Where its source code is: a repository or an archive |
| `copiedFrom` | URI | no | The site this one began as a copy of, by its URI ([02 §5.2](../spec/02-records.md#52-referring-to-things)) |

Its slot says which of its author's sites it is:

| Slot | Site |
| --- | --- |
| `""` | The author's main site |
| Lowercase words joined by hyphens, at most 64 characters: `blog`, `my-game` | Another of their sites, by name |

- **A key can be limited to one site** ([01 §4.1](../spec/01-keys.md#41-limited-keys)),
  so what publishes it can do nothing else but upload its files:

```json signing-key.body.allow
[
  { "kind": "<site>", "slot": "blog" },
  { "kind": "<auth>", "body.url": "https://files.example.com/", "body.kinds": { "$only": ["<file-upload>"] } }
]
```

## Queries

| Finds | Query |
| --- | --- |
| Someone's sites | `{"kind": <site>, "author": <them>}` |
| Sites with exactly the same files | `{"kind": <site>, "body.manifest.cid": <CID>}` |
| Copies of a site | `{"kind": <site>, "body.copiedFrom": <its URI>}` |

## The manifest

A JSON object, in canonical form
([05 §1](../spec/05-encoding.md#1-json-and-canonical-form)). Its CID is that
of its bytes ([05 §2](../spec/05-encoding.md#2-hashing)), so the same files at
the same paths always have the same one. Shown here with spaces:

```json site-manifest
{
  "files": {
    "/about": { "cid": "bafkreiguhwrlfqb6khgozgqyc34fik4elql463dv2cs4hejfv7rvdm4kgm", "size": 2210, "type": "text/html" },
    "/assets/app.js": { "cid": "bafkreibpnt5kolzu4xqccxa3ywiul4s5s6gplggciipkkamlddm5hq3frq", "size": 183204, "type": "text/javascript" },
    "/index.html": { "cid": "bafkreif64jqbahyzjuwlagzsvwi67o2c6a33qca4jh35dkuwnrbv7u75h4", "size": 4120, "type": "text/html" }
  }
}
```

| Member | Required | Meaning |
| --- | --- | --- |
| `files` | yes | At least one file, by path |

Each file has all of:

| Member | Meaning |
| --- | --- |
| `cid` | The CID of its bytes, well-formed ([05 §2](../spec/05-encoding.md#2-hashing)) |
| `size` | Bytes, exactly; may be `0` |
| `type` | Media type, lowercase, without parameters, ≤ 255 characters, as a `file`'s ([Media and emoji](media.md)). Text (`text/…`) is UTF-8 |

**Paths** are `/` and one or more segments joined by `/`:

- No segment is empty, `.` or `..`, so no path ends in `/`.
- They are written as they read, not percent-encoded: `/über uns.html`.
- They have no control characters (U+0000–U+001F, U+007F) or `\`.
- They compare as strings, by case too. They SHOULD be in Unicode's
  [NFC](https://www.unicode.org/reports/tr15/).

A manifest that breaks these rules is **invalid**, and nothing of it is shown.
Members this section doesn't name are allowed, at its top and in each file,
and MUST be ignored, so later versions can add some.

Relays can't check a manifest: a record whose manifest is invalid or missing
is still valid.

## Mirrors

A **mirror** is anywhere that gives a site's files by their hashes. Each of
`mirrors` is an `https:` URL with one variable, after its host. With the
variable replaced, it's where that mirror has the file:

| Variable | Replaced by | Such as |
| --- | --- | --- |
| `{sha256}` | The SHA-256 in the file's CID, in lowercase hex | [Blossom](https://github.com/hzrd149/blossom/blob/master/buds/01.md): `https://blossom.example/{sha256}` |
| `{cid}` | The file's CID, as the manifest has it | A relay that stores files ([14](../spec/14-files.md)): `https://files.example.com/files/{cid}`. An IPFS gateway: `https://ipfs.example/ipfs/{cid}` |

These are URI templates ([RFC 6570](https://www.rfc-editor.org/rfc/rfc6570)),
of which nothing else is allowed.

- Each SHOULD have the manifest and every file, so one that answers is enough.
- Browsers need the mirror to allow requests from other origins
  ([CORS](https://fetch.spec.whatwg.org/#http-cors-protocol)).
- IPFS has a file by this CID only if it was added as a single block, and many
  gateways and peers take none over 2 MiB.

## Fetching

Clients try `mirrors` in order, and go on to the next if one fails or sends
the wrong bytes. If none has a file, they MAY get it from anywhere else that
does, by its CID.

1. **Stop at `size`.** Clients MUST NOT read more of a manifest or file than
   its `size`. One of another length is wrong.
2. **Check the CID.** Clients MUST check that the bytes have the `cid` named
   before using them. They MAY show an image, or play a sound or video, as it
   arrives, and MUST stop if it turns out wrong.
3. **Believe the manifest.** A file's type is its `type`, whatever the mirror
   says.

A file whose CID is of a type the client doesn't support can't be checked, so
it is missing.

Clients MUST accept manifests of up to 16 MiB (16,777,216 bytes), which is
over 100,000 files. They MAY refuse larger ones.

## Paths

To answer a request for a path in a site, leave out any query and fragment,
percent-decode it once as UTF-8, and take the first of these that applies:

| If | Answer |
| --- | --- |
| `files` has the path | that file, `200` |
| It ends in `/`, and `files` has it with `index.html` added | that file, `200` |
| It doesn't end in `/`, and `files` has it with `/index.html` added | a redirect to the path as requested with `/` added, keeping the query, `308` |
| `files` has `/_redirects`, and one of its rules matches | what the rule says ([Redirects](#redirects)) |
| Otherwise | `404`, with no file |

A path that isn't valid percent-encoded UTF-8 is not found, `404`, with no
file.

Statuses are HTTP's; a client that shows sites without HTTP does the same.
A file that is listed but can't be fetched is an error, not an unknown path.

## Redirects

A site says how to answer paths it has no file for in a file at `/_redirects`,
as IPFS gateways read it
([Web Redirects File](https://specs.ipfs.tech/http-gateways/web-redirects-file/)).
Its rules never apply to a path the rows above them answer.

```
# from             to                      status
/old               /new                    308
/posts/:year/:slug /articles/:slug-:year
/docs/*            https://docs.example/:splat 302
/shop/*            /closed.html            410
/*                 /index.html             200
```

It is UTF-8, of at most 64 KiB (65,536 bytes), with one rule a line: `from`,
`to` and optionally a status, separated by spaces or tabs. Lines end in LF or
CRLF. Empty lines, and lines that start with `#`, are skipped, after any spaces
and tabs before them. The first rule that matches is used, and no other.

**`from`** is a path. It matches a path with the same segments, both
percent-decoded, ignoring one `/` at the end of either.

- A segment `:name` matches any one segment that isn't empty. Names are a
  letter, then letters, digits and `_`. None is given twice, or is `splat`.
- `*`, only as the last segment, matches all that's left, slashes included:
  `/docs/*` matches `/docs/a` and `/docs/a/b`, but not `/docs`.

**`to`** is a path in the site, if it starts with `/`, or an `http:`, `https:`,
`ipfs:` or `ipns:` URL. In it, `:name` and `:splat` stand for what `from`
matched, each segment percent-encoded as in
[08 §1](../spec/08-queries.md#1-a-query). Names `from` doesn't have are left as they
are. A path in the site stays in it: once `.` and `..` are resolved, several
`/` at its start are written as one.

| Status | Answer |
| --- | --- |
| `301` (if none is given), `302`, `303`, `307`, `308` | a redirect to `to` |
| `200` | the file at `to`, at the address asked for |
| `404`, `410`, `451` | the file at `to`, with that status |

- **For a file**, `to` is a path in the site, and its query and fragment are
  ignored. It is looked up in `files`, also with `index.html` added if it ends
  in `/`, but not in the rules again. If it isn't there, the answer has no
  file, and its status is `404` for a `200` rule.
- **A redirect keeps the query asked with.** It is added to that of `to`, whose
  parameters of the same names are left out.
- **A file that breaks these rules** has no rules: a path that comes to it is
  an error, `500`, so its author notices. That includes other statuses, and
  statuses with `!`.

| For | Rule |
| --- | --- |
| A site that routes in the browser | `/* /index.html 200` |
| A page for paths that aren't found | `/* /404.html 404` |

There is no such page without a rule: a file at `/404.html` is a file like any
other.

## Showing a site

A site is someone else's code.

- **Each address is its own origin.** Clients MUST keep a site's storage,
  cookies and permissions apart from every other site's, its author's others
  included, and from their own. A new version of a site keeps them.
- A site gets nothing of the reader's identity unless they allow it, as for
  any app ([12](../spec/12-signers.md)).
- Clients SHOULD load a page and all it needs from one manifest, even if a new
  version arrives meanwhile, so old and new files don't mix.

## Links

A [link](../spec/02-records.md#53-links) to a site leads to its front page. One to
another page has it in `path`, with its query and fragment if it has them:

```uri
ankh:did:key:uoCQVf6g…tppw/<site>/blog?relay=https://relay.example.com/&path=/about
```

- `path` starts with `/`, and is percent-encoded as any parameter is. A client ignores
  one that doesn't, and opens the front page.
- Within a site, pages link to each other by path, as on any website.

## Publishing

1. Upload the files, then the manifest, to each of `mirrors`. A relay says
   which it lacks ([14 §4](../spec/14-files.md#4-keeping-files-without-sending-them)).
   The manifest's type is `application/json`.
2. Publish the record, with the manifest's CID and size.

In that order, no reader finds a site whose files aren't there yet.

- **To update a site**, publish a new version at its address. Files that
  didn't change keep their CIDs, and needn't be sent or fetched again.
- **To go back**, publish a version that names the old manifest.
- **A version's name is its manifest's CID**, which never means anything else.
  Keep its manifest and files to keep it. Relays that keep versions
  ([04 §2](../spec/04-versions.md#2-storing-versions)) show which
  the author published, and when.
- **To copy a site**, publish a record of your own that names the same
  manifest, with `copiedFrom`, and SHOULD put the files on mirrors you chose.
- **Deleting the record** ([04 §5](../spec/04-versions.md#5-deletion)) takes the site
  down, but not its files from their mirrors.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "site",
  "slot": { "type": "string", "max": 64, "pattern": "([a-z0-9]+(-[a-z0-9]+)*)?" },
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
      "manifest": {
        "type": "object",
        "fields": {
          "cid": { "type": "cid", "index": ["exact"] },
          "size": { "type": "integer", "min": 1 }
        },
        "required": ["cid", "size"]
      },
      "mirrors": { "type": "array", "of": { "type": "string", "max": 2048, "pattern": "https://[a-z0-9.\\-]+(:[0-9]+)?/[!$-z|~]*\\{(cid|sha256)\\}[!$-z|~]*" }, "min": 1, "max": 8, "unique": true },
      "title": { "type": "string", "min": 1, "max": 256, "index": ["autocomplete", "text"] },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "icon": { "type": "ref", "to": "avatar" },
      "source": { "type": "url", "max": 2048 },
      "copiedFrom": { "type": "url", "max": 2048, "index": ["exact"] }
    },
    "required": ["manifest", "mirrors"]
  }
}
```
