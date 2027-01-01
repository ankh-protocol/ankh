import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compilePattern, isPattern } from '../src/iregexp.ts';

const err = (pattern: string) => {
  try {
    compilePattern(pattern);
  } catch (e) {
    return (e as Error).message;
  }
  return 'no error';
};
const matches = (pattern: string, s: string) => compilePattern(pattern).matches(s);

test('patterns are I-Regexps: what RFC 9485\'s grammar allows', () => {
  for (const p of [
    'a',
    '[a-z0-9]+(-[a-z0-9]+)*',
    '[0-9a-f]{40}',
    'a|b|',
    '()',
    '(a|)',
    'a{0}',
    'a{2,}',
    'a{2,5}',
    'a{007}',
    '[-a]',
    '[a-]',
    '[-]',
    '[--]',
    '[^-]',
    '[^^]',
    '[a-z-]',
    '[\\-\\[\\]\\\\]',
    '[\\n-\\r]',
    '\\p{L}\\P{Nd}[\\p{Lu}\\p{Zs}]',
    '\\(\\)\\*\\+\\-\\.\\?\\[\\\\\\]\\^\\{\\|\\}\\n\\r\\t',
    '^$,/',
    'é🦀',
    '.*',
    '(a+)+b',
    '(a{256})*',
    'a{3}b{4}c{248,}',
    '.{0,256}',
    '(){256}',
  ]) {
    assert.equal(err(p), 'no error', p);
    assert.ok(isPattern(p), p);
  }
});

test('anything else is refused, with where and why', () => {
  const refused: [string, RegExp][] = [
    ['\\d', /\\d isn't an I-Regexp escape/],
    ['\\w+', /\\w isn't an I-Regexp escape/],
    ['\\s', /\\s isn't an I-Regexp escape/],
    ['\\b', /isn't an I-Regexp escape/],
    ['\\u0041', /isn't an I-Regexp escape/],
    ['a\\', /\\ isn't an I-Regexp escape/],
    ['[^]', /\[\^\] isn't allowed/],
    ['[]', /must be escaped in a character class/],
    ['[a', /must be escaped|expected "\]"/],
    ['[[]', /"\[" must be escaped/],
    ['[a-b-c]', /a - in a character class is first, last or in a range/],
    ['[z-a]', /ends before it starts/],
    ['[a-\\p{L}]', /a category can't be part of a range/],
    ['[a-[b]', /"\[" must be escaped/],
    ['\\p{Xx}', /isn't a Unicode general category/],
    ['\\p{IsBasicLatin}', /isn't a Unicode general category/],
    ['\\p{Lc}', /isn't a Unicode general category/],
    ['\\pL', /expected "\{"/],
    ['(a', /expected "\)"/],
    ['a)', /unexpected "\)"/],
    ['*a', /unexpected "\*"/],
    ['a**', /unexpected "\*"/],
    ['a+?', /unexpected "\?"/],
    ['a{,3}', /expected a number/],
    ['a{3', /expected "\}"/],
    ['a{3,2}', /smaller than its first/],
    ['{', /unexpected "\{"/],
    ['a}', /unexpected "\}"/],
    [']', /unexpected "\]"/],
    ['(?:a)', /unexpected "\?"/],
    ['a{257}', /it has 257 atoms, more than 256/],
    ['a{0,257}', /it has 257 atoms, more than 256/],
    ['a{256,}', /it has 257 atoms/],
    ['a{99999999999999999999}', /it has billions of atoms/],
    ['.{0,256}a', /it has 257 atoms/],
    ['(.{0,256})?', /no error/],
    ['(.{0,256}){0,1}', /can't quantify one inside it/],
    ['(.{0,256})'.repeat(2), /it has 512 atoms/],
    ['(.*){257}', /it has 257 atoms/],
    ['(ab|cd){0,64}', /no error/],
    ['(ab|cd){0,65}', /it has 260 atoms/],
    ['[a-z]{254}(x|)', /no error/],
    ['[a-z]{254}(x|y)', /no error/],
    ['[a-z]{255}(x|y)', /it has 257 atoms/],
    ['(){300}', /it has 300 atoms/],
    ['(){99999999999999999999}', /it has billions of atoms/],
    ['((((()))))', /no error/],
    ['a{3,2}', /smaller than its first/],
    ['a{99999999999999999999,1}', /smaller than its first/],
    ['(){5,4}', /smaller than its first/],
    ['(a{2}){3}', /can't quantify one inside it/],
    ['(b(a{2}|c)*){3,}', /can't quantify one inside it/],
    ['x'.repeat(257), /more than 256 characters/],
  ];
  for (const [p, re] of refused) assert.match(err(p), re, p);
  assert.equal(err('🦀'.repeat(256)), 'no error', '256 characters, counted as code points');
  assert.match(err('🦀'.repeat(257)), /more than 256 characters/);
  assert.match(err('a{1}'.repeat(2)), /no error/, 'range quantifiers side by side are fine');
  assert.match(err('[z-a]'), /^invalid: pattern: .* at character 2$/);
});

test('written out, a pattern has at most 256 atoms', () => {
  const atoms = (p: string) => compilePattern(p).atoms;
  assert.equal(atoms('a'), 1);
  assert.equal(atoms('[a-z]'), 1);
  assert.equal(atoms('\\p{L}'), 1);
  assert.equal(atoms('abc'), 3);
  assert.equal(atoms('a|bc'), 3, 'every branch counts');
  assert.equal(atoms('a?b*c+'), 3);
  assert.equal(atoms('[a-z]{1,64}'), 64);
  assert.equal(atoms('a{5}'), 5);
  assert.equal(atoms('a{5,}'), 6);
  assert.equal(atoms('a{0,7}'), 7);
  assert.equal(atoms('a{0}'), 0);
  assert.equal(atoms('(ab|c){3}'), 9);
  assert.equal(atoms('(a{3}b)*'), 4);
  assert.equal(atoms('[a-z0-9]+(-[a-z0-9]+)*'), 3);
  assert.equal(atoms('[0-9a-f]{40}'), 40);
  assert.equal(atoms('[0-9a-f]{128}'), 128);
  assert.equal(atoms('.{0,256}'), 256, 'the whole budget');
  assert.equal(atoms('()'), 1, 'a group counts at least 1');
  assert.equal(atoms('(){5}'), 5);
  assert.equal(atoms('(|)'), 1);
  assert.equal(atoms('(x){0}'), 0);
  assert.equal(atoms('(ab){2}'), 4);
  assert.equal(matches('(){5}', ''), true);
  assert.equal(matches('(){5}', 'a'), false);
  assert.match(err('.{0,256}a'), /^invalid: pattern: written out, it has 257 atoms, more than 256$/);
});

test('a pattern matches the whole string', () => {
  assert.equal(matches('[a-z0-9]+(-[a-z0-9]+)*', 'why-ankh'), true);
  assert.equal(matches('[a-z0-9]+(-[a-z0-9]+)*', 'Why-ankh'), false);
  assert.equal(matches('[a-z0-9]+(-[a-z0-9]+)*', 'why-'), false);
  assert.equal(matches('b', 'abc'), false, 'anchored at both ends');
  assert.equal(matches('a|bc', 'bc'), true);
  assert.equal(matches('a|bc', 'abc'), false);
  assert.equal(matches('', ''), true);
  assert.equal(matches('a*', ''), true);
  assert.equal(matches('()*', ''), true);
  assert.equal(matches('a{2,3}', 'a'), false);
  assert.equal(matches('a{2,3}', 'aaa'), true);
  assert.equal(matches('a{2,3}', 'aaaa'), false);
  assert.equal(matches('a{2,}', 'a'.repeat(50)), true);
  assert.equal(matches('a{0}b', 'b'), true);
  assert.equal(matches('[0-9a-f]{40}', 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3'), true);
  assert.equal(matches('[0-9a-f]{40}', 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd'), false);
  assert.equal(matches('^a$', '^a$'), true, '^ and $ are ordinary characters');
  assert.equal(matches('[^a-c]+', 'xyz'), true);
  assert.equal(matches('[^a-c]+', 'xbz'), false);
  assert.equal(matches('[-a]+', 'a-a'), true);
  assert.equal(matches('\\.', '.'), true);
  assert.equal(matches('\\.', 'x'), false);
  assert.equal(matches('a\\tb', 'a\tb'), true);
});

test('. matches any character but a line feed or a carriage return, astral ones included', () => {
  assert.equal(matches('.', 'x'), true);
  assert.equal(matches('.', '🦀'), true, 'one character, though two UTF-16 code units');
  assert.equal(matches('..', '🦀'), false);
  assert.equal(matches('.', '\n'), false);
  assert.equal(matches('.', '\r'), false);
  assert.equal(matches('.', '\t'), true);
  assert.equal(matches('.', ' '), true);
  assert.equal(matches('[^a]', '\n'), true, 'a negated class takes line ends');
  assert.equal(matches('a.c', 'a\nc'), false);
  assert.equal(matches('[🦀-🦐]', '🦉'), true);
  assert.equal(matches('[😀-🙏]{3}', '😀😃🙏'), true);
});

test('Unicode categories', () => {
  assert.equal(matches('\\p{Lu}\\p{Ll}+', 'Ånkh'), true);
  assert.equal(matches('\\p{Lu}', 'å'), false);
  assert.equal(matches('\\p{L}+', 'Δέλτα'), true);
  assert.equal(matches('\\p{Nd}+', '٣٤٥'), true, 'Arabic-Indic digits are Nd');
  assert.equal(matches('\\p{N}', 'Ⅻ'), true);
  assert.equal(matches('\\p{Nl}', 'Ⅻ'), true);
  assert.equal(matches('\\p{So}', '🦀'), true, 'an astral symbol');
  assert.equal(matches('\\p{Zs}', ' '), true);
  assert.equal(matches('\\P{L}', 'a'), false);
  assert.equal(matches('\\P{L}', '1'), true);
  assert.equal(matches('[\\p{Lu}0-9]+', 'A1B2'), true);
  assert.equal(matches('[^\\p{L}]', 'a'), false);
  assert.equal(matches('\\p{Cc}', '\n'), true);
  assert.equal(matches('\\p{Pd}', '-'), true);
  assert.equal(matches('\\p{Ps}\\p{Pe}', '()'), true);
  assert.equal(matches('\\p{Pi}\\p{Pf}', '«»'), true);
  assert.equal(matches('\\p{Sc}', '€'), true);
  assert.equal(matches('\\p{Mn}', '́'), true);
  assert.equal(matches('\\p{Cn}', '͸'), true, 'unassigned');
  assert.equal(matches('\\p{Co}', ''), true, 'private use');
});

test('quantifiers on others, and what matches only the empty string, compile fast and match the same', () => {
  const nested = (q: string, n: number) => '('.repeat(n) + 'a' + `)${q}`.repeat(n);
  const t = performance.now();
  for (const q of ['+', '*', '?']) {
    const p = nested(q, 85);
    assert.equal(compilePattern(p).atoms, 1);
    assert.equal(matches(p, ''), q !== '+', p);
    assert.equal(matches(p, 'a'), true, p);
    assert.equal(matches(p, 'aaa'), q !== '?', p);
    assert.equal(matches(p, 'ab'), false, p);
  }
  // Ones that don't merge, as there's something between them.
  const between = '('.repeat(50) + 'a' + 'b?)+'.repeat(40) + ')+'.repeat(10);
  assert.equal(matches(between, 'abab'), true);
  assert.equal(matches(between, 'ba'), false);
  assert.equal(matches(`(${'|'.repeat(240)}){256}`, ''), true);
  assert.equal(matches(`(a${'|'.repeat(240)}){256}`, 'a'.repeat(256)), true);
  assert.ok(performance.now() - t < 1_000);

  // Against JavaScript's own, which is right on strings as short as these.
  const strings = [''];
  for (let i = 0; strings[i]!.length < 6; i++) strings.push(strings[i] + 'a', strings[i] + 'b');
  for (const p of [
    '(a+)+', '(a+)*', '(a+)?', '(a*)+', '(a*)?', '(a?)+', '(a?)*', '(a?)?',
    '(a+){2}', '(a?){2,3}', '(a*){2,}', '(a{2})+', '(a{2,})*', '(a{2,3})?', '(a{2,}b?)+',
    '(a+b?)+', '((ab)+a)+', '((a|b+)+a)*', '(a|)+b', '(|a|)b', '(a||b){2}', '(|)a', '()+a', '(a{0}|b)+', '(a{0}b)*', 'a{0,}b', 'a{1,}b', 'a{3,}', '(()|(a{0}))*',
  ]) {
    const js = new RegExp(`^(?:${p})$`);
    for (const s of strings) assert.equal(matches(p, s), js.test(s), `${p} on ${JSON.stringify(s)}`);
  }
});

test('matching takes time linear in the string, even for patterns that would keep a backtracking engine busy', () => {
  const long = 'a'.repeat(10_000);
  for (const [p, s] of [
    ['(a+)+b', long],
    ['(a|a)*b', long],
    ['(a*)*b', long],
    ['(a|aa)+c', long],
    ['(.*a){20}', long.slice(0, 1_000) + 'b'],
    ['a{0,128}a{128}', long],
  ] as const) {
    const t = performance.now();
    const result = matches(p, s);
    const ms = performance.now() - t;
    assert.ok(ms < 1_000, `${p} took ${Math.round(ms)} ms`);
    assert.equal(typeof result, 'boolean');
  }
  assert.equal(matches('(a+)+b', long), false);
  assert.equal(matches('(a+)+b', long + 'b'), true);
  assert.equal(matches('a{0,128}a{128}', 'a'.repeat(256)), true);
  assert.equal(matches('a{0,128}a{128}', 'a'.repeat(257)), false);
});
