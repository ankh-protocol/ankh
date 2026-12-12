import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AnkhError } from '../src/codec.ts';
import { isSuccess, queryClosedMessage } from '../src/response.ts';
import { okMessage, Store } from '../src/store.ts';

test('publishing uses HTTP success semantics', () => {
  assert.deepEqual(okMessage('id', { ok: true }), ['OK', 'id', 201]);
  assert.deepEqual(okMessage('id', { ok: true, duplicate: true }), ['OK', 'id', 200]);
  assert.equal(isSuccess(200), true);
  assert.equal(isSuccess(299), true);
  assert.equal(isSuccess(409), false);
  assert.equal(isSuccess(499), false);
});

test('query failures have stable codes independent of the diagnostic text', () => {
  const store = new Store();
  function response(query: unknown) {
    try { store.query(query); } catch (error) { return queryClosedMessage('feed', error); }
    assert.fail('expected a rejected query');
  }
  assert.equal(response(null)[2], 400);
  const five = Array.from({ length: 5 }, () => ({ author: { $in: { $from: {}, $select: 'author' } } }));
  assert.equal(response({ where: { $or: five } })[2], 422);
  assert.deepEqual(queryClosedMessage('feed', new AnkhError('unsupported', 'Index unavailable.')),
    ['CLOSED', 'feed', 501, { message: 'Index unavailable.' }]);
  assert.deepEqual(queryClosedMessage('feed', new Error('private relay diagnostic')),
    ['CLOSED', 'feed', 500]);
});
