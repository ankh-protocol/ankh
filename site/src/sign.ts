// The hieroglyph beside a page's title. It's a button, though nothing shows it:
// clicked, it opens a card about the sign. The browser does all of that itself.

import type { Element } from 'hast';
import { toHtml } from 'hast-util-to-html';
import { h } from 'hastscript';
import { FACTS } from './facts';
import { type SignName, SIGNS } from './glyphs';
import { ink } from './ink';

export function titleSign(name: SignName, label: string = SIGNS[name][1]): Element {
  const [sign] = SIGNS[name];
  const { read, facts } = FACTS[name];
  const drawn = () => h('span', { style: ink(name), ariaHidden: 'true' }, sign);
  return h('div', { className: ['title-sign'] }, [
    h('button', { type: 'button', popoverTarget: 'sign-facts', ariaLabel: label }, [drawn()]),
    h('div', { id: 'sign-facts', className: ['sign-facts'], popover: 'auto', role: 'dialog', ariaLabel: label }, [
      h('div', { className: ['sign-stone'] }, [drawn(), h('small', `Gardiner ${name}`)]),
      h('div', { className: ['sign-text'] }, [
        h('strong', label),
        h('em', read),
        h('ul', facts.map((f) => h('li', f))),
      ]),
      h('button', { type: 'button', className: ['sign-close'], popoverTarget: 'sign-facts', popoverTargetAction: 'hide', ariaLabel: 'Close' }, '×'),
    ]),
  ]);
}

export const titleSignHtml = (name: SignName, label?: string) => toHtml(titleSign(name, label));
