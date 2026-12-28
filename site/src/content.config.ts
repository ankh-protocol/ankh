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
const PIPELINE = ['markdown.ts', 'diagram.ts', 'glyphs.ts', 'ink.ts', 'facts.ts', 'sign.ts', 'stone.ts', ...['explain', 'sim'].flatMap((dir) => readdirSync(join(REPO, 'site/src', dir)).map((f) => `${dir}/${f}`))].map((f) => join(REPO, 'site/src', f));

/** kinds.ts as it is now: a fresh import after it changes, since the one before stays cached. */
let kindsVersion = 0;
const kindExamples = async (): Promise<string> =>
  (await import(/* @vite-ignore */ `./kinds.ts?v=${kindsVersion}`)).kindExamples(REPO);

/** The pages site.ts lists now. */
let pagesVersion = 0;
const pagesNow = async (): Promise<Page[]> =>
  pagesVersion === 0 ? pages : (await import(/* @vite-ignore */ `./site.ts?v=${pagesVersion}`)).pages;

/** How long files must have been still before the pages are rendered again, as a merge changes many. */
const QUIET_MS = 150;

const loader: Loader = {
  name: 'ankh-pages',
  async load({ store, renderMarkdown, watcher, logger }) {
    const watched = new Set([...KIND_SOURCES, KINDS_CODE, PAGES_CODE, SCHEMAS, ...PIPELINE]);
    const loadAll = async () => {
      const listed = await pagesNow();
      for (const page of listed) watched.add(join(REPO, page.src));
      watcher?.add([...watched]);
      const entries: Parameters<typeof store.set>[0][] = [];
      for (const page of listed) {
        const file = join(REPO, page.src);
        const body = readFileSync(file, 'utf8') + (page.adds === 'examples' ? await kindExamples() : '');
        const rendered = await renderMarkdown(body, { fileURL: pathToFileURL(file) });
        const h1 = rendered.metadata?.headings?.find((h) => h.depth === 1);
        entries.push({ id: page.path, data: { ...page, title: h1?.text ?? page.src }, rendered });
      }
      // Only once all are rendered, so the old ones are there meanwhile, and stay if one fails.
      store.clear();
      for (const entry of entries) store.set(entry);
    };
    await loadAll();
    if (!watcher) return;
    const changes = new Set<string>();
    let timer: NodeJS.Timeout | undefined;
    let loading = false;
    const reload = async () => {
      // One at a time: what changes during one is for the next.
      if (loading || changes.size === 0) return;
      loading = true;
      logger.info(`reloading pages: ${[...changes].join(', ')} changed`);
      changes.clear();
      try {
        await loadAll();
      } catch (e) {
        logger.error(`pages not reloaded: ${e instanceof Error ? e.message : e}`);
      }
      loading = false;
      reloadSoon();
    };
    const reloadSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(reload, QUIET_MS);
    };
    watcher.on('change', (changed) => {
      if (!watched.has(changed)) return;
      if (changed === KINDS_CODE) kindsVersion++;
      if (changed === PAGES_CODE) pagesVersion++;
      changes.add(changed.slice(REPO.length + 1));
      reloadSoon();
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
      adds: z.enum(['examples', 'stone']).optional(),
      title: z.string(),
    }),
  }),
};
