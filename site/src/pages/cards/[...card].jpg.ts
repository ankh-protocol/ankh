// The picture that goes with a link to each page (cards.ts), at /cards/<page>.jpg.

import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { type Card, drawCard, drawHome } from '../../cards';
import { cardOf, chapter, realmOf, sectionOf } from '../../site';
import { TOOLS } from '../../tools';

export const getStaticPaths = (async () => {
  const { title: tools, sign, realm } = sectionOf('/tools/')!;
  const cards: [path: string, card?: Card][] = [
    ['/'],
    ['/tools/', { title: tools, above: 'In your browser', sign, realm }],
    ...TOOLS.map((t): [string, Card] => [`/tools/${t.slug}/`, { title: t.title, above: tools, sign: t.sign, realm }]),
    ...(await getCollection('pages')).map(({ data, rendered }): [string, Card] => {
      const above = /<p class="eyebrow">([^<]+)</.exec(rendered!.html)?.[1] ?? sectionOf(data.path)!.title;
      return [data.path, { title: chapter(data.title)[1], above, sign: data.sign, realm: realmOf(data) }];
    }),
  ];
  return cards.map(([path, card]) => ({ params: { card: cardOf(path).replace(/^\/cards\/|\.jpg$/g, '') }, props: { card } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) =>
  new Response(new Uint8Array(await (props.card ? drawCard(props.card) : drawHome())), { headers: { 'Content-Type': 'image/jpeg' } });
