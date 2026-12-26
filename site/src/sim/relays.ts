// What a relay does (spec/05-relays.md): a post goes from an app to a relay, which
// checks it, keeps it, and gives it to whoever asks. Then someone changes a post
// and sends it, and the relay refuses it. scripts/sim/relays.ts tells it.

import { app, phone, relay, right, SIGNATURE, story, swap, who, wrong } from './story';

const POST = `${who('Heidi')}Good ${swap(['write press sent kept ask read', 'morning!'], ['changed forged refused', '<mark>evening</mark>!'])}${SIGNATURE}`;

export const relaysSim = () =>
  story({
    name: 'relays',
    seen: 'Heidi’s app sends a signed post to a relay, which checks it and keeps it. Another phone asks for it, and gets a copy. Then someone changes the words of Heidi’s post and sends it, and the relay refuses it.',
    forms: [
      ['kept', 'A relay keeps posts, for whoever asks'],
      ['forged', 'A relay refuses what’s forged'],
    ],
    says: [
      { when: 'kept', words: 'A relay checks a post, and keeps it.' },
      { when: 'ask read', words: 'Anyone can ask for it.' },
      { when: 'refused', words: 'It refuses what’s been tampered with.' },
    ],
    stage: `
    ${phone(app('<div class="story-place"></div><p class="story-button" data-when="write changed">Post</p>'), { at: 'story-left' })}
    ${relay('<div class="story-place"></div>', { at: 'story-mid', when: 'sent kept ask read forged refused' })}
    ${phone(app('<div class="story-place"></div><p class="story-button" data-when="ask">Read</p>'), { at: 'story-right', when: 'ask read' })}
    <div class="relays-post story-small story-paper story-rider">${POST}${right('kept ask')}${wrong('refused')}</div>
    <div class="relays-copy story-small story-paper story-rider" data-when="read">${POST}</div>`,
  });
