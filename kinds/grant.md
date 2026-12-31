# Grant

Lets another identity sign some of its author's records, with its own keys. It's how
several people work on one thing, such as an [App](app.md): the releases they
sign are the app's, and everyone can see who signed it.

This is one of [the protocol's own kinds](README.md#core). The rules are in
[01 §11](../spec/01-keys.md#11-grants).

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<grant>",
  "slot": "bafkreic4d…4pzq",
  "published": "2026-12-28T10:00:00.000Z",
  "updated": "2026-12-28T10:00:00.000Z",
  "body": {
    "to": "did:key:uoCQ1CJy…dKsw",
    "role": "bafkreifqf…d5pi",
    "allow": [
      { "kind": "<app-release>", "body.app": "$scope" }
    ],
    "scope": "ankh:did:key:uoCQVf6g…tppw/<app>/lantern"
  },
  …
}
```

- **The slot is made `from` `to`, `role` and `scope`**
  ([03 §3.2](../spec/03-definitions.md#32-slot)), so there's one for each role that someone
  has in one place.
- **It's public**, as whoever reads a record needs its grant to check it.
- **It can't be deleted, and never expires**: what was signed by it is checked with it.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `to` | `identity` | yes | The identity that may sign |
| `role` | `cid` | yes | The CID of `allow`, by which apps know what to call it ([01 §11.1](../spec/01-keys.md#111-roles)) |
| `allow` | `array` of `filter` | yes | What it may sign, by 1 to 8 filters: a record that matches any of them |
| `scope` | `address` | no | What the grant is for, such as an app. It takes the place of `$scope` in `allow` |
| `ended` | `boolean` | no | `true`: relays take nothing more by it, whatever its date ([01 §11.4](../spec/01-keys.md#114-ending-one)) |

## Writing

- **Use a role that apps know**, if one fits, such as
  [that of releasing an app](app-release.md#who-may-release). Apps can only describe any other by its filters.
- **Show whom it's to and what they may do** before the user signs one. Until it ends,
  they need nobody's leave to sign for the author.
- **To change someone's role**, publish a grant for the new one, then end the old one. They
  are at different slots, so the first doesn't replace the second.
- **To end one**, set `ended`, and sign again what they signed by it
  ([01 §11.4](../spec/01-keys.md#114-ending-one)). It doesn't say why, as anyone can read it.

## Queries

| Finds | Query |
| --- | --- |
| Whom someone lets sign | `{"kind": <grant>, "author": <them>}` |
| Who works on an app | `{"kind": <grant>, "author": <its author>, "body.scope": <its address>}` |
| What someone may sign for others | `{"kind": <grant>, "body.to": <them>}` |

These find grants that have ended too. Leave out those with `ended`.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "grant",
  "slot": { "type": "cid", "from": ["body.role", "body.scope", "body.to"] },
  "expires": "forbidden",
  "deleters": [],
  "body": {
    "type": "object",
    "fields": {
      "to": { "type": "identity", "index": ["exact"] },
      "role": { "type": "cid", "index": ["exact"] },
      "allow": { "type": "array", "of": { "type": "filter", "max": 1024 }, "min": 1, "max": 8 },
      "scope": { "type": "address", "index": ["exact"] },
      "ended": { "type": "boolean" }
    },
    "required": ["to", "role", "allow"]
  }
}
```
