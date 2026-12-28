# Issue status

What became of an [Issue](issue.md) or a [Pull request](pull-request.md), as the
author of its [Repository](repository.md) says. One that has none is open.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<issue-status>",
  "slot": "bafkreib5q…7wma",
  "published": "2026-12-26T16:42:00.000Z",
  "updated": "2026-12-26T16:42:00.000Z",
  "body": {
    "subject": "ankh:did:key:uoCQ1CJy…dKsw/<pull-request>/h6w2rjx5bqk3n",
    "repository": "ankh:did:key:uoCQVf6g…tppw/<repository>/lantern",
    "status": "merged",
    "commit": "d3b07384d113edec49eaa6238ad5ff0012345678",
    "topics": ["accessibility"],
    "mentions": ["did:key:uoCQ1CJy…dKsw"]
  },
  …
}
```

The slot is made `from` the subject ([03 §3.2](../spec/03-definitions.md#32-slot)),
so there's one status of each thing. A change is a new version.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | The issue or pull request, by its address |
| `repository` | `address` | yes | The repository it's of, as the subject says too |
| `status` | `string` | yes | `open`, `closed`, or for a pull request that was taken, `merged` |
| `commit` | `string` | no | The commit on the branch that closed it, or with which it was merged |
| `topics` | `array` of `string` | no | What sort of thing the repository says it is, in place of its author's `topics` |
| `mentions` | `array` of URI | no | SHOULD have the subject's author, so they are told ([Mentions](fields.md#mentions)) |

Why it was closed is a [Comment](comment.md), which people can answer.

## Whose word counts

**A status counts only if its `author` is the one in the subject's `repository`**,
and its own `repository` and space are the subject's. Anyone can publish others,
which clients MUST ignore.

An issue or a pull request is then:

| | If |
| --- | --- |
| Closed, or merged | its status says so |
| Withdrawn | its own `withdrawn` is `true` |
| Open | neither |

- `open` is for one that's opened again, or that only gets `topics`.
- The people who work on a repository write its statuses with keys of its author's
  ([Who may push](repository.md#who-may-push)). Several people's own statuses of one
  thing would leave relays unable to tell which is the last, and a query for what's
  open would be wrong once one of them opens what another closed.
- To change one, say which version it replaces
  ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)).

## Queries

| Finds | Query |
| --- | --- |
| The status of one thing | `{"kind": <issue-status>, "author": <the repository's>, "body.subject": <its address>}` |
| All that was merged | `{"kind": <issue-status>, "author": <the repository's>, "body.repository": <its address>, "body.status": "merged"}` |
| Those the repository calls something | the same with `"body.topics": "accessibility"` |
| What a commit closed | `{"kind": <issue-status>, "body.commit": <commit>}` |

What's open is in [Issue](issue.md#queries).

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "issue-status",
  "slot": { "type": "cid", "from": ["body.subject"] },
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "repository": { "type": "address", "index": ["exact"] },
      "status": { "type": "string", "values": ["open", "closed", "merged"], "index": ["exact"] },
      "commit": { "type": "string", "pattern": "[0-9a-f]{40}|[0-9a-f]{64}", "index": ["exact"] },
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
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 128, "unique": true, "index": ["exact"] }
    },
    "required": ["subject", "repository", "status"]
  }
}
```
