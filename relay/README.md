# Ankh relay

[07 Relays](../spec/07-relays.md) over HTTP, running
[`ref/`](../ref/)'s rules on SQLite. It stores files too
([11](../spec/11-files.md)), unless told not to, or files alone. Node 24, no extra dependencies, no
build step.

```sh
cd ../ref && npm ci && cd ../relay
npm start -- --port 8787 --database relay.db
curl http://127.0.0.1:8787/.well-known/ankh/relay.json
curl http://127.0.0.1:8787/files/bafkreico4g46vb6ztzacsfy62ayizioz2ehsza367bqdo2newyfsjdwjvu   # the signing-key kind
```

To query by hand, `POST` the query, in any form
([08 §1](../spec/08-queries.md#1-a-query)):

```sh
curl http://127.0.0.1:8787/query --json '{"where": {}, "limit": 5}'
```

The site's Test a relay tests one from a browser, this or any other. Its tests are in
[`ref/src/relay-tests/`](../ref/src/relay-tests/index.ts).

## Configuration

Flags, env (`ANKH_RELAY_PORT`, …) or `--config <file.json>`, over
[`src/config.ts`](src/config.ts):

| Setting | Flag | Default | |
| --- | --- | --- | --- |
| `url` | `--url` | `http://<host>:<port>/` | The relay's URL, an origin and `/` ([07 §1.1](../spec/07-relays.md#11-relay-urls)); auth records must name it. Set it behind a proxy. |
| `path` | `--path` | `""` | Where its endpoints are after that, such as `/ankh` ([07 §1.2](../spec/07-relays.md#12-endpoints)). Beside a website, a proxy sends it that path, and `/.well-known/ankh/relay.json` alone of what's in its folder. Choose it once, as the URLs of files have it. |
| `host`, `port` | `--host`, `--port` | `127.0.0.1`, `8787` | |
| `database` | `--database` | `relay.db` | SQLite file or `:memory:`. Other schema versions are refused. |
| `name`, `description`, `icon`, `operator`, `contact`, `terms` | | | As in its information document ([10 §1](../spec/10-policy.md#1-relay-information)). |
| `limits` | | the least allowed, but `maxLimit` 500 and `maxSubscriptions` 50 | As in its information document ([10 §1.2](../spec/10-policy.md#12-limits)). It doesn't start with one under the least. |
| `maxRead` | | `{ "page": 5000, "set": 50000 }` | Most records read per page (then a short page with a cursor) and per set (then `unsupported`, [08 §13](../spec/08-queries.md#13-what-relays-index)). Ten passed over by SQL count as one. A count that is only counted or split in SQL reads none. |
| `auth` | | `{ "work": { "hashwx": 8 } }` | As in its information document, but `identities`, an array of those let in, is in place of `restricted`, and isn't shown. |
| `publish` | | every record, with 8 bits of work by `hashwx` | The rules for records ([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)), but `authors`, an array of those let in, is in place of `restricted`. Have one that takes `signing-key` records, or nobody can publish. Records kept as long as `keep` says are dropped hourly, which reads all that are older than the shortest one. Old versions stay as long as their address. |
| `challenges` | | all off | What it asks beyond the `work` in `auth` and `publish` ([10 §2](../spec/10-policy.md#2-challenges), [10 §3](../spec/10-policy.md#3-identities-for-one-relay)): `newIdentity`, bits more than its rule of a key record of an identity it doesn't know; `perAddress`, a bit more for each identity made from one address in the last hour; `url`, a page at `/challenges/` to finish instead of the work, asking only that a button be pressed (a stand-in for a captcha or a payment), open `urlLifetime` seconds and letting its identity through for `grant`; `idle`, seconds after which an identity with nothing but key records here, unused, is dropped (`0`: never); `busy`, requests at once that make it busy, so each minute it was, every work challenge asks a bit more, up to `maxSurcharge`, and each minute it wasn't, a bit less ([10 §4](../spec/10-policy.md#4-work-under-load); `0`: never). Behind a proxy, every request comes from the proxy's address. |
| `push` | | `{ "loopback": false }` | With `loopback`, it pushes ([12](../spec/12-push.md)) to private addresses, and over `http`, for trying it out. |
| `files` | | on, for whoever may publish | What files it takes ([Files](#files)). `false`: none, and it has only definitions. |
| `follows` | | `false` | Whether it gets what those whom its users follow publish, from their homes ([Follows](#follows)). |
| `nostr` | | none | `{}` if there's a Nostr relay at the same host ([Beside a Nostr relay](#beside-a-nostr-relay)), for its information document. |
| `live` | | `false` | [Live channels](../spec/15-live.md): `{}`, or any of `LIVE_DEFAULTS` in [`src/live.ts`](src/live.ts), such as `maxPeople`. A proxy has to pass on WebSockets at `/live`. |
| `purgeInterval` | | `60` | Seconds between purges of expired records. |
| `heartbeat` | | `30` | Seconds a stream is idle before a comment ([08 §10](../spec/08-queries.md#10-subscriptions)). |

It speaks HTTP/1.1. In production, put it behind a proxy that speaks HTTP/2+
([07 §1.3](../spec/07-relays.md#13-requests-and-responses)) and TLS with a
post-quantum key exchange ([07 §1.1](../spec/07-relays.md#11-relay-urls)), keys its cache on
the whole query string, honors `Vary: Accept`, and doesn't buffer
`text/event-stream`.

**By default it asks 8 bits of work** of every record and auth record. That's some
256 hashes, which cost nobody anything, and is there so that every client can do work
([02 §7](../spec/02-records.md#7-proof-of-work)) before a relay needs it to. A
client that does none has all of its requests refused. Give rules of your own in `publish` with the `work` they ask, as
they're in place of these; `"auth": { "work": { "hashwx": 0 } }` asks none of requests.

### Files

`files` has these settings ([11](../spec/11-files.md)):

| Setting | Meaning | If absent |
| --- | --- | --- |
| `dir` | The folder they're in | `<database>-files`. With `:memory:`, there are none |
| `maxBytes` | The largest file, 16,777,216 at least | 104,857,600 (100 MiB) |
| `types` | The media types it takes, as `["image/*", "application/pdf"]` | all |
| `identities` | Who may upload. `auth.identities` holds for files too | those in the `authors` of any rule of `publish`, or anyone if none has them |
| `quota` | The most bytes kept for one identity | no limit |
| `fetch` | Whether it gets files from where a request says ([11 §4](../spec/11-files.md#4-keeping-files-without-sending-them)) | `true` |
| `loopback` | Gets them from this machine and private networks too, and over `http`. Only for trying it out | `false` |

**By default anyone may upload**, as anyone may publish, and files take far more
room than records. On a relay others can reach, set `identities` or turn
files off if you don't want that. A `quota` is for each identity, and anyone can
make more of them. The proxy has to take bodies as large as `maxBytes`, and pass
them on as they come.

For files alone, have it take only key records, by which it checks who uploads. It
then answers `unsupported` to queries, counts, scheduling and push
([07 §5.1](../spec/07-relays.md#51-relays-for-files-alone)):

```json
{
  "url": "https://files.example.com/",
  "database": "/var/lib/ankh/relay.db",
  "name": "Example Files",
  "publish": [{ "where": { "kind": "bafkreico4g46vb6ztzacsfy62ayizioz2ehsza367bqdo2newyfsjdwjvu" }, "work": { "hashwx": 8 } }],
  "files": { "dir": "/var/lib/ankh/files", "quota": 1073741824 }
}
```

To drop a file for good, whoever keeps it, and take it from nobody again, run it
with the same configuration and `--block <cid>`. The relay may be running
meanwhile. Caches in front of it have to be cleared too.

### Follows

With `"follows": {}`, it gets what those whom its users follow publish, from their homes, so
that a user's feed is all here ([13 §4.1](../spec/13-homes.md#41-what-a-home-gets-for-its-users)).
Its settings:

| Setting | Meaning | If absent |
| --- | --- | --- |
| `by` | Whom a user follows, as in its information document | those of `follow` records |
| `max` | The most people followed for one user | 2,000 |
| `keep` | Days copies are kept, or `"forever"` | 30 |
| `identities` | The users it does so for | those in the `authors` of any rule of `publish`, or whoever names it as a home if none has them |
| `loopback` | Follows relays on this machine and private networks too, and over `http`. Only for trying it out | `false` |
| `retry` | Milliseconds before a home that failed is asked again, twice as many each time after | 1,000 |

**It's off by default**, as anyone may publish by default, and so name it as a home and
have it get what thousands of people publish. On a relay for people you know, turn it on:
someone who follows a hundred people or so has it take in a few megabytes a day, and
whoever else follows the same people adds nothing.

It asks other relays without signing in, so it can't follow those at a home that has `auth.read`.

### Beside a Nostr relay

A relay may be on Nostr too, at the same host
([07 §5.2](../spec/07-relays.md#52-relays-that-are-on-nostr-too)). This one doesn't speak
Nostr, so run it beside one that does, and have the proxy tell them apart. Give this
one its `https` URL, and `nostr`:

```json
{ "url": "https://relay.example.com/", "nostr": {} }
```

With [Caddy](https://caddyserver.com), a Nostr relay at port 7777, and this at 8787:

```caddyfile
relay.example.com {
	@nostr {
		path /
		expression `{header.Upgrade}.lowerAscii() == "websocket" || {header.Accept}.contains("application/nostr+json") || {header.Content-Type}.startsWith("application/nostr+json+rpc")`
	}
	handle @nostr {
		header +Vary Accept
		reverse_proxy 127.0.0.1:7777
	}
	handle {
		reverse_proxy 127.0.0.1:8787
	}
}
```

The Nostr relay's NIP-11 document should have `"ankh": {}`. If it can't add that, have the
proxy answer with a file of your own, before `handle @nostr`:

```caddyfile
	@nip11 {
		path /
		method GET HEAD
		expression `{header.Accept}.contains("application/nostr+json") && {header.Upgrade} == ""`
	}
	handle @nip11 {
		root /etc/ankh
		rewrite /nip11.json
		header Content-Type application/nostr+json
		header Access-Control-Allow-Origin *
		header Vary Accept
		file_server
	}
```

## How it works

- **Rules:** `ref/`'s `Store` over a `Backend`
  ([`ref/src/backend.ts`](../ref/src/backend.ts)); this one is
  [`src/sqlite.ts`](src/sqlite.ts). SQL only finds and orders candidates; the
  store decides matches.
- **Indexes:** one `terms` row per lookup value, by field, value, time, id, and
  by arrival. The rarest value drives the read. Text goes in FTS5, ranked by
  BM25.
- **Arrival:** `meta.seq` ([02 §4.2](../spec/02-records.md#42-metaseq)) is the
  row number: the clock in microseconds, or one more than the last given,
  which the database keeps.
- **Size, work and arrival:** `meta.bytes` and `meta.received` are columns, and `work` is a
  table, with a row for each record and algorithm, so another algorithm takes no other
  schema. Under 1,000 matches of a size, or of some bits of work, are found by an index. Otherwise SQL passes over what doesn't match, without
  loading it, and says so, as that counts toward `maxRead`.
- **Pages:** cursor = last sort value + id, so nothing repeats or skips. Each
  starts in the index where the last ended, so a deep one costs the same.
- **Counts:** in SQL when exact, else by reading records. One of 1,000 or
  more is then kept up to date in memory
  ([`ref/src/counts.ts`](../ref/src/counts.ts)), so asking again reads nothing,
  unless it has subqueries. With `split`
  ([08 §11.1](../spec/08-queries.md#111-splitting-by-time)), SQL lists ids and
  times, from an index alone if it can. The hashes of its pieces are kept too
  ([`ref/src/splits.ts`](../ref/src/splits.ts)), so asking again reads only
  those that changed. The first time, others are answered between reads.
- **One of each author** ([08 §5.1](../spec/08-queries.md#51-one-of-each-author)): a page after
  the first looks up, for each author new to it, whether they had a match before it. A
  lookup counts as ten records read. Authors are counted as
  records are, in SQL if the query names its kinds, but such counts aren't kept.
- **Includes** ([08 §9](../spec/08-queries.md#9-includes)): each is one
  more query, by the values it selects. A page that finds too much is halved
  until it fits.
- **Subqueries** ([08 §8](../spec/08-queries.md#8-joins),
  [`ref/src/joins.ts`](../ref/src/joins.ts)): what one finds is kept, for
  everyone who asks the same, until a record comes or goes that could change
  it, by its author, kind and slot.
- **Subscriptions:** SSE, each checked for every record as it's stored. Its
  subqueries are resolved again only if what they found may have changed.
- **Streams by author:** one whose filter names authors, and has no subqueries or includes, is
  looked at only for their records, so thousands of other relays' cost little.
- **In order of arrival,** a query for many authors passes over all that arrived since, until that
  is a hundred times as many as they are. Then it reads what each published.
- **Follows** ([`src/follows.ts`](src/follows.ts)): each author at one of their homes, at random, in
  streams of up to 1,000. Records are taken one at a time, with requests answered in
  between, and a stream isn't read on before its last record is taken. How far each got is
  saved every ten minutes and as the relay stops. After five failures in a row, a home's authors are
  followed at another. Copies are in a table that says so, and swept hourly.
- **Scheduled records** ([07 §7](../spec/07-relays.md#7-scheduled-records),
  [`src/schedule.ts`](src/schedule.ts)) are in a table of their own, which
  queries never read. A timer is set for the next one due, and what came due
  while the relay was off is published as it starts.
- **Push notifications** ([`src/push.ts`](src/push.ts)): registrations are in
  the database, with their targets' secrets, and in memory, where each record
  that arrives is checked against all of them. What waits to be sent, or sent
  again, is only in memory: a relay that stops loses it.
- **What's deleted or undone** ([04 §5.2](../spec/04-versions.md#52-what-can-come-back)) moves
  from the tables that queries read to one of its own, for 30 days. Deletions are what
  refuses it, so one that is undone needs nothing else changed. Undoing what a stolen key
  did ([01 §8.1](../spec/01-keys.md#81-undoing-what-a-stolen-key-did)) goes a hundred records at
  a time, answering others in between, and on where it was after a restart. A `since` that
  was set can be changed again after a minute. Every replaced version is kept, however short it was current.
- **Files** ([`src/files.ts`](src/files.ts)) are in a folder, with a database of their own
  for who keeps what. An upload is hashed as it's written to `new/` there, and moves to its
  place, named by its CID, only once that's right. Its media type is
  what its first bytes show
  ([11 §2.1](../spec/11-files.md#21-types)), which is told once, as it arrives. It gets 8 from elsewhere at once, and 2
  for one identity. What waits is in memory, so a restart forgets it. A kind's definition
  is read from the relay's records, even if it's uploaded too. Whoever has files here isn't
  idle, and transfers don't count as `busy`. It keeps files until they're deleted, and for 30 days after, which count toward the `quota`, and can't
  resume uploads yet.
- **Auth records** are cached until they expire, or their key's record changes.
- **Definitions** are served in canonical form, rebuilt from storage.
- **Schemas** ([07 §1.7](../spec/07-relays.md#17-schemas)) are those in
  [`ref/schemas/`](../ref/schemas/), read as it starts: all at
  `/ankh.schema.json`, and its OpenAPI document at `/openapi.json`.

## Tests and measurements

```sh
npm test          # HTTP tests; SQLite vs ref's in-memory backend
npm run test:ref  # ref's tests on this backend
npm run check     # type check
npm run bench     # 100,000 synthetic records
```

Laptop, 100,000 records:

| | |
| --- | --- |
| Storing (no signature checks) | ~6,500/s |
| An author's posts, latest posts, a topic | ~1 ms |
| Posts with 12 bits of work, 1 in 4,000 | under 1 ms |
| Home feed joined from 300 follows | ~4 ms, ~18 ms the first time |
| A record to 1,000 open streams | ~0.2 to 4 ms |
| A follow, to 1,000 open feeds joined from it | ~30 ms |
| Count of 1,500, of 70,000 | ~3 ms, ~60 ms |
| Either again | under 0.1 ms |
| Who wrote 70,000, or the last 2,400 of them | ~100 ms, ~3 ms |
| Latest statements, one of each author | under 1 ms; a deep page ~95 ms, at most ~170 ms |
| Everything, split in 16 | ~260 ms in steps, then ~15 ms; the same for a million, but ~2 s the first time |
| Search / best first | ~5 ms / ~20 ms |
