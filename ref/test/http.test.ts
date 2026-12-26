import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkQuery, DEFAULT_LIMITS } from '../src/query.ts';
import { errorFrom, parseQueryString, percentEncode, publishResponse, queryTarget, redirectTarget, wantsStream } from '../src/http.ts';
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
  const publish = (e: ReturnType<typeof record>, replaces?: string | null) => publishResponse(e.id, store.publish(e, undefined, { replaces }));
  assert.equal(publish(fay.issue(0)).status, 201);
  assert.equal(teach(store, DEFINITIONS.article).ok, true);
  const v1 = record(fay, { slot: 'retry', body: { content: 'original' } });
  const a = record(fay, { slot: v1.slot, at: 1, edits: v1, body: { content: 'edit a' } });
  const b = record(fay, { slot: v1.slot, at: 2, edits: v1, body: { content: 'edit b' } });

  assert.equal(publish(v1, null).status, 201);
  assert.equal(publish(a, v1.id).status, 201);
  // Another device edited the same version, so this one isn't stored, and the answer names what is there.
  const conflict = publish(b, v1.id);
  assert.equal(conflict.status, 409);
  assert.deepEqual({ ...conflict.body, message: '' }, { error: 'conflict', message: '', current: a.id });
  // The client takes in the other's change, and names that version. It never sees this first answer.
  const both = record(fay, { slot: v1.slot, at: 4, edits: a, body: { content: 'both edits' } });
  assert.deepEqual(publish(both, a.id), { status: 201, body: { id: both.id } });
  const retry = { status: 200, body: { id: both.id, duplicate: true } };
  assert.deepEqual(publish(both, a.id), retry, 'the version it names is no longer current, but the relay has it');

  const current = () => {
    const target = queryTarget('/query', { where: { author: b.author, kind: b.kind, slot: b.slot } });
    return store.query(checkQuery(parseQueryString(target.slice('/query?'.length)).query));
  };
  const all = () => {
    const target = queryTarget('/query', { versions: 'all', where: { author: b.author, kind: b.kind, slot: b.slot } });
    return store.query(checkQuery(parseQueryString(target.slice('/query?'.length)).query));
  };
  assert.deepEqual(new Set(all().map((e) => e.id)), new Set([v1.id, a.id, both.id]));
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

test('a query in json, in any form, is redirected to its one URL (06 §1)', () => {
  const query = { where: { $text: 'a+b café' }, limit: 20 };
  const target = queryTarget('/query', query);
  assert.equal(redirectTarget('/query', `json=${encodeURIComponent(JSON.stringify(query))}`), target);
  assert.equal(redirectTarget('/query', `json=${encodeURIComponent('{ "limit": 20, "where": { "$text": "a+b café" } }').replaceAll('%20', '+')}`), target);
  assert.equal(redirectTarget('/count', `json=${encodeURIComponent(JSON.stringify(query))}&after=x.1`), queryTarget('/count', query, 'x.1'));
  assert.equal(redirectTarget('/query', target.slice('/query?'.length)), undefined);
  for (const search of ['json=', 'json=%7', 'json=%ff', 'json={"a":1.5}', 'json={}&limit=5', 'json={}&after=a/b', 'json={"where":{},"where":{}}']) {
    assert.equal(errorFrom(caught(() => redirectTarget('/query', search))).status, 400, search);
  }
});

test('a query in json isn\'t redirected to a URL too long for a relay to have to take (06 §1)', () => {
  const search = (spaces: number) => `json=${encodeURIComponent('{"where":{"$text":"a')}${'+'.repeat(spaces)}${encodeURIComponent('"}}')}`;
  const most = Math.floor((8_000 - redirectTarget('/query', search(0))!.length) / 3);
  assert.ok(redirectTarget('/query', search(most))!.length <= 8_000);
  assert.equal(errorFrom(caught(() => redirectTarget('/query', search(most + 1)))).status, 413);
  assert.equal(errorFrom(caught(() => redirectTarget('/ankh/query', search(most)))).status, 413);
});

test('a query is answered as a stream only when Accept names text/event-stream (06 §10)', () => {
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
