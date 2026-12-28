# Repository

A Git repository: what it is, and where else it can be cloned from. Its
branches, tags and commits are in its [Repository state](repository-state.md),
so a push doesn't change this record.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<repository>",
  "slot": "lantern",
  "published": "2026-09-01T08:00:00.000Z",
  "updated": "2026-12-20T10:15:00.000Z",
  "body": {
    "name": "Lantern",
    "summary": "Read and write posts, by a warm light.",
    "topics": ["social", "typescript"],
    "url": "https://lantern.example",
    "license": "AGPL-3.0-or-later",
    "clone": ["https://git.example/lantern.git"],
    "firstCommit": "9a3f60c1d7e2b84f5c06a1e8d3b7429f60c5e81a"
  },
  …
}
```

The slot is a name that its author chooses, as lowercase words joined by
hyphens. It never changes: issues, pull requests and clones go by the address.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | yes | What it's called |
| `summary` | `string` | no | What it's for, in a sentence or two. The rest is in its files |
| `topics` | `array` of `string` | no | What it's about, and written in: lowercase, no `#` |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as ([Labels](fields.md#labels)) |
| `url` | `url` | no | Its website |
| `license` | `string` | no | Its license, as an [SPDX expression](https://spdx.github.io/spdx-spec/v3.0.1/annexes/spdx-license-expressions/) |
| `clone` | `array` of `url` | no | 1 to 8 URLs that `git clone` takes by itself, the best first ([Git servers](#git-servers)) |
| `firstCommit` | `string` | no | The commit that only this project has: its first, or for a fork that went its own way, the first after they parted. Copies of one project have the same |
| `copiedFrom` | URI | no | The repository this one began as a copy of, by its URI ([02 §5.2](../spec/02-records.md#52-referring-to-things)) |

## What belongs to it

| | Is | Written by |
| --- | --- | --- |
| [Repository state](repository-state.md) | Its branches, tags and packs | the repository's author |
| [Issue](issue.md) | Something to do or discuss | anyone |
| [Pull request](pull-request.md) | Commits for it to take | anyone |
| [Issue status](issue-status.md) | What became of either | the repository's author |
| [Comment](comment.md), [Reaction](reaction.md) | What's said of any of these, by its address | anyone |
| [Release](release.md) | A version to install, of an [App](app.md) whose `source` is the repository's address | the app's author |

- **In a space** ([12](../spec/12-spaces.md)), only members read these. The files
  that they name are encrypted ([06 §3](../spec/06-encryption.md#3-encrypted-files)).

## Who may push

**Only the repository's author speaks for it.** A state or a status by anyone
else says nothing of it, and clients MUST ignore it.

People who work on one together each have a signing key of the author's, limited
to the repository ([01 §4.1](../spec/01-keys.md#41-limited-keys)). This one
pushes, says what becomes of issues, and uploads:

```json key.body.allow
[
  { "kind": "<repository-state>", "slot": "lantern" },
  { "kind": "<issue-status>", "body.repository": "ankh:did:key:uoCQVf6g…tppw/<repository>/lantern" },
  { "kind": "<auth>", "body.url": "https://files.example.com", "body.kinds": { "$all": ["<file-upload>"], "$not": { "$elemMatch": { "$nin": ["<file-upload>"] } } } }
]
```

- A project of several people SHOULD have an identity of its own, so that it
  outlasts any of them, and none of them holds another's keys.
- Whoever leaves has their key revoked
  ([01 §7](../spec/01-keys.md#7-changing-and-revoking-keys)). What they pushed
  stays.
- Which key signed something is in its `key`. Whose that is, the project knows,
  and records don't say. A commit has its own author.
- **A key can't be limited to one branch**, as one record has them all.

## Cloning

[`git-remote-ankh`](../git/README.md) lets Git use repositories on Ankh, by either of
these:

```
git clone ankh::ankh:did:key:uoCQVf6g…tppw/<repository>/lantern
git clone ankh://heidi@heidi.example/lantern
```

| URL | Names |
| --- | --- |
| `ankh::`, then an address, or a link to one ([02 §5.3](../spec/02-records.md#53-links)) | the repository at it |
| `ankh://`, a name on a domain, `/`, then a slot | the repository there of whoever has that name ([Names](account.md#names)). `ankh://heidi.example/lantern` is by the domain's own name, `_` |

Its state is on its author's homes ([11](../spec/11-homes.md)). A name's file
says where to look for those, as does a link's `relay`. With an address alone, ask
the relays you know. What's shown for others to clone SHOULD be a link.

A domain may give a name to someone else later. So a client that clones by name
SHOULD keep the address it found, and use that from then on.

## Git servers

Packs on file servers have limits: nothing works out what a reader lacks, so
there are no shallow clones, and a very large repository is all or nothing. A
repository that needs those names Git servers in `clone`.

- What a Git server says is that server's word. A client that has the
  repository's state MUST check that the branches agree, and go by the state if
  they don't.
- A repository without a state is only on its Git servers.

## Queries

| Finds | Query |
| --- | --- |
| Someone's repositories | `{"kind": <repository>, "author": <them>}` |
| Repositories about something | `{"kind": <repository>, "body.topics": "typescript"}` |
| All copies of one project | `{"kind": <repository>, "body.firstCommit": <commit>}` |
| Copies that say so | `{"kind": <repository>, "body.copiedFrom": <its address>}` |
| Who likes it | `{"kind": <reaction>, "body.subject": <its address>}` |
| Its apps | `{"kind": <app>, "author": <its author>}`, of which `source` is its address |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "repository",
  "slot": { "type": "string", "min": 1, "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
  "body": {
    "type": "object",
    "fields": {
      "name": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "topics": {
        "type": "array",
        "of": {
          "type": "string",
          "max": 64,
          "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+"
        },
        "max": 32,
        "unique": true,
        "index": ["exact"]
      },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] },
      "url": { "type": "url", "max": 2048 },
      "license": { "type": "string", "min": 1, "max": 256, "index": ["exact"] },
      "clone": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 8, "unique": true },
      "firstCommit": { "type": "string", "pattern": "[0-9a-f]{40}|[0-9a-f]{64}", "index": ["exact"] },
      "copiedFrom": { "type": "url", "max": 2048, "index": ["exact"] }
    },
    "required": ["name"]
  }
}
```
