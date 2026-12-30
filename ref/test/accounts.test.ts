import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { accountDocument, accountStatement, checkAccountProof, checkBip322, identitiesOf, parseAccount, relaysOf } from '../src/accounts.ts';

const vectors = JSON.parse(readFileSync(new URL('../vectors/accounts.json', import.meta.url), 'utf8'));

test('account vectors: URIs, documents, what keys sign and proofs (kinds/linked-account.md)', () => {
  for (const c of vectors.subjects) assert.equal(parseAccount(c.uri) !== undefined, c.valid, c.uri);
  assert.deepEqual(vectors.subjects.filter((c: { valid: boolean }) => c.valid).length, 10);
  for (const c of vectors.documents) assert.deepEqual(identitiesOf(parseAccount(c.subject)!, c.document), c.identities, c.name);
  const s = vectors.statement;
  assert.equal(accountStatement(s.identity, s.subject, s), s.text);
  const found = (what: string) => vectors.proofs.filter((c: { name: string }) => c.name.endsWith(what)).map((c: { expected: string }) => c.expected);
  for (const c of vectors.proofs) assert.equal(checkAccountProof(c.identity, c.subject, c.proof, Date.parse(c.now)), c.expected, c.name);
  // Only what was signed for this identity, and still counts, links an account. A wrong signature on Ethereum may be a contract's.
  assert.deepEqual(found(': signed'), ['linked', 'linked', 'linked', 'linked']);
  for (const wrong of ['and copied', 'after it was signed']) assert.deepEqual(found(wrong), ['unlinked', 'unknown', 'unlinked', 'unlinked'], wrong);
  for (const wrong of ['with that key', 'a high S', 'sighash type', 'after the witness', 'its prefix', 'isn\'t hex']) assert.ok(found(wrong).length > 0 && found(wrong).every((s: string) => s === 'unlinked'), wrong);
  assert.deepEqual(found('only a contract is an account'), ['unknown'], 'a key is one account, however many chains it could sign for');
  assert.deepEqual(found('written out'), ['linked']);
  // A bio that only mentions someone doesn't give them its account.
  const named = (what: string) => vectors.documents.find((c: { name: string }) => c.name.endsWith(what)).identities;
  for (const nobody of ['only mentions someone', 'a letter before it', 'another string']) assert.deepEqual(named(nobody), [], nobody);
  assert.equal(named('that aren\'t ASCII').length, 1);
  assert.equal(named('a note at an actor\'s URL'), undefined);
  for (const none of ['at its until', 'no proof']) assert.deepEqual(found(none), ['unlinked', 'unlinked', 'unlinked', 'unlinked'], none);
});

test('where an account says whose it is follows from its URI (kinds/linked-account.md#which-accounts)', () => {
  const at = (uri: string) => accountDocument(parseAccount(uri)!);
  assert.equal(at('acct:heidi@heidi.example'), 'https://heidi.example/.well-known/ankh.json?name=heidi');
  assert.equal(at('https://github.com/heidi'), 'https://api.github.com/users/heidi');
  assert.equal(at('https://social.example/users/heidi'), 'https://social.example/users/heidi');
});

test('an actor\'s URL has one form, and its document may write it another way (kinds/linked-account.md#bios)', () => {
  assert.equal(parseAccount('https://social.example/'), undefined, 'an origin has no / (03 §5.10)');
  const account = parseAccount('https://social.example')!;
  const summary = `ankh=${vectors.statement.identity}`;
  for (const id of ['https://social.example', 'https://social.example/']) assert.deepEqual(identitiesOf(account, { id, type: 'Person', summary }), [vectors.statement.identity]);
  for (const id of ['https://other.example', undefined, 'no URL']) assert.equal(identitiesOf(account, { id, type: 'Person', summary }), undefined);
});

test('a names file\'s relays are hints: those of https, at most 3 (kinds/linked-account.md#names)', () => {
  const identity = vectors.statement.identity;
  const relays = ['http://a.example', 'https://b.example/@me', 5, 'https://u:p@h.example', 'https://u@h.example', 'https://h.example/', 'https://H.example', 'https://h.example?q', 'https://h.example#f', 'https://c.example', 'https://d.example', 'https://e.example'];
  assert.deepEqual(relaysOf({ names: {}, relays: { [identity]: relays } }, identity), ['https://b.example/@me', 'https://c.example', 'https://d.example']);
  for (const document of [null, {}, { relays: [] }, { relays: { [identity]: 'https://a.example' } }]) assert.deepEqual(relaysOf(document, identity), []);
});

// From BIP 322's basic-test-vectors.json.
test('BIP 322 signatures by one key, and what is a script\'s (kinds/linked-account.md#signatures)', () => {
  const check = (address: string, message: string, signature: string) => {
    const account = parseAccount(`did:pkh:bip122:000000000019d6689c085ae165831e93:${address}`);
    assert.equal(account?.type, 'bitcoin');
    return checkBip322(account, message, signature);
  };
  const WPKH = 'bc1q9vza2e8x573nczrlzms0wvx3gsqjx7vavgkx0l';
  const EMPTY = 'smpAkcwRAIgM2gBAQqvZX15ZiysmKmQpDrG83avLIT492QBzLnQIxYCIBaTpOaD20qRlEylyxFSeEA2ba9YOixpX8z46TSDtS40ASECx/EgAxlkQpQ9hYjgGu6EBCPMVPwVIVJqO4XCsMvViHI=';
  assert.equal(check(WPKH, '', EMPTY), 'linked');
  assert.equal(check(WPKH, 'Hello World', 'smpAkcwRAIgZRfIY3p7/DoVTty6YZbWS71bc5Vct9p9Fia83eRmw2QCICK/ENGfwLtptFluMGs2KsqoNSk89pO7F29zJLUx9a/sASECx/EgAxlkQpQ9hYjgGu6EBCPMVPwVIVJqO4XCsMvViHI='), 'linked');
  assert.equal(check('bc1q220fuqpdm3vf6cddlqtj0rmedrwz7ue9ueqczc', 'Hello World', 'smpAkgwRQIhALsMyFdoxA9qhjeWcsSSYvtuCCJXdzEpuZlv6QSi0fxeAiASEnLRNZp+PAtLk39CLFG5AmjinvyS0axyVrtlTgZ6XgFBBOYPzpO1np7FMBGqvCHCPpeyoxNpuHpa6cRO6J4qbewK9+NQc5nllZKduZ809Xk3EBKWiR5E0j8L4fMszmlhaCE='), 'linked', 'an uncompressed key');
  assert.equal(check('bc1pss0zhytly75awhm6x2hhvd5lnzv3vssgrf9axfheq8ldyzn88ges79fler', 'No prefix fallback', 'smpAUCJYOwOjxYAvatTAGYaVlNXBVyFuc4MwNQkOuK2tl8xhfKDONd0NjfYyNSYcRqeCp8hsAnCEPHAVEkO9h6vbQ/R'), 'linked', 'Taproot');
  assert.equal(check(WPKH, 'Wrong message that was not signed', EMPTY), 'unlinked');
  assert.equal(check('bc1qp0ahvfh83088w49k405szqgg4f3pptr7p2g06tdxfjcd40z4lh4q95lsz9', '', EMPTY), 'unknown', 'a script\'s address');
  for (const bad of ['', 'smpAA==', 'fooAA==', 'not-valid-base64!!!']) assert.equal(check(WPKH, '', bad), 'unlinked', bad);
});
