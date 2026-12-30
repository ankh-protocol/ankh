# Account check

What its author, a **verifier**, found when they checked whether an account
elsewhere is an identity's ([Checking](linked-account.md#checking)). It's for clients
that can't read the account themselves, as browsers often can't, or don't want
its server to know who looks.

```json record
{
  "author": "did:key:uoCQQb8w…k2lQ",
  "kind": "<account-check>",
  "slot": "bafkreih3wq…5n2a",
  "published": "2026-12-26T12:05:00.000Z",
  "updated": "2026-12-28T12:05:00.000Z",
  "expires": "2027-01-04T12:05:00.000Z",
  "body": {
    "identity": "did:key:uoCQVf6g…tppw",
    "subject": "https://github.com/heidi",
    "linked": true
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `identity` | `identity` | yes | Whose the account was checked to be |
| `subject` | URI | yes | The account ([Which accounts](linked-account.md#which-accounts)) |
| `linked` | `boolean` | yes | `true` for linked, `false` for not linked ([Checking](linked-account.md#checking)) |

`updated` says when it was checked, and `expires` when it's too old to go by, at
most 90 days later.

## For verifiers

- Check again before `expires`, and publish a new version, with the same
  `published`.
- If the account is unknown, publish nothing: the last check stands until it
  expires.
- If `linked` is `true`, `expires` MUST NOT be later than the `until` of the
  account's `proof`, if it has one.
- For an account that [Linked account](linked-account.md#which-accounts) doesn't list, such as
  one on a site that shows bios only to its users, `subject` is its profile's URL,
  and the verifier says elsewhere where it looks. It MUST be a place that only the
  account's owner writes.
- Anyone can be one. Which accounts a verifier checks, and who asks it to, are
  its own business.

## For clients

- **It's one identity's word.** A client MUST go only by verifiers its user chose,
  and ignore others' checks. It MAY suggest some.
- It MUST say who checked, and when: `checked by verifier.example, 2 days ago`.
  It MUST NOT look like the client's own check.
- The identity still has to name the account itself: a check of an account that
  it has no [Linked account](linked-account.md) record or profile for says nothing, and nor does
  one of a `proof` whose `until` has passed.
- What the client finds itself counts over any verifier's word.

## Queries

| Finds | Query |
| --- | --- |
| What one's verifiers found of someone's accounts | `{"kind": <account-check>, "author": {"$in": <the verifiers>}, "body.identity": <them>}` |
| What they found of one account | `{"kind": <account-check>, "author": {"$in": <the verifiers>}, "body.subject": <its URI>}` |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "account-check",
  "slot": { "type": "cid", "from": ["body.identity", "body.subject"] },
  "expires": "required",
  "maxLifetime": 7776000,
  "body": {
    "type": "object",
    "fields": {
      "identity": { "type": "identity", "index": ["exact"] },
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "linked": { "type": "boolean" }
    },
    "required": ["identity", "subject", "linked"]
  }
}
```
