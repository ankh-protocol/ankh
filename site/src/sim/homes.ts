// What homes are (spec/11-homes.md): the relays that someone says have all they
// publish. A post goes to each of them. When one doesn't answer, whoever reads
// them asks another. scripts/sim/homes.ts tells it.

import { app, face, FIND, phone, relay, SIGNATURE, story, who, wrong } from './story';

const home = (at: string, down = '') =>
  relay(`<div class="homes-roof">${face('Heidi')}</div><div class="story-place"></div>${down}`, { at, when: 'send kept has ask down other read' });
const post = (name: string, more = '') => `<div class="${name} story-small story-paper story-rider"${more}>${who('Heidi')}Good morning!${SIGNATURE}</div>`;

export const homesSim = () =>
  story({
    name: 'homes',
    seen: 'Two relays are Heidi’s homes. A post goes from Heidi’s phone to both of them. Then Ivy’s phone asks the first for Heidi’s posts, but it’s down. It asks the second, and gets the post from there.',
    forms: [
      ['post', 'A post goes to each home'],
      ['read', 'If one home is down, another answers'],
    ],
    says: [
      { when: 'kept', words: 'Homes are relays that keep all of someone’s posts.' },
      { when: 'other read', words: 'If one is down, another still has them.' },
    ],
    stage: `
    ${phone(app(`<div class="homes-ask" data-for="read"></div><div class="story-place"></div><p class="story-button" data-for="post" data-when="write">Post</p>`, `<b data-for="post">${face('Heidi')}</b><b data-for="read">${face('Ivy')}</b>`), { at: 'homes-phone' })}
    ${home('homes-one', wrong('down other read'))}${home('homes-two')}
    ${post('homes-first')}${post('homes-second')}
    ${post('homes-copy', ' data-for="read" data-when="read"')}
    <div class="homes-query story-rider" data-for="read" data-when="ask down other">${FIND}${face('Heidi')}</div>`,
  });
