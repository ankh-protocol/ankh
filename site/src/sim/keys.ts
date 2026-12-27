// What keys an identity has (spec/01-keys.md): a root key, kept somewhere safe,
// gives a key to each device. One device is stolen, and the root cancels its key,
// while the other goes on. scripts/sim/keys.ts tells it.

import { BUBBLE, KEY, laptop, phone, right, SIGNATURE, story, top, wrong } from './story';

const key = (name: string, inside = '') => `<div class="story-key ${name} story-rider" data-when="issue each stolen cancel on">${KEY}${inside}</div>`;

export const keysSim = () =>
  story({
    name: 'keys',
    seen: 'A root key is in a safe. It gives a key to a phone, and another to a laptop. The phone is stolen, and the root cancels its key. The laptop still signs a post with its own.',
    forms: [['stolen', 'A root key, and a key for each device']],
    says: [
      { when: 'root', words: 'The root key stays somewhere safe.' },
      { when: 'each', words: 'It gives each device a key of its own.' },
      { when: 'cancel', words: 'If one is stolen, the root key cancels it.' },
      { when: 'on', words: 'The others go on as before.' },
    ],
    stage: `
    <div class="keys-safe story-at"><div class="keys-door"><div class="story-key">${KEY}</div><p>Root key</p></div><i></i></div>
    ${phone(`<div class="story-app">${top(BUBBLE, 'App')}<div class="keys-place"></div></div>`, { at: 'keys-phone', when: 'issue each stolen cancel on' })}
    <p class="keys-stolen story-at" data-when="stolen cancel on">Stolen</p>
    ${laptop(`<div class="story-app">${top(BUBBLE, 'App')}<div class="keys-work"><div class="keys-place"></div><div class="story-paper" data-when="on">Good morning!${SIGNATURE}${right('on')}</div></div></div>`, { at: 'keys-laptop', when: 'issue each stolen cancel on' })}
    ${key('keys-first')}${key('keys-second')}
    <div class="keys-cancel story-rider" data-when="cancel on">${wrong('cancel on')}</div>`,
  });
