// What a relay may choose (spec/08-policy.md): it says what it takes, such as how
// large, and refuses the rest. And it may ask for work: trying numbers until a
// record's hash starts with enough zeros. scripts/sim/policy.ts tells it.

import { relay, right, story, who, wrong } from './story';

/** The first bits of a record's hash, as each number tried makes them. */
const TRIES = ['1011 0110', '0010 1101', '0111 0011', '0001 1010', '0000 0000'];
const during = ['send ask', 'try1', 'try2', 'try3', 'found take'];
const LINES = '<i></i>'.repeat(9);

export const policySim = () =>
  story({
    name: 'policy',
    seen: 'A relay’s sign says that it takes up to 8 kilobytes. A post of 1 kilobyte is taken, and one of 900 is refused. Another relay’s sign asks for eight zeros. A post’s hash is made again and again, until it starts with eight zeros, and the relay takes the post.',
    forms: [
      ['rules', 'A relay’s rules'],
      ['work', 'A relay that asks for work'],
    ],
    says: [
      { when: 'taken large refused', words: 'Each relay says what it takes.' },
      { when: 'try1 try2 try3 found', words: 'It can ask for some work first.' },
      { when: 'take', words: 'It’s little for one post, and a lot for a million.' },
    ],
    stage: `
    <div class="story-from story-at"></div>
    ${relay('<p class="policy-sign"><span data-for="rules">Up to 8 KB</span><span data-for="work">8 zeros first</span></p><div class="story-place"></div>', { at: 'policy-relay' })}
    <div class="policy-small story-paper story-rider" data-for="rules" data-when="small taken">${who('Heidi')}Good morning!<span class="policy-size">1 KB</span>${right('taken')}</div>
    <div class="policy-large story-paper story-rider" data-for="rules" data-when="large refused">${who('Judy')}${LINES}<span class="policy-size">900 KB</span>${wrong('refused')}</div>
    <div class="policy-post story-paper story-rider" data-for="work" data-when="send ask try1 try2 try3 found take">${who('Heidi')}Good morning!<code>${TRIES.map((bits, i) => `<span data-when="${during[i]}">${bits}…</span>`).join('')}</code>${right('take')}</div>`,
  });
