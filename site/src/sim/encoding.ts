// What a hash is of (spec/13-encoding.md): one record written in two ways has one
// hash, and one with anything changed has another. The hashes are the ones that
// these records have. scripts/sim/encoding.ts tells it.

import { cidOf } from '../../../ref/src/codec.ts';
import { right, story } from './story';

type Value = Record<string, string | number>;
const RATING: Value = { place: 'Café', stars: 4 };
/** What the first is beside, in each form. */
const OTHERS: Record<string, Value> = { same: { stars: 4, place: 'Café' }, changed: { place: 'Café', stars: 5 } };

const written = (value: Value, changed = '') =>
  `<p>{</p>${Object.entries(value).map(([k, v], i) => `<p class="encoding-member${k === changed ? ' encoding-changed' : ''}">"${k}": ${JSON.stringify(v)}${i ? '' : ','}</p>`).join('')}<p>}</p>`;

/** A CID, cut short, and a pattern that its characters make. */
function hash(value: Value): string {
  const cid = cidOf(value);
  // The first 7 are the same in all, and 25 of the rest are a square's.
  const cells = [...cid.slice(7, 32)].map((c) => `<i style="opacity: ${('abcdefghijklmnopqrstuvwxyz234567'.indexOf(c) / 31).toFixed(2)}"></i>`);
  return `<div class="encoding-print">${cells.join('')}</div><code>${cid.slice(0, 13)}…${cid.slice(-4)}</code>`;
}

export const encodingSim = () =>
  story({
    name: 'encoding',
    seen: 'The same rating is written twice, with its two parts in another order, and both have the same hash. Then one has five stars rather than four, and its hash is nothing like the other’s.',
    forms: [
      ['same', 'The same thing has the same hash'],
      ['changed', 'Anything else has another'],
    ],
    says: [
      { when: 'both', form: 'same', words: 'However it’s written, it has the same hash.' },
      { when: 'both', form: 'changed', words: 'With anything changed, the hash is another.' },
    ],
    stage: `
    <div class="encoding-text encoding-first story-paper story-at">${written(RATING)}</div>
    <div class="encoding-hash encoding-first story-at" data-when="hashed two both">${hash(RATING)}</div>
    ${Object.entries(OTHERS).map(([form, value]) => `
    <div class="encoding-text encoding-second story-paper story-at" data-for="${form}" data-when="two both">${written(value, form === 'changed' ? 'stars' : '')}</div>
    <div class="encoding-hash encoding-second story-at" data-for="${form}" data-when="both">${hash(value)}${form === 'same' ? right('both') : ''}</div>`).join('')}`,
  });
