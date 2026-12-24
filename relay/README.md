# Ankh relay

**TL;DR:** [05 Relays](../spec/05-relays.md) over HTTP, running
[`ref/`](../ref/)'s rules on SQLite. Node 24, no extra dependencies, no build
step.

```sh
cd ../ref && npm ci && cd ../relay
npm start -- --port 8787 --database relay.db
curl http://127.0.0.1:8787/info
curl http://127.0.0.1:8787/kinds/bafkreib725s2lo52j2z4eh23hwojyn6aqx22fqq67vrryuw2of3ssymzpy   # the key kind
```

(`curl -G --data-urlencode` doesn't produce the one canonical query form, so
`/query` answers it `400`.)

## Configuration

Flags, env (`ANKH_RELAY_PORT`, …) or `--config <file.json>`, over
[`src/config.ts`](src/config.ts):

| Setting | Flag | Default | |
| --- | --- | --- | --- |
| `url` | `--url` | `http://<host>:<port>` | Base URL ([05 §1.1](../spec/05-relays.md#11-relay-urls)); auth records must name it. Set it behind a proxy. |
| `host`, `port` | `--host`, `--port` | `127.0.0.1`, `8787` | |
| `database` | `--database` | `relay.db` | SQLite file or `:memory:`. Other schema versions are refused. |
| `limits` | | | As in `/info` ([05 §5](../spec/05-relays.md#5-relay-information)). |
| `maxRead` | | `{ "page": 5000, "set": 50000 }` | Most records read per page (then a short page with a cursor) and per set (then `unsupported`, [05 §2.4](../spec/05-relays.md#24-what-relays-index)). |
| `work` | | none | The least work asked, by kind ([04 §1.3](../spec/04-records.md#13-proof-of-work)); of requests, as the `auth` kind's ([05 §4](../spec/05-relays.md#4-authentication)). |
| `challenges` | | all off | What it asks beyond `work` ([05 §4.1](../spec/05-relays.md#41-challenges), [§4.2](../spec/05-relays.md#42-identities-for-one-relay)): `newIdentity`, bits more of a key record of an identity it doesn't know; `perAddress`, a bit more for each identity made from one address in the last hour; `url`, a page at `/challenges/` to finish instead of the work, asking only that a button be pressed (a stand-in for a captcha or a payment), open `urlLifetime` seconds and letting its identity through for `grant`; `idle`, seconds after which an identity with nothing but key records here, unused, is dropped (`0`: never); `busy`, requests at once that make it busy, so each minute it was, every work challenge asks a bit more, up to `maxSurcharge`, and each minute it wasn't, a bit less ([§4.3](../spec/05-relays.md#43-work-under-load); `0`: never). Behind a proxy, every request comes from the proxy's address. |

It speaks HTTP/1.1. In production, put it behind a proxy that speaks HTTP/2+
([05 §1.3](../spec/05-relays.md#13-requests-and-responses)), keys its cache on
the whole query string, honors `Vary: Accept`, and doesn't buffer
`text/event-stream`.

## How it works

- **Rules:** `ref/`'s `Store` over a `Backend`
  ([`ref/src/backend.ts`](../ref/src/backend.ts)); this one is
  [`src/sqlite.ts`](src/sqlite.ts). SQL only finds and orders candidates; the
  store decides matches.
- **Indexes:** one `terms` row per lookup value, by field, value, time, id, and
  by arrival. The rarest value drives the read. Text goes in FTS5, ranked by
  BM25.
- **Arrival:** `meta.received` ([05 §2.2](../spec/05-relays.md#22-queries)) is
  always past the last one given, which the database keeps, so row numbers are
  in its order and stand for it.
- **Pages:** cursor = last sort value + id, so nothing repeats or skips.
- **Counts:** in SQL when exact, else by reading records. Both give
  HyperLogLog registers.
- **Includes** ([05 §2.9](../spec/05-relays.md#29-includes)): each is one
  more query, by the values it selects. A page that finds too much is halved
  until it fits.
- **Subscriptions:** SSE. Event `id` is arrival order, for `Last-Event-ID`,
  but with `include` there is none.
- **Auth records** are cached until they expire.
- **Definitions** are served in canonical form, rebuilt from storage.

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
| Home feed joined from 300 follows | ~13 ms |
| Count of 1,500 with registers | ~9 ms |
| Search / best first | ~5 ms / ~20 ms |
