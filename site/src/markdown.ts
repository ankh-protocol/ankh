// The Markdown pipeline's own steps, as remark and rehype plugins on the
// syntax trees (astro.config.mjs puts them in order):
//
// - remarkLinks: links between the repository's files become links between
//   pages. Links to other sites open in a new tab. Images are where the site
//   has them. A link to a file the site doesn't serve fails the build.
// - remarkReaders: so does text that only makes sense in the repository.
// - rehypeSections: a section of the same page, as in §2, becomes a link to it.
// - rehypeCode: code blocks in a frame with what they show and a copy button,
//   a kind's id with its definition, and pairs in a <div class="rosetta"> labelled Nostr and Ankh.
// - rehypeProse: tables in a scrolling wrapper, section numbers and links on
//   headings, RFC 2119 key words in small caps.
// - rehypeChapters: the overview's list of chapters, the Rosetta Stone, and
//   each page's title in a header with its summary, its kind's id and its hieroglyph.

import { relative, sep } from 'node:path';
import type { Element, ElementContent, Root, RootContent } from 'hast';
import type { Head } from './explain/blocks';
import { fromHtml } from 'hast-util-from-html';
import { toString } from 'hast-util-to-string';
import { h } from 'hastscript';
import type { Image, InlineCode, Link, Root as MdRoot, Text } from 'mdast';
import { SKIP, visit } from 'unist-util-visit';
import type { VFile } from 'vfile';
import { SIGNS } from './glyphs';
import { ink } from './ink';
import { titleSign } from './sign';
import { chapter, type Page, pages, resolveLink, sectionOf } from './site';
import { STONE } from './stone';

/** The file being rendered, relative to the repository root, with forward slashes. */
const srcOf = (file: VFile, root: string) => (file.path ? relative(root, file.path).split(sep).join('/') : '');

const classes = (node: Element): string[] => {
  const c = node.properties.className;
  return Array.isArray(c) ? c.map(String) : typeof c === 'string' ? (c as string).split(' ') : [];
};

const hasClass = (node: RootContent | ElementContent, name: string): node is Element =>
  node.type === 'element' && classes(node).includes(name);

/** Links between the repository's Markdown become links between the site's pages. */
export function remarkLinks({ root }: { root: string }) {
  return (tree: MdRoot, file: VFile) => {
    const src = srcOf(file, root);
    visit(tree, 'image', (node: Image) => {
      const to = resolveLink(node.url, src);
      if (!to) throw new Error(`${src}: the site hasn't got ${node.url}`);
      node.url = to;
    });
    visit(tree, 'link', (node: Link) => {
      const to = resolveLink(node.url, src);
      if (to === null) throw new Error(`${src}: the site hasn't got ${node.url}, so its readers can't open it`);
      node.url = to;
      if (/^https?:/.test(to)) node.data = { ...node.data, hProperties: { target: '_blank', rel: ['noopener'] } };
    });
  };
}

/** Commands, paths and names of the repository, which mean nothing to who reads the site (CONTRIBUTING.md, Writing). */
const REPOSITORY = /\bnpm (?:run|ci|test|start|install)\b|\bthis repo(?:sitory)?\b|(?<![\w./-])(?:docs|spec|kinds|ref|relay|push|files|git|site)\/(?:$|[\w-]*\/|[\w-]+\.\w)|(?<![\w./-])(?:src|scripts|test)\/|\b(?:README|CONTRIBUTING)\b/;

/** Fails the build on text that only makes sense to who has the repository. */
export function remarkReaders({ root }: { root: string }) {
  return (tree: MdRoot, file: VFile) => {
    visit(tree, ['text', 'inlineCode'], (node) => {
      const found = REPOSITORY.exec((node as Text | InlineCode).value);
      if (found) throw new Error(`${srcOf(file, root)}: "${found[0]}" is of the repository, and this is a page of the site (CONTRIBUTING.md, Writing)`);
    });
  };
}

/** A section, with the number of its chapter if it has one: `§2.1`, or `02 §2.1`. */
const SECTION = /((?:\b\d\d )?§\d+(?:\.\d+)*)/;

/**
 * Links each section named by its number alone to where it is on the page. One
 * that isn't there gets a link to nowhere, which fails the build (check-links.ts):
 * so does another chapter's, which the Markdown has to link itself.
 */
export function rehypeSections() {
  return (tree: Root) => {
    const ids = new Map<string, string>();
    visit(tree, 'element', (node) => {
      const number = /^h[2-4]$/.test(node.tagName) && /^\d+(?:\.\d+)*/.exec(toString(node))?.[0];
      if (number) ids.set(`§${number}`, String(node.properties.id));
    });
    visit(tree, (node, index, parent) => {
      if (node.type === 'element' && /^(a|code|pre|h[1-6])$/.test(node.tagName)) return SKIP;
      if (node.type !== 'text' || !parent || index === undefined || !SECTION.test(node.value)) return;
      const replacement: ElementContent[] = node.value
        .split(SECTION)
        .map((part, i) => (i % 2 ? h('a', { href: `#${ids.get(part) ?? part}` }, part) : { type: 'text' as const, value: part }))
        .filter((p) => p.type !== 'text' || p.value);
      (parent as Element).children.splice(index, 1, ...replacement);
      return [SKIP, index + replacement.length];
    });
  };
}

const LANG_LABELS: Record<string, string> = { sh: 'Shell', bash: 'Shell', shell: 'Shell' };

/** A kind's id, to copy, and its definition's file, which its URL doesn't name. */
const kindId = ({ id, name }: NonNullable<Head['kind']>): Element =>
  h('div', { className: ['kind-id'] }, [
    h('code', id),
    ' ',
    h('button', { type: 'button', className: ['copy'] }, 'Copy id'),
    h('a', { href: `/files/${id}`, download: `${name}.json` }, 'JSON file'),
  ]);

/** How many characters of an example and its label fit on a line. */
const LINE = 72;

/** Wraps each code block in a frame with what it shows, or its language, and a copy button, and labels rosetta pairs. */
export function rehypeCode() {
  return (tree: Root) => {
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'pre' || !parent || index === undefined) return;
      const code = node.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code');
      const lang = code && classes(code).find((c) => c.startsWith('language-'))?.slice('language-'.length);
      // An example has a head that says what it is (explain/blocks.ts).
      const head = code?.data?.head;
      const label = (lang && LANG_LABELS[lang]) ?? '';
      const frame = head || label ? ['code'] : ['code', 'plain'];
      // What's on a line of its own has its label beside it, not above, if both fit.
      const line = toString(node).trim();
      const title = head ? toString(h('div', head.children)) : label;
      if (!line.includes('\n') && line.length + title.length <= LINE) frame.push('one');
      parent.children[index] = h('div', { className: frame, dataTone: head?.tone }, [
        h('div', { className: ['code-head'] }, [
          h('div', { className: ['code-title'] }, head?.children ?? label),
          h('button', { type: 'button', className: ['copy'], ariaLabel: 'Copy code' }, 'Copy'),
        ]),
        ...(head?.kind ? [kindId(head.kind)] : []),
        node,
      ]);
      return SKIP;
    });
    // Sets a pair of code blocks in a <div class="rosetta"> side by side, the
    // first labelled Nostr and the second Ankh.
    visit(tree, 'element', (node) => {
      if (!hasClass(node, 'rosetta')) return;
      const blocks = node.children.filter((c) => hasClass(c, 'code')) as Element[];
      if (blocks.length !== 2) return;
      node.children = blocks;
      blocks.forEach((block, i) => {
        block.properties.className = ['code'];
        const title = (block.children[0] as Element).children[0] as Element;
        const side = i === 0 ? 'Nostr' : 'Ankh';
        // One that's called a Nostr event says so already.
        if (!toString(title).startsWith(side)) title.children.unshift(h('span', { className: ['code-side'] }, side), { type: 'text', value: ' ' });
      });
      return SKIP;
    });
  };
}

/** Two words of one may be on two lines of the source. */
const KEYWORDS = /\b(MUST\s+NOT|MUST|SHOULD\s+NOT|SHOULD|MAY|REQUIRED|OPTIONAL)\b/;

/** The longest a table's first column is before it wraps. */
const NAME = 26;

/** Wraps tables to scroll, decorates section headings, and sets RFC 2119 key words in small caps. */
export function rehypeProse() {
  return (tree: Root) => {
    visit(tree, 'element', (node, index, parent) => {
      if (!parent || index === undefined) return;
      if (node.tagName === 'table') {
        // Names in the first column stay on one line, unless one is long.
        const first = [] as Element[];
        visit(node, 'element', (e) => void (e.tagName === 'tr' && first.push(e.children.find((c): c is Element => c.type === 'element')!)));
        const names = first.every((c) => toString(c).length <= NAME);
        parent.children[index] = h('div', { className: names ? ['table-wrap', 'names'] : ['table-wrap'] }, [node]);
        return SKIP;
      }
      if (/^h[2-4]$/.test(node.tagName) && node.properties.id) {
        const first = node.children[0];
        const num = first?.type === 'text' ? /^(\d+(?:\.\d+)*\.?)\s+/.exec(first.value) : null;
        if (num && first.type === 'text') {
          first.value = first.value.slice(num[0].length);
          node.children.unshift(h('span', { className: ['secnum'] }, num[1]), { type: 'text', value: ' ' });
        }
        node.children.push(
          h('a', { className: ['anchor'], href: `#${node.properties.id}`, ariaLabel: 'Link to this section' }, '#'),
        );
      }
    });
    visit(tree, (node, index, parent) => {
      if (node.type === 'element' && (node.tagName === 'code' || node.tagName === 'pre')) return SKIP;
      if (node.type !== 'text' || !parent || index === undefined || !KEYWORDS.test(node.value)) return;
      const parts = node.value.split(KEYWORDS);
      const replacement: ElementContent[] = parts
        .map((part, i) => (i % 2 ? h('span', { className: ['rfc'] }, part) : { type: 'text' as const, value: part }))
        .filter((p) => p.type !== 'text' || p.value);
      (parent as Element).children.splice(index, 1, ...replacement);
      return [SKIP, index + replacement.length];
    });
  };
}

/** The overview's table of chapters as a list, each with its page's hieroglyph. */
function chapterCards(tree: Root) {
  visit(tree, 'element', (node, index, parent) => {
    if (node.tagName !== 'table' || !parent || index === undefined) return;
    const th = [] as Element[];
    visit(node, 'element', (e) => void (e.tagName === 'th' && th.push(e)));
    if (toString(th[0] ?? h('th')) !== 'Document') return;
    const rows = [] as Element[];
    visit(node, 'element', (e) => void (e.tagName === 'tr' && e.children.some((c) => c.type === 'element' && c.tagName === 'td') && rows.push(e)));
    const cards = rows.flatMap((row) => {
      const [doc, covers] = row.children.filter((c): c is Element => c.type === 'element');
      const link = doc.children.find((c): c is Element => c.type === 'element' && c.tagName === 'a');
      if (!link) return [];
      const [num, name] = chapter(toString(link));
      const page = pages.find((p) => p.path === link.properties.href);
      return [
        h('a', { className: ['card'], href: link.properties.href }, [
          h('span', { className: ['card-sign'], style: page && ink(page.sign), ariaHidden: 'true' }, page ? SIGNS[page.sign][0] : ''),
          h('span', { className: ['card-title'] }, num ? [h('span', { className: ['card-num'] }, String(Number(num))), ` ${name}`] : name),
          h('span', { className: ['card-text'] }, covers.children),
        ]),
      ];
    });
    parent.children[index] = h('div', { className: ['cards'] }, cards);
    return SKIP;
  });
}

/** How many paragraphs go in the title at most. */
const LEDE = 2;

/** Puts a page's title, with the part of the site it's in, what it's about and its hieroglyph, in a header. */
function title(tree: Root, page: Page) {
  const index = tree.children.findIndex((n) => n.type === 'element' && n.tagName === 'h1');
  const h1 = tree.children[index] as Element | undefined;
  if (!h1) return;
  // A chapter has its number there, not in its title.
  const text = h1.children[0];
  const m = text?.type === 'text' ? /^(\d{2}) /.exec(text.value) : null;
  if (m && text?.type === 'text') text.value = text.value.slice(m[0].length);
  const section = sectionOf(page.path)!.title;
  // The paragraphs under the title say what the page is about, and go with it.
  const rest = tree.children.slice(index + 1);
  const end = rest.findIndex((n) => n.type === 'element' && n.tagName !== 'p');
  const lede = rest.slice(0, end < 0 ? rest.length : end).filter((n): n is Element => n.type === 'element');
  // A kind's page has its id there, from the definition on it.
  let kind: Head['kind'];
  if (page.src.startsWith('kinds/')) visit(tree, 'element', (n) => void (kind ??= n.data?.head?.kind));
  // One that introduces what's after it stays with that.
  const about = Math.min(LEDE, lede.at(-1) && toString(lede.at(-1)!).trim().endsWith(':') ? lede.length - 1 : lede.length);
  tree.children.splice(
    index,
    1 + (end < 0 ? rest.length : end),
    h('header', { className: ['title'] }, [
      h('div', { className: ['title-text'] }, [
        h('p', { className: ['eyebrow'] }, m ? `${section}, chapter ${Number(m[1])}` : section),
        h1,
        ...lede.slice(0, about),
        ...(kind ? [kindId(kind)] : []),
      ]),
      titleSign(page.sign),
    ]),
    ...lede.slice(about),
  );
}

/** Coming from Nostr has the Rosetta Stone after its title. */
function rosettaStone(tree: Root) {
  const index = tree.children.findIndex((n) => n.type === 'element' && n.tagName === 'header');
  tree.children.splice(index + 1, 0, fromHtml(STONE, { fragment: true }).children[0]!);
}

/** What the site adds to a page: its title's sign, the overview's list of chapters, and the Rosetta Stone. */
export function rehypeChapters({ root }: { root: string }) {
  return (tree: Root, file: VFile) => {
    const src = srcOf(file, root);
    const page = pages.find((p) => p.src === src);
    if (!page) return;
    if (src === 'spec/README.md') chapterCards(tree);
    title(tree, page);
    if (page.adds === 'stone') rosettaStone(tree);
  };
}
