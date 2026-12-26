// What a query does (spec/06-queries.md): a relay has all sorts of records, and an
// app asks for some of them, by who wrote them or what they're about. Those come,
// and then a new one as soon as it's there. scripts/sim/queries.ts tells it.

import { app, face, FIND, phone, relay, story } from './story';

type Card = [by: 'Heidi' | 'Ivy' | 'Judy', topic: string];
const CARDS: Card[] = [
  ['Heidi', 'sail'], ['Ivy', 'tea'], ['Judy', 'sail'], ['Heidi', 'tea'],
  ['Judy', 'tea'], ['Ivy', 'sail'], ['Heidi', 'chess'], ['Ivy', 'tea'],
];
const NEW: Card = ['Heidi', 'sail'];

const hits = ([by, topic]: Card) => [by === 'Heidi' && 'by', topic === 'sail' && 'about'].filter(Boolean).join(' ');
const card = ([by, topic]: Card) => `${face(by)}#${topic}`;
const all = [...CARDS, NEW];

export const queriesSim = () =>
  story({
    name: 'queries',
    seen: 'A relay has eight posts, by three people and about several things. An app asks it for those by Heidi. Those three light up, and copies of them go to the app. When Heidi posts again, that goes to the app too. The same is then shown for posts about sailing, by anyone.',
    forms: [
      ['by', 'Everything by Heidi'],
      ['about', 'Everything about sailing'],
    ],
    says: [
      { when: 'ask match', words: 'An app says which records it wants.' },
      { when: 'live more', words: 'New ones come as soon as they’re there.' },
    ],
    stage: `
    ${phone(app(`<div class="queries-ask"></div><div class="queries-list">${'<div></div>'.repeat(4)}</div>`), { at: 'queries-phone' })}
    ${relay(`<div class="queries-slot"></div><div class="queries-all">${all.map((c, i) => `<div class="queries-card" data-hit="${hits(c)}"${i === 8 ? ' data-when="live more"' : ''}>${card(c)}</div>`).join('')}</div>`, { at: 'queries-relay', when: 'ask match answer live more' })}
    ${all.map((c, i) => (hits(c) ? `<div class="queries-card queries-copy story-rider" data-card="${i}" data-for="${hits(c)}" data-when="${i === 8 ? 'more' : 'answer live more'}">${card(c)}</div>` : '')).join('')}
    <div class="queries-query story-rider">${FIND}<span data-for="by">${face('Heidi')}Heidi</span><span data-for="about">#sail</span></div>`,
  });
