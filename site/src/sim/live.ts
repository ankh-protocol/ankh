// What a live channel does (spec/15-live.md): Heidi and Ivy play a game. Each move
// goes through a relay at once, locked, and it keeps none of them.
// scripts/sim/live.ts tells it.

import { app, face, LOCK, phone, relay, story } from './story';

const FIELD = `<div class="live-field">${face('Heidi')}${face('Ivy')}</div>`;

export const liveSim = () =>
  story({
    name: 'live',
    seen: 'Heidi and Ivy play a game, each on a phone, with a relay between them. Heidi moves, and her move goes to the relay with a lock on it, and on to Ivy’s phone, where Heidi’s piece moves too. Then Ivy moves, and it goes the other way. The relay is left with nothing.',
    forms: [['game', 'A game that goes through a relay']],
    says: [
      { when: 'play', words: 'Heidi and Ivy play a game.' },
      { when: 'sent relay seen', words: 'Each move goes through a relay, at once.' },
      { when: 'answer back', words: 'The relay can’t read them.' },
      { when: 'done', words: 'And it keeps none.' },
    ],
    stage: `
    ${phone(app(`${FIELD}<p class="story-button">Move</p>`, face('Heidi')), { at: 'story-left' })}
    ${relay('<div class="story-place"></div>', { at: 'story-mid' })}
    ${phone(app(`${FIELD}<p class="story-button">Move</p>`, face('Ivy')), { at: 'story-right' })}
    <div class="live-move story-envelope story-rider" data-when="sent relay answer back">${LOCK}</div>`,
  });
