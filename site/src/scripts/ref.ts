// How a tool asks the reference implementation something: await ref('check', record).

import type { Ops } from './ref.worker';

let worker: Worker | undefined;
let last = 0;
const waiting = new Map<number, { resolve: (x: never) => void; reject: (e: Error) => void }>();

export function ref<K extends keyof Ops>(op: K, ...args: Parameters<Ops[K]>): Promise<ReturnType<Ops[K]>> {
  if (!worker) {
    worker = new Worker(new URL('./ref.worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', ({ data: { id, result, error } }) => {
      const w = waiting.get(id);
      waiting.delete(id);
      if (error === undefined) w?.resolve(result as never);
      else w?.reject(new Error(error));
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
