// The relays the user has the tools use (components/Relays.astro).

import { DEFAULT_RELAYS, GONE_RELAYS } from '../relays';

const RELAYS = 'ankh-relays';

export function relays(): string[] {
  try {
    const kept = localStorage.getItem(RELAYS);
    if (kept !== null) {
      const list = JSON.parse(kept) as string[];
      const left = list.filter((url) => !GONE_RELAYS.includes(url));
      // Whoever had only those starts again, and whoever wanted none has none.
      return left.length === 0 && list.length > 0 ? DEFAULT_RELAYS : left;
    }
  } catch {}
  return DEFAULT_RELAYS;
}

export const setRelays = (list: string[]) => localStorage.setItem(RELAYS, JSON.stringify(list));

/** The same, for what can't go on without one. */
export function someRelays(): string[] {
  const list = relays();
  if (list.length === 0) throw new Error('This goes through a relay, and you have none yet. Add one under Your relays, below.');
  return list;
}
