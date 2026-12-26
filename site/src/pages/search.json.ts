// The search index at /search.json: every page's sections (see search.ts).

import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { sections } from '../search';
import { pages } from '../site';

export const GET: APIRoute = async () => {
  const entries = new Map((await getCollection('pages')).map((e) => [e.id, e]));
  const index = pages.flatMap((page) => {
    const entry = entries.get(page.path)!;
    return sections(page, entry.data.nav ?? entry.data.title, entry.rendered?.html ?? '');
  });
  return new Response(JSON.stringify(index), { headers: { 'Content-Type': 'application/json' } });
};
