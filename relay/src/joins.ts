// What a query's subqueries depend on (06 §8 rule 5), for subscriptions and pushes, which resolve them again when it changes.

import { isObject } from '../../ref/src/index.ts';

/** The kinds a query's subqueries read from, or undefined if one of them names none, so any record could change it. */
export function subqueryKinds(query: unknown): Set<string> | undefined {
  const kinds = new Set<string>();
  let any = false;
  const visit = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(visit);
    if (!isObject(x)) return;
    if ('$from' in x && isObject(x.$from)) {
      const k = x.$from.kind;
      if (typeof k === 'string') kinds.add(k);
      else if (isObject(k) && Array.isArray(k.$in)) for (const v of k.$in) kinds.add(String(v));
      else if (isObject(k) && typeof k.$eq === 'string') kinds.add(k.$eq);
      else any = true;
    }
    Object.values(x).forEach(visit);
  };
  // Only these hold subqueries, and only their depth is limited: `accept` may have anything in it (06 §7).
  if (isObject(query)) visit([query.where, query.include]);
  return any ? undefined : kinds;
}
