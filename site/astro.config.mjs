// The Ankh spec as a static website, built from the repository's Markdown.
//
//   cd site && npm ci && npm run build      # into site/dist
//   npm run dev                             # http://localhost:8642, reloading on changes
//
// Pages are listed in src/site.ts; src/markdown.ts has the pipeline's own steps.

import { fileURLToPath } from 'node:url';
import { rehypeHeadingIds, unified } from '@astrojs/markdown-remark';
import { defineConfig } from 'astro/config';
import bash from 'highlight.js/lib/languages/bash';
import http from 'highlight.js/lib/languages/http';
import json from 'highlight.js/lib/languages/json';
import rehypeHighlight from 'rehype-highlight';
import rehypeRaw from 'rehype-raw';
import checkLinks from './src/check-links.ts';
import relayDev from './src/relay-dev.ts';
import { rehypeChapters, rehypeCode, rehypeProse, remarkLinks } from './src/markdown.ts';

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');

export default defineConfig({
  // Pages are at paths like /04-records/, built as 04-records/index.html, which
  // every static host serves there; the Markdown's links become those paths.
  build: { format: 'directory' },
  server: { port: 8642 },
  devToolbar: { enabled: false },
  vite: { define: { __REPO__: JSON.stringify(root) } },
  integrations: [checkLinks(), relayDev()],
  markdown: {
    syntaxHighlight: false,
    processor: unified({
      smartypants: false,
      remarkPlugins: [[remarkLinks, { root }]],
      rehypePlugins: [
        // The Markdown's own HTML (<div class="rosetta">, the Kinds page's links)
        // as elements, so the plugins after see it; Astro would parse it last.
        rehypeRaw,
        rehypeHeadingIds,
        // Fenced blocks in these languages are highlighted at build time; others
        // (the spec's pseudo-notation, ts) stay plain.
        [rehypeHighlight, { languages: { bash, http, json }, aliases: { bash: ['sh', 'shell'] }, plainText: ['ts'] }],
        rehypeCode,
        [rehypeChapters, { root }],
        rehypeProse,
      ],
    }),
  },
});
