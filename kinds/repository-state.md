# Repository state

Where a [Repository](repository.md)'s branches and tags are, and the packs that
have its commits. It names a **manifest** by its CID, as a [Site](site.md) does,
and the manifest and packs are files on any file server
([15](../spec/15-files.md)). No Git server is needed.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<repository-state>",
  "slot": "lantern",
  "published": "2026-09-01T08:05:00.000Z",
  "updated": "2026-12-26T16:40:00.000Z",
  "body": {
    "manifest": { "cid": "bafkrei…", "size": 1874 },
    "mirrors": ["https://files.example.com/files/{cid}", "https://files.example.org/files/{cid}"],
    "commit": "b2b4e840bee180905ea2b64f2be46f91e47ba6e9"
  },
  …
}
```

The slot is the repository's. A state is of the repository of the same author, at
the same slot, and in the same space, if any.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `manifest` | object | yes | The manifest's `cid`, its `size` in bytes, exactly, and its `secret` if it's encrypted ([Private repositories](#private-repositories)) |
| `mirrors` | `array` of `string` | yes | Where the manifest and packs are, 1 to 8 URLs to put a hash in, the best first ([Mirrors](site.md#mirrors)) |
| `commit` | `string` | no | The commit that the main branch is at, so that apps can tell what's new without the manifest. The manifest is what counts |

## The manifest

A JSON object, in canonical form
([05 §1](../spec/05-encoding.md#1-json-and-canonical-form)). Its CID is that
of its bytes ([05 §2](../spec/05-encoding.md#2-hashing)). Shown here with spaces:

```json repository-manifest
{
  "head": "refs/heads/main",
  "refs": {
    "refs/heads/main": "b2b4e840bee180905ea2b64f2be46f91e47ba6e9",
    "refs/tags/v1.4.0": "5f0c1d7a8e2b4c6d9f3a1b5e7c8d0a2f4e6b8c1d"
  },
  "packs": [
    { "cid": "bafkreiguhwrlfqb6khgozgqyc34fik4elql463dv2cs4hejfv7rvdm4kgm", "size": 4182033, "tips": ["5f0c1d7a8e2b4c6d9f3a1b5e7c8d0a2f4e6b8c1d"] },
    { "cid": "bafkreibpnt5kolzu4xqccxa3ywiul4s5s6gplggciipkkamlddm5hq3frq", "size": 9120, "tips": ["b2b4e840bee180905ea2b64f2be46f91e47ba6e9"] }
  ]
}
```

| Member | Required | Meaning |
| --- | --- | --- |
| `head` | no | The main branch, which a clone checks out, by its full name. It may have no commits yet |
| `refs` | yes | The object that each branch and tag names, by its full name; `{}` if there are none |
| `packs` | yes | Files with every object that `refs` lead to, in the order to unpack them ([Packs](#packs)) |

- **Names of refs** start with `refs/`, and are as
  [Git allows them](https://git-scm.com/docs/git-check-ref-format).
- **Objects** are named by 40 hex digits (SHA-1), or in a repository that Git
  made with SHA-256, 64. All in a manifest are as long.

A manifest that breaks these rules is **invalid**, and nothing of it is used.
Members this section doesn't name are allowed, at its top and in each pack, and
MUST be ignored, so later versions can add some.

Relays can't check a manifest: a record whose manifest is invalid or missing
is still valid.

## Packs

Each is a [packfile](https://git-scm.com/docs/gitformat-pack), as `git
pack-objects` writes it, with no index:

| Member | Required | Meaning |
| --- | --- | --- |
| `cid` | yes | The CID of its bytes |
| `size` | yes | Bytes, exactly |
| `tips` | yes | At least one object, from which all in the pack can be reached |
| `secret` | no | What opens it, if it's encrypted ([Private repositories](#private-repositories)) |

- **One may need those before it.** Its deltas may be of objects in earlier
  packs, as in Git's thin packs, and never of later ones.
- **`tips` say who needs it.** Whoever has all of them, with everything that they
  lead to, has all that's in the pack already.
- A file server may take files of only 16 MiB ([15 §7](../spec/15-files.md#7-what-it-says-of-itself)),
  so what is larger goes in several packs.

## Fetching

1. Get the state from the author's homes ([11](../spec/11-homes.md)), and take the
   current one. **A client MUST NOT go back**: one with an earlier `updated` than
   it has seen is refused, or a relay could hide a fix.
2. Fetch the manifest from `mirrors` ([Fetching](site.md#fetching)), and check it.
   Clients MUST accept manifests of up to 16 MiB (16,777,216 bytes).
3. Fetch the packs it needs, which are those it hasn't had and whose `tips` it
   lacks. It MUST check that each has its `cid`, before Git reads it.
4. Unpack them in order (`git index-pack --fix-thin`).
5. **Check that nothing is missing** from what `refs` lead to
   (`git rev-list --objects`), before it changes a branch. If something is, it
   fetches the packs that it left out. If that doesn't help, the state is broken,
   and it MUST say so.

The signature covers the manifest's CID, which covers every byte of the packs, by
SHA-256. So it vouches for the files themselves, and not only for the names of
commits, which are by SHA-1 in most repositories.

## Pushing

1. Fetch, as above, and make sure that the push is allowed, as a Git server would:
   that each branch only moves forward, unless it's forced.
2. Make a pack of the objects that are new
   (`git pack-objects --revs --thin --stdout`), and upload it to each mirror. None
   is needed if there are no new ones.
3. Upload a manifest with the new `refs`, and the pack last in `packs`. Its type
   is `application/json`, and a pack's is `application/x-git-packed-objects`.
4. Publish the state, and say which it `replaces`
   ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)), or `null` for the
   first.

**On `conflict`**, someone else pushed in the meantime. Start again from 1. The
packs uploaded are still good, if they come after the other's.

- **Everyone pushes to the first of the author's homes first**, and to the rest
  once it has taken the state. Two homes could each take another push. If the
  first can't be reached, the push SHOULD fail, unless the user insists.
- `updated` MUST be later than that of the state it replaces
  ([04 §1.1](../spec/04-versions.md#11-editing)).
- Nothing but the pusher's own client checks a push. Hooks and protected branches
  need a server that pushes for others.

### Merging packs

Every push adds a pack. Many small ones together aren't larger than one, so they
are left as they are until there are more than 100. Whoever pushes then SHOULD
make one of all but the last 50, leaving out those at the start that are each larger
than all after them together, as uploading those again would cost more than it saves:

- It takes the place of those it's made of, which MUST be next to each other.
- It has every object that they had, even what no branch leads to any more: later
  packs may need it.
- Its `tips` are theirs, but for those that the others lead to.

So whoever fetched within the last 50 pushes gets only what's new to them.

The old packs SHOULD stay on their servers for a week, for whoever is still
reading the manifest before.

**To take something out**, such as a password pushed by mistake, make new packs of
only what `refs` lead to, in place of all the others, and delete those from their
servers. Everyone who cloned it still has it, so change the password.

## Private repositories

In a space ([12](../spec/12-spaces.md)), only members read the record, but its
files are open to whoever has their CIDs. So the manifest and each pack SHOULD be
encrypted ([06 §3](../spec/06-encryption.md#3-encrypted-files)), each with a
`secret` of its own:

- `cid` is of the encrypted bytes, and `size` is of the file before.
- The secrets of packs are in the manifest, and the manifest's is in the record.
- They're uploaded as `application/octet-stream`.
- Whoever leaves the space keeps what they had, and can read the files named then,
  but none that are named after.

## Queries

| Finds | Query |
| --- | --- |
| A repository's state | `{"kind": <repository-state>, "author": <its author>, "slot": "lantern"}` |
| What was pushed lately, by those someone follows | below |
| Whose main branch is at a commit | `{"kind": <repository-state>, "body.commit": <commit>}` |

```json query
{
  "where": {
    "kind": "<repository-state>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "did:key:uoCQVf6g…tppw" }, "$select": "body.subject" } }
  },
  "sort": { "updated": -1 }
}
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "repository-state",
  "slot": { "type": "string", "min": 1, "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
  "body": {
    "type": "object",
    "fields": {
      "manifest": {
        "type": "object",
        "fields": {
          "cid": { "type": "cid", "index": ["exact"] },
          "size": { "type": "integer", "min": 1 },
          "secret": { "type": "key", "role": ["file"] }
        },
        "required": ["cid", "size"]
      },
      "mirrors": {
        "type": "array",
        "of": { "type": "string", "max": 2048, "pattern": "https://[a-z0-9.\\-]+(:[0-9]+)?/[!$-z|~]*\\{(cid|sha256)\\}[!$-z|~]*" },
        "min": 1,
        "max": 8,
        "unique": true
      },
      "commit": { "type": "string", "pattern": "[0-9a-f]{40}|[0-9a-f]{64}", "index": ["exact"] }
    },
    "required": ["manifest", "mirrors"]
  }
}
```
