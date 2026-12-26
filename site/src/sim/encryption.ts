// What encryption does (spec/11-encryption.md): Heidi's message is locked with a
// lock that only Ivy's key opens. A relay carries it, and can't read it.
// scripts/sim/encryption.ts tells it.

import { app, face, KEY, LOCK, phone, relay, story, who } from './story';

const MESSAGE = `${who('Heidi')}Meet at six?`;

export const encryptionSim = () =>
  story({
    name: 'encryption',
    seen: 'Heidi writes “Meet at six?” to Ivy. The message goes into an envelope with Ivy’s lock on it. The relay has only the locked envelope. It comes to Ivy’s phone, where Ivy’s key opens it, and the message can be read.',
    forms: [['message', 'A message that only one person can open']],
    says: [
      { when: 'locked', words: 'Heidi locks it with Ivy’s lock.' },
      { when: 'relay', words: 'The relay carries it, and can’t read it.' },
      { when: 'key open', words: 'Only Ivy’s key opens it.' },
    ],
    stage: `
    ${phone(app(`<div class="story-place"><div class="story-paper" data-when="write">${MESSAGE}</div></div><p class="story-button" data-when="write">Send to Ivy</p>`, face('Heidi')), { at: 'story-left' })}
    ${relay('<div class="story-place"></div>', { at: 'story-mid', when: 'sent relay ivy key open' })}
    ${phone(app(`<div class="story-place"><div class="story-paper" data-when="open">${MESSAGE}</div></div>`, face('Ivy')), { at: 'story-right', when: 'ivy key open' })}
    <div class="encryption-envelope story-envelope story-rider" data-when="locked sent relay ivy key"><span class="encryption-lock">${LOCK}${face('Ivy')}</span></div>
    <div class="encryption-key story-rider" data-when="key">${KEY}</div>`,
  });
