// What the pieces of a page's examples are, at /tips/<page>.json: a list of
// HTML, to which each piece's data-tip is the place (see explain/blocks.ts).

import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { slugOf } from '../../site';

export const getStaticPaths = (async () =>
  (await getCollection('pages')).map((entry) => ({
    params: { page: slugOf(entry.data) ?? 'index' },
    props: { tips: (entry.rendered?.metadata?.frontmatter as { tips?: string[] } | undefined)?.tips ?? [] },
  }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) => new Response(JSON.stringify(props.tips), { headers: { 'Content-Type': 'application/json' } });
