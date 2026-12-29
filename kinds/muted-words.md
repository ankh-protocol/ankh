# Muted words

The words and topics someone doesn't want to see, encrypted so that only they
can read them. There is one record for each person, which all their apps share.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<muted-words>",
  "slot": "",
  "published": "2026-12-14T18:32:00.000Z",
  "updated": "2026-12-14T18:32:00.000Z",
  "body": { "key": "bafkreid7…", "muted": "gMAC…" },
  …
}
```

People and threads are muted by another kind, [Mute](mute.md), which relays can
read.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `key` | `cid` | yes | The name of the author's encryption key that opens `muted` ([06 §1](../spec/06-encryption.md#1-encryption-keys)) |
| `muted` | `encrypted` | yes | The words and topics ([below](#what-is-in-it)), which only the author can open |

## What is in it

```json muted-words.body.muted
{ "words": ["spider", "season finale"], "topics": ["football"] }
```

| Member | Type | Required | Meaning |
| --- | --- | --- | --- |
| `words` | `array` of `string` | no | Words and phrases, as below |
| `topics` | `array` of `string` | no | Topics, as in a record's `topics` ([Shared fields](fields.md#all-of-them)) |

- **A word matches** a text that has it as a whole word, in any case, and a
  phrase one that has its words together and in order: `spider` is in `Spider!`
  but not in `spiders`. In a language that writes no spaces between words, it
  matches anywhere.
- It's open: apps may add members of their own, and MUST keep those they don't
  know when they edit it.

## Writing

- Say which version an edit replaces, or `null` for the first
  ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)), so that a word added on
  another device isn't lost.
- Publish it to its author's homes, as a [Mute](mute.md#writing).

## What a client hides

Records with a muted topic in `topics`, or a muted word in `content`, `title`,
`summary`, or the `alt` of their media, or in what they quote. Not the user's own.

Relays can't leave them out, so they're in what a relay sends, and in pushes. An
app that has to show something for a push ([13 §4](../spec/13-push.md#4-what-an-app-does))
SHOULD show one with a muted word without its text.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "muted-words",
  "slot": { "type": "string", "max": 0 },
  "readers": ["author"],
  "body": {
    "type": "object",
    "fields": {
      "key": { "type": "cid" },
      "muted": {
        "type": "encrypted",
        "key": "body.key",
        "of": {
          "type": "object",
          "fields": {
            "words": { "type": "array", "of": { "type": "string", "min": 1, "max": 256 }, "max": 1000, "unique": true },
            "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" }, "max": 1000, "unique": true }
          },
          "open": true
        }
      }
    },
    "required": ["key", "muted"]
  }
}
```
