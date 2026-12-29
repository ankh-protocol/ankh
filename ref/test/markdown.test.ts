// What a client shows of Markdown (kinds/fields.md#markdown), against vectors/markdown.json.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Root } from 'mdast';
import { parseMarkdown } from '../scripts/parse-markdown.ts';
import { type Shown, shownMarkdown } from '../src/markdown.ts';
import type { Body } from '../src/record.ts';

const v = JSON.parse(readFileSync(new URL('../vectors/markdown.json', import.meta.url), 'utf8')) as { cases: { name: string; body: Body; expected: Shown[] }[] };

const show = (content: string, body: Body = {}) => shownMarkdown(parseMarkdown(content), body);
/** All the words of what's shown, a line break being one. */
const words = (nodes: Shown[]): string => nodes.map((n) => ('text' in n ? n.text : 'children' in n ? words(n.children) : n.type === 'line-break' ? '\n' : '')).join('');

test('texts in Markdown are shown as the vectors say', () => {
  for (const { name, body, expected } of v.cases) assert.deepEqual(show(body.content as string, body), expected, name);
});

test('HTML is text, every character of it, whichever of CommonMark\'s sorts of block it is (kinds/fields.md#html)', () => {
  for (const html of ['<script>\nx\n\ny\n</script>', '<!-- a\n\nb -->', '<?php\n\necho 1 ?>', '<!DOCTYPE html>', '<![CDATA[\n\n*x* ]]>', '<table>\n  <tr>', '<x-y a="1">\n*x*', '<svg/onload=alert(1)>', '<style>\n* { display: none }\n</style>']) {
    assert.equal(words(show(html)), html);
  }
  for (const html of ['<br>', '<img src=x onerror="alert(1)">', '<!-- x -->', '</p>', '<?x?>', '<a href="javascript:alert(1)">']) {
    assert.deepEqual(show(`a ${html} b`), [{ type: 'paragraph', children: [{ type: 'text', text: `a ${html} b` }] }]);
  }
});

test('a scheme can\'t be hidden from the list of those a link may have (kinds/fields.md#links)', () => {
  for (const to of ['javascript:x', 'JAVASCRIPT:x', 'java&#115;cript:x', '<java\tscript:x>', '&#1;javascript:x', '&#32;javascript:x', 'javascript&colon;x', 'vbscript:x', 'blob:https://x.example/1', 'intent:x', 'https:']) {
    assert.ok(!JSON.stringify(show(`[a](${to}) ![b](${to})`)).includes('"link"'), to);
  }
});

test('a tree with what isn\'t in this Markdown is refused, as its parser has more turned on than it may', () => {
  const tree = { type: 'root', children: [{ type: 'footnoteDefinition', identifier: '1', children: [] }] } as Root;
  assert.throws(() => shownMarkdown(tree, {}), /footnoteDefinition isn't in the Markdown/);
});
