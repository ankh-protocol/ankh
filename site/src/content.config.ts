// The site's pages as one collection, read from the repository's Markdown (with
// what kinds.ts adds to All kinds), rendered by the pipeline in astro.config.mjs.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineCollection } from 'astro:content';
import type { Loader } from 'astro/loaders';
import { z } from 'astro/zod';
import { REPO } from './paths';
import { type Page, pages } from './site';

/** What the examples in All kinds are made from. */
const KIND_SOURCES = ['ref/vectors/kinds.json', 'ref/vectors/records.json'].map((f) => join(REPO, f));
/** The code that makes it, which the dev server imports again when it changes. */
const KINDS_CODE = join(REPO, 'site/src/kinds.ts');
/** The list of pages, likewise, so one added shows without a restart. */
const PAGES_CODE = join(REPO, 'site/src/site.ts');
/** What the examples are explained by, besides the pages themselves. */
const SCHEMAS = join(REPO, 'ref/schemas/ankh.schema.json');

/** The pipeline's own steps, and what they're made with (live.ts). */
const PIPELINE = ['markdown.ts', 'diagram.ts', 'sim/story.ts', 'sim/push.ts', 'sim/signer.ts', 'glyphs.ts', 'ink.ts', 'facts.ts', 'sign.ts', 'stone.ts', ...readdirSync(join(REPO, 'site/src/explain')).map((f) => `explain/${f}`)].map((f) => join(REPO, 'site/src', f));

/** kinds.ts as it is now: a fresh import after it changes, since the one before stays cached. */
let kindsVersion = 0;
const kindExamples = async (): Promise<string> =>
  (await import(/* @vite-ignore */ `./kinds.ts?v=${kindsVersion}`)).kindExamples();

/** The pages site.ts lists now. */
let pagesVersion = 0;
const pagesNow = async (): Promise<Page[]> =>
  pagesVersion === 0 ? pages : (await import(/* @vite-ignore */ `./site.ts?v=${pagesVersion}`)).pages;

const loader: Loader = {
  name: 'ankh-pages',
  async load({ store, renderMarkdown, watcher, logger }) {
    const watched = new Set([...KIND_SOURCES, KINDS_CODE, PAGES_CODE, SCHEMAS, ...PIPELINE]);
    const loadAll = async () => {
      const listed = await pagesNow();
      for (const page of listed) watched.add(join(REPO, page.src));
      watcher?.add([...watched]);
      store.clear();
      for (const page of listed) {
        const file = join(REPO, page.src);
        const body = readFileSync(file, 'utf8') + (page.adds === 'examples' ? await kindExamples() : '');
        const rendered = await renderMarkdown(body, { fileURL: pathToFileURL(file) });
        const h1 = rendered.metadata?.headings?.find((h) => h.depth === 1);
        store.set({ id: page.path, data: { ...page, title: h1?.text ?? page.src }, rendered });
      }
    };
    await loadAll();
    if (!watcher) return;
    watcher.on('change', async (changed) => {
      if (!watched.has(changed)) return;
      if (changed === KINDS_CODE) kindsVersion++;
      if (changed === PAGES_CODE) pagesVersion++;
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
      sign: z.custom<Page['sign']>(),
      nav: z.string().optional(),
      adds: z.enum(['examples', 'stone']).optional(),
      title: z.string(),
    }),
  }),
};
