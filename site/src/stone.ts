// The Rosetta Stone on Coming from Nostr: one post, carved in hieroglyphs, as a
// Nostr event and as an Ankh record. Each has the same parts, marked with
// data-part, so pointing at one lights it in all three (scripts/stone.ts).

import { POST_KIND } from '../../ref/src/kinds.ts';
import { cartouche } from './glyphs.ts';

const PARTS: Record<string, [string, string]> = {
  who: ['Who', 'A name in a ring that never opens. On Nostr it’s the key itself; on Ankh, an identity, and beside it whichever of its keys signed.'],
  what: ['Says', 'What kind of thing this is. The scribe writes “to say”, Nostr a number from a list, and Ankh the hash of a definition anyone can publish.'],
  when: ['When', 'The year 2026: two lotuses for the thousands, two hobbles for the tens, and six strokes. Then seconds since 1970, and then a date anyone can read.'],
  words: ['The words', 'Life, prosperity, health: what scribes wrote after a king’s name.'],
  seal: ['The seal', 'Proof of who wrote it. Nostr’s is 64 bytes, which a quantum computer could forge. Ankh’s is 666, made to withstand one.'],
};

const part = (id: string, inner: string) => `<span data-part="${id}">${inner}</span>`;
const row = (...parts: string[]) => `<span class="stone-line">${parts.join('')}</span>`;

const HIEROGLYPHS = [
  part('who', `<span class="cartouche">${cartouche('Heidi')}</span>`),
  part('what', '𓆓𓂧'),
  part('words', '𓋹𓍑𓋴'),
  part('when', '𓆳𓆼𓆼𓎆𓎆𓏿'),
  part('seal', '𓋨'),
].join('');

const NOSTR = [
  row(part('who', '"pubkey": "6e468422…"'), ', ', part('what', '"kind": 1'), ','),
  row(part('when', '"created_at": 1798146000'), ','),
  row(part('words', '"content": "Life, prosperity, health."'), ','),
  row(part('seal', '"sig": "908a15e4…"')),
].join('');

const ANKH = [
  row(part('who', '"author": "did:key:uoCQVf6g…", "key": "bafkreig3y…"'), ','),
  row(part('what', `"kind": "${POST_KIND.slice(0, 11)}…"`), ', ', part('when', '"published": "2026-12-24T21:00:00.000Z"'), ','),
  row(part('words', '"body": { "content": "Life, prosperity, health." }'), ','),
  row(part('seal', '"sig": "OZI8yB1eDWXJ…"')),
].join('');

const script = (name: string, note: string, cls: string, text: string) =>
  `<div class="stone-script ${cls}"><p>${name}<small>${note}</small></p><div>${text}</div></div>`;

export const STONE = `<figure class="rosetta-stone">
<div class="stone"><div class="stone-face">
${script('Hieroglyphs', 'the words of the gods', 'signs', HIEROGLYPHS)}
${script('Nostr', 'the writing of documents', 'carved', NOSTR)}
${script('Ankh', 'the writing of the future', 'carved', ANKH)}
</div></div>
<figcaption>
<div class="stone-keys">${Object.entries(PARTS).map(([id, [name]]) => `<button type="button" data-part="${id}">${name}</button>`).join('')}</div>
<p class="stone-note" aria-live="polite">One post in three scripts. Choose a part to find it in each.</p>
<template>${Object.entries(PARTS).map(([id, [, note]]) => `<p data-part="${id}">${note}</p>`).join('')}</template>
</figcaption>
</figure>`;
