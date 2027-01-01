// Fails the build if a page links to a page or section the site doesn't have,
// so it gets fixed in the Markdown. Links to files the site doesn't serve have
// failed it already (remarkLinks in markdown.ts). What the examples say when
// pointed at (pages/tips) is checked too, and that each page has its card (cards.ts)
// and no script that isn't a file.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';

export default function checkLinks(): AstroIntegration {
  return {
    name: 'ankh-check-links',
    hooks: {
      'astro:build:done': ({ dir, logger }) => {
        const dist = fileURLToPath(dir);
        // Each page's path, from its index.html.
        const files = readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter((f) => /(^|\/)index\.html$/.test(f));
        const html = new Map(files.map((f) => [`/${f.replace(/index\.html$/, '')}`, readFileSync(join(dist, f), 'utf8')]));
        const ids = new Map([...html].map(([p, s]) => [p, new Set([...s.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]));
        const broken: string[] = [];
        const tips = readdirSync(join(dist, 'tips'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.json'));
        const sources = [...html, ...tips.map((f) => [`/tips/${f}`, (JSON.parse(readFileSync(join(dist, 'tips', f), 'utf8')) as string[]).join('\n')] as const)];
        for (const [page, source] of sources) {
          for (const [, href] of source.matchAll(/<a [^>]*href="([^"]+)"/g)) {
            if (/^[a-z][a-z0-9+.-]*:/i.test(href) || /^\/files\/b[a-z2-7]{58}$/.test(href) || /^\/[\w.]+\.json$/.test(href)) continue;
            const [path, hash] = href.split('#');
            const target = path || page;
            if (/\.(svg|json)$/.test(target) && existsSync(join(dist, target))) continue;
            if (!html.has(target)) broken.push(`${page}: no page ${target}`);
            else if (hash && !ids.get(target)!.has(decodeURIComponent(hash))) broken.push(`${page}: no #${hash} in ${target}`);
          }
        }
        for (const [page, source] of html) {
          const card = /<meta property="og:image" content="([^"]+)"/.exec(source)?.[1];
          if (!card || !existsSync(join(dist, new URL(card).pathname))) broken.push(`${page}: no picture for links to it, ${card}`);
          if (/<script(?![^>]*\s(?:src=|type="application\/json"))/.test(source)) broken.push(`${page}: a script written in the page, which ankh.social's content security policy blocks`);
        }
        for (const b of new Set(broken)) logger.error(b);
        if (broken.length) throw new Error(`${broken.length} broken links, cards or scripts`);
      },
    },
  };
}
