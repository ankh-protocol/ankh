// A client's side of 07 §2, 08 and 09 §7: publishing to a relay, asking it,
// and following a query, with `fetch` alone, so it runs in browsers and Node.

import { fail, isObject } from './codec.ts';
import type { Challenge } from './challenge.ts';
import { queryTarget, type ErrorBody, type PublishBody } from './http.ts';
import type { KindLookup } from './kinds.ts';
import { publishRequest } from './publish.ts';
import type { AnkhRecord } from './record.ts';

/** What a relay refused a request with (07 §1.6), or `unavailable` if it gave no answer. */
export class RelayError extends Error {
  readonly relay: string;
  readonly code: string;
  readonly challenges: Challenge[];
  constructor(relay: string, body: Partial<Omit<ErrorBody, 'error'>> & { error: string }) {
    super(body.message ?? body.error);
    this.relay = relay;
    this.code = body.error;
    this.challenges = body.challenges ?? [];
  }

  /** The bits of work that would do instead of anything else, if it asks for that (10 §2). */
  get work(): number | undefined {
    const bits = this.challenges.flatMap((c) => (c.type === 'work' ? [c.bits] : []));
    return bits.length > 0 ? Math.min(...bits) : undefined;
  }

  /** The page that would (10 §2), if it asks for that. */
  get page(): string | undefined {
    return this.challenges.flatMap((c) => (c.type === 'url' ? [c.url] : []))[0];
  }
}

export interface RelayRequest {
  /** The Authorization header, if the request is authenticated (09 §7). */
  auth?: string;
  signal?: AbortSignal;
}

/** A relay, by its base URL (07 §1.1). */
export class RelayClient {
  readonly url: string;
  private readonly fetch: typeof fetch;

  constructor(url: string, f: typeof fetch = (...a) => globalThis.fetch(...a)) {
    this.url = url;
    this.fetch = f;
  }

  private async request(target: string, init: RequestInit & { headers?: Record<string, string> }, { auth, signal }: RelayRequest): Promise<Response> {
    let res: Response;
    try {
      res = await this.fetch(this.url + target, { ...init, signal, headers: { ...init.headers, ...(auth === undefined ? {} : { Authorization: auth }) } });
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new RelayError(this.url, { error: 'unavailable', message: `${this.url} doesn't answer` });
    }
    if (res.ok) return res;
    const body: unknown = await res.json().catch(() => undefined);
    throw new RelayError(this.url, isObject(body) && typeof body.error === 'string' ? (body as unknown as ErrorBody) : { error: 'error', message: `${this.url} answered ${res.status}` });
  }

  /** Publishes a record with the definitions it takes (07 §2). */
  async publish(record: AnkhRecord, lookup: KindLookup, o: RelayRequest = {}): Promise<PublishBody> {
    const res = await this.request('/records', { method: 'POST', body: JSON.stringify(publishRequest(record, lookup)), headers: { 'Content-Type': 'application/json' } }, o);
    return (await res.json()) as PublishBody;
  }

  /** The first page of what a query finds (08). Whoever uses the records validates them (02 §8). */
  async query(query: unknown, o: RelayRequest = {}): Promise<AnkhRecord[]> {
    const res = await this.request(queryTarget('/query', query), { headers: { Accept: 'application/json' }, cache: 'no-store' }, o);
    const body: unknown = await res.json();
    if (!isObject(body) || !Array.isArray(body.records)) return fail('error', `${this.url} answered with no records`);
    return body.records as AnkhRecord[];
  }

  /**
   * Follows a query (08 §10): `take` gets each record, stored and new. It
   * resolves when the stream ends, which is no reason not to open it again,
   * and throws what the relay ended it with.
   */
  async follow(query: unknown, take: (record: AnkhRecord) => void, o: RelayRequest & { live?: () => void } = {}): Promise<void> {
    const res = await this.request(queryTarget('/query', query), { headers: { Accept: 'text/event-stream' }, cache: 'no-store' }, o);
    const reader = res.body!.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>).getReader();
    let text = '';
    for (;;) {
      let chunk: ReadableStreamReadResult<string>;
      try {
        chunk = await reader.read();
      } catch (e) {
        if (o.signal?.aborted) throw e;
        return; // The connection broke.
      }
      if (chunk.done) return;
      // A line may end with a carriage return and a line feed, in two chunks.
      text = (text + chunk.value).replace(/\r\n/g, '\n');
      for (let end = text.indexOf('\n\n'); end >= 0; end = text.indexOf('\n\n')) {
        const lines = text.slice(0, end).split('\n');
        text = text.slice(end + 2);
        const field = (name: string) => lines.filter((l) => l.startsWith(`${name}:`)).map((l) => l.slice(name.length + 1).replace(/^ /, '')).join('\n');
        const event = field('event');
        if (event === 'record') take(JSON.parse(field('data')) as AnkhRecord);
        else if (event === 'live') o.live?.();
        else if (event === 'closed') throw new RelayError(this.url, JSON.parse(field('data')) as ErrorBody);
      }
    }
  }
}
