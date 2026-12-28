// How a tool asks the reference implementation something: await ref('check', record).

import type { Ops } from './ref.worker';

/** What an error says, without its code (07 §1.6) before it. */
export const plain = (message: string): string => {
  const text = message.replace(/^[a-z]+(-[a-z]+)*: /, '');
  return /^[a-z]+:/.test(text) ? text : text.charAt(0).toUpperCase() + text.slice(1);
};

let worker: Worker | undefined;
let last = 0;
const waiting = new Map<number, { resolve: (x: never) => void; reject: (e: Error) => void }>();

export function ref<K extends keyof Ops>(op: K, ...args: Parameters<Ops[K]>): Promise<Awaited<ReturnType<Ops[K]>>> {
  if (!worker) {
    worker = new Worker(new URL('./ref.worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', ({ data: { id, result, error } }) => {
      const w = waiting.get(id);
      waiting.delete(id);
      if (error === undefined) w?.resolve(result as never);
      else w?.reject(new Error(plain(error)));
    });
    worker.addEventListener('error', (e) => {
      for (const w of waiting.values()) w.reject(new Error(e.message || 'The tool didn’t load.'));
      waiting.clear();
    });
  }
  return new Promise((resolve, reject) => {
    waiting.set(++last, { resolve, reject });
    worker!.postMessage({ id: last, op, args });
  });
}

/** Calls `f` once typing has stopped, and not again for an answer that's out of date. */
export function settle(f: () => void, ms = 250): () => void {
  let timer = 0;
  return () => {
    clearTimeout(timer);
    timer = window.setTimeout(f, ms);
  };
}

/** Runs what a button does, with the button saying so meanwhile, and what went wrong said under it. */
export async function during(button: HTMLButtonElement, saying: string, f: () => unknown): Promise<void> {
  const row = button.closest('.acts') ?? button;
  if (row.nextElementSibling?.matches('.wrong')) row.nextElementSibling.remove();
  const label = button.innerHTML;
  button.disabled = true;
  button.textContent = saying;
  try {
    await f();
  } catch (e) {
    const wrong = document.createElement('p');
    wrong.className = 'wrong';
    wrong.role = 'alert';
    wrong.textContent = plain((e as Error).message);
    row.after(wrong);
  } finally {
    button.disabled = false;
    button.innerHTML = label;
  }
}

/** Has a button copy what `text` gives, and say so. */
export function copies(button: HTMLButtonElement, text: () => string | null): void {
  const label = button.textContent;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text() ?? '');
      button.textContent = 'Copied';
    } catch {
      button.textContent = 'Couldn’t copy';
    }
    setTimeout(() => (button.textContent = label), 1500);
  });
}

/** Parses JSON typed or pasted, saying what's wrong with it plainly. */
export function parse(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`The ${what} isn’t JSON: ${(e as Error).message}`);
  }
}

/** Shows an answer in a .verdict. */
export function tell(place: HTMLElement, state: 'valid' | 'invalid' | 'unresolved' | 'busy' | '', title: string, text = '') {
  place.dataset.state = state;
  place.querySelector('strong')!.textContent = title;
  place.querySelector('span')!.textContent = text;
}
