// What a client shows of a text in Markdown (kinds/fields.md#markdown). Parsing
// it is up to a library: what's here takes the tree one makes, in mdast
// (https://github.com/syntax-tree/mdast), of CommonMark with only the four
// extensions named there. Footnotes, which some libraries add, have to be off.

import type { Definition, Nodes, Root } from 'mdast';
import { parseLink } from './address.ts';
import { isObject } from './codec.ts';
import { urlForm } from './kinds.ts';
import type { Body } from './record.ts';

/** The schemes a link may have (kinds/fields.md#links). */
export const LINK_SCHEMES: readonly string[] = ['https', 'http', 'mailto', 'ankh', 'did', 'nostr', 'acct'];

/** A piece of a text as it's shown. Blocks are named as in mdast. `html`, references and definitions are never among them. */
export type Shown =
  | { type: 'text' | 'code-span'; text: string }
  | { type: 'code'; language?: string; text: string }
  | { type: 'line-break' | 'rule' }
  | { type: 'heading'; level: number; children: Shown[] }
  | { type: 'list'; start?: number; children: Shown[] }
  | { type: 'item'; checked?: boolean; children: Shown[] }
  | { type: 'table'; align: (string | null)[]; children: Shown[] }
  | { type: 'paragraph' | 'quote' | 'row' | 'cell' | 'emphasis' | 'strong' | 'strikethrough'; children: Shown[] }
  | { type: 'link'; url: string; children: Shown[] }
  /** A person in `mentions`, by their URI there. */
  | { type: 'mention'; uri: string; children: Shown[] }
  /** The entry of `media` at `index`, shown as its `variant` is. */
  | { type: 'media'; index: number; alt: string };

/** Where a link leads, as a `url` is written, or undefined if it isn't one. */
function linkTo(destination: string): string | undefined {
  const url = urlForm(destination);
  return url !== undefined && LINK_SCHEMES.includes(url.slice(0, url.indexOf(':'))) ? url : undefined;
}

const text = (s: string): Shown => ({ type: 'text', text: s });

/** Text beside text is one, as an HTML tag's is with the words around it. */
function joined(nodes: Shown[]): Shown[] {
  const out: Shown[] = [];
  for (const node of nodes) {
    const last = out.at(-1);
    if (node.type === 'text' && last?.type === 'text') out[out.length - 1] = text(last.text + node.text);
    else if (node.type !== 'text' || node.text) out.push(node);
  }
  return out;
}

/** What a client shows of `content`, given as the tree of it, by the `media` and `mentions` of the body it's in. */
export function shownMarkdown(tree: Root, body: Body): Shown[] {
  const media = (Array.isArray(body.media) ? body.media : []).map((m) => (isObject(m) ? m.url : undefined));
  const mentions: unknown[] = Array.isArray(body.mentions) ? body.mentions : [];

  // Of definitions with one label, the first counts, wherever it is.
  const definitions = new Map<string, Definition>();
  const define = (node: Nodes): void => {
    if (node.type === 'definition' && !definitions.has(node.identifier)) definitions.set(node.identifier, node);
    if ('children' in node) node.children.forEach(define);
  };
  define(tree);

  const link = (destination: string, children: Shown[]): Shown[] => {
    const url = linkTo(destination);
    if (url === undefined) return children;
    // A link to a person may say where to find them (02 §5.3), which their URI doesn't.
    const uri = parseLink(url)?.uri ?? url;
    return [mentions.includes(uri) ? { type: 'mention', uri, children } : { type: 'link', url, children }];
  };
  const picture = (destination: string, alt: string, inLink: boolean): Shown[] => {
    const url = urlForm(destination);
    const index = url === undefined ? -1 : media.indexOf(url);
    if (index >= 0) return [{ type: 'media', index, alt }];
    const words = [text(alt || destination)];
    return inLink ? words : link(destination, words);
  };

  const all = (nodes: readonly Nodes[], inLink: boolean): Shown[] => joined(nodes.flatMap((n) => show(n, inLink)));
  const show = (node: Nodes, inLink: boolean): Shown[] => {
    switch (node.type) {
      case 'text':
      case 'html':
        return [text(node.value.replace(/[ \t]*\n[ \t]*/g, ' '))];
      case 'inlineCode':
        return [{ type: 'code-span', text: node.value }];
      case 'break':
        return [{ type: 'line-break' }];
      case 'emphasis':
      case 'strong':
        return [{ type: node.type, children: all(node.children, inLink) }];
      case 'delete':
        return [{ type: 'strikethrough', children: all(node.children, inLink) }];
      case 'link':
        return link(node.url, all(node.children, true));
      case 'linkReference':
        return link(definitions.get(node.identifier)!.url, all(node.children, true));
      case 'image':
        return picture(node.url, node.alt ?? '', inLink);
      case 'imageReference':
        return picture(definitions.get(node.identifier)!.url, node.alt ?? '', inLink);
      case 'paragraph':
        return [{ type: 'paragraph', children: all(node.children, false) }];
      case 'heading':
        return [{ type: 'heading', level: node.depth, children: all(node.children, false) }];
      case 'thematicBreak':
        return [{ type: 'rule' }];
      case 'code':
        return [{ type: 'code', ...(node.lang ? { language: node.lang } : {}), text: node.value }];
      case 'blockquote':
        return [{ type: 'quote', children: blocks(node.children) }];
      case 'list':
        return [{ type: 'list', ...(node.ordered ? { start: node.start ?? 1 } : {}), children: all(node.children, false) }];
      case 'listItem':
        return [{ type: 'item', ...(typeof node.checked === 'boolean' ? { checked: node.checked } : {}), children: blocks(node.children) }];
      case 'table':
        return [{ type: 'table', align: node.align ?? [], children: all(node.children, false) }];
      case 'tableRow':
        return [{ type: 'row', children: all(node.children, false) }];
      case 'tableCell':
        return [{ type: 'cell', children: all(node.children, false) }];
      case 'definition':
        return [];
      default:
        throw new Error(`${node.type} isn't in the Markdown of kinds/fields.md#markdown: turn it off in the parser`);
    }
  };
  // HTML that's a block of its own is a paragraph, with the lines it has.
  const source = (value: string): Shown => ({ type: 'paragraph', children: joined(value.split('\n').flatMap((line, i): Shown[] => (i ? [{ type: 'line-break' }, text(line)] : [text(line)]))) });
  const blocks = (nodes: readonly Nodes[]): Shown[] => nodes.flatMap((n) => (n.type === 'html' ? [source(n.value)] : show(n, false)));
  return blocks(tree.children);
}
