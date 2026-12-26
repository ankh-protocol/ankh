// What a kind is (spec/02-definitions.md): a blank form that anyone can make, and
// a relay is given. The relay takes a record that fits it, and refuses one that
// doesn't, of kinds it had never seen. scripts/sim/kinds.ts tells it.

import { relay, right, story, who, wrong } from './story';

type Line = readonly [name: string, value: string];
const BLANK = '<i></i>';
const form = (name: string, lines: Line[], by = '') =>
  `<p class="kinds-name">${name}</p>${lines.map(([n, v]) => `<p class="kinds-line"><span>${n}</span>${v}</p>`).join('')}${by}`;
const stars = (n: number, most = 5) => `<b class="kinds-stars">${'★'.repeat(n)}<s>${'★'.repeat(Math.max(0, most - n))}</s></b>`;

/** A form as it's made, a record that fits it, and one that doesn't. */
const FORMS: Record<string, [Line[], Line[], Line[]]> = {
  Rating: [
    [['Place', BLANK], ['Stars', stars(0)]],
    [['Place', '<b>Café</b>'], ['Stars', stars(4)]],
    [['Place', '<b>Café</b>'], ['Stars', stars(7)]],
  ],
  Recipe: [
    [['Dish', BLANK], ['Minutes', '<i>number</i>']],
    [['Dish', '<b>Pancakes</b>'], ['Minutes', '<b>20</b>']],
    [['Dish', '<b>Pancakes</b>'], ['Minutes', '<b>a few</b>']],
  ],
};

const each = (which: 0 | 1 | 2, by = '') =>
  Object.entries(FORMS).map(([name, all]) => `<div data-for="${name}">${form(name, all[which], by)}</div>`).join('');

export const kindsSim = () =>
  story({
    name: 'kinds',
    seen: 'A blank form for a rating, with a place and up to five stars, is given to a relay. A rating with four stars comes to the relay, which takes it. One with seven stars is refused. The same is then shown with a form for a recipe.',
    forms: [
      ['Rating', 'A kind for ratings'],
      ['Recipe', 'A kind for recipes'],
    ],
    says: [
      { when: 'blank', words: 'A kind is a blank form, and anyone can make one.' },
      { when: 'fits bad', words: 'A relay takes what fits the form.' },
      { when: 'refused', words: 'It refuses what doesn’t.' },
    ],
    stage: `
    <div class="kinds-start story-at"></div><div class="kinds-from story-at"></div>
    ${relay('<div class="kinds-both"><div class="kinds-pin"></div><div class="kinds-desk"></div></div>', { at: 'kinds-relay', when: 'relay good fits bad refused' })}
    <div class="kinds-form kinds-blank story-paper story-rider">${each(0)}</div>
    <div class="kinds-form story-paper story-rider" data-when="good fits">${each(1, who('Heidi'))}${right('fits')}</div>
    <div class="kinds-form story-paper story-rider" data-when="bad refused">${each(2, who('Judy'))}${wrong('refused')}</div>`,
  });
