import assert from 'node:assert/strict';
import { test } from 'node:test';
import { facetsOf, facetText } from '../src/facets.ts';
import { validateRecord } from '../src/validate.ts';
import type { Body } from '../src/record.ts';
import { emojiFile, K, makeIdentity, record, testKinds, text } from './helpers.ts';

const dan = makeIdentity('test/facets/dan');
const check = (e: unknown) => validateRecord(e, [dan.issue(0)], testKinds);

const ivy = makeIdentity('test/facets/ivy').identity;
const npub = 'nostr:npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6';
const actor = 'https://mastodon.social/users/Gargron';

test('facets count code points, so an emoji before one is one, not two UTF-16 units (kinds/fields.md#facets)', () => {
  const content = '🚀 hi @ivy';
  const f = { start: 5, end: 9, feature: { variant: 'mention', uri: ivy } };
  assert.equal(facetText(content, f), '@ivy');
  assert.equal(content.slice(6, 10), '@ivy', 'in UTF-16 units it would be one further on');
  assert.deepEqual(facetsOf({ content, mentions: [ivy], facets: [f] }), [f]);
});

test('a mention is a URI: an Ankh identity or an account elsewhere, in mentions as in its facet (kinds/fields.md, kinds/fields.md#facets)', () => {
  const content = '@ivy @fiatjaf @Gargron';
  const facets: Body[] = [
    { start: 0, end: 4, feature: { variant: 'mention', uri: ivy } },
    { start: 5, end: 13, feature: { variant: 'mention', uri: npub } },
    { start: 14, end: 22, feature: { variant: 'mention', uri: actor } },
  ];
  const refs: Body[] = [{ uri: npub, relays: ['wss://relay.example.com/'] }, { uri: actor, protocol: 'activitypub' }];
  const body = text(content, { mentions: [ivy, npub, actor], facets, refs });
  assert.equal(check(record(dan, { kind: K.post, slot: 'kq3vnfz2xw7ma', body })).valid, true);
  assert.deepEqual(facetsOf(body), facets);
  assert.deepEqual(facetsOf({ ...body, mentions: [ivy] }), facets.slice(0, 1), 'a mention not in mentions is dropped');
});

test('a client drops facets that overlap, are out of order, are empty, end past the text, or name a topic not in topics (kinds/fields.md#facets)', () => {
  const link = (start: number, end: number) => ({ start, end, feature: { variant: 'link', uri: 'https://example.com/' } });
  assert.deepEqual(facetsOf({ content: 'abcdef', facets: [link(0, 2), link(1, 3), link(2, 4)] }), [link(0, 2), link(2, 4)], 'one may start where the last ends');
  assert.deepEqual(facetsOf({ content: 'abcdef', facets: [link(3, 4), link(0, 1)] }), [link(3, 4)]);
  assert.deepEqual(facetsOf({ content: 'abc', facets: [link(1, 1), link(2, 4)] }), []);
  const topic = { start: 0, end: 8, feature: { variant: 'topic', topic: 'quantum' } };
  assert.deepEqual(facetsOf({ content: '#Quantum', topics: ['quantum'], facets: [topic] }), [topic], 'its text may differ from its topic');
  assert.deepEqual(facetsOf({ content: '#Quantum', facets: [topic] }), []);
  assert.deepEqual(facetsOf({ content: 'no facets' }), []);
});

test('a facet is checked as its kind defines it: styles, a feature or both, no further than content reaches (kinds/fields.md#facets)', () => {
  const post = (facets: unknown[]) => check(record(dan, { kind: K.post, slot: 'zq7vnfz2xw7mb', body: text('hi', { facets: facets as never }) }));
  assert.equal(post([{ start: 0, end: 2, feature: { variant: 'link', uri: 'https://example.com/' } }]).valid, true);
  assert.equal(post([{ start: 0, end: 2, styles: ['bold'] }]).valid, true);
  assert.equal(post([{ start: 0, end: 2, styles: ['bold', 'italic'], feature: { variant: 'link', uri: 'https://example.com/' } }]).valid, true);
  assert.equal(post([{ start: 0, end: 2 }]).valid, false, 'one with neither marks nothing');
  assert.equal(post([{ start: 0, end: 2, styles: [] }]).valid, false);
  assert.equal(post([{ start: 0, end: 2, styles: ['small-caps'] }]).valid, true, 'a style of a later app\'s');
  assert.equal(post([{ start: 0, end: 2, feature: { variant: 'date', on: '2026-12-24' } }]).valid, false, 'a feature its kind doesn\'t name');
  assert.equal(post([{ start: 0, end: 2, feature: { variant: 'link' } }]).valid, false, 'a link without its URI');
  assert.equal(post([{ start: 0, end: 100001, feature: { variant: 'link', uri: 'https://example.com/' } }]).valid, false, 'no further than content can reach');
  assert.equal(post([{ start: 0, end: 2, feature: { variant: 'mention', uri: actor, protocol: 'activitypub' } }]).valid, false, 'a protocol goes in refs, not the facet');
  const withRef = (r: Body) => check(record(dan, { kind: K.post, slot: 'zq7vnfz2xw7mc', body: text('hi', { mentions: [actor], refs: [r] }) }));
  assert.equal(withRef({ uri: actor, protocol: 'activitypub' }).valid, true, 'of a mention with no facet, too');
  assert.equal(withRef({ uri: actor, protocol: 'Activity Pub' }).valid, false, 'a protocol is lowercase words');
  assert.equal(post([{ start: 0, end: 2, feature: { variant: 'link', uri: 'example.com' } }]).valid, false, 'a link is an absolute URI');
});

test('a custom emoji is a facet that names an entry of emojis by its cid (kinds/fields.md#facets)', () => {
  const custom = emojiFile('blobcat');
  const f = { start: 3, end: 12, feature: { variant: 'emoji', cid: custom.cid } };
  const body = text('hi :blobcat:', { emojis: [custom], facets: [f] });
  assert.equal(check(record(dan, { kind: K.post, slot: 'zq7vnfz2xw7md', body })).valid, true);
  assert.deepEqual(facetsOf(body), [f]);
  assert.deepEqual(facetsOf({ ...body, emojis: [] }), [], 'one not in emojis is dropped');
  const post = (o: Body) => check(record(dan, { kind: K.post, slot: 'zq7vnfz2xw7md', body: text('hi', { emojis: [{ ...custom, ...o }] }) })).valid;
  for (const name of ['blobcat', 'party_parrot-2', 'गोभी', '猫']) assert.equal(post({ name }), true, name);
  for (const name of ['', ':blobcat:', 'blob cat', 'a'.repeat(65)]) assert.equal(post({ name }), false, name);
  assert.equal(post({ alt: 'A cat' }), false, 'its name is its description');
  assert.equal(post({ size: 131_072 }), true);
  assert.equal(post({ size: 131_073 }), false, 'no larger than an avatar');
});

test('styles stand alone or beside a feature, and what a client doesn\'t know it leaves out (kinds/fields.md#facets)', () => {
  const link = { variant: 'link', uri: 'https://example.com/' };
  const shown = (facets: unknown[]) => facetsOf({ content: 'abcdef', facets } as Body);
  const both = { start: 0, end: 2, styles: ['bold', 'italic'], feature: link };
  assert.deepEqual(shown([both, { start: 2, end: 4, styles: ['code'] }]), [both, { start: 2, end: 4, styles: ['code'] }]);
  assert.deepEqual(shown([{ start: 0, end: 2, styles: ['small-caps', 'bold'], feature: { variant: 'topic', topic: 'ab' } }]), [{ start: 0, end: 2, styles: ['bold'] }]);
  assert.deepEqual(shown([{ start: 0, end: 2, styles: ['small-caps'], feature: link }]), [{ start: 0, end: 2, feature: link }]);
  assert.deepEqual(shown([{ start: 0, end: 2, styles: ['bold'], feature: { variant: 'topic', topic: 'ab' } }]), [{ start: 0, end: 2, styles: ['bold'] }], 'a topic not in topics');
  assert.deepEqual(shown([{ start: 0, end: 3, feature: { variant: 'topic', topic: 'abc' } }, { start: 2, end: 4, feature: link }]), [], 'one that shows nothing still holds its range, so all clients drop the same ones');
});

test('a bio has facets, links with titles, and labels (kinds/profile.md)', () => {
  const profile = (body: unknown) => check(record(dan, { kind: K.profile, slot: '', body: body as Body })).valid;
  const custom = emojiFile('blobcat');
  assert.equal(profile({
    name: 'Dan', content: '#ankh with @ivy :blobcat:', topics: ['ankh'], mentions: [ivy], emojis: [custom],
    facets: [{ start: 0, end: 5, feature: { variant: 'topic', topic: 'ankh' } }, { start: 11, end: 15, feature: { variant: 'mention', uri: ivy } }, { start: 16, end: 25, feature: { variant: 'emoji', cid: custom.cid } }],
    links: [{ url: 'https://dan.example/', title: 'Blog' }, { url: 'https://git.example/dan' }], location: 'Lisbon', labels: ['bot'],
  }), true);
  assert.equal(profile({ links: [{ title: 'Blog' }] }), false);
  assert.equal(profile({ links: ['https://dan.example/'] }), false);
  assert.equal(profile({ mentions: Array.from({ length: 9 }, (_, i) => `https://example.com/${i}`) }), false, 'a bio mentions at most 8');
});
