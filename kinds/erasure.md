# Erasure

Deletes everything an identity has published, on every relay that gets it. It's for
someone who wants to be forgotten, or to start over.

This is one of [the protocol's own kinds](README.md#core). The rules are in
[04 §5.1](../spec/04-versions.md#51-deleting-everything).

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreiacm6…4dxa",
  "kind": "<erasure>",
  "published": "2026-12-23T12:00:00.000Z",
  "body": { "identity": "did:key:uoCQVf6g…tppw" },
  …
}
```

- **The root signs it**, so neither an app nor a stolen signing key can.
- **It's at once.** What a [Deletion](deletion.md) deletes, relays have for 30 days more. This
  drops that too.
- **It goes by `published`**: all that's from before it goes, and what's published later
  is taken as usual.
- **What others wrote goes too if this author may delete it**, such as a [Wrap](wrap.md)
  to them. The rest of it stays, as do keys and erasures.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `identity` | `identity` | yes | The author's own, and nobody else's. All that they may delete goes |

## Writing

- **It can't be undone.** Clients SHOULD say so, and ask, before they have it signed.
- Send it to each relay that may have the identity's records. It can't be for only some of
  them.
- It doesn't close the identity, which can go on publishing.
  [01 §9](../spec/01-keys.md#9-closing-an-identity) says how to close one.

## Queries

| Finds | Query |
| --- | --- |
| Whether someone erased everything, and when | `{"kind": <erasure>, "author": <them>}` |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "erasure",
  "key": "root",
  "expires": "forbidden",
  "deleters": [],
  "body": {
    "type": "object",
    "fields": {
      "identity": { "type": "identity", "deletes": true }
    },
    "required": ["identity"]
  }
}
```
