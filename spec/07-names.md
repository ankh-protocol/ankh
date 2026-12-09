# 07 Names

Identities are 32-byte keys, which people can't remember. A **name**
binds an address like `alice@example.com` to an identity, the way NIP-05 does
on Nostr. Ankh identities never change when they issue or revoke keys, so a
name has to be set up only once.

## 1. Lookup

A name has the form `<local>@<domain>`. `local` is made of `a`–`z`, `0`–`9`,
`-`, `_` and `.`. The name `_@<domain>` is written as just `<domain>`.

To resolve it, a client requests:

```
GET https://<domain>/.well-known/ankh.json?name=<local>
```

The server answers with:

```json
{
  "names": {
    "alice": "e3b0…55"
  },
  "relays": {
    "e3b0…55": ["wss://relay.example.com", "wss://relay.example.org"]
  }
}
```

- `names` maps local parts to identities in hex. It MAY include other names.
- `relays` is optional. It maps identities to relays where their events and
  key events can be found.
- The server MUST NOT redirect. Clients MUST ignore redirects.
- The server SHOULD send `Access-Control-Allow-Origin: *` so web clients can
  read it.

## 2. Claiming a name

The identity claims the name in its profile ([04 §10.1](04-events.md#101-profiles))
with a `name_address` tag:

```json
{
  "kind": "profile",
  "slot": "",
  "tags": [["name", "Alice"], ["name_address", "alice@example.com"]],
  "content": "Post-quantum nerd.",
  …
}
```

A profile has at most one `name_address` tag.

A client shows a name for an identity only when both directions agree: the
profile claims the name, and the domain maps the name to the identity.

## 3. Using names to find identities

A name is also an easy way to find where someone publishes: the `relays`
member gives places to ask for their events and key events
([05 §3](05-relays.md#3-keys)).
