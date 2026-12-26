# Schemas

The protocol's own JSON as [JSON Schema](https://json-schema.org/),
and a relay's HTTP API as [OpenAPI](https://spec.openapis.org/oas/v3.1.1.html),
for editors, validators and code generators.

| File | Has |
| --- | --- |
| [`ankh.schema.json`](ankh.schema.json) | A schema under `$defs` for each of: records and `meta` ([01](../../spec/01-records.md)), definitions ([02](../../spec/02-definitions.md)), queries, filters and their answers ([06](../../spec/06-queries.md)), errors, relay information and challenges ([05](../../spec/05-relays.md), [08](../../spec/08-policy.md)), registrations and pushes ([14](../../spec/14-push.md)), and what signers are asked and answer ([12](../../spec/12-signers.md)) |
| [`openapi.json`](openapi.json) | Every endpoint of a relay ([05 §1.2](../../spec/05-relays.md#12-endpoints)), with what it takes, answers and refuses. The same schemas are in it |

- **The specification is the authority.** A schema can't say everything: that
  a signature is good, say, or that a definition's paths lead somewhere. What
  one refuses is invalid, but what it takes may be too.
- **A record's `body` is any object.** Its kind's definition is its schema
  ([02 §3.4](../../spec/02-definitions.md#34-body)).
- Each part has a `description`, and `externalDocs` with the section that
  defines it.
- Relays needn't serve either.

`npm run schemas` in `ref/` builds both from
[`src/schemas.ts`](../src/schemas.ts) and [`src/openapi.ts`](../src/openapi.ts).
Tests hold them to the [test vectors](../vectors/), and every answer of the
reference relay's tests to the OpenAPI document.

## On this site

The examples in these pages are explained by the same schemas: point at a name
or a value in one, or tap it, to see what it is. Above the example of each kind
is a drawing of what it's for, whose parts are the record's fields. In the Markdown, a code block
says what it shows after its language, as a schema's name, or a kind's name and
a path:

| Block | Shows |
| --- | --- |
| `json record`, `json definition`, `json query`… | One of those, or some members of one |
| `json post.body` | Fields of a kind |
| `json type.fields` | Fields as a definition has them |
| `http publish` | A request or answer whose body is that |
| `identity`, `uri`, `cid`, `key`, `timestamp` | One string of that form |
| `diagram` | Boxes and arrows, which the site draws |
| `diagram push` and others | The same, with a moving picture of it on the site: the names are in `site/src/sim/index.ts` |
| `notation` | A formula of [11](../../spec/11-encryption.md) or [13](../../spec/13-encoding.md) |
