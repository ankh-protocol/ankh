// kinds/feeds.md: the page's push queries leave out all that's about what the reader muted.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ALL_DEFINITIONS, kindOf } from '../src/kinds.ts';
import type { Query } from '../src/query.ts';
import { K, makeIdentity, record, storeWith, T0 } from './helpers.ts';

const me = makeIdentity('feeds/me');
const ivy = makeIdentity('feeds/ivy');
const PAGE = readFileSync(new URL('../../kinds/feeds.md', import.meta.url), 'utf8');
const json = PAGE.match(/```json push-queries\n([\s\S]*?)```/)![1]!;
const pushes = JSON.parse(json.replace(/<([a-z-]+)>/g, (_, n: string) => (n === 'me' ? me.identity : kindOf(ALL_DEFINITIONS[n]!)))) as Record<string, Query>;

/** Where each kind has what it's about. */
const ABOUT = ['ancestors', 'stream', 'subject'];

test('what mentions the reader is pushed, whatever its kind, but not if it is about what they muted', () => {
  const s = storeWith(T0 + 1_000_000, [me, ivy]);
  const [muted, other] = ['muted', 'other'].map((slot) => 'ankh:' + me.identity + '/' + K.post + '/' + slot);
  assert.deepEqual(s.publish(record(me, { kind: K.mute, slot: 'm1', at: 1, body: { subject: muted! } }), me.identity), { ok: true });
  // These are only made, not published, so none is its address's current version.
  const live = s.live({ ...pushes.mentions!, versions: 'all' }, undefined, me.identity);
  let some = 0;
  for (const [name, d] of Object.entries(ALL_DEFINITIONS)) {
    // What's said in rooms never comes by itself.
    if (!d.body.fields.mentions || d.publish === 'refuse') continue;
    const field = ABOUT.find((f) => f in d.body.fields);
    const about = (uri: string) => record(ivy, { kind: kindOf(d), slot: 's', at: 2, body: { mentions: [me.identity], ...(field && { [field]: field === 'ancestors' ? [uri] : uri }) } });
    assert.equal(live.matches(about(other!)), true, name + ' is pushed');
    if (!field) continue;
    assert.equal(live.matches(about(muted!)), false, name + ' about what is muted is not');
    some++;
  }
  assert.ok(some >= 8);
});
