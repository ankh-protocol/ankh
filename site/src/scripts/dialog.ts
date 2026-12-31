// A dialog of the site's own, over whatever page is open, that goes from one
// step to the next. The browser's alert, confirm and prompt are never used: they
// stop the page, and look like no part of it.

import { ICONS } from '../icons';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.textContent = text;
  if (className) e.className = className;
  return e;
}

/** A button that isn't the main one is quiet, and one that can't be undone is red. */
export function button(text: string, f: (button: HTMLButtonElement) => unknown, look: 'main' | 'quiet' | 'danger' | 'plain' = 'main'): HTMLButtonElement {
  const b = el('button', text, look === 'plain' ? '' : look === 'main' ? 'act' : `act ${look}`);
  b.type = 'button';
  b.addEventListener('click', () => f(b));
  return b;
}

/** Ways to go on, a row each. */
export function choices(ways: { icon: string; title: string; says: string; go: (button: HTMLButtonElement) => unknown }[]): HTMLElement {
  const rows = el('div', '', 'choices');
  for (const { icon, title, says, go } of ways) {
    const b = button('', go, 'plain');
    b.innerHTML = icon;
    const text = el('span');
    text.append(el('strong', title), el('small', says));
    b.append(text);
    b.insertAdjacentHTML('beforeend', ICONS.chevron);
    rows.append(b);
  }
  return rows;
}

/** One thing asked or said. */
export interface Step {
  title: string;
  says?: string;
  /** What's over the title. */
  art?: HTMLElement;
  body?: HTMLElement[];
  /** Under it all, the main one first. */
  acts?: HTMLElement[];
  /** What has the focus: the title, if nothing is given. */
  focus?: HTMLElement;
  back?: () => void;
  /** Runs once the step is gone, however that was. */
  left?: () => void;
}

export interface Sheet {
  show(step: Step): void;
  close(): void;
}

let count = 0;

/** Opens a dialog at a step. It's gone once closed, or when the page is left. */
export function sheet(first: (s: Sheet) => Step): void {
  const dialog = el('dialog', '', 'sheet');
  const id = `sheet-title-${++count}`;
  dialog.setAttribute('aria-labelledby', id);
  let left: (() => void) | undefined;
  const close = () => dialog.close();

  const icon = (svg: string, name: string, f: () => void, className: string) => {
    const b = button('', f, 'plain');
    b.className = `icon-button ${className}`;
    b.innerHTML = svg;
    b.ariaLabel = name;
    return b;
  };

  const show = (step: Step) => {
    left?.();
    left = step.left;
    const title = el('h2', step.title);
    title.id = id;
    title.tabIndex = -1;
    const acts = el('div', '', 'acts');
    acts.append(...(step.acts ?? []));
    dialog.replaceChildren(
      ...(step.art ? [step.art] : []),
      title,
      ...(step.says === undefined ? [] : [el('p', step.says, 'says')]),
      ...(step.body ?? []),
      ...(step.acts ? [acts] : []),
      ...(step.back ? [icon(ICONS.chevron, 'Back', step.back, 'back')] : []),
      icon(ICONS.close, 'Close', close, 'close'),
    );
    if (!dialog.open) dialog.showModal();
    (step.focus ?? title).focus();
    dialog.scrollTop = 0;
  };

  dialog.addEventListener('close', () => {
    document.removeEventListener('astro:after-swap', close);
    left?.();
    dialog.remove();
  });
  document.addEventListener('astro:after-swap', close);
  document.body.append(dialog);
  show(first({ show, close }));
}
