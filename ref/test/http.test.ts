import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkQuery, DEFAULT_LIMITS } from '../src/query.ts';
import { errorFrom, parseQueryString, percentEncode, publishResponse, queryTarget, wantsStream } from '../src/http.ts';
import { DEFINITIONS, record, makeIdentity, newStore, T0, teach } from './helpers.ts';

const fay = makeIdentity('fay');

test('publishing answers 201 for a new record and 200 for one the relay has', () => {
  const s = newStore(() => T0 + 1_000_000);
  const k = fay.issue(0);
  assert.deepEqual(publishResponse(k.id, s.publish(k)), { status: 201, body: { id: k.id } });
  assert.deepEqual(publishResponse(k.id, s.publish(k)), { status: 200, body: { id: k.id, duplicate: true } });
});

test('a retry after a lost answer confirms storage, and the client queries for the current version', () => {
  const store = newStore(() => T0 + 1_000_000);
  const publish = (e: ReturnType<typeof record>) => publishResponse(e.id, store.publish(e));
  assert.equal(publish(fay.issue(0)).status, 201);
  assert.equal(teach(store, DEFINITIONS.article).ok, true);
  const v1 = record(fay, { slot: 'retry', body: { content: 'original' } });
  const a = record(fay, { slot: v1.slot, at: 1, prev: v1, body: { content: 'edit a' } });
  const b = record(fay, { slot: v1.slot, at: 2, prev: v1, body: { content: 'edit b' } });

  // A version is taken without the versions its prev names.
  const early = record(fay, { slot: 'other', at: 3, prev: [a, b], body: { content: 'without its prev' } });
  assert.deepEqual(publish(early), { status: 201, body: { id: early.id } });

  assert.equal(publish(v1).status, 201);
  assert.equal(publish(a).status, 201);
  // The relay makes this first answer; the retrying client never sees it.
  assert.deepEqual(publish(b), { status: 201, body: { id: b.id, overwrote: a.id } });
  const retry = { status: 200, body: { id: b.id, duplicate: true } };
  assert.deepEqual(publish(b), retry);

  const current = () => {
    const target = queryTarget('/query', { where: { author: b.author, kind: b.kind, slot: b.slot } });
    return store.query(checkQuery(parseQueryString(target.slice('/query?'.length)).query));
  };
  assert.deepEqual(current().map((e) => e.id), [b.id]);
  const all = () => {
    const target = queryTarget('/query', { versions: 'all', where: { author: b.author, kind: b.kind, slot: b.slot } });
    return store.query(checkQuery(parseQueryString(target.slice('/query?'.length)).query));
  };
  // It reads the history to find what it overwrote, and takes both edits in.
  const both = record(fay, { slot: v1.slot, at: 4, prev: [a, b], body: { content: 'both edits' } });
  assert.deepEqual(new Set(all().map((e) => e.id)), new Set([v1.id, a.id, b.id]));
  assert.deepEqual(publish(both), { status: 201, body: { id: both.id } });
  assert.deepEqual(publish(b), retry);
  assert.deepEqual(current().map((e) => e.id), [both.id]);
});

test('a refused query becomes an error response with its code and status', () => {
  const refuse = (q: unknown, limits = DEFAULT_LIMITS) => {
    try {
      checkQuery(q, limits);
    } catch (err) {
      return errorFrom(err);
    }
    assert.fail('the query was accepted');
  };
  assert.deepEqual(refuse({ where: {}, limit: -1 }), { status: 400, body: { error: 'invalid', message: 'limit is a whole number' } });
  const many = { where: { author: { $in: ['a', 'b', 'c'] } } };
  assert.deepEqual(refuse(many, { ...DEFAULT_LIMITS, maxQueryValues: 2 }), {
    status: 422,
    body: { error: 'unsupported', message: 'author: more than 2 values' },
  });
});

test('anything else is the relay failing', () => {
  assert.deepEqual(errorFrom(new Error('disk full')), { status: 500, body: { error: 'error', message: 'disk full' } });
});

test('a query has one URL: its canonical form, percent-encoded byte by byte', () => {
  const query = { where: { kind: 'post', 'body.topics': 'ankh' }, limit: 20 };
  const target = queryTarget('/query', query);
  assert.equal(target, '/query?q=%7B%22limit%22%3A20%2C%22where%22%3A%7B%22body.topics%22%3A%22ankh%22%2C%22kind%22%3A%22post%22%7D%7D');
  // encodeURIComponent leaves !'()* as they are, which the one form escapes.
  assert.equal(percentEncode("it's (fine)!*"), 'it%27s%20%28fine%29%21%2A');
  assert.deepEqual(parseQueryString(target.slice('/query?'.length)), { query });
  assert.deepEqual(parseQueryString(queryTarget('/count', query, 'x.1').slice('/count?'.length)), { query, after: 'x.1' });
});

test('a query is answered as a stream only when Accept names text/event-stream (05 §2.5)', () => {
  assert.equal(wantsStream('text/event-stream'), true);
  assert.equal(wantsStream('application/json, text/event-stream;q=0.5'), true);
  assert.equal(wantsStream('Text/Event-Stream ; q=1'), true);
  assert.equal(wantsStream('text/event-stream;q=0'), false);
  assert.equal(wantsStream('*/*'), false);
  assert.equal(wantsStream('text/*'), false);
  assert.equal(wantsStream('application/json'), false);
  assert.equal(wantsStream(''), false);
  assert.equal(wantsStream(undefined), false);
});

test('any other form of the same query is refused, so it can\'t miss the cache', () => {
  const refuse = (search: string) => assert.equal(errorFrom(caught(() => parseQueryString(search))).status, 400);
  refuse(`q=${encodeURIComponent('{"where":{"kind":"post"},"limit":20}')}`);
  refuse(`q=${percentEncode('{"limit":20,"where":{"kind":"post"}}').replace('%3A', ':')}`);
  refuse('q=%7B%22where%22%3A%7B%7D%7');
  refuse('q=%7B%22where%22%3A%7B%7D%7D&after=a/b');
  assert.throws(() => queryTarget('/query', { where: {} }, 'a b'), /cursor/);
});

function caught(f: () => unknown): unknown {
  try {
    f();
  } catch (err) {
    return err;
  }
  assert.fail('no error');
}
