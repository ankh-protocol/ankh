import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { accountDocument, checkNostrProof, identitiesOf, parseAccount, relaysOf } from '../src/accounts.ts';

const vectors = JSON.parse(readFileSync(new URL('../vectors/accounts.json', import.meta.url), 'utf8'));

const heidi: string = vectors.proofs[0].identity;

test('account vectors: URIs, documents and Nostr events (kinds/linked-account.md)', () => {
  for (const c of vectors.subjects) assert.equal(parseAccount(c.uri) !== undefined, c.valid, c.uri);
  assert.equal(vectors.subjects.filter((c: { valid: boolean }) => c.valid).length, 6);
  for (const c of vectors.documents) assert.deepEqual(identitiesOf(parseAccount(c.subject)!, c.document), c.identities, c.name);
  for (const c of vectors.proofs) {
    const account = parseAccount(c.subject);
    assert.ok(account?.type === 'nostr');
    assert.equal(checkNostrProof(account.publicKey, c.identity, c.proof), c.valid, c.name);
  }
  // Only what was signed for this identity links an account.
  assert.deepEqual(vectors.proofs.filter((c: { valid: boolean }) => c.valid).map((c: { name: string }) => c.name), ['an event that names the identity', 'an event with another tag']);
  const named = (what: string) => {
    const found = vectors.documents.filter((c: { name: string }) => c.name.endsWith(what));
    assert.equal(found.length, 1, what);
    return found[0].identities;
  };
  for (const linked of ['is the identity\'s', 'with a capital', 'with another file', 'a field named Ankh', 'its name in lowercase', 'not in an array']) assert.deepEqual(named(linked), [heidi], linked);
  for (const nobody of ['only mentions someone', 'a gist that says more', 'a fork of another account\'s gist', 'in its description', 'of another name has it', 'whose field says more', 'in their bio']) assert.deepEqual(named(nobody), [], nobody);
  for (const other of ['another account\'s gist', 'a gist without an owner', 'a note at an actor\'s URL', 'without a type', 'another ActivityPub actor']) {
    assert.ok(vectors.documents.some((c: { name: string; valid: boolean }) => c.name.endsWith(other) && !c.valid), other);
  }
});

test('where an account says whose it is follows from its URI and proof (kinds/linked-account.md#which-accounts)', () => {
  const at = (uri: string, proof?: string) => accountDocument(parseAccount(uri)!, proof);
  assert.equal(at('acct:heidi@heidi.example'), 'https://heidi.example/.well-known/ankh.json?name=heidi');
  assert.equal(at('https://github.com/heidi', '5f0c2d9e7ab14c6388d1e2b7a9403c5d'), 'https://api.github.com/gists/5f0c2d9e7ab14c6388d1e2b7a9403c5d');
  for (const bad of [undefined, '', '../users/heidi', '6cad?x', '6CAD', '6cad/comments']) assert.equal(at('https://github.com/heidi', bad), undefined, bad);
  assert.equal(at('https://social.example/users/heidi'), 'https://social.example/users/heidi');
  assert.equal(at(vectors.proofs[0].subject), undefined);
});

test('an actor\'s URL has one form, and its document may write it another way (kinds/linked-account.md#fields-on-a-profile)', () => {
  assert.equal(parseAccount('https://social.example/'), undefined, 'an origin has no / (03 §5.10)');
  const account = parseAccount('https://social.example')!;
  const attachment = [{ type: 'PropertyValue', name: 'Ankh', value: heidi }];
  for (const id of ['https://social.example', 'https://social.example/']) assert.deepEqual(identitiesOf(account, { id, type: 'Person', attachment }), [heidi]);
  for (const id of ['https://other.example', undefined, 'no URL']) assert.equal(identitiesOf(account, { id, type: 'Person', attachment }), undefined);
});

test('a names file\'s relays are hints: those of https, at most 3 (kinds/linked-account.md#names)', () => {
  const identity = heidi;
  const relays = ['http://a.example', 'https://b.example/@me', 5, 'https://u:p@h.example', 'https://u@h.example', 'https://h.example/', 'https://H.example', 'https://h.example?q', 'https://h.example#f', 'https://c.example', 'https://d.example', 'https://e.example'];
  assert.deepEqual(relaysOf({ names: {}, relays: { [identity]: relays } }, identity), ['https://b.example/@me', 'https://c.example', 'https://d.example']);
  for (const document of [null, {}, { relays: [] }, { relays: { [identity]: 'https://a.example' } }]) assert.deepEqual(relaysOf(document, identity), []);
});
