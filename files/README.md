# Ankh file server

Where people put pictures, videos and other files, and anyone reads them by
their CIDs ([15](../spec/15-files.md)). Bytes are in a folder, and who keeps what
is in SQLite beside them. Node 24, no build step.

The [relay](../relay/) does the same at its own URL. This is for files alone, on a
machine or a domain of their own.

## Running it

```sh
cd ../ref && npm ci && cd ../files && npm ci
node src/main.ts                # http://127.0.0.1:8789, files in data/
node src/main.ts files.json
npm test && npm run check
```

```json
{
  "url": "https://files.example.com",
  "port": 8789,
  "dir": "/var/lib/ankh-files",
  "name": "Example Files",
  "operator": "did:key:u…",
  "maxBytes": 104857600,
  "quota": 1073741824
}
```

| Setting | Meaning | If absent |
| --- | --- | --- |
| `url` | The server's base URL, which tokens name | made from `host` and `port` |
| `host`, `port` | Where it listens | `127.0.0.1`, 8789 |
| `dir` | The folder its files are in, found from where the configuration is | `data` |
| `name`, `description`, `operator`, `contact`, `terms` | What `/info` says ([10 §1](../spec/10-policy.md#1-relay-information)). Reports go to `operator`, an identity | a name and a description |
| `maxBytes` | The largest file, 16,777,216 at least | 104,857,600 (100 MiB) |
| `types` | The media types it takes, as `["image/*", "application/pdf"]` | all |
| `identities` | Who may upload | anyone |
| `quota` | The most bytes kept for one identity | no limit |
| `fetch` | Whether it gets files from where a request says ([15 §4](../spec/15-files.md#4-keeping-files-without-sending-them)) | `true` |
| `loopback` | Gets them from this machine and private networks too, and over `http`. Only for trying it out | `false` |

- Put it behind a proxy that has a certificate, takes bodies as large as
  `maxBytes`, and passes them on as they come. Limit there how much one address
  may ask.
- **Anyone can make identities**, so without `identities`, `quota` alone doesn't
  limit what it stores.

To drop a file for good, whoever keeps it, and take it from nobody again:

```sh
node src/main.ts files.json --block bafkrei…
```

It may be running meanwhile. Caches in front of it have to be cleared too.

## How it works

- An upload is hashed as it's written to `new/`, and moves to its place, named
  by its CID, only once that's right.
- A file has the media type of whoever uploaded it first, unless its URL has an
  extension that says another ([15 §2.1](../spec/15-files.md#21-extensions)).
- It gets 8 files from elsewhere at once, and 2 for one identity. What waits is
  in memory, so a restart forgets it.
- Key records are in the database, so a revoked key stays revoked.
- Its answers link to their schemas ([07 §1.7](../spec/07-relays.md#17-schemas)), at
  `/ankh.schema.json`, and `/info` to its OpenAPI document at `/openapi.json`.
- It keeps files until they're deleted, and can't resume uploads yet
  ([to do](../docs/todo.md#files)).
