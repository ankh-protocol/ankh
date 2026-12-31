# Homes

The one to three relays that hold all that someone publishes, and take what's meant for
them. It's how to find someone: with it, one relay that answers is enough to read them, or
to reach them.

This is one of [the protocol's own kinds](README.md#core). The rules are in
[13](../spec/13-homes.md).

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<homes>",
  "slot": "",
  "published": "2026-12-01T09:00:00.000Z",
  "updated": "2026-12-01T09:00:00.000Z",
  "body": {
    "relays": ["https://relay.example.com/", "https://ankh.example.org/"]
  },
  …
}
```

- **The slot is `""`**, so each identity has one.
- **Each home holds everything**, so readers need only one of them.
- **They get what those the user follows publish**, if they say so in `follows`
  ([13 §4.1](../spec/13-homes.md#41-what-a-home-gets-for-its-users)), so a feed can come from
  one of them.
- **It isn't a list of the relays an app reads from.** Those are the app's own setting, and
  aren't published.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `relays` | `array` of URLs | yes | The homes, 1 to 3, by their URLs ([07 §1.1](../spec/07-relays.md#11-relay-urls)), in the order to try them |

## Writing

- **They're the person's, not an app's.** An app changes them only when asked to.
- To move, copy everything to the new home first, then publish this
  ([13 §5](../spec/13-homes.md#5-choosing-and-changing-homes)).
- Publish it to each relay that has its author's key records, old homes among them, so that
  whoever has something by them can find it ([13 §2](../spec/13-homes.md#2-finding-them)).

## Queries

| Finds | Query |
| --- | --- |
| Someone's homes | `{"kind": <homes>, "author": <them>, "slot": ""}` |

An include ([08 §9](../spec/08-queries.md#9-includes)) sends those of a page's authors with it:

```json query
{ "where": { "kind": "<post>" },
  "include": [{ "where": { "kind": "<homes>", "slot": "", "author": { "$in": { "$select": "author" } } } }] }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "homes",
  "slot": { "type": "string", "max": 0 },
  "expires": "forbidden",
  "body": {
    "type": "object",
    "fields": {
      "relays": { "type": "array", "of": { "type": "url", "max": 512 }, "min": 1, "max": 3, "unique": true }
    },
    "required": ["relays"]
  }
}
```
