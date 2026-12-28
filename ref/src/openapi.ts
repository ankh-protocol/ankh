// The OpenAPI document of a relay's HTTP API (07 §1.2): its endpoints, over
// the schemas in schemas.ts, which it carries. scripts/build-schemas.ts writes
// it to schemas/openapi.json. And that of a file server's (15 §1), in
// schemas/files.openapi.json.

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

const FILE_CID = [{ name: 'cid', in: 'path', required: true, description: 'The file’s CID.', schema: schema('cid') }];
const FILE_EXTENSION = { name: 'ext', in: 'path', required: true, description: 'An extension. One that’s listed says the `Content-Type`, and any other changes nothing.', schema: { type: 'string', pattern: '^[a-z0-9]{1,8}$' } };
const BYTES = { '*/*': { schema: { type: 'string', format: 'binary' } } };
const FILE_HEADERS = {
  ETag: header('The CID, in quotes.'),
  'Accept-Ranges': header('`bytes`'),
  'Cache-Control': header('`public, max-age=31536000, immutable`'),
  'Content-Security-Policy': header('`sandbox`'),
  'X-Content-Type-Options': header('`nosniff`'),
  'Cross-Origin-Resource-Policy': header('`cross-origin`'),
};

/** Reading a file, from a file server, or a definition from a relay. */
const readFile = (operationId: string, summary: string, at: string, content: Json, more: Json[] = []): Json => ({
  operationId,
  summary,
  at,
  security: [{}],
  parameters: [...FILE_CID, ...more],
  responses: {
    200: { description: 'All of it. It never changes.', headers: FILE_HEADERS, content },
    206: { description: 'The range that `Range` asks for.', headers: { ...FILE_HEADERS, 'Content-Range': header('Which bytes these are, and of how many.') }, content: BYTES },
    ...SAME,
    ...errors('invalid', 'not-found', 'unsupported'),
    416: { description: 'The file has no such range.', headers: { 'Content-Range': header('How many bytes it has.') }, content: json('error') },
  },
});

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
  '/files/{cid}': {
    get: readFile('getDefinition', 'A kind’s definition, which is the file that its id is the CID of', '07 §4.1', json('definition')),
  },
  '/files/{cid}.{ext}': {
    get: readFile('getDefinitionByName', 'The same, by the name clients should ask for, with `.json`', '07 §4.1', json('definition'), [{ ...FILE_EXTENSION, description: '`json`. Any other changes nothing.' }]),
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

const TOKEN = [{ ankh: [] }];
/** The errors of a request to a file server that needs a token, all of a missing or bad one by `401` (15 §8). */
function fileErrors(...codes: ErrorCode[]): Json {
  const out = errors(...codes, 'auth-required', 'blocked', 'restricted', 'challenge-required') as Record<string, Json>;
  out['401'] = {
    description: '`auth-required`, `key-missing`, `key-revoked`, `key-expired`',
    headers: { 'WWW-Authenticate': header('`Ankh`, with `url`, `keys`, and what’s wrong') },
    content: json('error'),
  };
  return out;
}

const FILE_PATHS: Json = {
  '/info': PATHS['/info'],
  '/records': {
    post: {
      operationId: 'sendKeyRecord',
      summary: 'Send a key record, so that tokens by the key can be checked',
      at: '09 §3.1',
      security: [{}],
      requestBody: { required: true, content: json('publish') },
      responses: {
        200: { description: 'The server had it already.', content: json('published') },
        201: { description: 'Taken.', content: json('published') },
        ...errors('invalid', 'future', 'refused', 'restricted', 'conflict', 'too-large', 'unsupported'),
        ...ENCODING,
      },
    },
  },
  '/files': {
    get: {
      operationId: 'listFiles',
      summary: 'The files kept for the identity',
      at: '15 §5',
      security: TOKEN,
      parameters: [{ name: 'after', in: 'query', description: 'The `next` of the page before.', schema: { type: 'string', pattern: '^[A-Za-z0-9._~-]+$' } }],
      responses: { 200: { description: 'A page of them, the latest first.', content: json('file-list') }, ...fileErrors('invalid') },
    },
    post: {
      operationId: 'keepFiles',
      summary: 'Keep files without sending them, and learn which have to be sent',
      at: '15 §4',
      security: TOKEN,
      requestBody: { required: true, content: json('keep-request') },
      responses: { 200: { description: 'What became of each.', content: json('kept') }, ...fileErrors('invalid', 'too-large'), ...ENCODING },
    },
  },
  '/files/{cid}': {
    get: readFile('getFile', 'A file, or a range of it', '15 §2', BYTES),
    put: {
      operationId: 'uploadFile',
      summary: 'Upload a file',
      at: '15 §3',
      security: TOKEN,
      parameters: FILE_CID,
      requestBody: { required: true, content: BYTES },
      responses: {
        200: { description: 'It was kept for the identity already.', content: json('file') },
        201: { description: 'It’s kept for the identity now.', headers: { Location: header('The file’s URL.', { type: 'string', format: 'uri' }) }, content: json('file') },
        ...fileErrors('invalid', 'refused', 'too-large', 'unsupported'),
        411: { description: 'The server needs `Content-Length`.', content: json('error') },
        415: { description: 'The body has a `Content-Encoding`.', content: json('error') },
      },
    },
    delete: {
      operationId: 'deleteFile',
      summary: 'Keep a file no longer',
      at: '15 §6',
      security: TOKEN,
      parameters: FILE_CID,
      responses: { 204: { description: 'It isn’t kept for the identity any more.' }, ...fileErrors('invalid', 'not-found', 'unsupported') },
    },
  },
  '/files/{cid}.{ext}': {
    get: readFile('getFileByName', 'The same file, as the media type its extension stands for', '15 §2.1', BYTES, [FILE_EXTENSION]),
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

/** The same, of a file server. */
export const FILES_OPENAPI: Json = {
  openapi: '3.1.1',
  info: {
    title: 'Ankh file server',
    version: '0',
    summary: 'The HTTP API of every Ankh file server.',
    description: 'Draft 0. The specification is the authority: this says as much of it as OpenAPI can. Every endpoint allows cross-origin requests. Resuming uploads isn’t here, as it’s by another specification.',
  },
  servers: [{ url: 'https://files.example.com', description: 'A file server, by its base URL, which may have a path.' }],
  paths: FILE_PATHS,
  components: {
    securitySchemes: {
      ankh: {
        type: 'http',
        scheme: 'Ankh',
        description: 'A signed `auth` record, whole, in base64url: `Authorization: Ankh <token>`. Its `url` is the server’s base URL. If it has `kinds`, they list the operation: `file-upload`, `file-list` or `file-delete`.',
      },
    },
    schemas: SCHEMAS,
  },
};
