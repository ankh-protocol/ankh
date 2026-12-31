# Schemas

The protocol's own JSON as [JSON Schema](https://json-schema.org/),
and the HTTP API of relays as
[OpenAPI](https://spec.openapis.org/oas/v3.1.1.html),
for editors, validators and code generators.

| File | Has |
| --- | --- |
| [`ankh.schema.json`](ankh.schema.json) | A schema under `$defs` for each of: records and `meta` ([02](../../spec/02-records.md)), definitions ([03](../../spec/03-definitions.md)), queries, filters and their answers ([08](../../spec/08-queries.md)), errors, relay information and challenges ([07](../../spec/07-relays.md), [10](../../spec/10-policy.md)), registrations and pushes ([13](../../spec/13-push.md)), what's asked and answered about files ([14](../../spec/14-files.md)), live channels ([15](../../spec/15-live.md)), and what signers are asked and answer ([12](../../spec/12-signers.md)) |
| [`openapi.json`](openapi.json) | Every endpoint of a relay ([07 §1.2](../../spec/07-relays.md#12-endpoints)), those for files ([14 §1](../../spec/14-files.md#1-relays-that-store-files)) and live channels ([15 §6](../../spec/15-live.md#6-on-the-wire)) too, with what it takes, answers and refuses. The same schemas are in it |

- **The specification is the authority.** A schema can't say everything: that
  a signature is good, say, or that a definition's paths lead somewhere. What
  one refuses is invalid, but what it takes may be too.
- **A record's `body` is any object.** Its kind's definition is its schema
  ([03 §3.3](../../spec/03-definitions.md#33-body)).
- Each part has a `description`, and `externalDocs` with the section that
  defines it.
- Relays should serve them, and link their answers to them
  ([07 §1.7](../../spec/07-relays.md#17-schemas)). The reference relay has the
  schemas at `/ankh.schema.json`, and the OpenAPI document, without what it
  doesn't store, at `/openapi.json`.
- The [test vectors](../vectors/) agree with them.

## In the examples

The examples in these pages are explained by the same schemas: point at a name
or a value in one, or tap it, to see what it is. Above the example of each kind
is a drawing of what it's for, whose parts are the record's fields.
