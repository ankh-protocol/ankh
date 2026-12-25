// The Markdown pipeline's own steps, as remark and rehype plugins on the
// syntax trees (astro.config.mjs puts them in order):
//
// - remarkLinks: links between the repository's files become links between
//   pages, and links to files with no page become their text.
// - rehypeCode: code blocks in a frame with their language and a copy button,
//   and pairs in a <div class="rosetta"> labelled Nostr and Ankh.
// - rehypeProse: tables in a scrolling wrapper, section numbers and links on
//   headings, RFC 2119 key words in small caps.
// - rehypeChapters: the overview's hero and cards, and above other titles,
//   the spec chapter's number, or the part of the site a page is in.

import { relative, sep } from 'node:path';
import type { Element, ElementContent, Root, RootContent } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { toString } from 'hast-util-to-string';
import { h } from 'hastscript';
import type { Link, Root as MdRoot } from 'mdast';
import { SKIP, visit } from 'unist-util-visit';
import type { VFile } from 'vfile';
import { ANKH, ICONS } from './icons';
import { chapter, pages, resolveLink, STATUS } from './site';

/** The file being rendered, relative to the repository root, with forward slashes. */
const srcOf = (file: VFile, root: string) => (file.path ? relative(root, file.path).split(sep).join('/') : '');

const classes = (node: Element): string[] => {
  const c = node.properties.className;
  return Array.isArray(c) ? c.map(String) : typeof c === 'string' ? (c as string).split(' ') : [];
};

const hasClass = (node: RootContent | ElementContent, name: string): node is Element =>
  node.type === 'element' && classes(node).includes(name);

const svg = (markup: string) => fromHtml(markup, { fragment: true }).children[0] as Element;

/** Links between the repository's Markdown become links between the site's pages. */
export function remarkLinks({ root }: { root: string }) {
  return (tree: MdRoot, file: VFile) => {
    const src = srcOf(file, root);
    visit(tree, 'link', (node: Link, index, parent) => {
      const to = resolveLink(node.url, src);
      if (to === null) {
        console.warn(`${src}: no page for ${node.url} (rendered as text)`);
        parent!.children.splice(index!, 1, ...node.children);
        return [SKIP, index!];
      }
      node.url = to;
      if (/^https?:/.test(to)) node.data = { ...node.data, hProperties: { rel: ['noopener'] } };
    });
  };
}

const LANG_LABELS: Record<string, string> = { sh: 'Shell', bash: 'Shell', shell: 'Shell' };

/** Wraps each code block in a frame with what it shows, or its language, and a copy button, and labels rosetta pairs. */
export function rehypeCode() {
  return (tree: Root) => {
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'pre' || !parent || index === undefined) return;
      const code = node.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code');
      const lang = code && classes(code).find((c) => c.startsWith('language-'))?.slice('language-'.length);
      // An example's label is what it shows, and what that's sent as (explain/blocks.ts).
      const [label, sent] = code?.properties.dataLabel ? String(code.properties.dataLabel).split('\n') : [(lang && LANG_LABELS[lang]) ?? ''];
      if (code) delete code.properties.dataLabel;
      parent.children[index] = h('div', { className: label ? ['code'] : ['code', 'plain'] }, [
        h('div', { className: ['code-head'] }, [
          h('span', sent ? [label, ' ', h('em', sent)] : label),
          h('button', { type: 'button', className: ['copy'], ariaLabel: 'Copy code' }, 'Copy'),
        ]),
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
        const span = (block.children[0] as Element).children[0] as Element;
        const [lang] = toString(span).split(' ');
        span.children = [{ type: 'text', value: i === 0 ? 'Nostr' : 'Ankh' }];
        if (lang) span.children.push({ type: 'text', value: ' ' }, h('em', lang === 'Nostr' ? 'Event' : lang));
      });
      return SKIP;
    });
  };
}

const KEYWORDS = /\b(MUST NOT|MUST|SHOULD NOT|SHOULD|MAY|REQUIRED|OPTIONAL)\b/;

/** Wraps tables to scroll, decorates section headings, and sets RFC 2119 key words in small caps. */
export function rehypeProse() {
  return (tree: Root) => {
    visit(tree, 'element', (node, index, parent) => {
      if (!parent || index === undefined) return;
      if (node.tagName === 'table') {
        parent.children[index] = h('div', { className: ['table-wrap'] }, [node]);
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

/** The README's tables of documents as grids of cards. */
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
      return [
        h('a', { className: ['card'], href: link.properties.href }, [
          num && h('span', { className: ['card-num'] }, num),
          h('span', { className: ['card-title'] }, name),
          h('span', { className: ['card-text'] }, covers.children),
        ]),
      ];
    });
    parent.children[index] = h('div', { className: ['cards'] }, cards);
    return SKIP;
  });
}

/** The overview opens with a hero made from everything before its first section. */
function hero(tree: Root) {
  const split = tree.children.findIndex((n) => n.type === 'element' && n.tagName === 'h2');
  const intro = tree.children.slice(0, split) as ElementContent[];
  const elements = intro.filter((n): n is Element => n.type === 'element');
  const h1 = elements.find((n) => n.tagName === 'h1');
  // The line in italics right after the title.
  const next = h1 && elements[elements.indexOf(h1) + 1];
  const em = next?.tagName === 'p' && next.children.filter((c) => c.type !== 'text' || c.value.trim());
  const tagline = em && em.length === 1 && em[0].type === 'element' && em[0].tagName === 'em' ? next : undefined;
  const note = elements.find((n) => n.tagName === 'blockquote');
  const lede = intro.filter((n) => n !== h1 && n !== tagline && n !== note);
  const first = pages.find((p) => p.src.startsWith('spec/'))!;
  const header = h('header', { className: ['hero'] }, [
    h('div', { className: ['hero-mark'] }, [svg(ANKH)]),
    h('p', { className: ['eyebrow'] }, [h('span', { className: ['pill'] }, STATUS), ' Specification']),
    h('h1', h1?.children ?? []),
    tagline ? h('p', { className: ['tagline'] }, (tagline.children.find((c) => c.type === 'element') as Element).children) : null,
    h('div', { className: ['lede'] }, lede),
    h('div', { className: ['actions'] }, [
      h('a', { className: ['button', 'primary'], href: first.path }, ['Read the specification ', svg(ICONS.arrow)]),
      h('a', { className: ['button'], href: '/walkthrough/' }, 'A post, end to end'),
      h('a', { className: ['button'], href: '/kinds/' }, 'All kinds'),
    ]),
    note ? h('div', { className: ['hero-note'] }, note.children) : null,
  ]);
  tree.children.splice(0, split, header, { type: 'text', value: '\n' });
}

/** Pages of kinds show that they are above the title. */
function kindTitle(tree: Root) {
  const index = tree.children.findIndex((n) => n.type === 'element' && n.tagName === 'h1');
  tree.children.splice(index, 0, h('p', { className: ['eyebrow'] }, 'Kinds'), { type: 'text', value: '\n' });
}

/** Spec chapters show their number above the title. */
function chapterTitle(tree: Root) {
  const index = tree.children.findIndex((n) => n.type === 'element' && n.tagName === 'h1');
  const h1 = tree.children[index] as Element | undefined;
  const text = h1?.children[0];
  const m = text?.type === 'text' ? /^(\d{2}) /.exec(text.value) : null;
  if (!h1 || !m || text?.type !== 'text') return;
  text.value = text.value.slice(m[0].length);
  tree.children.splice(index, 0, h('p', { className: ['eyebrow'] }, `Protocol · Chapter ${m[1]}`), {
    type: 'text',
    value: '\n',
  });
}

/** The overview's hero and cards, and spec chapters' numbers. */
export function rehypeChapters({ root }: { root: string }) {
  return (tree: Root, file: VFile) => {
    const src = srcOf(file, root);
    if (src === 'README.md') {
      chapterCards(tree);
      hero(tree);
    } else if (src.startsWith('kinds/')) kindTitle(tree);
    else chapterTitle(tree);
  };
}
