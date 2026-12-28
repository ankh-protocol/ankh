# Schemas

The protocol's own JSON as [JSON Schema](https://json-schema.org/),
and the HTTP APIs of relays and file servers as
[OpenAPI](https://spec.openapis.org/oas/v3.1.1.html),
for editors, validators and code generators.

| File | Has |
| --- | --- |
| [`ankh.schema.json`](ankh.schema.json) | A schema under `$defs` for each of: records and `meta` ([02](../../spec/02-records.md)), definitions ([03](../../spec/03-definitions.md)), queries, filters and their answers ([08](../../spec/08-queries.md)), errors, relay information and challenges ([07](../../spec/07-relays.md), [10](../../spec/10-policy.md)), registrations and pushes ([14](../../spec/14-push.md)), what file servers are asked and answer ([15](../../spec/15-files.md)), and what signers are asked and answer ([13](../../spec/13-signers.md)) |
| [`openapi.json`](openapi.json) | Every endpoint of a relay ([07 §1.2](../../spec/07-relays.md#12-endpoints)), with what it takes, answers and refuses. The same schemas are in it |
| [`files.openapi.json`](files.openapi.json) | Those of a file server ([15 §1](../../spec/15-files.md#1-a-file-server)), in the same way |

- **The specification is the authority.** A schema can't say everything: that
  a signature is good, say, or that a definition's paths lead somewhere. What
  one refuses is invalid, but what it takes may be too.
- **A record's `body` is any object.** Its kind's definition is its schema
  ([03 §3.3](../../spec/03-definitions.md#33-body)).
- Each part has a `description`, and `externalDocs` with the section that
  defines it.
- Servers should serve them, and link their answers to them
  ([07 §1.7](../../spec/07-relays.md#17-schemas)). The reference relay and file
  server have the schemas at `/ankh.schema.json`, and theirs of the OpenAPI
  documents at `/openapi.json`, by [`src/described.ts`](../src/described.ts).

`npm run schemas` in `ref/` builds them from
[`src/schemas.ts`](../src/schemas.ts) and [`src/openapi.ts`](../src/openapi.ts).
Tests hold them to the [test vectors](../vectors/), and every answer in the
tests of the reference relay and file server to the OpenAPI documents.

## On this site

The examples in these pages are explained by the same schemas: point at a name
or a value in one, or tap it, to see what it is. Above the example of each kind
is a drawing of what it's for, whose parts are the record's fields. In the Markdown, a code block
says what it shows after its language, as a schema's name, or a kind's name and
a path:

| Block | Shows |
| --- | --- |
| `json record`, `json definition`, `json query`… | One of those, or some members of one |
| `json post.body` | Fields of a kind, or what's in one of them that's encrypted |
| `json type.fields` | Fields as a definition has them |
| `http publish` | A request or answer whose body is that |
| `identity`, `uri`, `cid`, `key`, `timestamp` | One string of that form |
| `diagram push` and others | Boxes and arrows, which are a moving picture on the site: the names are in `site/src/sim/index.ts` |
| `notation` | A formula of [05](../../spec/05-encoding.md) or [06](../../spec/06-encryption.md) |
