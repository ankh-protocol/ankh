# 07 Names

**TL;DR:** a name like `alice@example.com` points at an identity, as NIP-05
does on Nostr. Set it up once; it survives key changes.

## 1. Lookup

Form: `<local>@<domain>`, `local` from `a`–`z`, `0`–`9`, `-`, `_`, `.`.
`_@<domain>` is written `<domain>`.

```
GET https://<domain>/.well-known/ankh.json?name=<local>
```

```json
{
  "names": {
    "alice": "did:key:uoCQ1CJy…dKsw"
  },
  "relays": {
    "did:key:uoCQ1CJy…dKsw": ["https://relay.example.com", "https://example.org/ankh"]
  }
}
```

- `names`: local part → DID. MAY list other names.
- `relays` (optional): DID → relay base URLs
  ([05 §1.1](05-relays.md#11-relay-urls)) holding its records and key records.
- The server MUST NOT redirect; clients MUST ignore redirects.
- The server SHOULD send `Access-Control-Allow-Origin: *`.

## 2. Claiming a name

The profile ([04 §10.1](04-records.md#101-profiles)) claims it in
`nameAddress`:

```json
{
  "kind": "<profile>",
  "slot": "",
  "body": {
    "name": "Alice",
    "nameAddress": "alice@example.com"
  },
  …
}
```

**Show a name only when both agree:** the profile claims it and the domain
maps it to the identity.

## 3. Using names to find identities

`relays` tells a client where to fetch someone's records and key records
([05 §3](05-relays.md#3-keys)).
