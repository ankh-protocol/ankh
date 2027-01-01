// The Ankh spec as a static website, built from the repository's Markdown.
//
//   (cd ref && npm ci)                      # the tools run it
//   cd site && npm ci && npm run build      # into site/dist
//   npm run dev                             # http://localhost:8642, reloading on changes
//
// Sections and their pages are listed in src/site.ts, and tools in src/tools.ts;
// src/markdown.ts and src/explain/ have the pipeline's own steps.

import { fileURLToPath } from 'node:url';
import { rehypeHeadingIds, unified } from '@astrojs/markdown-remark';
import { defineConfig } from 'astro/config';
import bash from 'highlight.js/lib/languages/bash';
import javascript from 'highlight.js/lib/languages/javascript';
import kotlin from 'highlight.js/lib/languages/kotlin';
import typescript from 'highlight.js/lib/languages/typescript';
import rehypeHighlight from 'rehype-highlight';
import rehypeRaw from 'rehype-raw';
import checkLinks from './src/check-links.ts';
import { rehypeDiagrams } from './src/diagram.ts';
import { rehypeExamples, rehypeInline, remarkExamples } from './src/explain/blocks.ts';
import { live, livePipeline } from './src/live.ts';
import relayDev from './src/relay-dev.ts';
import { rehypeChapters, rehypeCode, rehypeProse, rehypeSections, remarkLinks, remarkReaders } from './src/markdown.ts';

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');

export default defineConfig({
  // Link previews need whole addresses; nothing else has the site's own.
  site: 'https://ankh.social',
  // Pages are at paths like /02-records/, built as 02-records/index.html, which
  // every static host serves there; the Markdown's links become those paths.
  build: { format: 'directory' },
  server: { port: 8642 },
  devToolbar: { enabled: false },
  vite: {
    // Every script is a file: hosts of the site don't let pages run those written in them.
    build: { assetsInlineLimit: (file) => (/\.js$/.test(file) ? false : undefined) },
    define: { __REPO__: JSON.stringify(root) },
    // The tools run the reference implementation, in a worker (src/scripts/ref.ts).
    worker: { format: 'es' },
    server: { fs: { allow: [root] } },
  },
  integrations: [checkLinks(), relayDev(), livePipeline()],
  markdown: {
    syntaxHighlight: false,
    processor: unified({
      smartypants: false,
      remarkPlugins: [
        [live('markdown.ts', remarkLinks), { root }],
        [live('markdown.ts', remarkReaders), { root }],
        live('explain/blocks.ts', remarkExamples),
      ],
      rehypePlugins: [
        // The Markdown's own HTML (<div class="rosetta">, the kinds' <details>)
        // as elements, so the plugins after see it; Astro would parse it last.
        rehypeRaw,
        rehypeHeadingIds,
        live('markdown.ts', rehypeSections),
        live('diagram.ts', rehypeDiagrams),
        // Blocks that say what they show are highlighted and explained by this,
        // and code by the one after.
        [live('explain/blocks.ts', rehypeExamples), { root }],
        [rehypeHighlight, { languages: { bash, javascript, kotlin, typescript }, aliases: { bash: ['sh', 'shell'] } }],
        live('markdown.ts', rehypeCode),
        [live('markdown.ts', rehypeChapters), { root }],
        // JSON in a line of text, once titles are apart from it.
        live('explain/blocks.ts', rehypeInline),
        live('markdown.ts', rehypeProse),
      ],
    }),
  },
});
