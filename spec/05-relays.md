# 05 Relays

Ankh relays speak a WebSocket protocol modeled on
[NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md): JSON
arrays, the first element naming the message. Ankh adds messages for private
envelopes.

## 1. Messages

From client to relay:

| Message | Purpose |
| --- | --- |
| `["EVENT", <event>]` | Publish an event. |
| `["REQ", <sub id>, <filter>, ...]` | Subscribe to events. |
| `["CLOSE", <sub id>]` | End a subscription. |
| `["SEAL", <envelope>]`, `["SEALED", <sub id>, <filter>]` | Publish or subscribe to private envelopes (§4). |
| `["AUTH", <event>]` | Authenticate (§5). |

From relay to client:

| Message | Purpose |
| --- | --- |
| `["EVENT", <sub id>, <event>]` | An event matching a subscription. |
| `["EOSE", <sub id>]` | End of stored events for a subscription. |
| `["CLOSED", <sub id>, <message>]` | The relay ended a subscription. |
| `["OK", <id>, <true or false>, <message>]` | Result of `EVENT`, `SEAL` or `AUTH`. |
| `["SEALED", <sub id>, <envelope>]` | An envelope matching a subscription (§4). |
| `["AUTH", <challenge>]` | An authentication challenge. |
| `["NOTICE", <message>]` | A message for people. |

`OK` and `CLOSED` messages use NIP-01's machine-readable prefixes (`invalid:`,
`blocked:`, `rate-limited:`, `auth-required:`, `restricted:`, `error:`...)
plus:

| Prefix | Meaning |
| --- | --- |
| `key-missing:` | The relay doesn't have the key event for the event's key (§3). |
| `key-revoked:` | The event's key has been revoked ([03 §5](03-keys.md#5-what-relays-and-clients-do)). |
| `key-expired:` | The event's key is past its `until` time, by the relay's clock ([03 §5](03-keys.md#5-what-relays-and-clients-do)). |
| `conflict:` | The event can't replace what the relay has at its address (§2.1). |
| `deleted:` | The event's address was deleted after it was made ([04 §8](04-events.md#8-deletion)). |
| `expired:` | The event has expired ([04 §7](04-events.md#7-expiration)). |

## 2. Events and filters

### 2.1 Publishing and conflicts

`["EVENT", <event>]` publishes an event. A relay MUST validate it
([04 §2](04-events.md#2-validation)) before storing or relaying it. If the
event is unresolved because the relay lacks its key event, it answers with
`key-missing:` (§3). If the event's key is revoked or past its `until`, it
answers with `key-revoked:` or `key-expired:`
([03 §5](03-keys.md#5-what-relays-and-clients-do)).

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

## 3. Keys

Key events ([03](03-keys.md)) are events like any other: each key's versions
are at the address (author, `key`, the key's digest). To check an event, a
client fetches the key event its `key` names:

```json
["REQ", "k1", { "authors": ["75b1…c5e1"], "kinds": ["key"], "slots": ["704f…c72a"] }]
```

or every key event of an identity, with `"kinds": ["key"]` alone.

A relay sends only what a filter asks for. It doesn't add key events to an
answer on its own, so a client that lacks the key events for the events it
received asks for them in a second request.

Key events are what make an identity's events checkable, so relays treat them
specially:

- Relays MUST refuse deletions of key events ([04 §8](04-events.md#8-deletion)),
  and versions that drop or soften a revocation
  ([04 §6.4](04-events.md#64-rules-for-storing-versions)).
- Relays SHOULD store the key events of every identity whose events they keep.
- When an event names a key the relay has no key event for, the relay answers
  `["OK", <id>, false, "key-missing: <key digest>"]`. The client publishes the
  key event and tries again. A relay MAY fetch it itself from other relays
  instead.

## 4. Envelopes

Private envelopes ([06 §4](06-encryption.md#4-private-envelopes)) use:

| Message | Purpose |
| --- | --- |
| `["SEAL", <envelope>]` | Publish an envelope. The relay answers `OK` with the envelope's `id`. |
| `["SEALED", <sub id>, <filter>]` | Subscribe to envelopes; `filter` has `to`, `since`, `until`, `limit`. |
| `["SEALED", <sub id>, <envelope>]` | From the relay: an envelope matching a subscription, followed by `EOSE` when stored ones run out. `CLOSE` ends the subscription. |

Relays SHOULD require authentication as the `to` identity before serving
envelopes, and MAY require authentication or proof of work to accept them.

## 5. Authentication

As in [NIP-42](https://github.com/nostr-protocol/nips/blob/master/42.md): the
relay sends `["AUTH", <challenge>]`, and the client answers with
`["AUTH", <event>]`, where the event is of kind `auth`, with a new slot each
time, an `expires` at most ten minutes after its `created_at`, and tags
`["relay", <relay URL>]` and `["challenge", <challenge>]`. The relay validates
it as any event, checks that it hasn't expired and that `created_at` is within
ten minutes of its own clock, and treats the connection as authenticated as
the event's `author`. Relays don't store auth events.

## 6. Relay information

A relay serves an information document at its URL over HTTPS when asked with
`Accept: application/ankh+json`:

```json
{
  "name": "Example Relay",
  "description": "A relay for examples.",
  "software": "https://example.com/relay",
  "version": "0.1.0",
  "ankh": 1,
  "limits": {
    "max_event_bytes": 65536,
    "max_subscriptions": 50,
    "auth_required": false
  },
  "indexed_tags": ["e", "p", "t", "a", "parent"],
  "keeps_versions": true
}
```

`indexed_tags` lists the tag names the relay can filter on. `keeps_versions`
says whether the relay keeps replaced versions (edit history) or only heads.
