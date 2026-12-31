# App release

One version of an [App](app.md), with its notes and all its files. One
signature covers the whole of it, and one query finds the latest.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<app-release>",
  "slot": "bafkreih3v…5s2e",
  "published": "2026-12-20T10:00:00.000Z",
  "updated": "2026-12-20T10:00:00.000Z",
  "body": {
    "app": "ankh:did:key:uoCQVf6g…tppw/<app>/lantern",
    "version": "1.4.0",
    "channel": "stable",
    "content": "- Opens links from other apps\n- Starts twice as fast",
    "commit": "b2b4e840bee180905ea2b64f2be46f91e47ba6e9",
    "files": [
      {
        "name": "lantern-1.4.0.apk",
        "url": "https://files.example.com/files/bafkrei…", "type": "application/vnd.android.package-archive", "cid": "bafkrei…", "size": 18350080,
        "os": "android", "arches": ["aarch64"], "minOs": "26",
        "appId": "example.lantern", "versionCode": 10400, "certificates": ["bafkrei…"]
      },
      {
        "name": "lantern-1.4.0-x86_64.flatpak",
        "url": "https://files.example.com/files/bafkrei…", "type": "application/vnd.flatpak", "cid": "bafkrei…", "size": 24117248,
        "os": "linux", "arches": ["x86_64"]
      }
    ]
  },
  …
}
```

The slot is made `from` the app and the version
([03 §3.2](../spec/03-definitions.md#32-slot)), so an app has one release of each
version, and whoever knows both knows its address.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `app` | `address` | yes | The [App](app.md) it's a version of, by its address |
| `version` | `string` | yes | What the version is called, without a `v`: `1.4.0`, `2.0.0-rc.1` |
| `channel` | `string` | yes | Whom it's for ([Channels](#channels)) |
| `content` | `string` | no | What's new in it, in [Markdown](fields.md#markdown). Its pictures are only links, as a release has no `media` |
| `state` | `string` | no | `withdrawn`: nobody should use it any more ([Withdrawing one](#withdrawing-one)) |
| `commit` | `string` | no | The Git commit it was built from, in full, in the app's `source` |
| `files` | `array` of files | yes | What there is to install, 1 to 64 ([below](#files)) |

**Only an app's author releases it.** A release whose `author` isn't the one in
its `app` is no release of that app. Clients MUST ignore it. Whoever builds
someone else's app publishes an app of their own.

### Who may release

Its author can let someone else sign releases, with a [Grant](grant.md) whose `scope` is the
app, and whose `allow` is:

```json grant.body.allow
[{ "kind": "<app-release>", "body.app": "$scope" }]
```

The release's `author` is still the app's, and its `key` says who signed it.

## Files

| Member | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | yes | File name, to show and to save it as |
| `title` | `string` | no | What to call it, where its system and `type` don't tell it from the others: `Portable` |
| `url` | `url` | yes | Where to fetch it, on any server |
| `cid` | `cid` | yes | SHA-256 of its bytes as a `raw` CID ([05 §2](../spec/05-encoding.md#2-hashing)) |
| `size` | `integer` | yes | Bytes, exactly |
| `type` | `string` | yes | Media type, lowercase, without parameters: what sort of package or program it is ([Builds](app.md#builds)) |
| `os` | `string` | no | The system it runs on ([Builds](app.md#builds)). Without it: any that opens the `type` |
| `arches` | `array` of `string` | no | The processors it runs on ([Builds](app.md#builds)). Without it: any |
| `minOs` | `string` | no | The oldest version it runs on, of its system, or of the program that opens its `type`. On Android, the API level: `26` |
| `appId` | `string` | no | What its system knows the app by: Android's package name, a bundle identifier. It may differ from file to file |
| `versionCode` | `integer` | no | On Android, the number by which the system knows a newer version |
| `certificates` | `array` of `cid` | no | On Android, the certificates that signed it, each as the `raw` CID of its DER form |

- An `.apk` SHOULD have `minOs`, `appId`, `versionCode` and `certificates`, so
  a client knows before it's fetched whether the system will take it.
- A container's image has one file for each processor, which is the image's
  manifest ([Container image](container-image.md#the-manifest)). What the manifest
  names is on the same server. If `url` is a relay's, each is at
  `/files/<cid>`, by the CID that its digest gives
  ([Digests and CIDs](container-image.md#digests-and-cids)). If it's in a registry, as
  `https://registry.example/v2/lantern/manifests/sha256:7c02…` is, each is at
  `/v2/lantern/blobs/<digest>`
  ([OCI](https://github.com/opencontainers/distribution-spec/blob/main/spec.md#pull)).
  If that server fails, clients look for each as for any file
  ([Installing](#installing)). They MAY also use the `mirrors` of a
  [Container image](container-image.md) by the same author with that manifest.
- The app's `builds` SHOULD have the `type`, `os` and `arches` of each file of
  its latest release.

## Channels

A channel is a line of releases that someone can follow. Its name is lowercase:

| Channel | For |
| --- | --- |
| `stable` | Everyone |
| `beta` | Those who want to try what's next |
| `nightly` | Builds made by themselves, that nobody has tried |

Others may be used: `1.x`, for fixes to an old version that some stay on.

**The latest release is the one in its channel with the latest `published`.**
Edits keep `published` ([04 §3](../spec/04-versions.md#3-order)), so correcting
an old release doesn't make it the latest. Clients don't compare `version`s,
which are only names.

- What is to go from one channel to another is published again, as a version of
  its own: `2.0.0-rc.1` in `beta`, then `2.0.0` in `stable`.
- An app with fixes to an old version MUST NOT publish them in the channel of
  the new one.

## Installing

1. **Fetch** the file from `url`. If that fails, or sends other bytes, clients
   SHOULD look for it on its author's homes
   ([14 §9](../spec/14-files.md#9-what-clients-do)), and MAY get it from anywhere
   else that has it, by its `cid`. They MUST NOT read more than its `size`.
2. **Check** that the bytes have its `cid`. Clients MUST NOT open or install a
   file that doesn't, or whose `cid` they can't check.
3. **Ask.** A client MUST NOT install or run anything that the user didn't ask
   for, by itself or by turning on updates.

## Updating

An updater keeps the address of the app that was installed, and asks for the
latest in its channel that it can install. This one is for Flatpaks:

```json query
{
  "where": {
    "kind": "<app-release>",
    "author": "did:key:uoCQVf6g…tppw",
    "body.app": "ankh:did:key:uoCQVf6g…tppw/<app>/lantern",
    "body.channel": "stable",
    "body.state": { "$ne": "withdrawn" },
    "body.files": { "$elemMatch": { "type": "application/vnd.flatpak", "arches": "x86_64" } }
  },
  "limit": 1
}
```

- **The address is all it has to trust.** The app's author is in it, so an app
  that updates itself has its own address built in, and MUST NOT take one from a
  relay.
- It MUST check the record as any other ([02 §8](../spec/02-records.md#8-validation)).
- It MUST NOT go back: one `published` earlier than the release installed isn't
  an update, unless that was withdrawn and the user agrees.
- A relay can't forge a release, but it can keep quiet about one. An updater
  SHOULD ask more than one of the author's homes ([11](../spec/11-homes.md)).

## Publishing

1. Upload the files ([14 §3](../spec/14-files.md#3-uploading)).
2. Publish the release.
3. Edit the app, if its `builds` changed.

**A key can be limited to one app's releases**
([01 §4.1](../spec/01-keys.md#41-limited-keys)), so whatever builds them can upload
them, and do nothing else in its author's name. So can the key of someone who helps:

```json signing-key.body.allow
[
  { "kind": "<app-release>", "body.app": "ankh:did:key:uoCQVf6g…tppw/<app>/lantern" },
  { "kind": "<auth>", "body.url": "https://files.example.com", "body.kinds": { "$only": ["<file-upload>"] } }
]
```

**Editing one** is for its notes, and for files that come later:

- An edit MUST NOT change the `cid` of a file, or put another in its place. That
  takes a new version. A client that knows an earlier version of the release
  SHOULD NOT install a file whose `cid` has changed since.
- Where several machines each add what they built, each says which version of the
  release it replaces, or `null` for the first
  ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)), so none undoes
  another's.

## Withdrawing one

A release that turns out to be harmful is edited to have `state` `withdrawn`, and
`content` that says why.

- **It's for good**: whatever is published at its address after that, the
  release stays withdrawn
  ([03 §6.1](../spec/03-definitions.md#61-ratchet)), so whoever steals a key
  can't bring it back on a relay that has the withdrawal. They can still change
  what `content` says. One withdrawn by mistake is published again as a new
  version of the app.
- Clients MUST NOT offer it, or update to it.
- Those that have it installed SHOULD tell the user, and offer the latest.

Deleting it ([04 §5](../spec/04-versions.md#5-deletion)) tells nobody who has it.

## Queries

| Finds | Query |
| --- | --- |
| An app's releases | `{"kind": <app-release>, "author": <its author>, "body.app": <its address>}` |
| What's new in several apps | the same, with `$in` for both |
| Which release a file is from | `{"kind": <app-release>, "body.files.cid": <the file's CID>}` |
| Who releases what a phone has installed | `{"kind": <app-release>, "body.files.appId": "example.lantern"}` |

The last finds what anyone claims. `certificates` say whether a phone would take
it as an update to what it has.

New releases by those someone follows, each with its app
([08 §9](../spec/08-queries.md#9-includes)):

```json query
{
  "where": {
    "kind": "<app-release>",
    "body.channel": "stable",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "did:key:uoCQVf6g…tppw" }, "$select": "body.subject" } }
  },
  "include": [{ "where": { "meta.uri": { "$in": { "$select": "body.app" } } } }]
}
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "app-release",
  "slot": { "type": "cid", "from": ["body.app", "body.version"] },
  "body": {
    "type": "object",
    "fields": {
      "app": { "type": "address", "index": ["exact"] },
      "version": { "type": "string", "max": 64, "pattern": "[0-9A-Za-z]+([.+_\\-][0-9A-Za-z]+)*", "index": ["exact"] },
      "channel": { "type": "string", "max": 64, "pattern": "[a-z0-9]+([.\\-][a-z0-9]+)*", "index": ["exact"] },
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "state": { "type": "string", "values": ["withdrawn"], "ratchet": true, "index": ["exact"] },
      "commit": { "type": "string", "pattern": "[0-9a-f]{40}|[0-9a-f]{64}", "index": ["exact"] },
      "files": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "name": { "type": "string", "min": 1, "max": 255 },
            "title": { "type": "string", "min": 1, "max": 128 },
            "url": { "type": "url", "max": 2048 },
            "cid": { "type": "cid", "index": ["exact"] },
            "size": { "type": "integer", "min": 1 },
            "type": { "type": "string", "max": 255, "pattern": "[a-z0-9!#$&^_.+\\-]+/[a-z0-9!#$&^_.+\\-]+", "index": ["exact"] },
            "os": { "type": "string", "max": 32, "pattern": "[a-z0-9]+(-[a-z0-9]+)*", "index": ["exact"] },
            "arches": {
              "type": "array",
              "of": { "type": "string", "max": 32, "pattern": "[a-z0-9]+(_[a-z0-9]+)*" },
              "min": 1,
              "max": 8,
              "unique": true,
              "index": ["exact"]
            },
            "minOs": { "type": "string", "min": 1, "max": 64 },
            "appId": { "type": "string", "min": 1, "max": 256, "index": ["exact"] },
            "versionCode": { "type": "integer" },
            "certificates": { "type": "array", "of": { "type": "cid" }, "min": 1, "max": 8, "unique": true }
          },
          "required": ["name", "url", "cid", "size", "type"]
        },
        "min": 1,
        "max": 64,
        "unique": true
      }
    },
    "required": ["app", "version", "channel", "files"]
  }
}
```
