# Live hello

Says who someone in a live channel is, such as a game or a call, and has a key made for
that one session. It's all they sign: what follows is encrypted under keys that come from it.

This is one of [the protocol's own kinds](README.md#core). The rules are in
[15 §4.1](../spec/15-live.md#41-the-hello), which is an experimental draft, so this
kind may still change or go even once the others are final.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<live-hello>",
  "published": "2026-12-14T18:09:58.412Z",
  "body": {
    "channel": "W9jhNdggC2xoXpzc6cPqSb0ApR3bGvXo1eWDdLwQm7E",
    "encryptionKey": "u7AEw…hQ"
  },
  …
}
```

- **It's never published.** It goes to the others in the channel, encrypted, and relays
  refuse it as a record.
- **It proves nothing by itself.** Anyone in the channel can show it to others. Who shows it is
  its author only once they have used its key ([15 §4](../spec/15-live.md#4-keys)).

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `channel` | `string` | yes | The channel it's for, by its locator ([15 §2](../spec/15-live.md#2-channels)) |
| `encryptionKey` | `key` | yes | A new encryption key, for this session alone. Its other half never leaves the app |

## Writing

- **Make a new `encryptionKey` for each session**, and forget its other half at the end, so that
  what was said can't be read later. Never use that of an
  [Encryption key](encryption-key.md).
- **A signer asks about `body.channel`**, as it does of any kind's `scope`. An app that opens
  many channels can ask for the kind as a whole ([12 §4](../spec/12-signers.md#4-permissions)).

No relay has any, so there's nothing to query.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "live-hello",
  "publish": "refuse",
  "expires": "forbidden",
  "scope": ["body.channel"],
  "body": {
    "type": "object",
    "fields": {
      "channel": { "type": "string", "pattern": "[A-Za-z0-9_\\-]{43}" },
      "encryptionKey": { "type": "key", "role": ["encryption"] }
    },
    "required": ["channel", "encryptionKey"]
  }
}
```
