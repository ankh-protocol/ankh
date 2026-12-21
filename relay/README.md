# Ankh relay

A relay for [Ankh](../README.md), speaking [05 Relays](../spec/05-relays.md)
over HTTP. It runs the reference implementation's rules ([`ref/`](../ref/))
over a SQLite database, so what it takes, refuses and answers is what the
reference says, and it is fast enough to measure the protocol on real loads.

It runs on Node 24, with no dependencies but `ref/`'s, and no build step.

```sh
cd ../ref && npm ci && cd ../relay
npm start -- --port 8787 --database relay.db
```

```sh
curl http://127.0.0.1:8787/info
curl -G http://127.0.0.1:8787/query --data-urlencode 'q={"where":{}}'   # curl's encoding isn't the one form, so: 400
curl http://127.0.0.1:8787/kinds/bafkreifhkooxi4s2lygoss4csjuh7tk2kvnizsc2nx2zxgpvysjebwdad4   # the definition of key
```

## Configuration

Flags, the environment (`ANKH_RELAY_PORT` and so on), or a JSON file given
with `--config`, over the defaults in [`src/config.ts`](src/config.ts):

| Setting | Flag | Default | |
| --- | --- | --- | --- |
| `url` | `--url` | `http://<host>:<port>` | The relay's base URL ([05 §1.1](../spec/05-relays.md#11-relay-urls)), which auth records must name. Set it to the public URL behind a proxy. |
| `host`, `port` | `--host`, `--port` | `127.0.0.1`, `8787` | Where it listens. |
| `database` | `--database` | `relay.db` | The SQLite file, or `:memory:`. A file made by a relay with another schema is refused. |
| `limits` | | | `maxRecordBytes`, `defaultLimit`, `maxLimit`, `maxSubscriptions`, the subquery limits, and `authRequired`, as its information document gives them ([05 §5](../spec/05-relays.md#5-relay-information)); and `definitionAuthRequired`, to take definitions at `PUT /kinds/<kind>` only from authenticated requests ([05 §6.2](../spec/05-relays.md#62-giving-a-relay-a-definition)). |
| `maxRead` | | `{ "page": 5000, "set": 50000 }` | The most records read for one page, after which it sends a short page with a cursor, and for a set (a subquery's, a count's, or a page sorted by something it can't read in order), after which it refuses the query with `unsupported` ([05 §2.4](../spec/05-relays.md#24-what-relays-index)). |
| `work` | | none | Proof of work asked of records, by kind ([04 §1.3](../spec/04-records.md#13-proof-of-work)). |

It speaks HTTP/1.1. In production, put it behind a proxy or CDN that speaks
HTTP/2 or HTTP/3 to clients ([05 §1.3](../spec/05-relays.md#13-requests-and-responses)),
keeps the whole query string in its cache key, honors `Vary: Accept` (or
doesn't cache `/query`), and doesn't buffer `text/event-stream`.

## How it works

- **Rules.** `ref/`'s `Store` validates, stores, deletes and answers, over a
  `Backend` ([`ref/src/backend.ts`](../ref/src/backend.ts)). This relay's is
  [`src/sqlite.ts`](src/sqlite.ts). The backend only finds candidates for a
  query; the store checks each one with the reference's matching, so SQL
  narrows and orders but never decides what a query means. `ref/`'s whole
  test suite runs on this backend (`npm run test:ref`).
- **Indexes.** Every value a query can look up is a row of `terms`: the
  envelope's members, the address, an author with a kind, the body paths each
  kind's definition indexes `exact`, and the words of those it indexes
  `prefix`. Terms are indexed by field and value, then by time and id, so a query
  reads each value's records already in order, several values merged, and
  stops after a page. The value with the fewest records, counted up to a
  thousand, decides what a query reads; other conditions on columns and body
  values are checked in SQL, the rest by the store. Text paths go in FTS5, and
  searches sorted best first come in BM25's order.
- **Pages** are positions in the query's order, the last sort value and the
  record's id, which breaks ties as on every relay (05 §2.2), so records
  arriving between pages never make one repeat or skip. A page that reads `maxRead.page` records without filling up
  comes back short, with a cursor.
- **Counts** that SQL can decide exactly (conditions on members, times,
  addresses and body values, ANDed) are counted in SQL; others, and those
  whose `accept` leaves out forms the relay holds (05 §2.2), read the
  records. Both give HyperLogLog registers.
- **Subscriptions** are `/query` asked for with `Accept: text/event-stream`,
  answered with Server-Sent Events. Records are checked as they arrive;
  subqueries are resolved again when a record of a kind they read arrives.
  Each event's `id` is the order the relay took the record in, so a client
  that comes back with `Last-Event-ID` gets what arrived since. With `keys`
  (05 §3.1), each stream remembers the key records it has sent: a key's
  versions go out as `key` events before the first record it signed, and
  new versions of them as they arrive.
- **Auth records** are checked once, then remembered until they expire.
- **Definitions** are kept in `definitions`, by kind, and served at
  `/kinds/<kind>` in their canonical form, made again from what is kept, so
  the bytes always hash to the CID.

## Tests and measurements

```sh
npm test          # the relay over HTTP, and the SQLite backend against ref's in memory
npm run test:ref  # ref's tests, on this backend
npm run check     # type check
npm run bench     # 100,000 synthetic records, and how long common queries take
```

On a laptop, with 100,000 records: about 7,000 records stored a second (without
checking signatures); an author's posts, the latest posts or a topic in about a
millisecond; a home feed joined from 300 follows in about 13 ms; a count of
1,500 records with registers in about 9 ms; a search in about 5 ms, best first
in about 20 ms.
