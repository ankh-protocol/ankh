# 05 Relays

Ankh relays speak a WebSocket protocol modeled on
[NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md): JSON
arrays, the first element naming the message. Ankh adds messages for key event
logs and witnessing.

## 1. Messages

From client to relay:

| Message | Purpose |
| --- | --- |
| `["EVENT", <event>]` | Publish an event. |
| `["REQ", <sub id>, <filter>, ...]` | Subscribe to events. |
| `["CLOSE", <sub id>]` | End a subscription. |
| `["KEY", <key event>, [<receipt>, ...]]` | Publish a key event with any receipts the client has. |
| `["KEL", <sub id>, <identity>, <options>]` | Ask for a KEL. |
| `["WITNESS", <key event>]` | Ask the relay, as a witness, to receipt a key event. |
| `["AUTH", <event>]` | Authenticate (§6). |

From relay to client:

| Message | Purpose |
| --- | --- |
| `["EVENT", <sub id>, <event>]` | An event matching a subscription. |
| `["EOSE", <sub id>]` | End of stored events for a subscription. |
| `["CLOSED", <sub id>, <message>]` | The relay ended a subscription. |
| `["OK", <id or digest>, <true or false>, <message>]` | Result of `EVENT`, `KEY`, `WITNESS` or `AUTH`. |
| `["KEL", <sub id>, <identity>, [<entry>, ...]]` | A KEL (§3). |
| `["RECEIPT", <receipt>]` | A receipt, in answer to `WITNESS`. |
| `["AUTH", <challenge>]` | An authentication challenge. |
| `["NOTICE", <message>]` | A message for people. |

`OK` and `CLOSED` messages use NIP-01's machine-readable prefixes (`invalid:`,
`blocked:`, `rate-limited:`, `auth-required:`, `restricted:`, `error:`...)
plus:

| Prefix | Meaning |
| --- | --- |
| `kel-missing:` | The relay doesn't have the author's KEL up to the referenced `seq`. The message SHOULD give the `seq` it has. |
| `kel-disputed:` | The identity is disputed at or before the referenced state. |
| `device-revoked:` | The device isn't allowed by its removal. |
| `not-witness:` | The relay isn't a witness for this event. |
| `duplicity:` | The relay already receipted a different event at this `seq`. |
| `conflict:` | The event can't replace what the relay has at its address (§2.1). |
| `deleted:` | The event's address was deleted after it was made ([04 §8](04-events.md#8-deletion)). |
| `expired:` | The event has expired ([04 §7](04-events.md#7-expiration)). |

## 2. Events and filters

### 2.1 Publishing and conflicts

`["EVENT", <event>]` publishes an event. A relay MUST validate it
([04 §2](04-events.md#2-validation)) before storing or relaying it. If the
event is unresolved, the relay answers
`["OK", <id>, false, "kel-missing: have seq <n>"]`. The client then sends the
missing key events with `KEY` and tries again. A relay MAY fetch the KEL
itself instead, from the URLs of the author's witnesses or from other relays.

A relay then applies the rules for storing versions
([04 §6.4](04-events.md#64-rules-for-storing-versions)). When the event can't
be stored because its address already has heads it doesn't replace (a first
version where one exists, or a `prev` that isn't a head), the relay answers
with `conflict:` followed by the ids of the current heads, separated by
commas, and optionally a space and an explanation:

```json
["OK", "ccc3…", false, "conflict: bbb2…41 prev is not the current version"]
```

If the relay has no version at the address (the client is publishing an edit
whose earlier versions the relay never received), no ids are given, and the
client publishes the earlier versions first. Clients recognize the ids as a
comma-separated list of digests right after `conflict: `.

The client fetches the head, merges its own change into it, and publishes a
new version with that head as `prev`. Publishing an event the relay already
has is not a conflict; the relay answers `true`.

### 2.2 Filters

`REQ`, `EOSE` and `CLOSE` work as in NIP-01. A filter is an object with these
members, all optional. An event matches when it matches every member present;
a member that lists values matches any of them.

| Member | Matches |
| --- | --- |
| `ids` | event ids |
| `authors` | identities |
| `devices` | device ids |
| `kinds` | kinds |
| `slots` | slots (`""` for the empty slot) |
| `#<name>` | events with a tag named `<name>` whose second element is one of the values. Names may be any length; relays say which they index (§7). |
| `since`, `until` | times, inclusive, in milliseconds (see below) |
| `versions` | `"heads"` (the default) or `"all"` |
| `limit` | at most *n* events, the most recent first |

With `versions: "heads"`, the relay returns only the current heads at each
matching address, and orders and bounds them by when the address was first
posted ([04 §6.5](04-events.md#65-order)): editing an old post doesn't bring it
into a `since` window. With `versions: "all"`, it returns every version it has
and uses each version's own `created_at`, which is how clients fetch edit
history:

```json
["REQ", "h1", { "authors": ["e3b0…55"], "kinds": ["note"],
                "slots": ["01kbx4m2qzc2v8d0h7w3n5r9tf"], "versions": "all" }]
```

Relays MUST NOT return deleted or expired events.

## 3. Key event logs

### 3.1 Publishing

`["KEY", <key event>, [<receipt>, ...]]` gives a relay a key event and any
receipts for it. The relay validates the event and the receipts and stores
both. It answers `OK` with the event's `digest`.

Relays MUST store every valid key event they receive for any identity whose
events they store, including events of conflicting branches and superseded
events, with all their valid receipts. Relays MUST NOT delete key events or
receipts, except for legal or abuse reasons. KELs are small, a few kilobytes
per identity per event, so relays SHOULD store the KEL of every identity
mentioned in any event they keep.

### 3.2 Fetching

`["KEL", <sub id>, <identity>, <options>]`. `options` is an object, possibly
empty, with optional members:

| Member | Meaning |
| --- | --- |
| `since_seq` | Leave out key events with a lower `seq`. |

The relay answers with one `KEL` message listing **entries** in ascending
`seq`:

```json
["KEL", "k1", "e3b0…55", [
  { "event": { "type": "icp", "seq": 0, … }, "receipts": [ … ] },
  { "event": { "type": "dev", "seq": 1, … }, "receipts": [ … ] }
]]
```

When the relay has conflicting events at one `seq`, it lists all of them.
A relay with no KEL for the identity answers with an empty list. The
subscription ends with the `KEL` message; it doesn't stay open.

### 3.3 Finding a KEL anywhere

An identity's KEL can be on any relay, and proves itself. To resolve one, a
client:

1. asks the relays it already uses, and the relay the event came from;
2. asks the URLs of the identity's witnesses, which it learns from the
   `icp` it gets in step 1;
3. merges what it gets and applies [fork choice](03-witnesses.md#5-fork-choice).

Clients SHOULD cache KELs and SHOULD ask again when an event refers to a
`seq` beyond what they have.

## 4. Witnessing

`["WITNESS", <key event>]` asks a relay that is a witness for the event to
receipt it. The client sends the KEL first with `KEY` if the relay might not
have it. The relay follows [03 §3](03-witnesses.md#3-what-witnesses-do) and
answers either:

- `["RECEIPT", <receipt>]`, after which it also stores the event and receipt
  as if received with `KEY`; or
- `["OK", <digest>, false, <message>]`, for example `not-witness:` or
  `duplicity:`.

A client collects receipts from the event's witnesses until it has
`witness_threshold` of them, then publishes the event with all its receipts
with `KEY` to the relays it uses.

## 5. Envelopes

Private envelopes ([06 §4](06-encryption.md#4-private-envelopes)) use:

| Message | Purpose |
| --- | --- |
| `["SEAL", <envelope>]` | Publish an envelope. The relay answers `OK` with the envelope's `id`. |
| `["SEALED", <sub id>, <filter>]` | Subscribe to envelopes; `filter` has `to`, `since`, `until`, `limit`. |
| `["SEALED", <sub id>, <envelope>]` | From the relay: an envelope matching a subscription, followed by `EOSE` when stored ones run out. `CLOSE` ends the subscription. |

Relays SHOULD require authentication as the `to` identity before serving
envelopes, and MAY require authentication or proof of work to accept them.

## 6. Authentication

As in [NIP-42](https://github.com/nostr-protocol/nips/blob/master/42.md): the
relay sends `["AUTH", <challenge>]`, and the client answers with
`["AUTH", <event>]`, where the event is of kind `auth`, with a new slot each
time, an `expires` at most ten minutes after its `created_at`, and tags
`["relay", <relay URL>]` and `["challenge", <challenge>]`, signed by one of the
user's devices. The relay validates it as any event, checks that it hasn't
expired and that `created_at` is within ten minutes of its own clock, and
treats the connection as authenticated as the event's `author`. Relays don't
store auth events.

## 7. Relay information

A relay serves an information document at its URL over HTTPS when asked with
`Accept: application/ankh+json`:

```json
{
  "name": "Example Relay",
  "description": "A relay for examples.",
  "software": "https://example.com/relay",
  "version": "0.1.0",
  "ankh": 1,
  "witness": { "key": "mldsa44:…" },
  "limits": {
    "max_event_bytes": 65536,
    "max_key_event_bytes": 262144,
    "max_subscriptions": 50,
    "auth_required": false
  },
  "indexed_tags": ["e", "p", "t", "a", "parent"],
  "keeps_versions": true
}
```

`indexed_tags` lists the tag names the relay can filter on. `keeps_versions`
says whether the relay keeps replaced versions (edit history) or only heads.
`witness` is present only if the relay offers witnessing. Clients put it,
with the relay's URL, in a witness object ([02 §3](02-identity.md#3-device-and-witness-objects)).
