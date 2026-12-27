// What a record is (spec/02-records.md): what someone says, with whose it is, what
// kind it is and when it was made, all of it signed. Then one letter's worth of it
// is changed, and the signature no longer fits. scripts/sim/records.ts tells it.

import { SIGNATURE, story, swap, who, wrong } from './story';

export const recordsSim = () =>
  story({
    name: 'records',
    seen: 'A piece of paper says “Good morning!”. Its author, Heidi, is added to it, then what kind of thing it is, a post, and the time, and then her signature. On another such paper, the words are changed to “Good evening!”, and the signature is crossed out.',
    forms: [
      ['made', 'A record is signed by whoever made it'],
      ['changed', 'A changed record no longer fits its signature'],
    ],
    says: [
      { when: 'sign', words: 'Everything is a record, signed by whoever made it.' },
      { when: 'broken', words: 'Change anything, and the signature no longer fits.' },
    ],
    stage: `
    <div class="records-paper story-paper story-at">
      <div class="records-line">
        <span data-when="who kind time sign whole changed broken">${who('Heidi')}</span>
        <span class="records-kind" data-when="kind time sign whole changed broken">Post</span>
        <span class="records-time" data-when="time sign whole changed broken">Dec 14, 18:09</span>
      </div>
      <p class="records-text">Good ${swap(['write who kind time sign whole', 'morning!'], ['changed broken', '<mark>evening</mark>!'])}</p>
      <div class="records-sign" data-when="sign whole changed broken">${SIGNATURE}${wrong('broken')}</div>
    </div>`,
  });
