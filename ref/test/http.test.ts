import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkQuery, DEFAULT_LIMITS } from '../src/query.ts';
import { errorFrom, parseQueryString, percentEncode, publishResponse, queryTarget } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { event, makeIdentity, T0 } from './helpers.ts';

const fay = makeIdentity('fay');

test('publishing answers 201 for a new event and 200 for one the relay has', () => {
  const s = new Store(() => T0 + 1_000_000);
  const k = fay.issue(0);
  assert.deepEqual(publishResponse(k.id, s.publish(k)), { status: 201, body: { id: k.id } });
  assert.deepEqual(publishResponse(k.id, s.publish(k)), { status: 200, body: { id: k.id, duplicate: true } });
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
  const query = { where: { kind: 'note', 'body.topics': 'ankh' }, limit: 20 };
  const target = queryTarget('/query', query);
  assert.equal(target, '/query?q=%7B%22limit%22%3A20%2C%22where%22%3A%7B%22body.topics%22%3A%22ankh%22%2C%22kind%22%3A%22note%22%7D%7D');
  // encodeURIComponent leaves !'()* as they are, which the one form escapes.
  assert.equal(percentEncode("it's (fine)!*"), 'it%27s%20%28fine%29%21%2A');
  assert.deepEqual(parseQueryString(target.slice('/query?'.length)), { query });
  assert.deepEqual(parseQueryString(queryTarget('/subscribe', query, 'x.1').slice('/subscribe?'.length)), { query, after: 'x.1' });
});

test('any other form of the same query is refused, so it can\'t miss the cache', () => {
  const refuse = (search: string) => assert.equal(errorFrom(caught(() => parseQueryString(search))).status, 400);
  refuse(`q=${encodeURIComponent('{"where":{"kind":"note"},"limit":20}')}`);
  refuse(`q=${percentEncode('{"limit":20,"where":{"kind":"note"}}').replace('%3A', ':')}`);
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
