# App

A program that people use: what it is, what it runs on, and which kinds it
opens. Its versions, and their files, are [App release](app-release.md)s.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<app>",
  "slot": "lantern",
  "published": "2026-09-02T08:00:00.000Z",
  "updated": "2026-12-20T10:15:00.000Z",
  "body": {
    "name": "Lantern",
    "summary": "Read and write posts, by a warm light.",
    "content": "## What it does\n\nLantern shows the people you follow, and **nothing else**.",
    "icon": {
      "url": "https://files.example.com/files/bafkrei…", "type": "image/webp", "cid": "bafkrei…", "size": 10244, "width": 256, "height": 256,
      "thumbhash": "1QcSHQRnh493V4dIh4eXh1h4kJUI", "alt": "A lit lantern"
    },
    "topics": ["social"],
    "url": "https://lantern.example/",
    "source": "https://git.example/lantern",
    "license": "AGPL-3.0-or-later",
    "builds": [
      { "type": "text/html" },
      { "type": "application/vnd.android.package-archive", "os": "android", "arches": ["aarch64"] },
      { "type": "application/vnd.flatpak", "os": "linux", "arches": ["x86_64", "aarch64"] }
    ],
    "opens": [
      { "kinds": ["<post>", "<comment>", "<profile>"], "url": "https://lantern.example/open?uri=" }
    ]
  },
  …
}
```

The slot is a name that its author chooses, as lowercase words joined by
hyphens. It never changes: the app's address is what people trust, and what
its releases and updates go by.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | yes | What it's called |
| `summary` | `string` | no | What it does, in a sentence or two |
| `content` | `string` | no | All about it, in [Markdown](fields.md#markdown) |
| `icon` | `avatar` | no | Its icon ([Media and emoji](media.md)) |
| `media` | `array` of `media` | no | Screenshots and videos of it, the best first ([Media and emoji](media.md)) |
| `topics` | `array` of `string` | no | What it's for: lowercase, no `#` |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as ([Labels](fields.md#labels)) |
| `url` | `url` | no | Its website, or the app itself if it runs in a browser: a web page, or a [Site](site.md)'s URI |
| `source` | `url` | no | Where its source code is: a repository or an archive |
| `license` | `string` | no | The license of its source, as an [SPDX expression](https://spdx.github.io/spdx-spec/v3.0.1/annexes/spdx-license-expressions/) |
| `builds` | `array` of builds | no | What it's made for ([below](#builds)) |
| `opens` | `array` of objects | no | Which kinds it opens, and how ([Opening records](#opening-records)) |

## Builds

`builds` has what the app is to be had as, so that a store for one system, or
one sort of package, finds it without reading its releases. A release's files
have the same members.

| Member | Type | Required | Meaning |
| --- | --- | --- | --- |
| `type` | `string` | yes | Media type, lowercase, without parameters: what sort of package or program it is |
| `os` | `string` | no | The system it runs on. Without it: any that opens the `type`, as with a browser's extension |
| `arches` | `array` of `string` | no | The processors it runs on. Without it: any |

Each has one name, whatever the system or the `type`:

| `os` | System |
| --- | --- |
| `android` | Android |
| `freebsd` | FreeBSD |
| `ios` | iOS and iPadOS |
| `linux` | Linux |
| `macos` | macOS |
| `windows` | Windows |

| `arches` | Processors | Also called |
| --- | --- | --- |
| `aarch64` | ARM, 64-bit | `arm64`, `arm64-v8a` |
| `armv7` | ARM, 32-bit | `armeabi-v7a`, `armv7l`, `armhf` |
| `riscv64` | RISC-V, 64-bit | |
| `x86` | Intel and AMD, 32-bit | `i386`, `i686` |
| `x86_64` | Intel and AMD, 64-bit | `amd64`, `x64` |

Others may be used. These types are common, and any other may be used too:

| `type` | Is |
| --- | --- |
| `text/html` | An app that runs in a browser, at the app's `url`. It needs no release |
| `application/vnd.android.package-archive` | Android, `.apk` |
| `application/vnd.flatpak` | Flatpak |
| `application/vnd.appimage` | AppImage |
| `application/vnd.debian.binary-package` | Debian, `.deb` |
| `application/x-rpm` | RPM |
| `application/x-executable` | A program for Linux or FreeBSD (ELF) |
| `application/x-apple-diskimage` | macOS, `.dmg` |
| `application/x-mach-binary` | A program for macOS (Mach-O) |
| `application/vnd.microsoft.portable-executable` | Windows, `.exe` |
| `application/x-msi` | Windows, `.msi` |
| `application/x-chrome-extension` | An extension for Chromium's browsers, `.crx` |
| `application/x-xpinstall` | An extension for Firefox, `.xpi` |
| `application/vnd.oci.image.manifest.v1+json` | A container's image ([Container image](container-image.md)) |
| `application/zip`, `application/gzip` | An archive, to unpack |

## Opening records

A client that meets a record it can't show can offer apps that can. Each of
`opens` says how one does it:

| Member | Type | Required | Meaning |
| --- | --- | --- | --- |
| `kinds` | `array` of `cid` | yes | The kinds it opens there |
| `url` | `url` | yes | What the record's URI is put at the end of. `https:` only |

The client puts the record's URI ([02 §5.1](../spec/02-records.md#51-a-records-uri))
at the end of `url`, percent-encoded as a query is
([08 §1](../spec/08-queries.md#1-a-query)), and opens the result:

```
https://lantern.example/open?uri=ankh%3Adid%3Akey%3AuoCQ1CJy…dKsw%2Fbafkrei…%2Fnhtbebcwhozq4
```

- An identity is opened as its [Profile](profile.md), by the app that opens
  that kind, with its DID as the URI.
- An app that is installed can open its own `https:` links on most systems, so
  one `url` does for the web and for phones.
- Clients MUST ignore an entry whose `url` isn't `https:`.
- They SHOULD show the app and the host before opening one that the user hasn't
  opened before. Anyone can publish an app that says it opens anything.

**What to offer:** apps that people the user follows have reacted to. Liking an
app is a [Reaction](reaction.md) to its address, so recommending one needs no
kind of its own.

## Naming the app in records

An app can put its address in the `client` of the records it makes
([02 §2.9](../spec/02-records.md#29-client)):

```json record
"client": "ankh:did:key:uoCQVf6g…tppw/<app>/lantern"
```

- Clients that show it use the `name` and `icon` of the app's own record, and
  SHOULD show nothing if there's none, or it's of another kind.
- An app without a record has no address to give, so it leaves `client` out.
- **To know which app wrote something**, a name isn't enough, as any app can give
  it. A key limited to records with this `client` does show that whatever holds
  the key says so in all it signs
  ([01 §4.1](../spec/01-keys.md#41-limited-keys)).

## Queries

| Finds | Query |
| --- | --- |
| Someone's apps | `{"kind": <app>, "author": <them>}` |
| Apps for Linux | `{"kind": <app>, "body.builds.os": "linux"}` |
| Apps to be had as a Flatpak | `{"kind": <app>, "body.builds.type": "application/vnd.flatpak"}` |
| Apps that open a kind | `{"kind": <app>, "body.opens.kinds": <the kind>}` |
| What was made with an app | `{"client": <its address>}` |
| What's said of an app | `{"kind": <comment>, "body.parent": <its address>}` |

Those for an AArch64 phone with Android, whether they say so or run on any
processor:

```json query
{
  "where": {
    "kind": "<app>",
    "body.builds": {
      "$elemMatch": {
        "os": "android",
        "$or": [{ "arches": "aarch64" }, { "arches": { "$exists": false } }]
      }
    }
  }
}
```

Those that open posts, and that someone the user follows likes
([08 §8](../spec/08-queries.md#8-joins)):

```json query
{
  "where": {
    "kind": "<app>",
    "body.opens.kinds": "<post>",
    "meta.uri": {
      "$in": {
        "$from": {
          "kind": "<reaction>",
          "body.reactions": "❤️",
          "author": { "$in": { "$from": { "kind": "<follow>", "author": "did:key:uoCQVf6g…tppw", "body.subject": { "$gte": "did:key:", "$lt": "did:key;" } }, "$select": "body.subject" } }
        },
        "$select": "body.subject"
      }
    }
  }
}
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "app",
  "slot": { "type": "string", "min": 1, "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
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
    },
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
    },
    "media": {
      "type": "union",
      "variants": {
        "image": { "type": "ref", "to": "image" },
        "video": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "video/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "width": { "type": "integer", "min": 1 },
            "height": { "type": "integer", "min": 1 },
            "durationMs": { "type": "integer", "min": 1 },
            "poster": { "type": "ref", "to": "image" },
            "alt": { "type": "string", "max": 4000 },
            "renditions": {
              "type": "array",
              "of": {
                "type": "object",
                "fields": {
                  "url": { "type": "url", "max": 2048 },
                  "type": { "type": "string", "max": 64, "pattern": "video/[a-z0-9.+\\-]+" },
                  "cid": { "type": "cid" },
                  "size": { "type": "integer", "min": 1 },
                  "width": { "type": "integer", "min": 1 },
                  "height": { "type": "integer", "min": 1 }
                },
                "required": ["url", "type", "cid", "size", "width", "height"]
              },
              "min": 1,
              "max": 8
            },
            "captions": {
              "type": "array",
              "of": {
                "type": "object",
                "fields": {
                  "language": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" },
                  "url": { "type": "url", "max": 2048 },
                  "type": { "type": "string", "max": 64, "pattern": "text/[a-z0-9.+\\-]+" },
                  "cid": { "type": "cid" },
                  "size": { "type": "integer", "min": 1, "max": 524288 }
                },
                "required": ["language", "url", "type", "cid", "size"]
              },
              "min": 1,
              "max": 32
            },
            "loop": { "type": "boolean" }
          },
          "required": ["url", "type", "cid", "size", "width", "height", "durationMs", "poster"]
        },
        "audio": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "audio/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "durationMs": { "type": "integer", "min": 1 },
            "alt": { "type": "string", "max": 4000 },
            "captions": {
              "type": "array",
              "of": {
                "type": "object",
                "fields": {
                  "language": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" },
                  "url": { "type": "url", "max": 2048 },
                  "type": { "type": "string", "max": 64, "pattern": "text/[a-z0-9.+\\-]+" },
                  "cid": { "type": "cid" },
                  "size": { "type": "integer", "min": 1, "max": 524288 }
                },
                "required": ["language", "url", "type", "cid", "size"]
              },
              "min": 1,
              "max": 32
            }
          },
          "required": ["url", "type", "cid", "size", "durationMs"]
        },
        "file": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 255, "pattern": "[a-z0-9!#$&^_.+\\-]+/[a-z0-9!#$&^_.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer" },
            "name": { "type": "string", "min": 1, "max": 255 },
            "alt": { "type": "string", "max": 4000 }
          },
          "required": ["url", "type", "cid", "size", "name"]
        }
      }
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "name": { "type": "string", "min": 1, "max": 256, "index": ["autocomplete", "text"] },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "icon": { "type": "ref", "to": "avatar" },
      "media": { "type": "array", "of": { "type": "ref", "to": "media" }, "max": 20 },
      "topics": {
        "type": "array",
        "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" },
        "max": 32,
        "unique": true,
        "index": ["exact"]
      },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] },
      "url": { "type": "url", "max": 2048 },
      "source": { "type": "url", "max": 2048 },
      "license": { "type": "string", "min": 1, "max": 256, "index": ["exact"] },
      "builds": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "type": { "type": "string", "max": 255, "pattern": "[a-z0-9!#$&^_.+\\-]+/[a-z0-9!#$&^_.+\\-]+", "index": ["exact"] },
            "os": { "type": "string", "max": 32, "pattern": "[a-z0-9]+(-[a-z0-9]+)*", "index": ["exact"] },
            "arches": {
              "type": "array",
              "of": { "type": "string", "max": 32, "pattern": "[a-z0-9]+(_[a-z0-9]+)*" },
              "min": 1,
              "max": 8,
              "unique": true,
              "index": ["exact"]
            }
          },
          "required": ["type"]
        },
        "min": 1,
        "max": 64,
        "unique": true
      },
      "opens": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "kinds": { "type": "array", "of": { "type": "cid" }, "min": 1, "max": 64, "unique": true, "index": ["exact"] },
            "url": { "type": "url", "max": 2048 }
          },
          "required": ["kinds", "url"]
        },
        "min": 1,
        "max": 16
      }
    },
    "required": ["name"]
  }
}
```
