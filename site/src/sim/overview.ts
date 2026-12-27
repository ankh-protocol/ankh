// What Ankh is (spec/README.md): a key signs a post, relays keep it, and any app
// can check it. Then Heidi leaves the app for another, and her account, which is
// the key, and her posts, which are at the relay, are still hers.
// scripts/sim/overview.ts tells it.

import { app, BUBBLE, face, KEY, laptop, phone, relay, right, SIGNATURE, story, top, who } from './story';

const POST = `${who('Heidi')}Good morning!${SIGNATURE}`;
const paper = (name: string, when: string, mark = '') => `<div class="${name} story-small story-paper story-rider" data-when="${when}">${POST}${mark}</div>`;

export const overviewSim = () =>
  story({
    name: 'overview',
    seen: 'Heidi has a key. She writes a post in an app, and the key signs it. The post goes to a relay, which keeps it, and a copy goes on to Ivy’s phone, which finds that it’s right. Then Heidi’s app goes away. Her key is still there, and so is her post at the relay. She takes the key to another app, on a laptop, and her post comes to it from the relay.',
    forms: [
      ['post', 'A post goes from one app to another'],
      ['move', 'An account goes from one app to another'],
    ],
    says: [
      { when: 'key', words: 'Your account is a key that’s yours alone.' },
      { when: 'sign signed', words: 'It signs what you say.' },
      { when: 'kept', words: 'A relay keeps it, for whoever asks.' },
      { when: 'read', words: 'Any app can check that it’s yours.' },
      { when: 'left', words: 'Leave an app, and you lose nothing.' },
      { when: 'back', words: 'It’s all there in the next one.' },
    ],
    stage: `
    <div class="overview-rest story-at"></div>
    ${phone(app('<div class="story-place"><div class="overview-sign"></div></div><p class="story-button" data-when="write">Post</p>', face('Heidi')), { at: 'story-left', when: 'write sign signed sent kept ask read have' })}
    ${relay('<div class="story-place"></div>', { at: 'story-mid', when: 'sent kept ask read have left other back' })}
    ${phone(app('<div class="story-place"></div>', face('Ivy')), { at: 'story-right', when: 'ask read' })}
    ${laptop(`<div class="story-app">${top(BUBBLE, `Another app<span>${face('Heidi')}</span>`)}<div class="story-place"></div></div>`, { at: 'overview-laptop', when: 'other back' })}
    ${paper('overview-own', 'write sign signed sent kept ask read have')}
    ${paper('overview-kept', 'sent kept ask read have left other back', right('kept'))}
    ${paper('overview-copy', 'read', right('read'))}
    ${paper('overview-back', 'back', right('back'))}
    <div class="overview-key story-rider"><div class="story-key">${KEY}${face('Heidi')}</div></div>`,
  });
