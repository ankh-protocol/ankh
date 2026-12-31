// What stands above an example: what it is, and what that means when it's
// pointed at. Types that are alike share a tone, which gives them their colour
// and icon (styles/style.css).

import type { Docs } from './docs';
import { toJson, type Value } from './json';
import type { Tip } from './tip';

export type Tone = 'record' | 'definition' | 'query' | 'answer' | 'message' | 'name' | 'notation';

export interface Label {
  tone: Tone;
  name: string;
  tip: Tip;
  /** The kind it's of, or defines. */
  kind?: { name: string; tip?: Tip };
}

const TONES: Record<string, Tone> = {
  record: 'record',
  result: 'record',
  definition: 'definition',
  type: 'definition',
  query: 'query',
  'count-query': 'query',
  filter: 'query',
  subquery: 'query',
  'push-queries': 'query',
  page: 'answer',
  count: 'answer',
  published: 'answer',
  scheduled: 'answer',
  registered: 'answer',
  registrations: 'answer',
  file: 'answer',
  kept: 'answer',
  'file-list': 'answer',
  'live-ticket': 'answer',
  error: 'answer',
  info: 'answer',
};

/** Forms that are languages of their own: what to call each, and the schema that says what it is, or else what it is. */
export const FORMS: Record<string, { name: string; tone: Tone; schema?: string; words?: string; at?: string }> = {
  identity: { name: 'Identity', tone: 'name', schema: 'identity' },
  uri: { name: 'Record URI', tone: 'name', schema: 'uri' },
  cid: { name: 'CID', tone: 'name', schema: 'cid' },
  key: { name: 'Key', tone: 'name', schema: 'key' },
  timestamp: { name: 'Timestamp', tone: 'name', schema: 'timestamp' },
  'pairing-uri': {
    name: 'Pairing URI',
    tone: 'name',
    words: 'What an app shows a signer, or another service, as a link or a QR code, to open a private connection between them.',
    at: 'kinds/connection-message.md#pairing',
  },
  notation: { name: 'Formula', tone: 'notation', words: 'How something is computed, in the notation of these pages. It’s not code to run.', at: '05 §2' },
  stream: { name: 'Event stream', tone: 'answer', words: 'What a relay sends to a subscription: records as they come, each as an event, over a response that stays open.', at: '08 §10' },
};

function about(docs: Docs, schema: string): Pick<Tip, 'words' | 'at'> {
  const s = docs.schemas[schema];
  if (!s) throw new Error(`no schema ${schema}`);
  const d = s.externalDocs;
  return { words: s.description, at: d && (/^\d\d §/.test(d.description) ? d.description : d.url.replace('../../', '')) };
}

const label = (tone: Tone, name: string, tip: Pick<Tip, 'words' | 'at'>, kind?: Label['kind']): Label => ({ tone, name, tip: { name, prose: true, ...tip }, kind });

export function formLabel(docs: Docs, form: string): Label {
  const { name, tone, schema, words, at } = FORMS[form]!;
  return label(tone, name, schema ? about(docs, schema) : { words, at });
}

export function httpLabel(source: string): Label {
  const asks = /^(GET|PUT|POST|DELETE) /m.test(source);
  const answers = /^HTTP\//m.test(source);
  const name = asks && answers ? 'HTTP request and response' : asks ? 'HTTP request' : answers ? 'HTTP response' : 'HTTP headers';
  return label('message', name, { words: 'What goes between a client and a relay, or another service, as it’s sent.', at: '07 §1' });
}

/** The label of a block of JSON, by the types it names and the values in it. */
export function jsonLabel(docs: Docs, types: string[], values: Value[]): Label {
  const [first, ...path] = types[0]!.split('.') as [string, ...string[]];
  if (types.length > 1) return label('message', 'Request and response', { words: 'What a client asks a signer, and then what the signer answers. It’s the same however the signer is reached.', at: '12 §2.1' });

  const kindTip = (name: string): Tip | undefined => {
    const kind = docs.kinds.get(name);
    return kind?.is ? { name, type: 'kind', words: `${kind.is}.`, at: kind.at } : undefined;
  };
  if (path[0] === 'body') {
    return label('record', 'Part of a record', { words: `Some of the fields in the body of ${/^[aeiou]/.test(first) ? 'an' : 'a'} \`${first}\` record.`, at: '02 §3' }, { name: first, tip: kindTip(first) });
  }
  const tone = TONES[first] ?? 'message';
  if (first === 'type') return label(tone, path.length ? 'Part of a kind definition' : 'Type, in a kind definition', { words: path.length ? 'Fields, as a kind’s definition gives them: each name, and the type of what it holds.' : docs.schemas.type!.description, at: '03 §5' });

  const json = values.length === 1 ? (toJson(values[0]) as { name?: unknown; kind?: unknown; body?: unknown } | undefined) : undefined;
  const whole = values.length > 1 || (values[0]?.type === 'object' && values[0].members.length > 1);
  const title = docs.schemas[first]?.title ?? first;
  // `Record, as a relay sends it` is still a record: what it says of it has the rest.
  const base = first === 'result' ? 'Record' : first === 'page' ? 'Page of results' : title;
  const part = path.length > 0 || (!whole && (tone === 'record' || tone === 'definition'));
  const name = part ? `Part of a ${base.toLowerCase()}` : base;
  const of = first === 'definition' ? json?.name : tone === 'record' ? json?.kind : undefined;
  const kind = typeof of === 'string' ? (docs.kindIds.get(of)?.name ?? of.replace(/^<|>$/g, '')) : undefined;
  return label(tone, name, about(docs, first), kind && !part ? { name: kind, tip: kindTip(kind) } : undefined);
}
