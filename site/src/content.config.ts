// The site's pages as one collection, read from the repository's Markdown (and
// the Kinds page made from it), rendered by the pipeline in astro.config.mjs.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineCollection } from 'astro:content';
import type { Loader } from 'astro/loaders';
import { z } from 'astro/zod';
import { REPO } from './paths';
import { pages } from './site';

/** The files the Kinds page is made from, besides the Markdown. */
const KIND_SOURCES = ['spec/04-records.md', 'ref/vectors/kinds.json', 'ref/vectors/records.json'].map((f) => join(REPO, f));
/** The code that makes it, which the dev server imports again when it changes. */
const KINDS_CODE = join(REPO, 'site/src/kinds.ts');

/** kinds.ts as it is now: a fresh import after it changes, since the one before stays cached. */
let kindsVersion = 0;
const kindsPage = async (): Promise<string> =>
  (await import(/* @vite-ignore */ `./kinds.ts?v=${kindsVersion}`)).kindsPage();

const loader: Loader = {
  name: 'ankh-pages',
  async load({ store, renderMarkdown, watcher, logger }) {
    const loadAll = async () => {
      store.clear();
      for (const page of pages) {
        const file = join(REPO, page.src);
        const body = page.generated === 'kinds' ? await kindsPage() : readFileSync(file, 'utf8');
        const rendered = await renderMarkdown(body, { fileURL: pathToFileURL(file) });
        const h1 = rendered.metadata?.headings?.find((h) => h.depth === 1);
        store.set({ id: page.path, data: { ...page, title: h1?.text ?? page.src }, rendered });
      }
    };
    await loadAll();
    if (!watcher) return;
    const watched = new Set([...pages.filter((p) => !p.generated).map((p) => join(REPO, p.src)), ...KIND_SOURCES, KINDS_CODE]);
    watcher.add([...watched]);
    watcher.on('change', async (changed) => {
      if (!watched.has(changed)) return;
      if (changed === KINDS_CODE) kindsVersion++;
      logger.info(`reloading pages: ${changed.slice(REPO.length + 1)} changed`);
      await loadAll();
    });
  },
};

export const collections = {
  pages: defineCollection({
    loader,
    schema: z.object({
      src: z.string(),
      path: z.string(),
      nav: z.string().optional(),
      generated: z.literal('kinds').optional(),
      title: z.string(),
    }),
  }),
};
