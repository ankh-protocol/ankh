# Binary relay framing, version 1

Proposal for [binary events](https://github.com/ankh-protocol/ankh/pull/13)
with [numeric responses](https://github.com/ankh-protocol/ankh/pull/15).
This profile is not the JSON relay protocol on this branch. Peers must select
it explicitly. A relay never converts a signed record from one version to
another.

## 1. Message boundaries

A frame starts with one unsigned opcode byte. The opcode selects the direction
and the exact layout of the remaining bytes (§4). Names such as `PUBLISH` and
`EVENT` appear only in documentation, APIs and logs. There is no outer CBOR
array, message name, padding or JSON serialization.

```text
frame         = opcode payload
stream-record = uleb128(byte-length(frame)) frame
```

The last field occupies the rest of the frame. A relay can forward a stored
event by writing the delivery opcode and subscription number, then the record
bytes unchanged. It need not decode the body to construct the frame.

| Transport | Binding | Boundary |
| --- | --- | --- |
| WebSocket | Negotiate `ankh.v1` with `Sec-WebSocket-Protocol` | One frame per **binary message**, after reassembling fragments. No application length prefix. |
| Single HTTP request or response body | `Content-Type: application/vnd.ankh.v1` | Exactly one frame. |
| Ordered bidirectional byte stream | `length` followed by `frame`, repeated | `length` is the shortest unsigned LEB128 encoding of the frame byte count, excluding the prefix. |

For a non-HTTP byte stream, select `ankh.v1` in the transport handshake
before reading a length. There is no in-band format sniffing or version byte
on each frame. An HTTP error with a protocol body uses a single `NOTICE`
or `OK` in the negotiated encoding. Blob HTTP requests use §5 instead.

Single-frame HTTP supports `PUBLISH`, `PUBLISH_COMPLETE` and `SEAL` only.
Send one POST to the configured relay endpoint and expect one `OK` or
`NOTICE` in the response. Reject other request opcodes with HTTP 400.
No session carries over to another request. Use a bidirectional connection
for subscriptions, challenges and `AUTH`, including a publication that
requires a challenge.

A sender must not fall back to JSON if negotiation fails. Reject WebSocket
text messages with close code 1003. Reject an unsupported HTTP request media
type with 415. Existing HTTPS name discovery is outside this binding.

A frame is 1 through 1,048,576 bytes after decompression. The complete signed
event inside it is at most 131,072 bytes, including its trailer. A relay may
advertise lower limits. Enforce limits while reading, before allocating from
a declared length. A stream prefix takes at most three bytes. Reject zero,
overlong encodings, a continuation bit on byte three, and lengths above the
limit. A read can split a prefix or payload or contain several frames. EOF is
clean only between frames. Abort a malformed stream without scanning for the
next message. On WebSocket, close with 1009 for oversize or 1002 for malformed
framing. A well-framed request that fails validation gets an application
response instead.

## 2. Encoding

For fields marked as CBOR maps, use
[RFC 8949 §4.2.1](https://www.rfc-editor.org/rfc/rfc8949#section-4.2.1):
definite lengths, shortest integer and length encodings, and map keys in
strictly increasing encoded byte order. Keys are text. Reject invalid UTF-8,
duplicate keys, floats, null, undefined, unsupported tags, and trailing bytes.
Do not normalize Unicode. Reject declared counts that cannot fit in the
remaining input. Limit CBOR containers to 32 levels including the outermost
map. Event bodies have their own eight-level limit.

- `sub` is a client-assigned subscription number from 1 through 4,294,967,295
  in shortest unsigned LEB128. Reject zero, overlong encodings, truncation
  and overflow. The fifth byte, if present, must be `01` through `0f` hex.
  Both subscription types share one number space on a connection. Clients
  keep labels like `feed` locally.
- `status` is an unsigned 16-bit big-endian integer, without a CBOR header.
  `details`, when present, is one nonempty deterministic CBOR map. Omit
  the field entirely when there are no details.
- `id`, `prev`, `heads` entries and key digests in fixed fields are 32-byte
  strings. Version 1 fixes SHA-256, so the multihash prefix is implicit.
  The external digest spelling is lowercase hex of `12 20` followed by the
  digest. An identity in a fixed field is the 32-byte root public key.
- Keep [upstream's key digest](https://github.com/ankh-protocol/ankh/blob/a881673907e484fe867182f5434b661f62bcdd6b/spec/01-encoding.md#5-keys-and-key-digests):
  validate the canonical `did:key` first, then take `SHA-256(UTF-8(DID))`,
  including `did:key:z`. Neither the CBOR pair nor the decoded multicodec
  bytes are the hash input. Use the digest bytes for key lookup and sealing.
- Queries and envelope filters are CBOR maps. Use integer Unix milliseconds
  for protocol times and signed integers `1` and `-1` for sort directions.
  Identifiers in filters, slots, and ordinary body references retain their
  upstream text spelling (`did:key`, hex multihash, or `ankh://`) so joins
  compare equal. Compare IDs lexically in their external spelling for ties.
- `event` is one complete signed record (§3), starting at its version byte.
  Do not add a byte-string header or a second record length.
- `envelope` is [#13's deterministic CBOR map](https://github.com/ankh-protocol/ankh/blob/8b03212318f284a39728f9254998ff8363bc9a45/ref/src/seal.ts#L139-L179)
  with exactly `v`, `to`, `sent`, `recipients`, `payload` and `id`. The two
  envelope opcodes imply `type: "envelope"`. Reject an explicit `type`.
  For ID verification, restore that constant, remove `id`, encode the map
  deterministically and hash it as in #13. Use the DID-derived digest above
  for recipient keys. The encrypted letter contains a signed record. Its
  links are not visible to the relay.

## 3. Signed event boundary

Keep [#13's order and widths](https://github.com/ankh-protocol/ankh/blob/8b03212318f284a39728f9254998ff8363bc9a45/spec/04-events.md#1-format).
`field(x)` means minimal unsigned LEB128 byte
length followed by exactly those bytes. There is no alignment padding.
Square brackets denote presence controlled by a flag, not transmitted bytes.

```text
prefix = 01 flags author [key] published updated [expires] [prev]
         field(kind) field(slot) [field(index)] field(body)
record = prefix SHA-256(prefix) signature
```

`01` and `flags` are one byte each. Times are big-endian signed 64-bit
milliseconds in the upstream timestamp range. Kind and slot are UTF-8.
For `key` the slot is the issued key's external digest (`1220` plus 64 hex
digits). The trailer is a raw 32-byte ID and
a raw signature (7,856 bytes for `key`, 666 otherwise in this draft).
Check that SHA-256 of the received prefix equals the ID. Follow #13 for
signatures: SLH-DSA signs the raw 32-byte ID of a `key` event with context
`ankh/v1/key`. Falcon signs `UTF8("ankh/v1/event") || 00 || ID` for all
other events. `00` is one zero byte. Neither input includes the multihash
prefix or a text encoding of the ID. The opcode, subscription number and stream
length never enter the ID. A decoder must consume the exact record, including
the trailer.

| Flag mask | Meaning |
| --- | --- |
| `01` | Signing key digest present. Required except for kind `key`, where it is forbidden and the logical `key` equals `author`. |
| `02` | `prev` present. |
| `04` | `expires` present. |
| `08` | Signed `index` map present, encoded separately as deterministic CBOR using upstream's [index rules](https://github.com/ankh-protocol/ankh/blob/a881673907e484fe867182f5434b661f62bcdd6b/spec/04-events.md#13-indexes). |
| `30` | Body format, below. |
| `c0` | Reserved. Reject if either bit is set. |

All masks and values above and below are hexadecimal. Preserve the format in
the exported event. Never guess it from the body or change it in transit.

| `flags & 30` | Format | Bytes in `field(body)` |
| --- | --- | --- |
| `00` | `binary` | One deterministic CBOR map, including native byte strings and blob links. |
| `10` | `text` | UTF-8 directly, without a CBOR string header. Expose the value as `content` for indexing. |
| `20` | `raw` | Uninterpreted bytes directly. No index declaration. |
| `30` | Reserved | Reject in version 1. |

A structured body always uses `binary`, including when imported from JSON.
An empty map is `01 a0` including its length. Empty text and raw fields are
`00`. Never collapse an empty map to zero bytes.

Structured bodies use Ankh's body names, homogeneous arrays, booleans, strings and
integers from 0 through 2^53 − 1. Encode `key`'s `until` as a timestamp in
milliseconds, which can be negative. Kinds `key` and `encryption-key` require
`binary` and keep #13's `[algorithm, public-key-bytes]` pair at `body.key`
and `body.kem`.
Map `falcon512` and `mlkem768` to the corresponding upstream DID multicodecs
before computing key digests. Export each typed key as a canonical `did:key`
and reconstruct the pair on import. The pair is not an application array.
`auth` and `deletion` require a map body.

For example, the object `{"content":"Hello"}` encodes as the same 15 bytes
as in #13: `a1 67 63 6f 6e 74 65 6e 74 65 48 65 6c 6c 6f`. A `text` body
containing `Hello` encodes as `48 65 6c 6c 6f`.

The off-wire JSON event requires a top-level `format` string: `binary`,
`text` or `raw`. Map it to the corresponding flag bits above. Reject a
missing or unknown format and a mismatched `body`. Use an object for
`binary`, a string for `text` and a canonical unpadded base64url string
for `raw`. Thus `{"format":"text","body":""}` and
`{"format":"raw","body":""}` preserve different signed prefixes.
Represent inline bytes as a single-member
`$bytes` object with canonical unpadded base64url. A single-member `$blob` object
contains the lowercase base32 CIDv1 string with multibase prefix `b`.
These wrappers are atomic values, never regular maps or query operators.
Reject extra fields and noncanonical spellings. Only an explicitly typed
link denotes external content. A string that resembles a CID stays a string.

A link on the wire is CBOR tag 42 over a 37-byte byte string. Accept only the
following encoding, where `hash` is SHA-256 of the exact file bytes:

```text
d8 2a 58 25 00 01 55 12 20 <hash:32>
```

Permit this tag only at blob-value positions in event bodies. For an `exact`
index, expose a link as its canonical CID text to queries. Inline bytes are
not indexable. A relay tracks all typed links for storage independently of
which body paths the author indexed. No blob fetch is needed to check a
signature or convert a record to its JSON view and back.

## 4. Frame grammar

Each row gives the first byte in hex, followed by the payload fields in wire
order. Spaces separate fields in the notation only. Brackets mark an optional
final field. Dispatch on the whole byte. `00` and every unassigned opcode are
reserved. Reject unknown or wrong-direction opcodes, missing fields, malformed
encodings and trailing bytes as framing errors (§1). Never try another layout.
An invalid signature or a disallowed query is an application error, not a
framing error.

The tables below are the base profile. `ankh.v1.sync` adds §7.
`ankh.v1.peer` adds §8 and includes §7.
`ankh.v1.recovery` (§13) uses the same binary boundaries but a separate
command set. A relay may support any of these profiles independently.

| Client → relay | Name | Payload | Operation |
| --- | --- | --- | --- |
| `01` | `PUBLISH` | `event` | Store the event without a file retention request. |
| `02` | `PUBLISH_COMPLETE` | `event` | Store the event and retain its linked files (§5). |
| `03` | `REQ` | `sub query` | Open an event subscription. |
| `04` | `CLOSE` | `sub` | End either type of subscription. |
| `05` | `SEAL` | `envelope` | Publish an encrypted envelope. |
| `06` | `REQ_SEALED` | `sub filter` | Open an envelope subscription. |
| `07` | `AUTH` | `event` | Answer a challenge with an `auth` event. |

| Relay → client | Name | Payload | Operation |
| --- | --- | --- | --- |
| `11` | `EVENT` | `sub event` | Deliver an event. |
| `12` | `SEALED` | `sub envelope` | Deliver an envelope. |
| `13` | `EOSE` | `sub` | End stored results. The subscription stays open. |
| `14` | `CLOSED` | `sub status [details]` | End or refuse a subscription. |
| `15` | `OK` | `id status [details]` | Result of either publish operation, `SEAL` or `AUTH`. |
| `16` | `NOTICE` | `status [details]` | Notice or error without a usable request ID. |
| `17` | `CHALLENGE` | `challenge` | Issue a nonempty UTF-8 challenge, without a string header. |

An open subscription number cannot be reassigned. Reject a duplicate open
with `NOTICE` 400 and leave the original subscription intact. On `CLOSE`,
stop delivery and send `CLOSED` 200 after any queued deliveries. Ignore a
`CLOSE` for an already closed number. A client may reuse a number only after
receiving `CLOSED`, never on `EOSE` or just after sending `CLOSE`. These
rules rely on ordered delivery in each direction. A new connection starts
with no subscriptions.

Use #15's integer statuses (100–599), numeric reasons and typed details.
Only 2xx means success. Keep `message` diagnostic only. Ignore unknown detail
keys and fall back to the status for unknown reasons. `heads` is an array of
IDs, `key` is a digest, and `unindexed` has the shape of `index`. A status
inside a frame is distinct from the HTTP status. Correlate `OK` by ID.
Allow at most one pending operation per ID on a connection, including
upgrades from event-only to complete storage. After a disconnect the result
may be unknown. Retry publication with the original record and opcode.

## 5. Complete publication and blob bytes

On `PUBLISH_COMPLETE`, authenticate the storage requester, validate the signed
record and check publication policy. Apply the ordinary head-conflict rules
to a new event. An already accepted ID is not a competing version of itself.
A relay without blob storage returns 501. Check every distinct link even if
the event already exists. Do not charge the author merely because another
client submitted a copy of their event.

If required bytes are missing, reply `OK` with 409 and proposed reason `7`
(`BLOBS_MISSING`). `details.missing` is a nonempty array of distinct raw
32-byte SHA-256 hashes referenced by this event. Each has an aligned entry in
`details.tickets`, an array of opaque byte strings. Limit each reply to 64
pairs and each ticket to 512 bytes. A retry can reveal the next batch. Do not
publish a new event or confirm complete storage while any file is missing.

Use the relay's advertised HTTPS blob origin. `HEAD /<hash>` checks presence,
`GET /<hash>` retrieves bytes and `PUT /<hash>` uploads the exact bytes. The
path uses 64 lowercase hex characters without the multihash prefix. Send a
ticket as `Authorization: Ankh <unpadded-base64url>` only to its issuing
storage origin. Bind tickets to requester, origin, operation, event ID, hash,
byte limit and expiry. Never forward credentials on redirects.

Stream PUT into temporary storage, enforce the limit, and check the hash
before accepting bytes. Return an empty response body with 201 for new bytes,
200 for existing bytes, 409 for a hash mismatch or 413 for oversize. Discard
failed uploads and expire unclaimed files. Verify complete GET responses
against the signed link. A byte range alone cannot verify the whole file.

Retry `PUBLISH_COMPLETE` with the same signed event after upload. Recheck authorization,
key state, expiry, deletion and head conflicts. Commit the retention claims
and any new event together before notifying subscribers. Return 201 for a
new event or 200 for an existing one, with `details.complete: true` in both
cases. A client requesting complete storage must require this confirmation.
A replay must not create duplicate claims or subscription deliveries.
Keep each claim while the relay retains that event version. Release it on
removal, deletion or expiry of the version. A file with other live claims
must survive. Event-only delivery carries no storage promise.

## 6. Framing vectors

All bytes are hexadecimal. Prepend the stream prefix only on byte streams.
`<id:32>` stands for the 32 digest bytes, not their text spelling. Statuses
and subscription numbers in the first column are decimal.

| Message | WebSocket message (also HTTP where §1 permits) | Stream prefix |
| --- | --- | --- |
| `REQ` 1, empty `where` | `03 01 a1 65 77 68 65 72 65 a0` | `0a` |
| `CLOSE` 1 | `04 01` | `02` |
| `EOSE` 128 | `13 80 01` | `03` |
| `CLOSED` 1, status 200 | `14 01 00 c8` | `04` |
| `OK` status 201 | `15 <id:32> 00 c9` | `23` |
| `NOTICE` status 503 | `16 01 f7` | `03` |

For an 897-byte record `R`, `01 R` publishes it and `02 R` requests complete
storage. Each frame is 898 bytes, with stream prefix `82 07`. Delivery to
subscription 1 is `11 01 R`, 899 bytes, with stream prefix `83 07`.

Reject `04 00` (zero subscription), `04 81 00` (overlong 1), `04 01 00`
(trailing byte), `16 01` (truncated status) and `82 65 43 4c 4f 53 45 61 78`
(the old CBOR array). The relay stream `02 13 01 03 13 80 01` carries two
`EOSE` frames for subscriptions 1 and 128, regardless of read boundaries.

## 7. Synchronizing a query

`REQ` delivers events. `SYNC` maintains the ordered result of a query on one
relay. Use `REQ` for arrivals such as typing indicators. Use `SYNC` for a feed
window, a follow list, key heads or a retained inbox. A window can change
without a new matching event: a mute can hide a post, an edit can change its
rank, or an expiry can bring the next item into the window.

`SYNC` does not promise delivery of every intermediate version or every
message sent while offline. For history, request `versions: "all"` and check
the relay's retention policy. An inbox window is not a read receipt.

### 7.1 Binding and result

`ankh.v1.sync` includes the base profile and requires an ordered bidirectional
connection. A WebSocket client may offer both profiles. If the relay selects
`ankh.v1`, use ordinary queries and mark the cached view stale until refreshed.
Never send extension opcodes on the base profile.

A **view** is a list of distinct raw 32-byte IDs in the order the relay would
return at one instant. Evaluate visibility, versions, filters and joins before
sort and limit. Break ties by ascending ID. For envelopes use descending
`sent` then ascending ID. Reevaluate joins against stored items too, unlike
the arrivals-only rule for an ordinary live `REQ`. Keep `limit` in force
throughout the subscription. Without a limit the result must be complete.

A view holds at most 16,384 IDs. A relay may advertise a smaller cap. If a
result cannot fit, send `CLOSED` 413, never a truncated checkpoint. Refuse
queries the relay cannot maintain from its indexes with `CLOSED` 422.
The limit bounds a single view, not the client's record cache.

```text
root = SHA-256(UTF-8("ankh/v1/view") || 00 || kind || id₀ || … || idₙ₋₁)
```

`00` is a single zero byte. `kind` is one byte: `00` for events, `04` for
envelopes. The IDs need no counts or separators. Order matters. The root of
the empty event view is
`9358f040414d20fc9f0e8cc2ac7ba6c4ad6b220aa970436c42632caa28d798c7`.

Scope saved views to the relay, authenticated principal or anonymous session,
kind and exact deterministic query or filter bytes. Bind relay caches to the
same scope and visibility policy. A root identifies a list, not a permission,
a timestamp or proof that a relay returned everything. Never offer another
relay a saved root as an inventory of the client's private cache.

### 7.2 Additional frames

Use §4's subscription numbers and lifecycle. `mode` and `kind` are single
bytes. `start` and `count` are shortest unsigned LEB128 integers. `root`
and `base` are raw 32-byte digests. Names are local.

| Client → relay | Name | Payload |
| --- | --- | --- |
| `08` | `SYNC` | `sub mode [base] query-or-filter` |
| `09` | `FETCH` | `sub kind id…` |

| Relay → client | Name | Payload |
| --- | --- | --- |
| `18` | `COPY` | `sub start count` |
| `19` | `IDS` | `sub id…` |
| `1a` | `STATE` | `sub root` |
| `1b` | `SAME` | `sub` |

`SYNC` mode bits:

| Mask | Set | Clear |
| --- | --- | --- |
| `01` | `base` follows. The client has the complete ordered ID list for this root. | Start without a list. |
| `02` | Send IDs instead of record bytes for new entries. | Send new records inline, except on a base cache miss. |
| `04` | Envelope filter and envelope IDs. | Event query and event IDs. |

Reject any other bits. `FETCH` takes only `kind`, not `mode`. An ID run
fills the rest of its frame with whole, distinct IDs. `IDS` carries 1 to
16,384 IDs. `FETCH` requests 1 to 256 IDs on a **separate** unused number.

### 7.3 Building the next list

The relay checks access and evaluates the current view before comparing
roots. If the supplied base equals the current root, reply `SAME` and go
live. This works even after a relay restart. `SAME` is legal only as the
first response to a `SYNC` with a base.

Otherwise start with an empty output list. The relay appends entries using
these frames, in order, then sends `STATE`:

- `COPY` appends `count` IDs starting at zero-based `start` in the **previous
  committed list**, never in the output. `count` must be positive. Check
  bounds before addition. Runs can arrive in any source order.
- `EVENT` or `SEALED` appends the ID of the supplied record and provides
  its bytes. Use the frame matching the view kind. Check the ID against the
  record. Do not accept these frames on an ID-only view.
- `IDS` appends IDs without record bytes. Use it in ID-only mode. If the
  relay lacks the previous list and the root changed, send the entire new
  list as `IDS`, even in inline mode. No old list is required for this path.

Every ID in the output must be visible in the new result. There is no
implicit carry-over. Reject duplicate IDs, a copy without a base, a wrong
record kind, an oversized result or a mismatched root. `STATE` with no
preceding entries commits the empty list. The first `STATE` or `SAME`
ends the initial catch-up. Do not send `EOSE` on a sync subscription.

For example, to change `[A, B, C, D]` into `[X, A, B, D]`, send `EVENT X`,
`COPY 0 2`, `COPY 3 1`, then `STATE` for the four resulting IDs. The removal
of `C` says nothing about why it left the view. A relay can find these runs
by looking up each new ID's position in the previous list and grouping
consecutive positions. It need not compute a minimum edit script.

On `STATE`, recompute the root and atomically persist the list, root and
which records are missing. The list is a membership checkpoint, not a claim
that all records are present or verified. Keep missing IDs recoverable from
the list even after cache eviction or `SAME`. A disconnect or `CLOSED`
before `STATE` discards the partial list. On a bad delta, close that
subscription, retry once without a base in ID-only mode, then report failure
if it still fails. Never acknowledge a partial list as current.

### 7.4 Getting the bytes

Keep immutable records by ID separately from each relay's view. `FETCH`
returns ordinary `EVENT` or `SEALED` frames on the fetch number, followed
by `CLOSED` 200, without `EOSE` or live delivery. Return requested records
at most once, in any order. Apply the same authorization, expiry and deletion
checks as a direct lookup, including for old versions. Omit unavailable and
inaccessible IDs alike. A successful close ends the lookup, not a guarantee
that every record was available. A rejected lookup uses non-2xx `CLOSED`.

Batch only the missing IDs and share outstanding lookups across views when
authorized. Late responses may fill the cache but never insert an ID into a
newer view. If a record is still missing, try another authorized source or
refresh the view. Show unresolved entries as such. Do not loop on the same
omission. `FETCH` must not become a way to read another identity's inbox.

A cached ID alone does not establish authorship. Verify signatures, resolve
missing keys, and refresh key heads independently of the feed. Retain known
revocations. A relay's removal is not a signed deletion. Apply verified
deletions and local expiry across views even if another relay still lists
the ID. Keep these local exclusions separate from the list used for `COPY`.
Never infer a deletion or resolve competing heads by comparing relay roots.
Blob retention and download remain separate from record synchronization.

### 7.5 Crossing into live delivery

At one consistent read point, capture the result and start tracking changes
after that point. An indexed snapshot plus a change-log position is one way
to do this. Writes during transmission must affect the next evaluation.
Include expiry timers, replacements, deletions, join dependencies and changes
to visibility. Do not use `published`, `updated` or `sent` as arrival cursors.

Serialize updates per subscription. Each update uses the last emitted
checkpoint as its base. Skip unchanged live results. A slow reader may
receive a coalesced update to the latest view, but the relay must finish
the current update or close the subscription. Recheck access before
delivery. If authorization changes invalidate the snapshot, close with 403.
If the relay loses its change position or exceeds its queue budget, close
with 503 rather than silently dropping changes. Reconnect from the last
**locally committed** list. No per-event delivery acknowledgement is needed.
Publication results still require `OK`.

### 7.6 Wire examples

Hexadecimal, WebSocket payloads. `R` is a root and `E` is a signed event.

| Operation | Bytes |
| --- | --- |
| Start an inline event view on 1 with empty `where` | `08 01 00 a1 65 77 68 65 72 65 a0` |
| Resume it | `08 01 01 <R:32> a1 65 77 68 65 72 65 a0` |
| Confirm unchanged | `1b 01` |
| Prepend a record | `11 01 <E>` |
| Keep the first 49 previous IDs | `18 01 00 31` |
| Commit the new window | `1a 01 <R:32>` |
| Fetch two event records on 2 | `09 02 00 <id:32> <id:32>` |
| Finish that lookup | `14 02 00 c8` |

## 8. Relay-to-relay repair

Two relays may keep different histories, serve different authors or disagree
about which edit to accept. Repair asks **which records can I import from
this peer?** It does not make the peer authoritative for local storage.
A pull never uploads local-only records or deletes them because the other
side lacks them. For two-way repair, each relay initiates its own pull.

### 8.1 What peers compare

Negotiate `ankh.v1.peer` on an ordered, encrypted, bidirectional connection.
The dialing relay is the client in §4. Authenticate it with `AUTH` and check
a separate replication grant before exchanging inventory. Authenticate the
serving relay against its configured endpoint. Agree on allowed scopes before
opening a repair. A normal read grant does not authorize bulk replication.

A scope selects public events by the leading bytes of their author's raw
root key. It is one byte `n` followed by exactly `n` prefix bytes, `0 ≤ n ≤ 32`.
`00` selects all authors and requires an explicit grant. `20` followed by a
root key selects one author. A busy scope can be split by the next byte.
Both sides apply export policy **before** making a fingerprint or list.
Even a comparison can disclose IDs held by the initiator. Use a one-way
inventory pull if the initiator must not disclose its local set. Fetches
still reveal which IDs it requests.

Compare distinct event IDs across **all retained versions**, not just heads.
Exclude expired and deleted versions, ephemeral deliveries, authentication
events, private envelopes and file bytes. Each round covers one lane:

| Byte | Lane | Contents |
| --- | --- | --- |
| `00` | Keys | Root-signed `key` versions, including revocations |
| `01` | Deletions | Retained signed `deletion` events, even for addresses with no remaining records |
| `02` | Data | Other eligible events, including public `encryption-key` events |

No sort, limit, join, body search or timestamp cutoff applies. If the relay
cannot serve the requested scope, refuse it rather than silently substituting
a smaller scope. A successful round covers the peer's exportable inventory
at its snapshot, not every event ever published.

### 8.2 Additional frames

| Direction | Byte | Name | Payload |
| --- | --- | --- | --- |
| Puller → source | `0a` | `REPAIR` | `sub mode lane scope [packet]` |
| Puller → source | `0b` | `STEP` | `sub packet` |
| Puller → source | `0c` | `WATCH` | `sub scope` |
| Source → puller | `1c` | `RANGE` | `sub packet` |
| Source → puller | `1d` | `HINT` | `sub lane id…` |

`mode` and `lane` are bytes. A `HINT` contains 1 to 256 distinct raw IDs.
Use §4's subscription namespace, cancellation and terminal `CLOSED` rules.
Each `REPAIR` opens a new subscription. Pick a mode for each lane:

| Mode | Use | Exchange |
| --- | --- | --- |
| `00` | Mostly alike | `REPAIR` includes the initial Negentropy packet. Alternate `RANGE` and `STEP` until the puller has no next packet. It sends `CLOSE` and waits for `CLOSED` 200. |
| `01` | Unknown or little overlap | No packet. Stream §7 `IDS` frames, then `CLOSED` 200. Compare locally. |
| `02` | Empty destination | No packet. Stream §4 `EVENT` frames, then `CLOSED` 200. Enforce an explicit byte and validation budget. |

An empty list or export sends only `CLOSED` 200. No `STATE` or `EOSE` ends
a repair. Use §7 `FETCH` with kind `00` on separate numbers for missing
records. Check each returned ID, author and lane against the request. Deduplicate
work across peers. A peer grant limits every lookup, including dependencies.
Recheck visibility before serving bytes. Missing, inaccessible or no longer
available records do not count as imported. A `CLOSED` 200 ends a transfer,
not an assertion of successful local admission.

### 8.3 Range packets

Use [Negentropy v1](https://github.com/hoytech/negentropy/blob/fe0bb8ad4d636776e2e16c4f2369c4eae47f1b34/docs/negentropy-protocol-v1.md)
directly. A packet occupies the rest of its frame. Keep its `61` version
byte and its own **most-significant-group-first** varints. Only the outer
Ankh subscription number and stream length use unsigned LEB128. Do not
hex-encode packets or wrap them in CBOR.

```text
order = floor((updated_ms + 62167219200000) / 300000)
item  = (order, raw_event_id)
```

This counts five-minute buckets since UTC year 0000. Sort ascending by bucket
then by raw ID. Use exact integer arithmetic. The full timestamp range fits
in 31 bits after bucketing. Peers derive the same bucket from the signed
record even when receipt times differ. The first range starts at zero,
and the comparison covers all buckets. A backdated event cannot fall behind
a resume cursor because there is no time cursor.

Pin each local inventory for the round. Bound packets to 65,536 bytes,
validate bounds and counts before allocation, and permit only one outstanding
packet per subscription. Deduplicate reported differences across packets.
A fingerprint match is an optimization, never proof of authenticity or
completeness. For an exact comparison of the offered IDs use list mode.

Use local budgets for bytes, round trips, elapsed time, pinned snapshots
and outstanding fetches. If comparison becomes more expensive than a list,
cancel and reopen in list mode if policy and budget allow. On malformed
packets fail the round. If a snapshot can no longer be served safely,
terminate with `CLOSED` 403 for lost authorization or 503 for lost state.
Discard unfinished comparisons, not already verified imports. Never silently
downgrade to a wider or less restricted export.

### 8.4 Import order and conflicts

Run keys, then deletions, then data. Within a lane, stage out-of-order records
by ID and resolve missing predecessors before their children, regardless of
timestamp order. Bound pending bytes and dependency depth. A missing `prev`
is not permission to treat an edit as a first version. Request the missing
history from an authorized peer or report the chain unresolved.

Run ordinary local publication checks at admission, including signature,
author, key state, deletion cutoff, expiry, `prev`, `published`, and local
policy. Recheck mutable state at commit. Never insert peer bytes through an
unchecked store path. Importing an accepted ID again has no side effects.

- A competing edit is a conflict. Keep the local head, report both IDs and
  leave merging to the author. Neither a later timestamp nor a peer majority
  signs a merge.
- If key history is incomplete or conflicting, pause dependent imports.
  Never discard evidence of a root-signed revocation or choose a less
  restrictive branch to make a record pass.
- Apply an accepted deletion to **all** covered local versions, including
  records from other peers. Preserve the tombstone and enforce its cutoff
  on subsequent arrivals. A later first version can restart the address.
- A newly received event signed with a revoked or expired key fails admission
  even if the peer accepted it before revocation. This also affects old
  deletions. Do not bypass the check by importing data before keys. If a
  deletion cannot be resolved, hold affected imports and report the gap.

Track accepted, already present, unavailable, unresolved, conflicting and
refused IDs separately. Do not claim convergence with gaps. Suppress repeated
failed downloads with bounded, peer-scoped backoff. Retry on relevant state
changes. A bad signature from one peer must not poison an ID globally:
the signature lies outside the hashed prefix.

Blob retention is a separate local choice. Fetch only authorized linked
content the relay intends to retain, verify the bytes against the signed
hash and account for retention locally. A peer's storage promise does not
transfer with an event.

### 8.5 Live updates and recovery

For ongoing replication, open `WATCH` first. The source registers the watch
before sending `EOSE` as a ready barrier. It then sends `HINT` for newly
exportable IDs, including key changes and deletions. Begin the three repair
rounds after that barrier and queue or deduplicate hints during repair.
A hint only schedules a lookup. It cannot revoke a key, delete an address
or certify a record. Process control changes before dependent records.

Bound queues on both sides. If either loses coverage, end the watch and
repeat the barrier and repair with backoff. Repeat repair periodically even
on a healthy connection. A restart requires neither a durable per-peer log
nor a clock shared between relays. Republish hints only for newly admitted
IDs, not duplicates. This stops echoes in cycles of peers.

### 8.6 Wire examples

| Operation | WebSocket payload, hex |
| --- | --- |
| Watch all authorized public lanes with an all-author grant on 1 | `0c 01 00` |
| Watch ready | `13 01` |
| List keys for all authors on 2 | `0a 02 01 00 00` |
| Stream deletions for author `A` on 3 | `0a 03 02 01 20 <A:32>` |
| Compare data on 4, empty local inventory | `0a 04 00 02 00 61 00 00 02 00` |
| Continue comparison on 4 | `0b 04 <packet>` |
| Source comparison reply on 4 | `1c 04 <packet>` |
| Deletion hint on 1 | `1d 01 01 <id:32>` |

## 9. Portable history and concurrent edits (proposed revision)

This is a design alternative to §8.4, not a change to the current admission
rules. It needs coordinated support in signers, stores and clients. Never
send a merge to a peer that interprets §3's `40` bit as reserved. Nothing
in a repair request grants permission to bypass validation.

Negotiate `ankh.v1.sync.history` for §7 clients or `ankh.v1.peer.history`
for §8 peers. Each extends its named bidirectional profile with all of §9.
Only these profiles permit `body.history`, merge records and the additional
opcodes below. A history-aware store must not present a partial key history
as current to an older client. If a request or live update needs these
records, refuse it with status 501 or end the subscription with `CLOSED`
501. Never strip signed fields, skip a revocation or substitute an earlier
key version. Use a compatible connection to resolve the key before accepting
dependent writes. A root signer serving older clients should publish a
plain revocation first, then endorse history in a later version.

### 9.1 What the signatures prove

An event signature proves that a key signed a particular ID. A stolen key
can sign a different ID today with yesterday's `updated`. Even proof that
a record existed before revocation does not establish who controlled the
device then. A relay's clock, a `prev` chain and agreement between relays
cannot resolve that question.

The identity root can make a narrower statement: **I authorize this exact
record for historical import.** Call that an endorsement. It does not certify
a signing time. Keep the original record, ID, signature and compromise
warning. Record the endorsement separately. An unauthenticated timestamp
never substitutes for one.

### 9.2 Endorsements in key events

Allow a root-signed `key` event to carry an optional `body.history` map with
`count` (1 through 4,294,967,295) and `root` (32 raw bytes). The signature
covers this map in the existing key context. The scope is the key event's
author and issued key digest. No ordinary signing key can issue endorsements.

An owner can include a batch when retiring a device, or add one in a later
key version after recovery. Never delay revocation to collect history.
Verify the local signing journal or individually review records before
approving them. Never ask a root signer to endorse an opaque inventory
provided by the device being revoked or by a relay. Display deletions and
standalone snapshots separately. An endorsement is permanent. Omitting it
from a later key version does not withdraw it. Retain the signed key versions
containing endorsements and the material needed to produce their proofs.

Each entry binds exactly one action byte to one raw event ID:

| Byte | Root authorizes | Limits |
| --- | --- | --- |
| `00` | Import an ordinary record, including an edit or merge | Normal parent checks still apply. |
| `01` | Apply this signed deletion | Check author, targets and signed deletion cutoff. Never a blanket right to delete. |
| `02` | Use a full replacement value as a standalone snapshot if ancestry was pruned | Cannot suppress unknown branches or override a known deletion. |

`00` and `02` exclude `key`, `deletion` and `auth`. `02` requires a version
with parents. No action authenticates a connection, authorizes a different
event or reactivates a signing key. Private letters and envelopes do not
belong in a public history batch.

Sort entries by raw ID ascending. Reject duplicate IDs in a batch. Use the
[RFC 9162 §2.1](https://www.rfc-editor.org/rfc/rfc9162#section-2.1) SHA-256
tree and inclusion paths with the 33-byte entries as inputs:

```text
leaf   = SHA-256(00 || action || id)
branch = SHA-256(01 || left || right)
```

Split each non-singleton list at the largest power of two strictly smaller
than its length. Never duplicate an odd leaf. An inclusion proof checks one
entry, not the ordering, uniqueness or completeness of the rest of the list.
A one-entry batch with action `00` and 32 zero ID bytes has tree hash
`eb142b0cae0baa72a767ebc0823d1be94e14c5bfc52d8e417fc4302fceb6240c`.
This is a hash vector, not an event.

### 9.3 Getting the evidence

These opcode allocations are provisional for the revised profile only.
Use a fresh subscription number and end each request with `CLOSED`. Preserve
all record and inventory access checks. A request does not confer read access.

| Direction | Byte | Name | Payload |
| --- | --- | --- | --- |
| Requester → source | `0d` | `PROVE` | `sub event-id…` (1–256 distinct IDs) |
| Source → requester | `1e` | `PROOF` | `sub event-id key-event-id action index sibling…` |
| Requester → source | `0e` | `MANIFEST` | `sub key-event-id` |
| Source → requester | `1f` | `ENTRIES` | `sub (action id)…` |

IDs and sibling hashes are each 32 bytes. `index` is a zero-based shortest
unsigned LEB128 integer below `count`. Siblings run from leaf to root.
Require the exact path length for that position and tree size, at most 32.
Fetch a missing key event by its ID. Verify its ID and root signature, the
event's own ID and signature, matching author and key digest, action, and
path to the signed root. Check signatures even on proof hits: the event ID
covers the unsigned prefix, not the signature bytes.

For bulk transfer concatenate `ENTRIES` frames in order, each with 1 to
16,384 whole entries. Enforce local size budgets before accepting a manifest.
Check exact count, order, unique IDs and tree root before using the result.
Do not trust a partial transfer. A source must refuse a full manifest if
it cannot disclose every entry. Use selective proofs instead. A missing
proof does not prove the record was never approved.

### 9.4 Applying the evidence

Keep direct `PUBLISH` checks unchanged for revoked and expired keys. In
repair only, a verified endorsement substitutes for the key's **current
permission to sign** for the one historical import. It does not waive event
expiry, known tombstones, structural checks, signature checks or local
policy. Apply approved deletions before data. A signature from a compromised
key without approval must not cause an address to be hidden or deleted.
Keep previously accepted tombstones. Do not undo a deletion on revocation.

A relay can keep an unresolved record and try another source for proof.
Unresolved records do not enter public indexes, contribute heads, suppress
other records or trigger blob downloads. Do not advertise them as accepted.
A missing proof, an unreviewed batch and a withheld deletion remain possible
gaps. Neither an endorsement nor a relay can prove no newer deletion exists.

### 9.5 A merge must name every branch it resolves

Keep first versions and single-parent edits byte-for-byte unchanged. For a
merge, set both `02` and `40` in §3's flags. Immediately after the existing
32-byte `prev`, write one byte `extra-count` (1–15), then that many additional
32-byte parent IDs. All 2–16 IDs, including `prev`, must be distinct and
strictly increasing in raw byte order. The JSON view uses `prev` for the
first and `merge` for the additional IDs. Omit `merge` on normal events.
All parent bytes enter the signed prefix. `80` stays reserved.

A merge is a full new value signed by the author, never a relay-generated
patch. Every parent must belong to the same address. A single-parent edit
keeps its parent's `published`. For concurrent first versions with different
creation times a merge takes the earliest parent `published`, so resolving
a fork cannot promote a post. Never merge across a deletion and restart.
`auth` and `deletion` cannot merge. Only the root may merge `key` versions.
Preserve every parent's revocation, with `compromised` stronger than `retired`.
Resolve outstanding key restrictions across forks before admitting data.

After a deletion, only branches rooted in first versions whose `updated`
exceeds the latest deletion cutoff contribute current heads. Apply this
test to every root of a merged branch, both on arrival and when a tombstone
arrives. An edit that outlives its deleted parent can remain in history,
but it cannot block a restart or become a parent in the new generation.
If the roots cannot be verified, apply §9.6. For example, if `A` is covered
but `B(A)` is newer than the cutoff, a later first version `C` is the sole
head among those records. Edit `C` directly; do not merge it with `B`.

For direct publication, compare the signed parent set to the relay's current
heads atomically. A first version needs no heads. An edit needs its sole
head. A merge must cover all known heads, or exactly 16 current heads when
more than 16 exist. Repeat to resolve a larger fork. Return `409` with the
current visible heads on conflict. A client missing a branch must fetch
and review it before signing a replacement.

A client can see both heads even when neither relay does. In that case
the proposed `0f` `INTEGRATE` request carries the missing branch and the
signed merge in one frame:

```text
0f publication-mode count field(record₁) … field(recordₖ) merge-record
```

`publication-mode` is the §4 publish opcode `01` or `02`. `count` is a
single byte from 1 to 64. `field` uses §3's length encoding. The final
record occupies the remaining bytes. The normal record and frame limits
apply. The bundle carries records only. For an ancestor requiring an
endorsement, the destination must already have the proof or obtain and
verify it through §9.3 before committing. If the proof is unavailable
or the records do not fit, repair the missing history first.

Stage only distinct ancestors of the merge, parents before children, at
the merge's address. Reject unrelated records. Apply §9's repair and proof
rules to each missing ancestor. Treat already accepted ones as duplicates.
The merge itself must pass ordinary **new publication** checks. Compare its
parent set to the heads of the staged union with current local state, not
just to the supplied branch. Recheck under the same atomic commit. If a
concurrent write adds a head, return `409` with the current visible local
heads. Never expose staged records or send notifications on failure.

Commit the ancestors and merge together. Return one `OK` for the merge ID.
The storage mode covers the merged value, not the ancestors. Apply §5's
complete-storage checks before accepting the bundle, including on a retry.
An already accepted merge cannot be used to import additional ancestors.
For example, a relay holding `A → B` needs only `C` alongside `M(B,C)` if
`C` also names `A`. A relay holding `A → C` needs `B` with the same `M`.

For repair, a parent need not *still* be a head. Accept a competing branch
only after ordinary verification and historical admission. Allow independently
created first versions as separate roots. Bound fan-out and pending bytes.
Compute heads from the eligible branches of the accepted graph. Remove a
parent only for a verified edge from an eligible child. If a late tombstone
excludes a merge, its edges can no longer suppress surviving parents.
Arrival order has no role. A relay cannot tell an offline
fork from a deliberately stale signed write. Compare-and-swap protects a
direct write at one relay, not all writes across the network.

If `B` and `C` both replace `A`, a signed `M(B,C)` consumes both. An unseen
`D(B)` arriving later leaves two heads, `M` and `D`. The next merge must
name both. A display preference never removes a head. Report conflicts to
the application rather than synthesizing a body or using a clock to discard
a branch.

### 9.6 Pruning and recovery limits

Keep verified parent edges when pruning bodies. Never trust a peer's unsigned
summary of missing edges. Fetch missing parents recursively within a budget.
Without them, keep the child unresolved unless the root explicitly approved
action `02`. A verified standalone snapshot can supply the value at an
otherwise unavailable address. Mark its history incomplete. It consumes
only verified same-address edges. Retain unrelated heads and re-evaluate
links when missing parents arrive. A known invalid edge is not a missing
edge. If a known deletion makes the generation ambiguous, require a verified
post-deletion chain instead.

Relays with the same eligible graph and tombstones derive the same heads.
This does not guarantee identical stores. Records accepted locally before a
revocation can still lack portable evidence. Recovery cannot reconstruct
lost bytes, discover hidden forks, undo destructive actions already taken
or establish who held a compromised root.

## 10. History during signing-key changes (proposed signer policy)

Prepare §9 endorsements as part of managing a device key. The device records
what the owner releases. The root decides which records to endorse when it
is next used. No new signature, journal field or sequence number appears on
an ordinary event. No relay has to interpret the owner's private journal.

### 10.1 Issue a key

Give each device its own signing key. Start an empty release journal scoped
to the root identity and that signing key's digest. Record the accepted
issuance event ID. Do not derive the device's signing secret from material
that also lets the device reproduce the root.

If the owner selects a finite `until`, arrange the next root interaction
before it passes. Use a fresh key for each scheduled term. Keep the old
deadline in later versions of the old key event, including history-only
updates. Never extend a lapsed key or silently drop its deadline. Otherwise
an event made during the lapse can pass as a new arrival after renewal.

This is a policy for the root signer. It does not change how an existing
verifier treats a root that explicitly renews a key. Without a deadline a
key can still rotate on device replacement. There is then no time bound on
the amount of activity since the last endorsement.

### 10.2 Record releases, not signatures

Keep the journal in the trusted publishing path. For each public publication:

1. Bind the owner's release decision to the exact signed bytes and intended
   action. Persist that decision with the outbox entry before sending.
2. Send the record. Record acceptance only for a matching successful publish
   result, including a successful duplicate retry. For complete storage,
   require §5's confirmation. An acknowledgement is delivery evidence,
   not evidence of the owner's intent.
3. Preserve an independent, authenticated backup of the decisions and
   recoverable record bytes. A copy protected only by the signing key is
   not independent if that key leaks. A backup of a compromised device's
   claims does not establish that its operator approved them.

Never populate the journal from a relay inventory or every call to `sign`.
Exclude drafts, `AUTH`, private letters, envelopes and transient activity.
An imported ancestor in `INTEGRATE` is not a new release by the merging
device. Keep uncertain sends pending. A lost response is neither a rejection
nor permission to publish a withdrawn draft again.

### 10.3 Prepare an endorsement

At a root interaction, freeze a journal position. The root signer checks
the record IDs, signatures, author, key digest and release decisions.
It recomputes the tree itself. Present ordinary confirmed releases as one
batch for approval. Separate pending sends, unexplained gaps and records
from untrusted sources for review. Require explicit approval of deletion
targets and cutoffs (`01`) and standalone snapshots (`02`). Never promote
an ordinary entry to a stronger action because an ancestor is unavailable.

Build the batch from approved entries not already covered for that action.
Skip an empty batch. Each §9 tree is independent. Verifiers accept the
union of verified endorsements for this author and key across retained
root-signed key versions, including versions that are no longer heads.
A later batch need not repeat previous IDs. The list is sorted by ID within
each batch, not appended to a single tree. Never infer uninterrupted history
from counts, journal positions or parent links.

A history-only checkpoint preserves the key's existing restrictions. It
costs a separate root signature. An endorsement included in an otherwise
necessary key update uses that update's signature. Never trigger an
unattended root signature merely because a timer or batch limit fired.

### 10.4 Change devices

For a planned handoff:

1. Confirm possession of a fresh signing key and verify its public key
   through the owner's trusted pairing path. Issue it with the root.
   Confirm that the destination relays can resolve it before switching.
2. Stop the old publisher from creating new releases. Resolve outstanding
   sends where possible, freeze the final batch and switch the outbox to
   the new key. Never silently re-sign an old pending record under a new ID.
3. Publish a root-signed version at the **old** key's address with
   `revoked: "retired"` and the approved batch, if any. A new key's issuance
   alone cannot retire the old one. Relays looking up the old digest must
   discover the retirement there.
4. Retain the signed key versions, manifests and recoverable records outside
   the retiring device. Verify a recovery read before discarding the last
   copy. The old signing secret is not needed to build or check proofs.

This is one owner interaction but two independently publishable key events.
A crash after issuance may leave both keys active. Display the overlap and
resume the outstanding retirement. If issuance fails, do not silently claim
the switch succeeded. If the old deadline passes, queue unsigned work until
a valid device key is available.

### 10.5 Lose a device

Revoke first. If control of the key is uncertain, publish `compromised`
without waiting for a backup, replacement key, manifest or proof server.
Do not depend on cooperation from the lost device. Propagate the revocation
at the old address and report which relays have not accepted it.

Keep existing endorsements. Treat the remaining journal as untrusted to
the extent the incident could have affected it. Only independently supported
or individually reviewed releases enter a supplemental batch. Publish the
batch in another root-signed version of the old key, preserving `compromised`.
No approval changes the key's signing permission or removes its warning.

### 10.6 Recover from interruptions

Persist the exact signed key record and manifest before transmission. Root
approval is irrevocable once signed, even if a relay's response is lost.
Retry the same bytes after a disconnect. On a head conflict, fetch and
verify every available key head, preserve the strongest restrictions, and
obtain fresh root authorization for a changed record. Never let a stale
checkpoint reopen a key or downgrade `compromised` to `retired`.

Track separately whether the root signed a batch, where the key update was
accepted, and whether an independent copy can actually produce the proofs
and records. Backups must outlive the device. A root hash cannot recreate
a lost manifest, and a manifest cannot recreate an event. Before destroying
the last root secret, finish any desired endorsements and test recovery.

## 11. Between root interactions (proposed client profile)

Consider a phone that publishes a note and disappears before the next
root interaction. The owner needs the bytes, evidence that they meant to
release those bytes, and eventually a root endorsement for §9 repair.
Those are three different jobs. A second device can do the first two.
It cannot grant a relay permission to import history.

### 11.1 Back up before sending

Offer a protected outbox. Pair the publisher to an independent store over
an authenticated, confidential channel. A public event signature alone
must not grant access to this channel. Keep the store's retention and
deletion controls out of the publisher's hands. Protect unpublished bytes
and the release journal from disclosure, including to the storage provider
when it is not trusted.

Before the first send, commit the exact signed bytes, release decision,
action, destination and storage requirements to that store. Include any
record dependencies and blob bytes needed for the promised recovery,
or verify independent retention of those bytes. The store acknowledges
only after durable commit. Duplicate submissions of the same release do
not replace earlier evidence. A changed body or publication decision
requires a new decision. Record withdrawals and results separately.

If the store is unavailable, keep the release queued locally and label it
unprotected. Do not silently send. Ordinary local-first publishing remains
available outside this policy, with a gap until backup completes.

A crash after backup but before the relay result leaves an uncertain send.
Reconcile by ID and destination. Check the withdrawal state before any
retry. Never infer publication from a backup, or retry a restored outbox
automatically when a more recent withdrawal could be missing. A confirmed
release must still meet §10.2. A backup can save the exact candidate even
when the owner has to resolve its delivery status later.

### 11.2 Independent review

The owner can review releases on a separate trusted device without taking
the root online. A paired channel distinguishes the publisher from a copy
of its signing key. It does not distinguish the owner from someone who
controls the publisher. Never turn automatic backup, relay observation or
a valid signature into a claim of independent approval.

At enrollment, pin a fresh Falcon-512 review public key to one exact
root-signed issuance event ID in the owner's trusted recovery state.
Verify the pairing outside the publishing device. Never issue this key
as an Ankh signing key or reuse its secret for another purpose. Never
accept a replacement pin supplied with a restored journal. Keep the
current pin and any distrust decision independently of the backup being
checked. Without a trustworthy binding, review the records again.

The reviewer verifies the issuance, author, signing key, event IDs and
signatures, then shows the actual content and effects from those bytes.
Exclude nonpublic and transient activity as in §10.2. Unsupported or
opaque effects require separate review. The owner selects exact ordinary
releases. Recompute the §9.2 tree locally with action `00` only. A draft,
an unresolved send, a deletion or a standalone snapshot never becomes
eligible for automatic inclusion in a root batch through this receipt.

For portability between the owner's devices, the private receipt is:

```text
message = issuance-id[32] || uvarint(count) || tree-root[32]
receipt = message || falcon512-signature[666]
```

Use the raw event ID, a minimal unsigned base-128 varint (low groups
first), and 1–1,024 unique leaves per receipt. Sign SHA-256 of `message`
using the Falcon context `ankh/review/v1` (`context || 00 || digest`,
with UTF-8 context bytes). Reject trailing bytes. Keep the sorted §9.2 manifest and
records with the receipt. Do not send receipts over relay framing, accept
them as `PROOF`, or include them in the public key history.

A reviewer can approve a specific release **before** its first send.
Persist the receipt independently first. It proves the same decision
whether the relay accepts or refuses the publication. It does not confirm
delivery. Review after publication uses the same format.
It covers the record, not a destination, a retry or permission to undo
a withdrawal. Once withdrawn, exclude that ID from automated processing
even if a valid receipt reappears. A later release of the same ID requires
explicit handling.

### 11.3 Bound outstanding work

A protected outbox can limit how many distinct ordinary releases lack a
durable independent review. A limit of zero requires review before send.
At a positive limit, reserve a place durably before first transmission.
Serialize reservations across concurrent publishers of the same key;
without shared accounting the limit applies only to each local outbox.
Count uncertain sends. Retries reuse their reservation. At capacity, queue
new releases for review. Free a place once the matching review is safe,
the root endorses the record, or non-delivery is established everywhere
and retries are cancelled. Losing contact with a relay frees nothing.

This bounds exposure for a cooperating publisher, not a stolen signing
key. Someone holding that key can still publish directly while it is
active. A time-based reminder alone bounds neither count nor loss.

### 11.4 Recover and endorse

Revoke a lost key first (§10.5). On a trusted device, check the pin,
receipt, complete manifest and original records. Rebuild each reviewed
tree before using it. Intersect the reviewed IDs with confirmed releases
still eligible under §10.3. Deduplicate overlaps and exclude withdrawals,
known deletions, expired records and prior endorsements. Recheck current
restrictions. Review exceptions separately. The root signer builds a new
tree over the final selection and asks for approval. One key update can
cover many receipts. Neither a receipt nor its absence proves completeness.

If the reviewer may be compromised, distrust outstanding receipts under
that pin. A replacement reviewer cannot date old signatures or certify
them by copying them. Keep prior root endorsements. A rolled-back backup
can omit a release or withdrawal even if every receipt verifies. Compare
against independently retained state; if freshness is uncertain, do not
bulk-approve the recovered selection.

A relay cannot distinguish a review signature made before a credential
leaked from one made afterward. Making it sufficient for §9 repair would
give the holder of both secrets a way to manufacture new history after
revocation. Only the root can turn the recovered selection into portable
authorization. Until then, report backup, independent review and public
endorsement separately.

## 12. One phone and a recovery phrase (experimental client profile)

The owner keeps one recovery card. The phone backs up public releases
without keeping the root or asking for another device's approval. This
replaces the reviewer workflow in §11.2, not the root endorsement in §9.
A phone cannot independently review itself.

### 12.1 Enroll once

Use the same high-entropy seed and identity derivation the owner already
uses. For the mnemonic example in 02 §5, use the BIP-39 seed bytes, not
the printed words. Record the derivation profile, expected identity and
backup service HTTPS origin alongside the recovery instructions. Preserve
any required mnemonic passphrase separately. No new backup password is
needed. Never give the service the mnemonic, seed or root secret.

A replacement client needs a starting address. A known service can be a
client default. For a custom service, save its origin on the card; include
relay origins for emergency revocation if the service disappears. Endpoint
hints are not secrets but can identify the owner. Do not broadcast a lookup
to relays. A seed cannot locate an arbitrary server or reproduce lost bytes.

For each origin derive a restore credential:

```text
derive(label, x) = HKDF-SHA256(seed, empty salt,
                   UTF8("ankh/v1/backup/" + label) || 00 || x, 32)
restore = derive("restore", UTF8(origin))
archive = SHA-256(restore)
```

Use the serialized HTTPS origin (ASCII host, no default port, no path).
Only a trusted setup or restore session presents `restore` over authenticated
TLS to that exact origin. Never put it in URLs, logs or redirects. The
service checks its hash against the enrolled archive. Treat it as authority
to enroll, list, read and freeze writers, not permission to destroy the
archive. It is not a decryption key. Check that any required account access
does not depend solely on the phone being lost.

Enroll a random 32-byte stream ID for a fresh device key. Give the phone
a separate append-only service credential scoped to that stream. It cannot
replace a position, erase data, shorten retention or enroll another writer.
The service exposes this private storage contract independently of the public
relay feed. Neither a normal `PUBLISH_COMPLETE` nor a file upload grants it.

Commit the root-signed issuance and relay addresses at position zero. Have
the owner confirm their saved recovery material locally. Re-derive the
identity and archive, fetch the first entry through the restore path, open
it and verify the issuance. Only then show backup as ready. If setup stops,
resume the same enrollment or start a fresh stream; never reset a used
position. Discard the seed, root, restore credential and initial journal
secret after setup. Exclude secrets and old writer states from OS backups.

### 12.2 Write once, recover from the beginning

This candidate format uses a separate symmetric key chain per stream. It
needs cryptographic review before deployment. All fixed-width integers
below are unsigned big-endian; `00` and `01` are single bytes. `S` is the
stream ID.

```text
K[0]     = derive("journal", S)
header   = 01 || S || position[8] || previous[32] || random[32]
entryKey = HMAC-SHA256(K[i], 00 || header)
entry    = header || ChaCha20-Poly1305(entryKey, zeroNonce[12],
                                      pad(CBOR(batch)), aad=header)
K[i+1]   = HMAC-SHA256(K[i], 01)
```

`previous` is SHA-256 of the entire preceding encrypted entry, initially
32 zero bytes. Generate fresh cryptographic randomness for each encryption.
Use the padding in 06 §3 and a 16-byte authentication tag. Never encrypt
twice with the same entry key. Retry by sending the original ciphertext.
Stop before position overflow. The next chain key does not depend on the
ciphertext, so a missing position need not destroy later data.

Use deterministic CBOR arrays of 1–256 operations. Bound each padded
payload to 16 MiB before allocating. Byte strings below contain raw bytes.

| Operation | Fields in order |
|---|---|
| `0` | `0, issuance bytes, relay URL array` (alone at position zero) |
| `1` | `1, action, [[relay URL, complete requested]…], signed event bytes` |
| `2` | `2, event ID, destination index, status, complete confirmed` |
| `3` | `3, event ID` (withdraw, never undo by replay) |
| `4` | `4, root-signed key version bytes` followed by one byte string for a §9 manifest when included |

Index destinations from zero in the unique release for that ID. Use booleans
for storage flags. Reject inconsistent duplicates, unknown operations and
invalid references. Retain outcomes separately for each destination. A
withdrawal overrides late successes. It does not retract an event from a
relay. Split batches at operation boundaries. If one operation cannot fit,
do not report it as protected. Preserve large manifests and linked bytes
independently under §11.1. A digest alone does not back up a file.

### 12.3 Publish without a prompt

Serialize one writer per stream. In one local transaction persist the exact
encrypted entry, its new head, next key and outbox state. Erase superseded
secrets where possible. Append in order, conditional on the service's
current position and head. Require a durable acknowledgement binding
stream, position and entry hash. An identical retry succeeds while the
writer remains authorized and the stream is active. After a freeze, check
the committed prefix as owner. Expiry can leave the outcome unknown.
A different hash at an occupied position stops the writer. Never pick the
longest fork or continue a cloned writer after restoring a phone image.

For protected releases wait for the independent commit before sending to
the relay. Offline, show “Queued on this phone”. On reconnect, check for
withdrawals, expired keys and changed heads before sending. Do not turn a
storage outage into an unprotected publication. Keep emergency revocation
independent of the backup queue.

Persist relay results locally as they arrive. An unsent result can share
the next release's batch if the combined ciphertext costs no more than
separate entries. Flush on idle or suspension; do not wait indefinitely
for another post. A missing result still means uncertain delivery. Record
withdrawals promptly. Never count a local queue as an independent copy.

### 12.4 Replace the phone

1. Verify the recovered identity against the card. On a lost or suspect
   phone, revoke the old signing key as soon as it is identified (§10.5).
   Freeze the old writer independently. Neither action waits for the other
   or for a history download. Issue a fresh signing key and start a new
   stream. Never restore the previous signing secret.
2. List all streams. Check the first entry against the expected root,
   then verify positions, tags, links, signatures and key bindings. Bound
   work by requested contiguous pages, not a server-provided last index.
   A gap, fork or invalid entry ends the trusted prefix. Recover later
   decryptable entries separately for review, never as a verified continuation.
3. Reconcile relay results, key restrictions, deletions and outstanding
   sends. Restore for reading without republishing. Apply §10.3 to the
   eligible selection. For an intact, trusted publisher the owner can
   approve the batch at once. After possible full-device compromise,
   require individual review or independent evidence for the suspect
   range. If its start is unknown, include all unendorsed activity in
   that review. Never use event timestamps to find the boundary.
4. Keep prior endorsements and their proofs. Record new root decisions
   in the replacement archive. Missing backup access must not prevent
   identity restoration. Show which history and files remain unavailable.

The chain distinguishes a signing-key copy from a writer-state compromise.
Given reliable erasure, today's chain key cannot open or alter earlier
entries. It can produce a valid suffix. Old device snapshots, cached
plaintext and leaked seed material fall outside that guarantee. A service
can withhold a valid suffix or an entire stream. Without an independently
known head or trusted current inventory, do not claim completeness or
bulk-approve a possibly stale view. The service sees sizes and timing.
Explain retention before enrollment: public deletion cannot erase older
encrypted copies. This journal does not back up private letters, message
keys, drafts or the identity seed.

## 13. Recovery storage on a relay (proposed `ankh.v1.recovery`)

A relay can store §12 journals without becoming an identity provider.
The unit of storage is one immutable encrypted entry at one stream
position. The relay checks the outer header, order and storage grant.
Only the recovering client can check the journal contents against the seed.

### 13.1 Discovery and separation

For backup origin `https://host[:port]`, open `wss://host[:port]/ankh/v1/recovery`
offering only `ankh.v1.recovery`. The relay selects that subprotocol and
sends `INFO` first. This credential-free probe is also capability discovery.
A rejected upgrade, wrong profile or missing greeting means no usable
session. Never send credentials to test support, follow redirects, downgrade
to a feed connection or select another provider without authorization.

Require authenticated TLS, no early data and no compression. Use §1 binary
WebSocket messages and limits. Do not use cookies, URL credentials or
ambient feed authentication. Check browser origins against relay policy.
Redact credentials, grant bytes and frame bodies from logs and traces.
Send no identity, event ID, public `AUTH` or relay subscription number.
A provider can still correlate traffic by timing, account and network.

Never index these bytes as events, envelopes or public blobs. They are
absent from queries, proof serving, §7 inventories and §8 peer repair.
A public event deletion releases no recovery storage. Public blob tickets
and replication grants confer no archive access, and vice versa.

### 13.2 Commands

One request at a time per connection, including all its continuations and
the complete reply. HTTP upgrade headers carry the profile name; only the
hex opcode byte appears in the message. `S`, verifier `V`, credentials
`R` and `W`, and all hashes are 32 raw bytes each. Integers are unsigned
big-endian. `grant` consumes the remaining 0–512 bytes. `D` is a descriptor.

| Client → relay | Name | Payload | Successful reply |
|---|---|---|---|
| `20` | `OPEN` | `00 R` (owner) or `01 S W` (writer) | `READY` |
| `21` | `ENROLL` | `S V grant` | `STATE` |
| `22` | `EXTEND` | `S grant` | `STATE` |
| `23` | `FREEZE` | `S` | `STATE` |
| `24` | `LIST` | empty | `STREAMS` |
| `25` | `READ` | `S first:u64 count:u16` | `ITEM` sequences, then `END` |
| `26` | `APPEND` | `length:u32 part` | `STORED` |
| `27` | `CONTINUE` | `part` | part of `APPEND`, no separate reply |

| Relay → client | Name | Payload |
|---|---|---|
| `30` | `INFO` | `max-entry:u32` |
| `31` | `READY` | empty for owner, `D` for writer |
| `32` | `STATE` | `D` |
| `33` | `STREAMS` | zero to 256 descriptors, strictly increasing by raw `S` |
| `34` | `ITEM` | `length:u32 part` |
| `35` | `MORE` | `part` |
| `36` | `END` | `next:u64` |
| `37` | `STORED` | `S position:u64 entry-hash until:u64` |
| `16` | `NOTICE` | §4 `status [details]`, terminal failure of this request |

```text
D = S flags:u8 next:u64 head[32] used:u64 quota:u64 until:u64
```

`flags & 01` means frozen; all other bits are zero. `next` counts committed
entries. `head` is SHA-256 of the last complete encrypted entry, or 32 zero
bytes for an empty stream. `used` counts entry bytes including headers and
tags, not transport bytes. `quota` limits that sum. `until` is the exclusive
retention deadline in Unix milliseconds, not the signing key's deadline.
Require `used ≤ quota`. Never wrap arithmetic. Each descriptor is 97 bytes.

A `part` contains exactly the lesser of 1,048,571 bytes and the number of
entry bytes remaining. The length on the first message covers the whole
entry, not transport headers. Continue immediately with `27` or `35` until
the length is exhausted. No empty terminator. `length = 121 + 2^k` for
8 ≤ k ≤ 24 (§12.2); `max-entry` advertises the largest supported such
length, at least 262,265. Do not lower it below retained entry sizes.
Reject impossible lengths before allocation. Stream into bounded temporary
storage, limit outstanding bytes and idle time, and discard partial data
on disconnect. Close on interleaving, malformed framing, an unexpected
opcode or inability to drain a rejected upload safely. Never interpret a
continuation as a new operation.

### 13.3 Roles and storage terms

Accept `OPEN` once. `R` is §12's origin-specific restore credential.
Select archive `SHA-256(R)` without creating anything. A new owner can
list an empty archive; this does not verify the recovery phrase. No owner
credential belongs in the everyday outbox.

At enrollment the client generates independent random `S` and `W` and
saves them before sending `V = SHA-256(01 || S || W)`. Store the verifier,
not the writer secret. Stream IDs are unique per origin. On writer `OPEN`
compare the verifier in constant time. Bind the session to that one stream.
A writer can append and present an extension grant for its own stream.
It cannot list, read, enroll or freeze. An owner cannot append on an owner
connection. Use a separate writer connection even for the first entry.

`ENROLL` allocates an empty stream. A grant is an opaque relay-issued
storage entitlement, not a charge instruction. Verify its origin, permitted
operation, archive and stream, absolute byte ceiling and deadline. Empty
means request the relay's free terms, which it can refuse. Paid entitlement
issuance is outside the framing. Never bill on a retry. Apply redemption
and the storage update atomically. A repeated enrollment for the same
archive, `S` and `V` returns current state without resetting anything.
A collision or attempt to change the verifier fails. Limit the archive to
256 streams including frozen streams. Throttle provisioning independently
of data traffic.

Check the actual terms in `STATE` before committing position zero.
`EXTEND` before expiry can only increase or preserve quota and deadline;
replaying a grant never adds its value twice. It can extend frozen storage,
never reactivate its writer. The owner can renew without the old device.
Warn before expiry or exhaustion. Retain the whole stream, including old
versions, until its deadline. Never evict a prefix to make room. At expiry
stop serving and accepting entries; bytes may be purged. Do not resurrect
expired grants or reuse stream IDs. A known expired stream can return 410
or be omitted from `LIST`. Migrate while the original is still readable.

### 13.4 Atomic append and freeze

`APPEND` transports the §12 entry unchanged. Hash the exact entry, including
its header and tag. Require version `01` and the authenticated writer's `S`.
At one durable commit point per stream, serialize these checks with other
appends, extensions and freezes, including across relay replicas:

1. Check the session, deadline and frozen flag again. Deny a frozen writer
   even on an already open connection or a duplicate. Do not reserve a
   position while receiving parts.
2. Below `next`, return `STORED` only for an identical committed entry.
   Do this before quota checks. A different entry, a gap or a wrong previous
   hash returns 409. Stop the writer on a conflict; never renumber ciphertext.
3. At `next`, require the stored head as `previous`. Check remaining quota
   and counter space. Commit bytes, position, hash, new head and accounting
   together. Never acknowledge a temporary upload or an uncommitted index.

Verify every field of `STORED` against the pending entry and required
retention before releasing the protected publication. A disconnect is an
unknown outcome. Reconnect and retry the exact ciphertext, not re-encrypted
plaintext. A duplicate result names the original position and hash even
when the head has moved. `STORED` is a storage promise, not a public relay
`OK`, owner review, proof of replication or evidence of signing time.

`FREEZE` is permanent and idempotent. Commit the frozen flag before replying
with the final head. An overlapping append either appears in that prefix or
fails, even if upload began first. A delayed success for a prior commit can
arrive after the freeze reply. Never report success from a stale replica;
fail unavailable if ordering cannot be guaranteed. Freezing cannot revoke
an event signing key. Revoking a signing key cannot freeze a private stream.

### 13.5 Restore and failover

An owner takes `(S, next, head)` from `LIST` or `FREEZE` as a fixed target.
`READ` requests 1–256 consecutive entries wholly below the committed `next`.
Return exactly that range in order, with `END` naming the first position
after it. Reject overflow or unavailable ranges. Bound outstanding reads,
apply backpressure and stop on expiry. An interrupted page can resume at
the first unverified position. Never treat EOF or a short page as completion.

Verify lengths, positions, hashes, links, tags and decrypted records as in
§12. Compare the final hash with the target, not a moving live head. A later
append needs no restart. A missing entry **inside** a promised prefix is a
storage failure, not an empty page. A relay serving a stale but consistent
prefix can still fool a client that has no independent reference.

For redundant storage, enroll the same `S` independently with different
origin credentials and writer secrets. The client sends identical encrypted
entries to each selected relay. This reveals common stream IDs and hashes
to colluding providers. Require the configured number of distinct matching
durable receipts before publication. Never silently reduce it on timeout.
Keep lagging copies pending. Compare the shorter head at its own position
in the longer verified stream before treating it as a prefix. Quarantine
divergence; never splice or choose by length. Freeze each origin separately.
For migration, copy a verified prefix into an empty matching stream.
Pause new sends and freeze the source. Copy any remaining positions strictly
below the `next` returned by `FREEZE`. Read back the destination and verify
the count and head against that frozen target before declaring migration
complete. If the source expires before verification and its final state
cannot be established, report an incomplete migration. Freeze archival
copies. No public peer repair.

Use `NOTICE` 400 for invalid requests, 403 for denied authority (including
unknown or foreign streams), 409 for conflicts, 410 for known expiry, 413
for unsupported entry size, 416 for invalid ranges, 429 for throttling,
503 for unavailable storage and 507 for exhausted capacity. Do not expose
another archive's heads or quota in errors. Never continue a failed `OPEN`.

### 13.6 Binary examples

| Meaning | Bytes (hex) |
|---|---|
| Maximum §12 entry supported | `30 01 00 00 79` |
| Owner login | `20 00 <R:32>` |
| List streams | `24` |
| No streams | `33` |
| Read the first two entries | `25 <S:32> 00 00 00 00 00 00 00 00 00 02` |
| End that page | `36 00 00 00 00 00 00 00 02` |
| Append a 1,145-byte entry | `26 00 00 04 79 <entry:1145>` |
| Head conflict | `16 01 99` |
