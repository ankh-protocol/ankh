// Builds the spec into a static website in site/dist.
//
//   cd site && npm ci && npm run build
//
// npm run dev serves it, rebuilding on changes (dev.mjs).

import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { getHeadingList, gfmHeadingId } from 'marked-gfm-heading-id';
import { markedHighlight } from 'marked-highlight';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import http from 'highlight.js/lib/languages/http';
import json from 'highlight.js/lib/languages/json';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('http', http);
hljs.registerLanguage('json', json);
hljs.registerAliases(['sh', 'shell'], { languageName: 'bash' });

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const dist = join(here, 'dist');
const require = createRequire(import.meta.url);

const NAME = 'Ankh Protocol';
const TITLE = NAME;
const STATUS = 'Draft 0';
const DESCRIPTION = 'Ankh is a post-quantum protocol for decentralized social media, a spiritual successor to Nostr.';

/** Pages in reading order. `src` is relative to the repository root. */
const PAGES = [
  { src: 'README.md', out: 'index.html', nav: 'Overview' },
  { src: 'docs/from-nostr.md', out: 'from-nostr.html', nav: 'Coming from Nostr' },
  { group: 'Specification' },
  { src: 'spec/01-encoding.md', out: '01-encoding.html' },
  { src: 'spec/02-identity.md', out: '02-identity.html' },
  { src: 'spec/03-keys.md', out: '03-keys.html' },
  { src: 'spec/04-records.md', out: '04-records.html' },
  { src: 'spec/05-relays.md', out: '05-relays.html' },
  { src: 'spec/06-encryption.md', out: '06-encryption.html' },
  { src: 'spec/07-names.md', out: '07-names.html' },
  { src: 'spec/08-signers.md', out: '08-signers.html' },
  { src: 'spec/09-conventions.md', out: '09-conventions.html' },
  { src: 'spec/10-channels.md', out: '10-channels.html' },
  { src: 'spec/11-spaces.md', out: '11-spaces.html' },
  { group: 'Background' },
  // Made from 04 §10's table and the definitions in the vectors (kindsPage).
  { src: 'spec/04-records.md#10-kinds-this-specification-defines', out: 'kinds.html', nav: 'Kinds', generate: () => kindsPage() },
  { src: 'docs/rationale.md', out: 'rationale.html' },
  { src: 'docs/todo.md', out: 'todo.html' },
  { src: 'ref/vectors/README.md', out: 'vectors.html', nav: 'Test vectors' },
  { src: 'docs/symbolism.md', out: 'symbolism.html' },
];

/** Repository paths that aren't pages but have one that stands in for them. */
const ALIASES = { 'ref/vectors': 'vectors.html', 'ref/vectors/': 'vectors.html' };

/** Font files copied from @fontsource-variable into dist/fonts. */
const FONTS = [
  '@fontsource-variable/fraunces/files/fraunces-latin-opsz-normal.woff2',
  '@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2',
  '@fontsource-variable/inter/files/inter-latin-opsz-italic.woff2',
  '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
];

/** A generated page's Markdown, or a page's file. */
const source = (page) => (page.generate ? page.generate() : readFileSync(join(root, page.src), 'utf8'));

/**
 * JSON in canonical form (01 §1, RFC 8785): members sorted by their names'
 * UTF-16 code units, no whitespace. Definitions hold only strings, integers,
 * booleans, arrays and objects, which JSON.stringify writes as JCS does.
 */
function canonical(x) {
  if (Array.isArray(x)) return `[${x.map(canonical).join(',')}]`;
  if (x && typeof x === 'object') {
    const keys = Object.keys(x).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(x[k])}`).join(',')}}`;
  }
  return JSON.stringify(x);
}

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** The bytes of a base32 CID (01 §2), `b` and all. */
function cidBytes(cid) {
  if (!/^b[a-z2-7]+$/.test(cid)) throw new Error(`${cid}: not base32`);
  const out = [];
  let bits = 0;
  let value = 0;
  for (const c of cid.slice(1)) {
    value = (value << 5) | BASE32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}

/** The heading id marked-gfm-heading-id gives a heading. */
const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/g, '-');

/**
 * The official kinds, from the table in 04 §10, each with its definition from
 * the vectors, checked against its id, and the canonical bytes served at
 * /kinds/<kind>. Fails the build if a definition doesn't hash to its kind.
 */
function officialKinds() {
  const records = readFileSync(join(root, 'spec/04-records.md'), 'utf8');
  const section = /^## 10\. Kinds this specification defines\n([\s\S]*?)(?=^## |^### )/m.exec(records)?.[1];
  if (!section) throw new Error('spec/04-records.md: no §10 table of kinds');
  const vectors = JSON.parse(readFileSync(join(root, 'ref/vectors/kinds.json'), 'utf8'));
  const byId = new Map(vectors.valid.map((v) => [v.id, v.definition]));
  // Headings in 04, by section number, for the table's bare "§8".
  const headings = new Map(
    [...records.matchAll(/^#{2,4} ((\d+(?:\.\d+)*)\.? .+)$/gm)].map(([, text, num]) => [num, slug(text)]),
  );
  const rows = [...section.matchAll(/^\| `([a-z-]+)` \| `(b[a-z2-7]+)` \| (.+?) \| (.+?) \|$/gm)];
  if (!rows.length) throw new Error('spec/04-records.md: §10 table has no kinds');
  const core = /The first (\w+) are core/.exec(section)?.[1];
  const coreCount = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }[core] ?? 0;
  return rows.map(([, name, id, storage, definedIn], i) => {
    const definition = byId.get(id);
    if (!definition) throw new Error(`ref/vectors/kinds.json: no definition for ${name} (${id})`);
    const bytes = Buffer.from(canonical(definition), 'utf8');
    const cid = cidBytes(id);
    const hash = createHash('sha256').update(bytes).digest();
    // A kind is the raw SHA-256 CID of its definition (01 §2): 0x01 0x55 0x12 0x20, then the hash.
    const expected = Buffer.concat([Buffer.from([0x01, 0x55, 0x12, 0x20]), hash]);
    if (!cid.equals(expected)) throw new Error(`${name}: ${id} isn't the raw SHA-256 CID of its definition`);
    const where = definedIn.replace(/^§(\d+(?:\.\d+)*)$/, (s, num) => `[04 ${s}](04-records.md#${headings.get(num)})`);
    return { name, id, storage, where, core: i < coreCount, definition, bytes };
  });
}

/** The page of official kinds, in Markdown, linked as if it were in spec/. */
function kindsPage() {
  const kinds = officialKinds();
  const sections = kinds.map(
    (k) => `## \`${k.name}\`

- **Id:** \`${k.id}\`
- **Storage, slot:** ${k.storage}
- **Core:** ${k.core ? 'yes, every relay has it ([04 §5.7](04-records.md#57-core-kinds))' : 'no, relays learn it when given its definition ([05 §6.2](05-relays.md#62-giving-a-relay-a-definition))'}
- **Defined in:** ${k.where}
- **Served at:** <a href="kinds/${k.id}"><code>/kinds/${k.id}</code></a>

\`\`\`json
${JSON.stringify(k.definition, null, 2)}
\`\`\`
`,
  );
  return `# Kinds

The kinds this specification defines
([04 §10](04-records.md#10-kinds-this-specification-defines)), each with its
definition. A kind is the CID of its definition's canonical form
([04 §5.1](04-records.md#51-kind-ids)), so anyone can check a definition by
hashing it, wherever it came from.

This site serves each one at the path relays do
([05 §6.1](05-relays.md#61-serving-definitions)), \`/kinds/<kind>\`: the
exact bytes the CID names, on one line, rather than indented as they are
shown here. Whatever headers the host sends with them, the bytes hash to the
kind. It is not a relay, and takes no definitions.

${sections.join('\n')}`;
}

const pages = PAGES.filter((p) => p.src);
const bySrc = new Map(pages.map((p) => [p.src, p]));

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The ankh, drawn so it doesn't depend on a font having U+2625. */
const ANKH = `<svg class="ankh" viewBox="0 0 32 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21C8.5 15.5 8 3 16 3s7.5 12.5 0 18Z"/><path d="M4.5 23h23M16 22v23"/></svg>`;

const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 48" fill="none" stroke="#c8961e" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21C8.5 15.5 8 3 16 3s7.5 12.5 0 18Z"/><path d="M4.5 23h23M16 22v23"/></svg>\n`;

const ICONS = {
  sun: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
};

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

const LANG_LABELS = { http: 'HTTP', json: 'JSON', sh: 'Shell', bash: 'Shell', shell: 'Shell' };

/** Wraps each code block in a frame with its language and a copy button. */
function frameCode(html) {
  return html.replace(/<pre><code(?: class="([^"]*)")?>([\s\S]*?)<\/code><\/pre>/g, (_, cls = '', code) => {
    const lang = /language-(\S+)/.exec(cls)?.[1];
    const label = LANG_LABELS[lang] ?? '';
    return `<div class="code${label ? '' : ' plain'}"><div class="code-head"><span>${label}</span><button type="button" class="copy" aria-label="Copy code">Copy</button></div><pre><code${cls ? ` class="${cls}"` : ''}>${code}</code></pre></div>`;
  });
}

/**
 * Sets a pair of code blocks in a `<div class="rosetta">` side by side, the
 * first labelled Nostr and the second Ankh.
 */
function rosetta(html) {
  const block = '<div class="code[^"]*"><div class="code-head">[\\s\\S]*?</pre></div>';
  const pair = new RegExp(`<div class="rosetta">\\s*(${block})\\s*(${block})\\s*</div>`, 'g');
  const label = (code, name) =>
    code
      .replace(/^<div class="code plain">/, '<div class="code">')
      .replace(/<div class="code-head"><span>([^<]*)<\/span>/, (_, lang) =>
        `<div class="code-head"><span>${name}${lang ? ` <em>${lang}</em>` : ''}</span>`,
      );
  return html.replace(pair, (_, nostr, ankh) => `<div class="rosetta">${label(nostr, 'Nostr')}${label(ankh, 'Ankh')}</div>`);
}

/** Adds a link to each section heading, and sets its number apart. */
function decorateHeadings(html) {
  return html.replace(/<h([2-4]) id="([^"]+)">([\s\S]*?)<\/h\1>/g, (_, level, id, inner) => {
    const numbered = inner.replace(/^(\d+(?:\.\d+)*\.?)\s+/, '<span class="secnum">$1</span> ');
    return `<h${level} id="${id}">${numbered}<a class="anchor" href="#${id}" aria-label="Link to this section">#</a></h${level}>`;
  });
}

/** Sets RFC 2119 key words in small caps, outside code. */
function markKeywords(html) {
  let inCode = 0;
  return html
    .split(/(<[^>]+>)/)
    .map((part) => {
      if (part.startsWith('<')) {
        if (/^<(code|pre)\b/.test(part)) inCode++;
        else if (/^<\/(code|pre)>/.test(part)) inCode--;
        return part;
      }
      if (inCode) return part;
      return part.replace(/\b(MUST NOT|MUST|SHOULD NOT|SHOULD|MAY|REQUIRED|OPTIONAL)\b/g, '<span class="rfc">$1</span>');
    })
    .join('');
}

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
    postprocess: (html) =>
      markKeywords(
        decorateHeadings(
          rosetta(frameCode(html.replaceAll('<table>', '<div class="table-wrap"><table>').replaceAll('</table>', '</table></div>'))),
        ),
      ),
  },
});

function render(page) {
  currentSrc = page.src;
  const body = marked.parse(source(page));
  const headings = [...getHeadingList()];
  const h1 = headings.find((h) => h.level === 1);
  return { body, headings, title: h1 ? h1.raw : page.src };
}

const rendered = new Map(pages.map((p) => [p.src, render(p)]));
const navLabel = (p) => p.nav ?? rendered.get(p.src).title;

/** Splits "04 Records" into its chapter number and name. */
const chapter = (label) => /^(\d{2}) (.+)$/.exec(label)?.slice(1) ?? [null, label];

function sidebar(active) {
  const items = PAGES.map((p) => {
    if (p.group) return `<li class="group">${escape(p.group)}</li>`;
    const current = p === active ? ' aria-current="page"' : '';
    const [num, name] = chapter(navLabel(p));
    const label = num ? `<span class="num">${num}</span>${escape(name)}` : escape(name);
    return `<li><a href="${p.out}"${current}>${label}</a></li>`;
  }).join('\n');
  return `<ul>${items}</ul>`;
}

function toc(headings) {
  const items = headings
    .filter((h) => h.level === 2 || h.level === 3)
    .map((h) => `<li class="l${h.level}"><a href="#${h.id}">${escape(h.raw)}</a></li>`)
    .join('\n');
  return items ? `<nav class="toc" aria-label="On this page"><p>On this page</p><ul>${items}</ul></nav>` : '<div></div>';
}

function pager(i) {
  const prev = pages[i - 1];
  const next = pages[i + 1];
  const link = (p, rel, label) =>
    p
      ? `<a class="${rel}" href="${p.out}" rel="${rel}"><span>${label}</span><strong>${escape(navLabel(p))}</strong></a>`
      : '<span></span>';
  return `<nav class="pager" aria-label="Pages">${link(prev, 'prev', '← Previous')}${link(next, 'next', 'Next →')}</nav>`;
}

/** Turns the README's table of documents into a grid of cards. */
function chapterCards(html) {
  return html.replace(/<div class="table-wrap"><table>\s*<thead>\s*<tr>\s*<th>Document<\/th>[\s\S]*?<\/table><\/div>/, (table) => {
    const rows = [...table.matchAll(/<tr>\s*<td><a href="([^"]+)">([\s\S]*?)<\/a><\/td>\s*<td>([\s\S]*?)<\/td>\s*<\/tr>/g)];
    const cards = rows.map(([, href, label, covers]) => {
      const [num, name] = chapter(label);
      return `<a class="card" href="${href}"><span class="card-num">${num ?? ''}</span><span class="card-title">${name}</span><span class="card-text">${covers}</span></a>`;
    });
    return `<div class="cards">${cards.join('')}</div>`;
  });
}

/** The overview opens with a hero made from everything before its first section. */
function overview(body) {
  const split = body.indexOf('<h2');
  const intro = body.slice(0, split);
  const rest = chapterCards(body.slice(split));
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(intro)?.[1] ?? TITLE;
  const tagline = /<h1[^>]*>[\s\S]*?<\/h1>\s*<p><em>([\s\S]*?)<\/em><\/p>/.exec(intro)?.[1];
  const lede = intro
    .replace(/<h1[^>]*>[\s\S]*?<\/h1>(\s*<p><em>[\s\S]*?<\/em><\/p>)?/, '')
    .replace(/<blockquote>[\s\S]*?<\/blockquote>/, '');
  const note = /<blockquote>([\s\S]*?)<\/blockquote>/.exec(intro)?.[1].trim();
  const first = pages.find((p) => p.src.startsWith('spec/'));
  return `<header class="hero">
  <div class="hero-mark">${ANKH}</div>
  <p class="eyebrow"><span class="pill">${STATUS}</span> Specification</p>
  <h1>${h1}</h1>
  ${tagline ? `<p class="tagline">${tagline}</p>` : ''}
  <div class="lede">${lede}</div>
  <div class="actions">
    <a class="button primary" href="${first.out}">Read the specification ${ICONS.arrow}</a>
    <a class="button" href="from-nostr.html">Coming from Nostr</a>
    <a class="button" href="rationale.html">Why it works this way</a>
  </div>
  ${note ? `<div class="hero-note">${note}</div>` : ''}
</header>
${rest}`;
}

/** Spec chapters show their number above the title. */
function chapterTitle(body) {
  return body.replace(/<h1 id="([^"]+)">(\d{2}) ([\s\S]*?)<\/h1>/, (_, id, num, name) =>
    `<p class="eyebrow">Specification · Chapter ${num}</p>\n<h1 id="${id}">${name}</h1>`,
  );
}

function html(page, i) {
  const { body, headings, title } = rendered.get(page.src);
  const isIndex = page.out === 'index.html';
  const pageTitle = isIndex ? TITLE : `${title} · ${TITLE}`;
  const content = isIndex ? overview(body) : chapterTitle(body);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(pageTitle)}</title>
<meta name="description" content="${escape(DESCRIPTION)}">
<meta name="theme-color" content="#fbf8f1" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0d0f15" media="(prefers-color-scheme: dark)">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="preload" href="fonts/inter-latin-opsz-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="fonts/fraunces-latin-opsz-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="style.css">
<script>try{var t=localStorage.getItem('theme');if(t)document.documentElement.dataset.theme=t}catch(e){}</script>
<script src="site.js" defer></script>
</head>
<body class="${isIndex ? 'home' : 'doc'}">
<input type="checkbox" id="menu-toggle" hidden>
<header class="topbar">
  <label for="menu-toggle" class="icon-button menu-button" aria-label="Menu">${ICONS.menu}</label>
  <a class="brand" href="index.html">${ANKH}<span>${escape(NAME)}</span></a>
  <span class="spacer"></span>
  <button type="button" class="icon-button theme-toggle" aria-label="Switch between light and dark">${ICONS.sun}${ICONS.moon}</button>
</header>
<div class="layout">
  <nav class="sidebar" aria-label="Contents">
    ${sidebar(page)}
  </nav>
  <main>
    <article>
${content}
    </article>
    ${pager(i)}
    <footer class="footer">
      <span>${ANKH} ${escape(TITLE)} · ${STATUS}</span>
      <span>Source: ${(page.generate ? ['spec/04-records.md', 'ref/vectors/kinds.json'] : [page.src]).map((s) => `<code>${escape(s)}</code>`).join(', ')}</span>
    </footer>
  </main>
  ${toc(headings)}
</div>
</body>
</html>
`;
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, 'fonts'), { recursive: true });
pages.forEach((p, i) => writeFileSync(join(dist, p.out), html(p, i)));
copyFileSync(join(here, 'style.css'), join(dist, 'style.css'));
copyFileSync(join(here, 'site.js'), join(dist, 'site.js'));
writeFileSync(join(dist, 'favicon.svg'), FAVICON);
// Each official kind's definition at /kinds/<kind>, as relays serve it (05 §6.1).
mkdirSync(join(dist, 'kinds'));
for (const k of officialKinds()) writeFileSync(join(dist, 'kinds', k.id), k.bytes);
for (const font of FONTS) copyFileSync(require.resolve(font), join(dist, 'fonts', posix.basename(font)));

// Report links that lead nowhere, so they get fixed in the Markdown.
const byOut = new Map(pages.map((p) => [p.out, p]));
let broken = 0;
for (const p of pages) {
  const md = source(p);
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
