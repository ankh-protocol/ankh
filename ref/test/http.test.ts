import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkQuery, DEFAULT_LIMITS } from '../src/query.ts';
import { errorFrom, publishResponse } from '../src/http.ts';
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
