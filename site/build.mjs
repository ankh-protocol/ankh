// Builds the spec into a static website in site/dist.
//
//   cd site && npm ci && npm run build

import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { getHeadingList, gfmHeadingId } from 'marked-gfm-heading-id';
import { markedHighlight } from 'marked-highlight';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import json from 'highlight.js/lib/languages/json';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('json', json);
hljs.registerAliases(['sh', 'shell'], { languageName: 'bash' });

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const dist = join(here, 'dist');

const TITLE = 'Nostr 3.0: Ankh Protocol';

/** Pages in reading order. `src` is relative to the repository root. */
const PAGES = [
  { src: 'README.md', out: 'index.html', nav: 'Overview' },
  { group: 'Specification' },
  { src: 'spec/01-encoding.md', out: '01-encoding.html' },
  { src: 'spec/02-identity.md', out: '02-identity.html' },
  { src: 'spec/03-keys.md', out: '03-keys.html' },
  { src: 'spec/04-events.md', out: '04-events.html' },
  { src: 'spec/05-relays.md', out: '05-relays.html' },
  { src: 'spec/06-encryption.md', out: '06-encryption.html' },
  { src: 'spec/07-names.md', out: '07-names.html' },
  { group: 'Background' },
  { src: 'docs/rationale.md', out: 'rationale.html' },
  { src: 'docs/todo.md', out: 'todo.html' },
  { src: 'ref/vectors/README.md', out: 'vectors.html', nav: 'Test vectors' },
];

/** Repository paths that aren't pages but have one that stands in for them. */
const ALIASES = { 'ref/vectors': 'vectors.html', 'ref/vectors/': 'vectors.html' };

const pages = PAGES.filter((p) => p.src);
const bySrc = new Map(pages.map((p) => [p.src, p]));

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Where a link in `fromSrc` should point on the site, or null if it has nowhere to go. */
function resolveLink(href, fromSrc) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#')) return href;
  const [path, hash] = href.split('#');
  const target = posix.normalize(posix.join(posix.dirname(fromSrc), path));
  const page = bySrc.get(target) ?? (ALIASES[target] && { out: ALIASES[target] });
  if (!page) return null;
  return page.out + (hash ? `#${hash}` : '');
}

let currentSrc = '';

// Fenced blocks with a known language are highlighted at build time; untagged
// ones (the spec's pseudo-notation) stay plain.
const highlight = markedHighlight({
  langPrefix: 'hljs language-',
  highlight: (code, lang) => (hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang }).value : code),
});

const marked = new Marked(gfmHeadingId(), highlight, {
  gfm: true,
  renderer: {
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const to = resolveLink(href, currentSrc);
      if (to === null) return text;
      const external = /^https?:/.test(to);
      return `<a href="${escape(to)}"${title ? ` title="${escape(title)}"` : ''}${external ? ' rel="noopener"' : ''}>${text}</a>`;
    },
  },
  hooks: {
    postprocess: (html) => html.replaceAll('<table>', '<div class="table-wrap"><table>').replaceAll('</table>', '</table></div>'),
  },
});

function render(page) {
  currentSrc = page.src;
  const md = readFileSync(join(root, page.src), 'utf8');
  const body = marked.parse(md);
  const headings = [...getHeadingList()];
  const h1 = headings.find((h) => h.level === 1);
  return { body, headings, title: h1 ? h1.raw : page.src };
}

const rendered = new Map(pages.map((p) => [p.src, render(p)]));
const navLabel = (p) => p.nav ?? rendered.get(p.src).title;

function sidebar(active) {
  const items = PAGES.map((p) => {
    if (p.group) return `<li class="group">${escape(p.group)}</li>`;
    const current = p === active ? ' aria-current="page"' : '';
    return `<li><a href="${p.out}"${current}>${escape(navLabel(p))}</a></li>`;
  }).join('\n');
  return `<ul>${items}</ul>`;
}

function toc(headings) {
  const items = headings
    .filter((h) => h.level === 2 || h.level === 3)
    .map((h) => `<li class="l${h.level}"><a href="#${h.id}">${escape(h.raw)}</a></li>`)
    .join('\n');
  return items ? `<nav class="toc" aria-label="On this page"><p>On this page</p><ul>${items}</ul></nav>` : '';
}

function pager(i) {
  const prev = pages[i - 1];
  const next = pages[i + 1];
  const link = (p, rel, label) =>
    p ? `<a class="${rel}" href="${p.out}" rel="${rel}"><span>${label}</span>${escape(navLabel(p))}</a>` : '<span></span>';
  return `<nav class="pager">${link(prev, 'prev', 'Previous')}${link(next, 'next', 'Next')}</nav>`;
}

function html(page, i) {
  const { body, headings, title } = rendered.get(page.src);
  const pageTitle = page.out === 'index.html' ? TITLE : `${title} · ${TITLE}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(pageTitle)}</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<input type="checkbox" id="menu-toggle" hidden>
<header class="topbar">
  <label for="menu-toggle" class="menu-button" aria-label="Menu">☰</label>
  <a class="brand" href="index.html">☥ ${escape(TITLE)}</a>
  <span class="status">Draft 0</span>
</header>
<div class="layout">
  <nav class="sidebar" aria-label="Contents">
    <a class="brand" href="index.html">☥ ${escape(TITLE)}</a>
    <span class="status">Draft 0</span>
    ${sidebar(page)}
  </nav>
  <main>
    <article>
${body}
    </article>
    ${pager(i)}
  </main>
  ${toc(headings)}
</div>
</body>
</html>
`;
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
pages.forEach((p, i) => writeFileSync(join(dist, p.out), html(p, i)));
copyFileSync(join(here, 'style.css'), join(dist, 'style.css'));

// Report links that lead nowhere, so they get fixed in the Markdown.
const byOut = new Map(pages.map((p) => [p.out, p]));
let broken = 0;
for (const p of pages) {
  const md = readFileSync(join(root, p.src), 'utf8');
  for (const [, href] of md.matchAll(/\]\(([^)\s]+)\)/g)) {
    const to = resolveLink(href, p.src);
    if (to === null) {
      console.warn(`${p.src}: no page for ${href} (rendered as text)`);
      continue;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(to)) continue;
    const [out, hash] = to.split('#');
    const target = out ? byOut.get(out) : p;
    if (hash && !rendered.get(target.src).headings.some((h) => h.id === hash)) {
      console.warn(`${p.src}: no heading #${hash} in ${target.src}`);
      broken++;
    }
  }
}
console.log(`Built ${pages.length} pages in ${relative(process.cwd(), dist) || '.'}`);
if (broken) process.exitCode = 1;
