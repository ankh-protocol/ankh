// What the site says of a piece of an example when it's pointed at or tapped,
// and its HTML.

import type { Element, ElementContent } from 'hast';
import { toHtml } from 'hast-util-to-html';
import { h } from 'hastscript';
import type { Paragraph } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toHast } from 'mdast-util-to-hast';
import { visit } from 'unist-util-visit';
import { resolveLink } from '../site';
import type { Part } from './anatomy';

export interface Tip {
  /** What it is of, as it's written: a member's name, or a value. */
  name: string;
  /** Whether `name` is words of the site's own, not what's written. */
  prose?: boolean;
  /** What it holds, in a few words. */
  type?: string;
  /** What it is, in Markdown. */
  words?: string;
  /** The file that `words` are from, which its links are relative to. */
  from?: string;
  /** What this one is, in Markdown with links from the repository's root. */
  note?: string;
  /** Its parts, if it's a string that has some. */
  parts?: Part[];
  /** The section that defines it, as `02 §2.1` or a path of the repository with a heading's anchor. */
  at?: string;
}

/** Where a section is on the site, and what to call it. */
export type Sections = (at: string) => { label: string; href: string };

/** Markdown of one paragraph, as HTML's elements. */
function inline(markdown: string, from: string): ElementContent[] {
  const paragraph = fromMarkdown(markdown).children[0] as Paragraph | undefined;
  if (!paragraph) return [];
  const tree = toHast(paragraph) as Element;
  visit(tree, 'element', (node, index, parent) => {
    if (node.tagName !== 'a' || !parent) return;
    const href = resolveLink(String(node.properties.href), from);
    if (href === null) {
      parent.children.splice(index!, 1, ...node.children);
      return index;
    }
    // One to the page's own heading is to it from any page.
    node.properties.href = href.startsWith('#') ? `${resolveLink(from, '')}${href}` : href;
  });
  return tree.children;
}

export function renderTip(tip: Tip, sections: Sections): string {
  const more = tip.at ? sections(tip.at) : undefined;
  const parts = tip.parts?.filter((p) => p.tip);
  return toHtml([
    h('p', { className: ['tip-head'] }, [
      tip.prose ? h('strong', inline(tip.name, '')) : h('code', tip.name.length > 96 ? `${tip.name.slice(0, 40)}…${tip.name.slice(-8)}` : tip.name),
      tip.type ? h('span', { className: ['tip-type'] }, tip.type) : null,
    ]),
    tip.words ? h('p', inline(tip.words, tip.from ?? '')) : null,
    tip.note ? h('p', { className: ['tip-note'] }, inline(tip.note, '')) : null,
    parts?.length
      ? h(
          'dl',
          parts.flatMap((p, i) => [h('dt', { className: [`part-${i % 6}`] }, shorten(p.text)), h('dd', inline(p.tip!.name, ''))]),
        )
      : null,
    more ? h('a', { className: ['tip-more'], href: more.href }, more.label) : null,
  ].filter((x) => x !== null));
}

const shorten = (s: string) => (s.length > (s.includes('…') ? 32 : 18) ? `${s.slice(0, 8)}…${s.slice(-6)}` : s || '""');
