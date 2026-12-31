// The Markdown pipeline's steps for the text's examples. A code block says
// what it shows after its language (```json record), or by it if it's a form
// of the protocol's own (```identity). Such a block is coloured here, and each
// piece of it that something can be said of has a `data-tip`, the place of its
// tip in the page's list. The list isn't in the page, whose text stays what
// the Markdown has: it's at /tips/<page>.json, for scripts/tips.ts to show.

import { relative, sep } from 'node:path';
import type { Element, ElementContent, Root } from 'hast';
import { toString } from 'hast-util-to-string';
import { h } from 'hastscript';
import type { Code, Root as MdRoot } from 'mdast';
import { SKIP, visit } from 'unist-util-visit';
import type { VFile } from 'vfile';
import { kindOf } from '../kinds';
import { anatomy } from './anatomy';
import { type Definition, type Docs, docsOf } from './docs';
import { Explainer } from './explain';
import { memberOf, parse, type Token, toJson, type Value } from './json';
import { FORMS, formLabel, httpLabel, jsonLabel, type Label } from './label';
import { pathsOf, preview } from './preview';
import { renderTip, type Tip } from './tip';

/** What stands above a block, which rehypeCode puts there. */
export interface Head {
  tone: string;
  children: ElementContent[];
  /** The kind it defines, if it's the whole definition of one that the site serves. */
  kind?: { id: string; name: string };
}

declare module 'hast' {
  interface ElementData {
    head?: Head;
  }
}

/** Keeps what a block says it shows, which would be lost on the way to HTML. */
export function remarkExamples() {
  return (tree: MdRoot) => {
    visit(tree, 'code', (node: Code) => {
      const type = node.lang && node.lang in FORMS ? node.lang : node.meta;
      if (type) node.data = { ...node.data, hProperties: { dataExample: type } };
    });
  };
}

const TOKEN_CLASS: Record<Token['type'], string> = {
  key: 'hljs-attr',
  string: 'hljs-string',
  number: 'hljs-number',
  literal: 'hljs-literal',
  punctuation: 'hljs-punctuation',
  placeholder: 'hljs-variable',
  ellipsis: 'hljs-comment',
};

/** What the names in the notation of 05 and 06 mean. */
const NOTATION: [RegExp, Tip][] = [
  [/HKDF-SHA256/, { name: 'HKDF-SHA256', type: 'function', words: 'Makes a new key from a secret, `ikm`. A different `info` gives a different key ([RFC 5869](https://www.rfc-editor.org/rfc/rfc5869)).' }],
  [/ChaCha20-Poly1305\.Seal/, { name: 'ChaCha20-Poly1305.Seal', type: 'function', words: 'Encrypts with a key and a nonce of 12 bytes, and adds a tag of 16 that shows any change.', at: '06 §2' }],
  [/\bencrypt(?=\()/, { name: 'encrypt', type: 'function', words: 'Encrypts one message, with a key made for it alone.', at: '06 §2' }],
  [/ML-KEM(-1024)?\.\w+/, { name: 'ML-KEM-1024', type: 'algorithm', words: 'Post-quantum agreement on a secret, for encryption keys.', at: '05 §4' }],
  [/SLH-DSA\.\w+/, { name: 'SLH-DSA', type: 'algorithm', words: 'Signatures that rest on hashes alone, for root keys.', at: '05 §4' }],
  [/SHA-256/, { name: 'SHA-256', type: 'function', words: 'A hash of 32 bytes.', at: '05 §2' }],
  [/UTF-8/, { name: 'UTF-8', type: 'function', words: 'The text as bytes.' }],
  [/base64url(?=[(<])/, { name: 'base64url', type: 'function', words: 'Bytes as text, 6 bits a character, without padding.', at: '05 §3' }],
  [/base32(?=\()/, { name: 'base32', type: 'function', words: 'Bytes as text, 5 bits a character, in lowercase.', at: '05 §2' }],
  [/varint(?=\()/, { name: 'varint', type: 'function', words: 'A number in as few bytes as it takes, 7 bits in each.', at: '05 §2' }],
  [/\bseal(?=\()/, { name: 'seal', type: 'function', words: 'Encrypts to an encryption key, so that only who has its secret half can open it.', at: '06 §2' }],
  [/\bbox(?=\()/, { name: 'box', type: 'function', words: 'Encrypts with a key that both sides have.', at: '06 §2' }],
  [/\bD(?=\()/, { name: 'D', type: 'function', words: 'The CID of some JSON in canonical form.', at: '05 §2' }],
  [/\bC(?=\()/, { name: 'C', type: 'function', words: 'The canonical form of some JSON: the one way to write it, so that its hash is always the same.', at: '05 §1' }],
  [/‖/, { name: '‖', words: 'Joins bytes, one after the other.' }],
  [/\baad\b/, { name: 'aad', type: 'bytes', words: 'What’s authenticated beside the message, and not sent with it: both sides must have the same, or it doesn’t open.', at: '06 §2' }],
  [/"ankh\/v1\/[^"]*"/, { name: 'Context', prose: true, type: 'string', words: 'What this use of the key is for, so that no other use gives the same bytes.', at: '05 §6' }],
];

const HEADERS: Record<string, Tip> = {
  authorization: { name: 'Authorization', type: 'header', words: 'Who the request is from: a token, after its scheme’s name.', at: '09 §2' },
  'www-authenticate': { name: 'WWW-Authenticate', type: 'header', words: 'What the service asks for: its `url`, and where to send key records.', at: '09 §5' },
  'ankh-challenge': { name: 'Ankh-Challenge', type: 'header', words: 'A challenge offered early, by the URL of its page.', at: '10 §2' },
  location: { name: 'Location', type: 'header', words: 'The query for the stored record, by its id.', at: '07 §2' },
  etag: { name: 'ETag', type: 'header', words: 'The version of the answer, for `If-None-Match`. A definition’s is its kind.', at: '07 §1.5' },
  'cache-control': { name: 'Cache-Control', type: 'header', words: 'How long caches may keep the answer.', at: '07 §1.5' },
  'content-type': { name: 'Content-Type', type: 'header', words: 'What the body is.', at: '07 §1.3' },
  'content-encoding': { name: 'Content-Encoding', type: 'header', words: 'How the body is encoded.' },
  ttl: { name: 'TTL', type: 'header', words: 'How long the push service keeps the push, in seconds: 3 days.', at: '13 §3.2' },
  urgency: { name: 'Urgency', type: 'header', words: 'That the push is worth waking the device for.', at: '13 §3.2' },
};

const EVENTS: Record<string, string> = {
  record: 'A record that matches.',
  included: 'A record that the query’s `include` finds.',
  incomplete: 'The record that follows has more to include than the relay’s limits allow.',
  live: 'Stored records are done: what follows is new.',
  gone: 'A record that matched was deleted, or replaced by a version that doesn’t match.',
  closed: 'The relay ended the stream.',
};

/** The tips of a page, each once, and the pieces of its blocks. */
class Page {
  readonly html: string[] = [];
  private readonly places = new Map<string, number>();
  readonly docs: Docs;
  private readonly definitions: ReadonlyMap<string, Definition>;
  readonly unexplained: string[] = [];

  constructor(docs: Docs, definitions: ReadonlyMap<string, Definition>) {
    this.docs = docs;
    this.definitions = definitions;
  }

  /** A tip's place in the page's list. */
  readonly place = (tip: Tip): number => {
    const html = renderTip(tip, this.docs.sections);
    let place = this.places.get(html);
    if (place === undefined) {
      place = this.html.push(html) - 1;
      this.places.set(html, place);
    }
    return place;
  };

  /** Text, and what's said of it, if anything. `field` is the path of what it names or is, if a drawing shows it. */
  piece(text: string, className: string | undefined, tip: Tip | undefined, field?: string): ElementContent {
    if (!className && !tip) return { type: 'text', value: text };
    return h('span', { className: className ? [className] : undefined, dataTip: tip && this.place(tip), dataField: field }, text);
  }

  /** What stands above a block. */
  head(label: Label): ElementContent[] {
    const { name, tip, kind } = label;
    return [this.piece(name, 'code-label', tip), ...(kind ? [{ type: 'text' as const, value: ' ' }, this.piece(kind.name, 'code-kind', kind.tip)] : [])];
  }

  /** JSON, and a drawing of it if it's the example of a kind that the page `src` defines. */
  json(source: string, types: string[], src?: string): { children: ElementContent[]; values: Value[]; drawing?: Element } {
    const { tokens, values } = parse(source);
    const explainer = new Explainer(this.docs, this.definitions);
    for (const v of values) explainer.explain(v, types);
    this.unexplained.push(...explainer.unexplained);
    const kind = types[0] === 'record' && values.length === 1 ? this.drawn(values[0]!, src) : undefined;
    const paths = kind ? pathsOf(values[0]!) : undefined;
    const children: ElementContent[] = [];
    let at = 0;
    for (const t of tokens) {
      if (t.start > at) children.push({ type: 'text', value: source.slice(at, t.start) });
      children.push(this.piece(t.text, TOKEN_CLASS[t.type], explainer.tips.get(t), paths?.get(t)));
      at = t.end;
    }
    children.push({ type: 'text', value: source.slice(at) });
    return { children, values, drawing: kind ? preview(kind, values[0]!, explainer.tips, this.place) : undefined };
  }

  private readonly drawings = new Set<string>();

  /** The kind of a record, if the page defines it and has no drawing of one yet. */
  private drawn(record: Value, src: string | undefined): string | undefined {
    const v = memberOf(record, 'kind');
    const kind = v?.type === 'placeholder' && memberOf(record, 'body') ? this.docs.kinds.get(v.name) : undefined;
    if (!kind || !this.definitions.has(kind.name) || !src || !/^(spec|kinds)\//.test(src) || this.drawings.has(kind.name)) return undefined;
    this.drawings.add(kind.name);
    return kind.name;
  }

  /** HTTP: lines of a request or answer, and a body of JSON. */
  http(source: string, types: string[]): ElementContent[] {
    const body = types.length ? /\n\n(?=\{)/.exec(source) : null;
    const head = body ? source.slice(0, body.index) : source;
    const out = head.split('\n').flatMap((line, i): ElementContent[] => {
      const start: ElementContent[] = i ? [{ type: 'text', value: '\n' }] : [];
      const header = /^([\w-]+)(: )(.*)$/.exec(line);
      if (header) return [...start, this.piece(header[1]!, 'hljs-attr', HEADERS[header[1]!.toLowerCase()]), this.piece(header[2]!, undefined, undefined), { type: 'text', value: header[3]! }];
      const request = /^(GET|POST|DELETE|HTTP\/[\d.]+)( .*)$/.exec(line);
      return request ? [...start, this.piece(request[1]!, 'hljs-keyword', undefined), { type: 'text', value: request[2]! }] : [...start, { type: 'text', value: line }];
    });
    if (!body) return out;
    return [...out, { type: 'text', value: '\n\n' }, ...this.json(source.slice(body.index + 2), types).children];
  }

  stream(source: string): ElementContent[] {
    let event = '';
    return source.split(/(?<=\n)/).flatMap((line): ElementContent[] => {
      const [, name, space, value, end] = /^(event|id|data)(: )(.*)(\n?)$/.exec(line) ?? [];
      if (!name) return [this.piece(line, 'hljs-comment', line.trim() ? { name: 'Comment', prose: true, words: 'A line that means nothing, to show that the stream is still open.', at: '08 §10' } : undefined)];
      if (name === 'event') event = value!;
      const words = { event: 'What kind of message follows.', id: 'Relays send no `id`, and clients ignore it.', data: 'The message, as one line of JSON.' }[name]!;
      return [
        this.piece(name, 'hljs-attr', { name, words, at: '08 §10' }),
        { type: 'text', value: space! },
        ...(name === 'data' ? this.json(value!, [event === 'closed' ? 'error' : 'result']).children : [this.piece(value!, 'hljs-keyword', EVENTS[value!] ? { name: value!, type: 'event', words: EVENTS[value!], at: '08 §10' } : undefined)]),
        { type: 'text', value: end! },
      ];
    });
  }

  notation(source: string): ElementContent[] {
    const all = new RegExp(`<[a-z-]+>|\\bbafkrei[a-z2-7]+|${NOTATION.map(([re]) => re.source).join('|')}|"[^"\\n]*"|(?<=  );.*`, 'g');
    const out: ElementContent[] = [];
    let at = 0;
    for (const m of source.matchAll(all)) {
      const text = m[0];
      if (m.index > at) out.push({ type: 'text', value: source.slice(at, m.index) });
      at = m.index + text.length;
      const kind = this.docs.kinds.get(/^<(.*)>$/.exec(text)?.[1] ?? '');
      if (kind) out.push(this.piece(text, 'hljs-variable', { name: text, type: 'kind', words: `${kind.is}. This stands for the kind’s id.`, at: kind.at }));
      else if (text.startsWith('bafkrei')) out.push(...this.form('cid', text));
      else {
        const tip = NOTATION.find(([re]) => new RegExp(`^(?:${re.source.replace(/\\b|\(\?=.*$/g, '')})$`).test(text))?.[1];
        out.push(this.piece(text, text[0] === '"' ? 'hljs-string' : text[0] === ';' ? 'hljs-comment' : text[0] === '<' ? 'hljs-variable' : tip && text !== '‖' ? 'hljs-keyword' : undefined, tip));
      }
    }
    return [...out, { type: 'text', value: source.slice(at) }];
  }

  /** A string of the protocol's own, coloured by its parts. */
  form(name: string, source: string): ElementContent[] {
    return source.split(/(?<=\n)/).flatMap((line): ElementContent[] => {
      const [, text, end] = /^(.*?)(\s*)$/s.exec(line)!;
      const parts = anatomy(name, text!);
      if (!parts) throw new Error(`no ${name}: ${text}`);
      let i = 0;
      return [...parts.map((p) => this.piece(p.text, p.tip ? `part-${i++ % 6}` : 'hljs-punctuation', p.tip)), { type: 'text' as const, value: end! }];
    });
  }
}

/** Colours and explains the blocks that say what they show. Before other highlighting, which leaves them alone. */
export function rehypeExamples({ root }: { root: string }) {
  return (tree: Root, file: VFile) => {
    const src = file.path ? relative(root, file.path).split(sep).join('/') : '';
    const drawings = new Map<Element, Element>();
    const blocks: [Element, string][] = [];
    const definitions = new Map<string, Definition>();
    visit(tree, 'element', (node) => {
      const type = node.tagName === 'code' && node.properties.dataExample;
      const http = node.tagName === 'code' && [node.properties.className].flat().includes('language-http');
      const json = node.tagName === 'code' && [node.properties.className].flat().includes('language-json');
      if (json && !type) throw new Error(`${file.path}: a JSON block must say what it shows, as \`\`\`json record: ${toString(node).slice(0, 60)}`);
      if (!type && !http) return;
      blocks.push([node, String(type || '')]);
      if (type !== 'definition' || http) return;
      const [value] = parse(toString(node)).values;
      const d = toJson(value) as Definition;
      if (typeof d.name === 'string' && d.body) definitions.set(d.name, d);
    });
    const page = new Page(docsOf(root), definitions);
    for (const [node, type] of blocks) {
      const source = toString(node);
      const language = String([node.properties.className].flat()[0] ?? '').replace('language-', '');
      const types = type.split(' ').filter(Boolean);
      try {
        let label: Label;
        let kind: Head['kind'];
        if (language === 'http') {
          node.children = page.http(source, types);
          label = httpLabel(source);
        } else if (language in FORMS) {
          node.children = language === 'notation' ? page.notation(source) : language === 'stream' ? page.stream(source) : page.form(language, source);
          label = formLabel(page.docs, language);
        } else {
          const { children, values, drawing } = page.json(source, types, src);
          node.children = children;
          if (drawing) drawings.set(node, drawing);
          label = jsonLabel(page.docs, types, values);
          if (type === 'definition') {
            const definition = toJson(values[0]!) as { name: string };
            const id = kindOf(definition, root);
            kind = id === undefined ? undefined : { id, name: definition.name };
          }
        }
        // `no-highlight` is for the highlighter, and the head for rehypeCode, which puts it above the block.
        node.properties = { className: ['hljs', 'no-highlight', `language-${language}`] };
        const head: Head = { tone: label.tone, children: page.head(label), kind };
        node.data = Object.assign(node.data ?? {}, { head }) as Element['data'];
      } catch (e) {
        throw new Error(`${file.path}: in a block of ${type || language}: ${(e as Error).message}\n${source.slice(0, 200)}`, { cause: e });
      }
    }
    visit(tree, 'element', (node, index, parent) => {
      const drawing = node.tagName === 'pre' && drawings.get(node.children[0] as Element);
      if (!drawing) return;
      parent!.children.splice(index!, 0, drawing);
      return [SKIP, index! + 2];
    });
    if (page.unexplained.length) throw new Error(`${file.path}: nothing says what these are: ${[...new Set(page.unexplained)].join(', ')}`);
    // Astro keeps a page's frontmatter with what it renders, which is how the page's tips get to pages/tips.
    const data = file.data as { astro?: { frontmatter?: Record<string, unknown> } };
    if (data.astro?.frontmatter) data.astro.frontmatter.tips = page.html;
  };
}

/** What has colors of its own, or isn't in the text: links, headings, a title's band, blocks and the Rosetta Stone. */
const APART = /^(a|h[1-6]|header|pre)$/;

/**
 * Colours the JSON in a line of text. Nothing says it's JSON, so it's what reads as JSON and has a
 * structure to show: an object, a list or a member. A name or a value alone stays as other code is.
 */
export function rehypeInline() {
  return (tree: Root) => {
    visit(tree, 'element', (node) => {
      if (APART.test(node.tagName) || [node.properties.className].flat().includes('rosetta-stone')) return SKIP;
      if (node.tagName !== 'code') return;
      const source = toString(node);
      let tokens: Token[];
      try {
        tokens = parse(source).tokens;
      } catch {
        return;
      }
      const marks = tokens.filter((t) => t.type === 'punctuation').length;
      if (!marks || marks === tokens.length) return;
      let at = 0;
      node.children = tokens.flatMap((t): ElementContent[] => {
        const space = source.slice(at, t.start);
        at = t.end;
        return [...(space ? [{ type: 'text' as const, value: space }] : []), h('span', { className: [TOKEN_CLASS[t.type]] }, t.text)];
      });
      return SKIP;
    });
  };
}
