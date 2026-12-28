# Pull request

Commits that someone would like a [Repository](repository.md) to take. They're in
packs that the pull request names, on file servers of its author's choice, so
nobody needs a copy of the repository, or leave to push to it.

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<pull-request>",
  "slot": "h6w2rjx5bqk3n",
  "published": "2026-12-23T14:30:00.000Z",
  "updated": "2026-12-24T08:05:00.000Z",
  "body": {
    "repository": "ankh:did:key:uoCQVf6g…tppw/<repository>/lantern",
    "title": "Draw the lantern in small windows",
    "content": "Scales it down to 200 pixels, and hides it below that.",
    "branch": "main",
    "base": "b2b4e840bee180905ea2b64f2be46f91e47ba6e9",
    "commit": "c81e728d9d4c2f636f067f89cc14862c1a2b3c4d",
    "packs": [{ "cid": "bafkrei…", "size": 2418 }],
    "mirrors": ["https://files.example.org/files/{cid}"],
    "mentions": ["did:key:uoCQVf6g…tppw"]
  },
  …
}
```

The slot is random ([Storage and slots](design.md#storage-and-slots)).

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `repository` | `address` | yes | The [Repository](repository.md) that is to take it, by its address |
| `title` | `string` | yes | What it does, in a line |
| `content` | `string` | yes | Why, and how, in Markdown; `""` if the title says it all |
| `branch` | `string` | yes | The branch that is to take it, without `refs/heads/`: `main` |
| `base` | `string` | yes | The last commit that it and the branch have in common |
| `commit` | `string` | yes | The last of its commits |
| `packs` | `array` of packs | no | 1 to 64 files with its commits, as below. Not needed if the repository has them already, on a branch |
| `mirrors` | `array` of `string` | no | Where the packs are, 1 to 8 URLs to put a hash in ([Mirrors](site.md#mirrors)). There if `packs` is |
| `draft` | `boolean` | no | `true` if it isn't ready to be taken |
| `withdrawn` | `boolean` | no | `true` if its author no longer asks for it |
| `topics`, `mentions`, `media`, `refs` | as in an [Issue](issue.md) | no | As in an issue |

**Each of `packs`** has a `cid`, a `size`, and a `secret` if it's encrypted, as a
[Repository state](repository-state.md#packs)'s has, but no `tips`. Together they
have every object that `commit` leads to and `base` doesn't. Their deltas may be of
what `base` leads to, or of earlier packs.

## Writing

1. Make a pack of the commits: `git pack-objects --revs --thin --stdout`, given
   `commit` and `^base`.
2. Upload it to your own file servers ([15 §9](../spec/15-files.md#9-what-clients-do)).
3. Publish the record, to the homes of the repository's author too
   ([11 §3](../spec/11-homes.md#3-publishing)).

**To change it**, edit it: with a new `commit`, and a pack of what's new after the
others, or new packs if its commits were written anew. Discussion stays with it, as
its address is the same. A comment on one version of it has that version's `id` in
`refs` ([References](fields.md#references)).

## Taking one

1. Fetch the packs, check each by its `cid`, and unpack them, in a repository that
   has `base`.
2. **Check that nothing is missing** from what `commit` leads to. If something is,
   the pull request is broken.
3. Merge it as any branch, and push ([Pushing](repository-state.md#pushing)). The
   repository's own packs then have its commits, wherever they came from.
4. Publish an [Issue status](issue-status.md) of `merged`.

- Its packs are a stranger's. Clients SHOULD put what's in them where it can be
  thrown away, and limit how much they take unasked.
- **Whoever takes it takes the version they looked at.** Its author can edit it at
  any time, so a client MUST merge the `commit` that it showed.
- Its files stay up only as long as its author keeps them. A repository that wants
  to keep a pull request MAY copy its packs.

## Queries

| Finds | Query |
| --- | --- |
| All of a repository's | `{"kind": <pull-request>, "body.repository": <its address>}` |
| Those for one branch | the same with `"body.branch": "main"` |
| Which one a commit is of | `{"kind": <pull-request>, "body.commit": <commit>}` |

Those that are open are found as [issues](issue.md#queries) are.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "pull-request",
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
  "types": {
    "image": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 524288 },
        "secret": { "type": "key", "role": ["file"] },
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
            "secret": { "type": "key", "role": ["file"] },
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
      "repository": { "type": "address", "index": ["exact"] },
      "title": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 128, "unique": true, "index": ["exact"] },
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
      "media": {
        "type": "array",
        "of": {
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
                "secret": { "type": "key", "role": ["file"] },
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
                      "secret": { "type": "key", "role": ["file"] },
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
                      "language": {
                        "type": "string",
                        "max": 35,
                        "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*"
                      },
                      "url": { "type": "url", "max": 2048 },
                      "type": { "type": "string", "max": 64, "pattern": "text/[a-z0-9.+\\-]+" },
                      "cid": { "type": "cid" },
                      "size": { "type": "integer", "min": 1, "max": 524288 },
                      "secret": { "type": "key", "role": ["file"] }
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
                "secret": { "type": "key", "role": ["file"] },
                "durationMs": { "type": "integer", "min": 1 },
                "alt": { "type": "string", "max": 4000 },
                "captions": {
                  "type": "array",
                  "of": {
                    "type": "object",
                    "fields": {
                      "language": {
                        "type": "string",
                        "max": 35,
                        "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*"
                      },
                      "url": { "type": "url", "max": 2048 },
                      "type": { "type": "string", "max": 64, "pattern": "text/[a-z0-9.+\\-]+" },
                      "cid": { "type": "cid" },
                      "size": { "type": "integer", "min": 1, "max": 524288 },
                      "secret": { "type": "key", "role": ["file"] }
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
                "size": { "type": "integer", "min": 0 },
                "secret": { "type": "key", "role": ["file"] },
                "name": { "type": "string", "min": 1, "max": 255 },
                "alt": { "type": "string", "max": 4000 }
              },
              "required": ["url", "type", "cid", "size", "name"]
            }
          },
          "index": ["exact"]
        },
        "max": 20
      },
      "refs": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "uri": { "type": "url", "max": 2048 },
            "id": { "type": "id" },
            "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true },
            "protocol": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
            "title": { "type": "string", "min": 1, "max": 256 },
            "summary": { "type": "string", "max": 1000 },
            "image": { "type": "ref", "to": "image" }
          },
          "required": ["uri"]
        },
        "max": 64
      },
      "withdrawn": { "type": "boolean", "index": ["exact"] },
      "draft": { "type": "boolean", "index": ["exact"] },
      "branch": { "type": "string", "min": 1, "max": 255, "index": ["exact"] },
      "base": { "type": "string", "pattern": "[0-9a-f]{40}|[0-9a-f]{64}", "index": ["exact"] },
      "commit": { "type": "string", "pattern": "[0-9a-f]{40}|[0-9a-f]{64}", "index": ["exact"] },
      "packs": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "secret": { "type": "key", "role": ["file"] }
          },
          "required": ["cid", "size"]
        },
        "min": 1,
        "max": 64,
        "unique": true
      },
      "mirrors": {
        "type": "array",
        "of": { "type": "string", "max": 2048, "pattern": "https://[a-z0-9.\\-]+(:[0-9]+)?/[!$-z|~]*\\{(cid|sha256)\\}[!$-z|~]*" },
        "min": 1,
        "max": 8,
        "unique": true
      }
    },
    "required": ["repository", "title", "content", "branch", "base", "commit"]
  }
}
```
