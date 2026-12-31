# Auth

Says who a request is from. An app signs in with it to a relay, or to any website or API,
with no password. It names the service, and lasts 10 minutes at most.

This is one of [the protocol's own kinds](README.md#core). The rules are in
[09](../spec/09-authentication.md).

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<auth>",
  "published": "2026-12-14T18:09:58.412Z",
  "expires": "2026-12-14T18:19:58.412Z",
  "body": {
    "url": "https://api.example.com/"
  },
  …
}
```

- **It's never published.** It goes to the service with a request, as a token in the
  `Authorization` header ([09 §2](../spec/09-authentication.md#2-the-token)), and relays
  refuse it as a record.
- **`expires` is required**, at most 10 minutes after `published`.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `url` | URL | yes | The service's URL, an origin in the form of a relay's ([07 §1.1](../spec/07-relays.md#11-relay-urls)) |
| `kinds` | `array` of `cid` | no | The operations it's for, up to 32, each by its kind ([09 §8](../spec/09-authentication.md#8-operations)). Without it, all of them |
| `request` | `object` | no | The one request it's for, by its method, target and body ([09 §4](../spec/09-authentication.md#4-one-request)). Without it, any to the service |

## Writing

- **Whoever has one can use it** until it expires, so send it only to URLs under its `url`
  ([09 §2](../spec/09-authentication.md#2-the-token)).
- List in `kinds` only what the app needs, so that a service can't be made to do more with it.
- **Don't sign in to a relay as the user** unless what's asked for depends on who they are
  ([09 §7.1](../spec/09-authentication.md#71-as-whom)). Reading public records doesn't.
- A key can be limited to signing in to one service
  ([01 §4.1](../spec/01-keys.md#41-limited-keys)):
  `{"kind": <auth>, "body.url": "https://api.example.com/"}`.

No relay has any, so there's nothing to query.
[09 §3](../spec/09-authentication.md#3-what-a-service-checks) says what a service checks.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "auth",
  "publish": "refuse",
  "expires": "required",
  "maxLifetime": 600,
  "body": {
    "type": "object",
    "fields": {
      "url": { "type": "url", "max": 2048 },
      "kinds": { "type": "array", "of": { "type": "cid" }, "min": 1, "max": 32, "unique": true },
      "request": {
        "type": "object",
        "fields": {
          "method": { "type": "string", "min": 1, "max": 32 },
          "target": { "type": "string", "max": 4096 },
          "cid": { "type": "cid" }
        },
        "required": ["method", "target"]
      }
    },
    "required": ["url"]
  },
  "scope": ["body.url", "body.kinds"]
}
```
