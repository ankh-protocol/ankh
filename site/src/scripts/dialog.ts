// A dialog of the site's own, over whatever page is open. The browser's alert,
// confirm and prompt are never used: they stop the page, and look like no part of it.

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.textContent = text;
  if (className) e.className = className;
  return e;
}

export interface Shown {
  /** Adds a button under what the dialog says. */
  act(text: string, f: (button: HTMLButtonElement) => void, quiet?: boolean): HTMLButtonElement;
  close(): void;
}

let count = 0;

/** Opens a dialog with a title, what it holds, and the buttons that `fill` adds. It's gone once closed, or when the page is left. */
export function open(title: string, holds: (Node | string)[], signal: AbortSignal, fill: (d: Shown) => void): void {
  const dialog = el('dialog', '', 'ask');
  const heading = el('h2', title);
  heading.id = `dialog-title-${++count}`;
  dialog.setAttribute('aria-labelledby', heading.id);
  const acts = el('div', '', 'acts');
  dialog.append(heading, ...holds.map((x) => (typeof x === 'string' ? el('p', x) : x)), acts);
  const close = () => dialog.close();
  dialog.addEventListener('close', () => {
    signal.removeEventListener('abort', close);
    dialog.remove();
  });
  signal.addEventListener('abort', close);
  fill({
    act(text, f, quiet = false) {
      const b = el('button', text, quiet ? 'act quiet' : 'act');
      b.type = 'button';
      b.addEventListener('click', () => f(b));
      acts.append(b);
      return b;
    },
    close,
  });
  document.body.append(dialog);
  dialog.showModal();
  // It starts at its top, though what has the focus may be under a long list.
  dialog.scrollTop = 0;
}
