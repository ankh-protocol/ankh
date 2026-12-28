# Container image

What a name and tag of a container's image, such as `lantern:1.4.0`, stand for.
It names the image's manifest by its CID, in the format of the
[Open Container Initiative](https://github.com/opencontainers/image-spec) (OCI),
which Docker, Podman and Kubernetes use. The manifest and the layers are files on
any file server ([15](../spec/15-files.md)), exactly as they are. No registry is
needed.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<container-image>",
  "slot": "bafkreid2n…8r4q",
  "published": "2026-12-20T10:00:00.000Z",
  "updated": "2026-12-20T10:00:00.000Z",
  "body": {
    "name": "lantern",
    "tag": "1.4.0",
    "manifest": { "cid": "bafkrei…", "size": 856, "type": "application/vnd.oci.image.index.v1+json" },
    "mirrors": ["https://files.example.com/files/{cid}", "https://files.example.org/files/{cid}"],
    "summary": "Read and write posts, by a warm light.",
    "source": "https://git.example/lantern"
  },
  …
}
```

The slot is made `from` the name and the tag
([03 §3.2](../spec/03-definitions.md#32-slot)), so each tag of an author's is one
record, and whoever knows both knows its address. Pushing to a tag again edits it.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | yes | What the image is called, as in a registry: lowercase, and may have `/`, as in `tools/lantern` |
| `tag` | `string` | yes | Which of its images this is: a version, or `latest` |
| `manifest` | object | yes | The manifest's `cid`, its `size` in bytes, exactly, and its media `type` ([The manifest](#the-manifest)) |
| `mirrors` | `array` of `string` | yes | Where the manifest and all that it names are, 1 to 8 URLs to put a hash in, the best first ([Mirrors](site.md#mirrors)) |
| `summary` | `string` | no | What it does, in a sentence or two |
| `source` | `url` | no | Where its source code is: a [Repository](repository.md)'s address, or a web page |

- What programs need to run it, such as its command and its ports, is in its
  configuration, which the manifest names. The record doesn't repeat it.
- **In a space** ([12](../spec/12-spaces.md)), only members read the record. Its
  files are open to anyone who has their CIDs, so an image MUST NOT hold what is
  secret.

## Digests and CIDs

OCI names each file by its **digest**, which is the SHA-256 that a CID has
([05 §2](../spec/05-encoding.md#2-hashing)), written another way:

```
sha256:7c02…   the hash, in lowercase hex
bafkrei…       b, and in base32: 01 55 12 20, and the hash
```

So either gives the other, and nothing in an image has to change. A digest by
another hash function, such as `sha512:…`, has no CID that this version supports,
and an image with one can't be fetched by it.

## The manifest

| `type` | Is | Names |
| --- | --- | --- |
| `application/vnd.oci.image.index.v1+json` | An index: one image for each platform | `manifests` |
| `application/vnd.docker.distribution.manifest.list.v2+json` | The same, in Docker's older format | `manifests` |
| `application/vnd.oci.image.manifest.v1+json` | One image | its `config` and `layers` |
| `application/vnd.docker.distribution.manifest.v2+json` | The same, in Docker's older format | its `config` and `layers` |

What's in them is OCI's to say
([index](https://github.com/opencontainers/image-spec/blob/main/image-index.md),
[manifest](https://github.com/opencontainers/image-spec/blob/main/manifest.md)).
Each file that one names has a `mediaType`, a `digest` and a `size`.

- **Its bytes are what counts.** Tools write the JSON as they like, not in
  canonical form, and writing it again would change its digest.
- **A manifest is refused** if it has both `manifests` and a `config` or
  `layers`, or a `mediaType` that isn't what it's named as. Two programs could
  otherwise read it as two different images.
- Clients MUST accept manifests of up to 4 MiB (4,194,304 bytes), as registries
  do, and SHOULD refuse larger ones.
- A record or a manifest whose type a client doesn't know is one that it can't
  use, not an invalid one. In an index, it leaves those out.

Relays can't check a manifest: a record whose manifest is refused or missing is
still valid.

## Naming an image

| Written | Names |
| --- | --- |
| `ankh://heidi@heidi.example/lantern:1.4.0` | The image by that name and tag, of whoever has that name on the domain ([Names](account.md#names)). `ankh://heidi.example/lantern` is by the domain's own name, `_`, and the tag `latest` |
| That, and `@sha256:7c02…` | Only the manifest with this digest, whatever a tag names now |
| The record's address, or a link to it ([02 §5.3](../spec/02-records.md#53-links)) | The same as its name and tag |

**A tag moves, and a digest doesn't.** What runs for others SHOULD name the
digest, and be changed to the next on purpose.

A name's domain is only asked who its owner is. It isn't a registry, so other
programs can't pull by these names yet. What has pulled an image gives it to them
under a name of its own.

## Pulling

1. **Get the record** from the author's homes ([11](../spec/11-homes.md)), and take
   the current one. A client MUST NOT go back: one with an earlier `updated` than it
   has seen is refused, or a relay could hide a fix.
   With a digest, any record of the author's with that `name` will do, for its
   `mirrors`: first one whose `manifest` it is, then the others.
2. **Fetch the manifest** from `mirrors` ([Fetching](site.md#fetching)), and check
   its CID. From an index, take the image for the platform that it's to run on, the
   first if there are several, and fetch its manifest too.
3. **Fetch the configuration and the layers**, those that it doesn't have. Layers are
   shared between images, so most of an update is often there already.
4. **Check each**: clients MUST NOT read more of a file than its `size`, or unpack
   one that doesn't have its digest.

The author's signature covers the manifest's CID, and that every byte of the image.
So the servers it's from needn't be trusted, and it needs no other signature.

## Pushing

1. Upload the layers and the configuration, then the manifest, then the index, each
   with its `mediaType` as the type. A file server says which it lacks
   ([15 §4](../spec/15-files.md#4-keeping-files-without-sending-them)).
2. Publish the record, and say which version it `replaces`
   ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)), or `null` for a new tag.

In that order, nobody finds an image whose files aren't there yet.

- **Every mirror SHOULD have all of it**: each platform of an index, and layers
  that came with an image that this one is built on.
- **A layer is one file**, and can be far larger than the 16 MiB that every file
  server takes ([15 §7](../spec/15-files.md#7-what-it-says-of-itself)). A client
  SHOULD check `maxBytes` before it uploads anything. Several smaller layers can
  go where one large one can't.
- **Moving a tag** is an edit, so `published` stays, and `updated` says when. The
  old image's files stay on their servers until they're deleted, and SHOULD, for
  whoever names them by digest.
- **A key can be limited to one image** ([01 §4.1](../spec/01-keys.md#41-limited-keys)),
  so whatever builds it can do nothing else in its author's name:

```json key.body.allow
[
  { "kind": "<container-image>", "body.name": "lantern" },
  { "kind": "<auth>", "body.url": "https://files.example.com", "body.kinds": { "$all": ["<file-upload>"], "$not": { "$elemMatch": { "$nin": ["<file-upload>"] } } } }
]
```

`ankh-image` pushes and pulls images, from and to folders that Podman and others read
and write.

## An app in a container

An [App](app.md) says what a program is, and a [Release](release.md) has the files
of a version, notes and all. One that comes as a container has its manifests among
those files ([Files](release.md#files)), so a store finds it. The image's tags are
for whoever runs it, who asks for it by name.

## Queries

| Finds | Query |
| --- | --- |
| An image by its tag | `{"kind": <container-image>, "author": <them>, "body.name": "lantern", "body.tag": "1.4.0"}` |
| An image's tags | the same, without `body.tag` |
| Someone's images | `{"kind": <container-image>, "author": <them>}` |
| Which tags name a manifest now | `{"kind": <container-image>, "body.manifest.cid": <CID>}` |
| Images made from a repository | `{"kind": <container-image>, "body.source": <its address>}` |

The tags that were pushed last, first:

```json query
{
  "where": { "kind": "<container-image>", "author": "did:key:uoCQVf6g…tppw", "body.name": "lantern" },
  "sort": { "updated": -1 }
}
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "container-image",
  "slot": { "type": "cid", "from": ["body.name", "body.tag"] },
  "body": {
    "type": "object",
    "fields": {
      "name": { "type": "string", "max": 128, "pattern": "[a-z0-9]+((\\.|_|__|-+)[a-z0-9]+)*(/[a-z0-9]+((\\.|_|__|-+)[a-z0-9]+)*)*", "index": ["exact", "prefix"] },
      "tag": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9_][A-Za-z0-9_.\\-]*", "index": ["exact"] },
      "manifest": {
        "type": "object",
        "fields": {
          "cid": { "type": "cid", "index": ["exact"] },
          "size": { "type": "integer", "min": 1 },
          "type": { "type": "string", "max": 255, "pattern": "[a-z0-9!#$&^_.+\\-]+/[a-z0-9!#$&^_.+\\-]+" }
        },
        "required": ["cid", "size", "type"]
      },
      "mirrors": {
        "type": "array",
        "of": { "type": "string", "max": 2048, "pattern": "https://[a-z0-9.\\-]+(:[0-9]+)?/[!$-z|~]*\\{(cid|sha256)\\}[!$-z|~]*" },
        "min": 1,
        "max": 8,
        "unique": true
      },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "source": { "type": "url", "max": 2048, "index": ["exact"] }
    },
    "required": ["name", "tag", "manifest", "mirrors"]
  }
}
```
