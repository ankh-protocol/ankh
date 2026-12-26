// The search index: every page cut into its sections, one per heading, with
// the section's text, which the search box (scripts/search.ts) fetches from
// /search.json the first time it's used.

import type { Element, ElementContent, Root, RootContent } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import type { Page } from './site';

export interface Section {
  /** The page's name. */
  page: string;
  /** The section's heading, with its number; empty for the text before the first. */
  heading: string;
  /** The page's path, with the heading's id. */
  url: string;
  /** Its text, with whitespace collapsed. */
  text: string;
}

const isHeading = (node: Element) => /^h[1-4]$/.test(node.tagName) && typeof node.properties.id === 'string';

const classes = (node: Element) => {
  const c = node.properties.className;
  return Array.isArray(c) ? c.map(String) : [];
};

/** Text that isn't read: heading anchors, copy buttons, what's above a title, what's carved, drawings of examples, and moving pictures. */
const skip = (node: Element) => node.tagName === 'button' || (node.tagName === 'a' && classes(node).includes('anchor')) || classes(node).some((c) => c === 'title-sign' || c === 'eyebrow' || c === 'card-sign' || c === 'rosetta-stone' || c === 'preview' || c === 'story');

/** Text of the nodes, with block elements set apart by spaces. */
function textOf(nodes: (RootContent | ElementContent)[], out: string[] = []): string[] {
  for (const node of nodes) {
    if (node.type === 'text') out.push(node.value);
    else if (node.type === 'element' && !skip(node)) {
      textOf(node.children, out);
      // The overview's cards are links of spans set out as blocks.
      if (!/^(a|code|em|strong|span|sup|sub|b|i)$/.test(node.tagName) || classes(node).some((c) => c.startsWith('card')))
        out.push(' ');
    }
  }
  return out;
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** A page's sections, from its rendered HTML. */
export function sections(page: Page, name: string, html: string): Section[] {
  const out: Section[] = [];
  let heading = '';
  let url = page.path;
  let body: string[] = [];
  const flush = () => {
    const text = clean(body.join(''));
    if (heading || text) out.push({ page: name, heading, url, text });
  };
  // Headings are at the top level, except the page's title, in a header with its sign.
  const visit = (nodes: (RootContent | ElementContent)[]) => {
    for (const node of nodes) {
      if (node.type === 'element' && isHeading(node)) {
        flush();
        heading = node.tagName === 'h1' ? '' : clean(textOf(node.children).join(''));
        url = node.tagName === 'h1' ? page.path : `${page.path}#${node.properties.id}`;
        body = [];
      } else if (node.type === 'element' && node.tagName === 'header') visit(node.children);
      else textOf([node], body);
    }
  };
  visit((fromHtml(html, { fragment: true }) as Root).children);
  flush();
  return out;
}
