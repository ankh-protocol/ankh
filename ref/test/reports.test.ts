// kinds/report.md: reports, which only their author and those they're to are
// served, and which say nothing once deleted.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { DELETION_KIND, REPORT_KIND } from '../src/kinds.ts';
import type { AnkhRecord } from '../src/record.ts';
import type { Filter } from '../src/query.ts';
import type { Store } from '../src/store.ts';
import { K, makeIdentity, record, storeWith, T0, text, type TestIdentity } from './helpers.ts';

const ana = makeIdentity('reports/ana');
const ben = makeIdentity('reports/ben');
const operator = makeIdentity('reports/operator');
const mod = makeIdentity('reports/mod');
const NOW = T0 + 1_000_000;
const everyone = [ana, ben, operator, mod];

const publish = (s: Store, ...records: AnkhRecord[]) => {
  for (const r of records) assert.deepEqual(s.publish(r, r.author), { ok: true });
};
const found = (s: Store, where: Filter, who: TestIdentity) => s.query({ where: { kind: REPORT_KIND, ...where } }, undefined, who.identity).map((r) => r.id);

test('a report is served to its author and whom it\'s to, and not to whoever it\'s of, even once it\'s deleted', () => {
  const s = storeWith(NOW, everyone);
  const spam = record(ben, { kind: K.post, slot: 'bens1', at: 1, body: text('Buy now.') });
  const subject = formatAddress(ben.identity, K.post, 'bens1');
  const report = record(ana, { kind: REPORT_KIND, slot: 'h3vqy6tkc2wna', at: 2, body: { to: [operator.identity], subject, reason: 'spam' } });
  publish(s, spam, report);

  assert.deepEqual(found(s, { 'body.to': operator.identity, 'body.reason': 'spam' }, operator), [report.id]);
  assert.deepEqual(found(s, { 'body.subject': subject }, ana), [report.id]);
  assert.deepEqual(found(s, { 'body.subject': subject }, ben), []);
  assert.equal(s.count({ where: { kind: REPORT_KIND } }, undefined, ben.identity), 0);
  assert.throws(() => s.query({ where: { kind: REPORT_KIND } }), { code: 'auth-required' });
  const live = (who: TestIdentity) => s.live({ where: { kind: REPORT_KIND } }, undefined, who.identity).matches(report);
  assert.deepEqual([live(operator), live(ben)], [true, false]);

  // Taken back: anyone sees that there was one, but not of what.
  const back = record(ana, { kind: DELETION_KIND, at: 3, body: { addresses: [formatAddress(ana.identity, REPORT_KIND, 'h3vqy6tkc2wna')] } });
  publish(s, back);
  assert.deepEqual(found(s, {}, operator), []);
  const [seen] = s.query({ where: { kind: DELETION_KIND } }, undefined, ben.identity);
  assert.equal(seen!.id, back.id);
  assert.ok(!JSON.stringify(seen).includes(ben.identity));
});

test('a report to several is served to each of them, and not to a relay\'s operator whom it isn\'t to', () => {
  const s = storeWith(NOW, everyone);
  const report = record(ana, { kind: REPORT_KIND, slot: 'c6pwz2ynr4gte', at: 1, body: { to: [ben.identity, mod.identity], subject: 'https://example.com/why-ankh', reason: 'harassment' } });
  publish(s, report);
  for (const who of [ana, ben, mod]) assert.deepEqual(found(s, {}, who), [report.id], who.name);
  assert.deepEqual(found(s, {}, operator), []);
});
