// Facets: ranges of a post's, a comment's or a message's text marked as a
// mention, a link, a topic or a custom emoji (08 §8).

import type { Body } from './record.ts';

/** A facet, as `facetsOf` keeps it: code points `start` to `end` of `content`, and what they mark. */
export interface Facet {
  start: number;
  end: number;
  feature: { variant: 'mention'; uri: string } | { variant: 'link'; uri: string } | { variant: 'topic'; topic: string } | { variant: 'emoji'; cid: string };
}

/** The code points of `content` that a facet covers, `start` up to `end`. */
export function facetText(content: string, facet: Pick<Facet, 'start' | 'end'>): string {
  return [...content].slice(facet.start, facet.end).join('');
}

const strings = (x: unknown): Set<string> => new Set(Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : []);

/**
 * The facets of a valid body a client shows (08 §8): those in order, each
 * starting where the one before ends or later, ending after it starts and
 * within `content`, whose mention is in `mentions`, topic in `topics` or emoji
 * in `emojis`. A relay can't check these, since a definition relates no field to another;
 * the text of a facet dropped shows as plain text.
 */
export function facetsOf(body: Body): Facet[] {
  if (typeof body.content !== 'string' || !Array.isArray(body.facets)) return [];
  const length = [...body.content].length;
  const mentions = strings(body.mentions);
  const topics = strings(body.topics);
  const emojis = new Set(Array.isArray(body.emojis) ? (body.emojis as { cid: string }[]).map((e) => e.cid) : []);
  const kept: Facet[] = [];
  let after = 0;
  for (const f of body.facets as unknown as Facet[]) {
    if (f.start < after || f.end <= f.start || f.end > length) continue;
    const x = f.feature;
    if (x.variant === 'mention' && !mentions.has(x.uri)) continue;
    if (x.variant === 'topic' && !topics.has(x.topic)) continue;
    if (x.variant === 'emoji' && !emojis.has(x.cid)) continue;
    kept.push(f);
    after = f.end;
  }
  return kept;
}
