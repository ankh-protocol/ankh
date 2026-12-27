// The OpenAPI document of a relay's HTTP API (07 §1.2): its endpoints, over
// the schemas in schemas.ts, which it carries. scripts/build-schemas.ts writes
// it to schemas/openapi.json.

import { ERROR_STATUS, type ErrorCode } from './http.ts';
import { SCHEMAS, type Schema } from './schemas.ts';

type Json = Record<string, unknown>;

const schema = (name: string): Schema => ({ $ref: `#/$defs/${name}` });
const json = (name: string) => ({ 'application/json': { schema: schema(name) } });
const header = (description: string, s: Schema = { type: 'string' }) => ({ description, schema: s });

/** The errors an endpoint answers with, by status, besides those any may. */
function errors(...codes: ErrorCode[]): Json {
  const by = new Map<number, ErrorCode[]>();
  for (const code of [...codes, 'rate-limited', 'error'] as const) by.set(ERROR_STATUS[code], [...(by.get(ERROR_STATUS[code]) ?? []), code]);
  return Object.fromEntries(
    [...by].sort(([a], [b]) => a - b).map(([status, cs]) => [
      String(status),
      {
        description: cs.map((c) => `\`${c}\``).join(', '),
        ...(status === 401 ? { headers: { 'WWW-Authenticate': header('`Ankh`') } } : status === 429 ? { headers: { 'Retry-After': header('Seconds to wait, if waiting helps.') } } : {}),
        content: json('error'),
      },
    ]),
  );
}

/** What anyone may be asked for: who they are, or a challenge. */
const ACCESS = ['auth-required', 'key-missing', 'key-revoked', 'key-expired', 'blocked', 'restricted', 'challenge-required'] as const;

const ANYONE = [{}, { ankh: [] }];
const OFFER = { 'Ankh-Challenge': header('A challenge offered early, by the URL of its page.') };

const Q = {
  name: 'q',
  in: 'query',
  description: 'The query, in canonical form, every UTF-8 byte but `A-Za-z0-9-._~` percent-encoded as uppercase `%XX`. No other form is taken, so each query has one URL. Required without `json`.',
  content: json('query'),
};
const COUNT_Q = { ...Q, content: json('count-query') };
const JSON_Q = { name: 'json', in: 'query', description: 'The query in any spacing and order, instead of `q`. Answered with a redirect to the URL that has `q`.', content: json('query') };
const COUNT_JSON_Q = { ...JSON_Q, content: json('count-query') };
const AFTER = { name: 'after', in: 'query', description: 'The `next` of the page before. Not with a stream.', schema: { type: 'string', pattern: '^[A-Za-z0-9._~-]+$' } };

const ANSWER = {
  200: {
    description: 'A page of records; or with `Accept: text/event-stream`, a stream of them, stored ones first and then new ones.',
    headers: { Vary: header('`Accept`'), ...OFFER },
    content: {
      ...json('page'),
      'text/event-stream': {
        schema: {
          type: 'string',
          description:
            'Server-Sent Events, each `data` a line of JSON: `record` and `included`, a record; `incomplete`, `{"id": …}` of a record that has more to include; `live`, `{}`, once stored records are done; and `closed`, an error, when the relay ends it.',
        },
      },
    },
  },
  ...errors('invalid', 'too-large', 'unsupported', ...ACCESS),
};
const COUNTED = { 200: { description: 'How many match.', headers: OFFER, content: json('count') }, ...errors('invalid', 'too-large', 'unsupported', ...ACCESS) };

/** The answer to a `GET` with its query in `json` (08 §1). */
const ELSEWHERE = { 308: { description: 'The query was in `json`: the same one, by its one URL.', headers: { Location: header('The URL, with `q`.', { type: 'string', format: 'uri' }) } } };

/** The answer to a body compressed in a way the relay doesn't take (07 §1.4). */
const ENCODING = { 415: { description: 'The relay doesn’t take bodies in this encoding.', headers: { 'Accept-Encoding': header('What it takes.') }, content: json('error') } };

/** The answer to a `GET` for what the client has already (07 §1.5). */
const SAME = { 304: { description: 'The client has it, by its `If-None-Match`.' } };

const PATHS: Json = {
  '/info': {
    get: {
      operationId: 'getInfo',
      summary: 'What the relay takes, asks and allows',
      at: '10 §1',
      security: [{}],
      responses: { 200: { description: 'The relay’s information document.', content: json('info') }, ...SAME, ...errors() },
    },
  },
  '/records': {
    post: {
      operationId: 'publish',
      summary: 'Publish a record',
      at: '07 §2',
      security: ANYONE,
      requestBody: { required: true, content: json('publish') },
      responses: {
        200: { description: 'The relay had it already.', headers: OFFER, content: json('published') },
        201: { description: 'Stored.', headers: { Location: header('The query for the record by its id.', { type: 'string', format: 'uri' }), ...OFFER }, content: json('published') },
        202: { description: 'Passed on to subscribers, and not stored, as its kind says.', headers: OFFER, content: json('published') },
        ...errors('invalid', 'future', 'refused', 'conflict', 'space-missing', 'deleted', 'expired', 'too-large', 'unsupported', ...ACCESS),
        ...ENCODING,
      },
    },
  },
  '/query': {
    get: { operationId: 'query', summary: 'Records that match, as a page or a stream', at: '08 §1', security: ANYONE, parameters: [Q, JSON_Q, AFTER], responses: { ...ANSWER, ...SAME, ...ELSEWHERE } },
    post: {
      operationId: 'queryByBody',
      summary: 'The same, for a query too long for a URL',
      at: '08 §1',
      security: ANYONE,
      parameters: [AFTER],
      requestBody: { required: true, content: json('query') },
      responses: { ...ANSWER, ...ENCODING },
    },
  },
  '/count': {
    get: { operationId: 'count', summary: 'How many records match', at: '08 §11', security: ANYONE, parameters: [COUNT_Q, COUNT_JSON_Q], responses: { ...COUNTED, ...SAME, ...ELSEWHERE } },
    post: {
      operationId: 'countByBody',
      summary: 'The same, for a query too long for a URL',
      at: '08 §11',
      security: ANYONE,
      requestBody: { required: true, content: json('count-query') },
      responses: { ...COUNTED, ...ENCODING },
    },
  },
  '/kinds/{kind}': {
    get: {
      operationId: 'getDefinition',
      summary: 'A kind’s definition, in the exact bytes its id is the hash of',
      at: '07 §4.1',
      security: [{}],
      parameters: [{ name: 'kind', in: 'path', required: true, description: 'The kind’s id.', schema: schema('kind') }],
      responses: {
        200: {
          description: 'The definition, in canonical form. It never changes.',
          headers: { ETag: header('The kind, in quotes.'), 'Cache-Control': header('`public, max-age=29030400, immutable`') },
          content: json('definition'),
        },
        ...SAME,
        ...errors('invalid', 'not-found'),
      },
    },
  },
  '/scheduled': {
    get: {
      operationId: 'listScheduled',
      summary: 'The identity’s scheduled records, and those that failed',
      at: '07 §7.3',
      security: [{ ankh: [] }],
      responses: { 200: { description: 'The records, the earliest first.', headers: OFFER, content: json('scheduled') }, ...SAME, ...errors('invalid', ...ACCESS) },
    },
    post: {
      operationId: 'schedule',
      summary: 'Schedule a record, to be published at its time',
      at: '07 §7.1',
      security: [{ ankh: [] }],
      requestBody: { required: true, content: json('publish') },
      responses: {
        200: { description: 'The relay holds it already, or it’s published.', headers: OFFER, content: json('published') },
        201: { description: 'Scheduled.', headers: { Location: header('Where to get or cancel it.', { type: 'string', format: 'uri' }), ...OFFER }, content: json('published') },
        ...errors('invalid', 'future', 'refused', 'space-missing', 'deleted', 'expired', 'too-large', 'unsupported', ...ACCESS),
        ...ENCODING,
      },
    },
  },
  '/scheduled/{id}': {
    get: {
      operationId: 'getScheduled',
      summary: 'A scheduled record, as it was sent',
      at: '07 §7.3',
      security: [{ ankh: [] }],
      parameters: [{ name: 'id', in: 'path', required: true, description: 'The record’s id.', schema: schema('cid') }],
      responses: { 200: { description: 'The record, its definitions, and what it replaces.', headers: OFFER, content: json('publish') }, ...SAME, ...errors('invalid', 'not-found', ...ACCESS) },
    },
    delete: {
      operationId: 'cancelScheduled',
      summary: 'Cancel a scheduled record, or clear one that failed',
      at: '07 §7.3',
      security: [{ ankh: [] }],
      parameters: [{ name: 'id', in: 'path', required: true, description: 'The record’s id.', schema: schema('cid') }],
      responses: { 204: { description: 'Canceled.' }, ...errors('invalid', 'not-found', ...ACCESS) },
    },
  },
  '/push': {
    get: {
      operationId: 'listRegistrations',
      summary: 'The identity’s registrations for push notifications',
      at: '14 §1.2',
      security: [{ ankh: [] }],
      responses: { 200: { description: 'The registrations.', headers: OFFER, content: json('registrations') }, ...SAME, ...errors('invalid', ...ACCESS) },
    },
    post: {
      operationId: 'register',
      summary: 'Register for push notifications, or replace a registration',
      at: '14 §1.1',
      security: [{ ankh: [] }],
      requestBody: { required: true, content: json('registration') },
      responses: { 200: { description: 'Registered.', headers: OFFER, content: json('registered') }, ...errors('invalid', 'too-large', 'unsupported', ...ACCESS), ...ENCODING },
    },
  },
  '/push/{id}': {
    delete: {
      operationId: 'removeRegistration',
      summary: 'Stop push notifications',
      at: '14 §1.3',
      security: [{ ankh: [] }],
      parameters: [{ name: 'id', in: 'path', required: true, description: 'The registration’s id.', schema: schema('cid') }],
      responses: { 204: { description: 'Removed.' }, ...errors('invalid', 'not-found', ...ACCESS) },
    },
  },
};

/** Before `at` and `$ref`s are resolved (scripts/build-schemas.ts). */
export const OPENAPI: Json = {
  openapi: '3.1.1',
  info: {
    title: 'Ankh relay',
    version: '0',
    summary: 'The HTTP API of every Ankh relay.',
    description:
      'Draft 0. The specification is the authority: this says as much of it as OpenAPI can. Every endpoint allows cross-origin requests, takes request bodies compressed with `gzip` or `zstd`, and compresses its answers.',
  },
  servers: [{ url: 'https://relay.example.com', description: 'A relay, by its base URL, which may have a path.' }],
  paths: PATHS,
  components: {
    securitySchemes: {
      ankh: {
        type: 'http',
        scheme: 'Ankh',
        description: 'A signed `auth` record, whole, in base64url: `Authorization: Ankh <token>`. Its `url` is the relay’s base URL. If it has `kinds`, they list the operation: `relay-publish`, `relay-query`, `relay-count`, `relay-schedule` or `relay-push`.',
      },
    },
    schemas: SCHEMAS,
  },
};
