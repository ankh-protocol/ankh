// The Rosetta Stone on Coming from Nostr: one post, carved in hieroglyphs, as a
// Nostr event and as an Ankh record. Each has the same parts, marked with
// data-part, so pointing at one lights it in all three. Both are whole, and
// really signed, so their seals are as long as they are. scripts/stone.ts cuts
// what's written here into a stone; without WebGL it's on a picture of the same one.

import { createSigningKey, ROOT_SEED_LENGTH, signer } from '../../ref/src/algs.ts';
import { concat, H, utf8 } from '../../ref/src/codec.ts';
import { POST_KIND } from '../../ref/src/kinds.ts';
import { createRecord } from '../../ref/src/record.ts';
import { cartouche } from './glyphs.ts';

const PARTS: Record<string, [string, string]> = {
  who: ['Who', 'A name in a ring that never opens. On Nostr it’s the key itself; on Ankh, an identity, and beside it whichever of its keys signed.'],
  what: ['Says', 'What kind of thing this is. The scribe writes “to say”, Nostr a number from a list, and Ankh the hash of a definition anyone can publish.'],
  when: ['When', 'The year 2026: two lotuses for the thousands, two hobbles for the tens, and six strokes. Then seconds since 1970, and then a date anyone can read.'],
  words: ['The words', 'Life, prosperity, health: what scribes wrote after a king’s name.'],
  seal: ['The seal', 'Proof of who wrote it, whole on this stone. Nostr’s is 64 bytes, which a quantum computer could forge. Ankh’s is 666, made to withstand one.'],
};

const part = (id: string, inner: string) => `<span data-part="${id}">${inner}</span>`;

const EVENT = {
  id: 'cff164cbed9fdc2cf401523557b7fb3fcf32a097fa065424433ca14daab4d5f5',
  pubkey: 'ae24cc9c36e6aa7a8a9ea80d0c0cb6d4cc338f958c238200dd30bb4e39798ce2',
  created_at: 1798146000,
  kind: 1,
  tags: [],
  content: 'Life, prosperity, health.',
  sig: '0c63940786613eb6e9266cd3f5ea6c53426db5b28c4b3351dc907670054c22c5cdf3d3a7a15ed14e763f79e2aca2c7e6e7abc98c83ff51c31ef715c1a98859de',
};

/** The same post as a record, signed with the same keys each time, so that the site builds the same. */
function record() {
  const seed = (label: string, length: number) => concat(H(utf8(`stone/${label}/0`)), H(utf8(`stone/${label}/1`))).slice(0, length);
  return createRecord({
    author: signer('slh128s', seed('root', ROOT_SEED_LENGTH), { deterministic: true }).identity,
    signer: signer('falcon512', createSigningKey(seed('key', 48)), { deterministic: true }),
    kind: POST_KIND,
    updated: new Date(EVENT.created_at * 1000).toISOString(),
    slot: 'p6yqcueapkm3x',
    body: { content: EVENT.content },
  });
}

/** JSON on one line, as it's sent, with what's a part of the post marked. */
const carve = (json: object, parts: Record<string, string>) => {
  const members = Object.entries(json).map(([name, value]) => {
    const text = `"${name}":${JSON.stringify(value)}`;
    return parts[name] ? part(parts[name], text) : text;
  });
  return `{${members.join(',')}}`;
};

const HIEROGLYPHS = [
  part('who', `<span class="cartouche">${cartouche('Heidi')}</span>`),
  part('what', '𓆓𓂧'),
  part('words', '𓋹𓍑𓋴'),
  part('when', '𓆳𓆼𓆼𓎆𓎆𓏿'),
  part('seal', '𓋨'),
].join('');

const NOSTR = carve(EVENT, { pubkey: 'who', created_at: 'when', kind: 'what', content: 'words', sig: 'seal' });
const ANKH = carve(record(), { author: 'who', key: 'who', kind: 'what', published: 'when', updated: 'when', body: 'words', sig: 'seal' });

const script = (name: string, note: string, cls: string, text: string) =>
  `<div class="stone-script ${cls}"><p>${name}<small>${note}</small></p><div>${text}</div></div>`;

export const STONE = `<figure class="rosetta-stone">
<div class="stone" role="img" aria-label="A broken slab of granite, with one post carved in it three times: in hieroglyphs, as a Nostr event and as an Ankh record."><canvas aria-hidden="true"></canvas><div class="stone-face">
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
