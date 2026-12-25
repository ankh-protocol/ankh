// Reads the JSON of the text's examples, which isn't always JSON: they leave
// things out as `…`, name them as `<post>`, show members without the object
// around them, or several values one after another. Every token keeps its
// place, so an example is shown exactly as it's written.

export type TokenType = 'punctuation' | 'key' | 'string' | 'number' | 'literal' | 'placeholder' | 'ellipsis';

export interface Token {
  type: TokenType;
  start: number;
  end: number;
  text: string;
}

export interface Member {
  key: Token;
  name: string;
  value: Value | undefined;
}

export type Value =
  | { type: 'object'; members: Member[] }
  | { type: 'array'; items: Value[] }
  | { type: 'scalar'; token: Token; value: string | number | boolean | null }
  /** Something the example names and doesn't show: `<post>`. */
  | { type: 'placeholder'; token: Token; name: string };

const TOKEN = /\s+|"(?:[^"\\\n]|\\.)*"|-?\d+(?:\.\d+)?|\b(?:true|false|null)\b|<[^<>\n]+>|…|[{}[\],:]/y;

function tokenize(source: string): Token[] {
  const out: Token[] = [];
  let at = 0;
  while (at < source.length) {
    TOKEN.lastIndex = at;
    const text = TOKEN.exec(source)?.[0];
    if (text === undefined) throw new Error(`can't read ${JSON.stringify(source.slice(at, at + 40))}`);
    const type: TokenType | null = /^\s/.test(text)
      ? null
      : text[0] === '"'
        ? 'string'
        : text[0] === '<'
          ? 'placeholder'
          : text === '…'
            ? 'ellipsis'
            : /^[-\d]/.test(text)
              ? 'number'
              : /^[a-z]/.test(text)
                ? 'literal'
                : 'punctuation';
    if (type) out.push({ type, start: at, end: at + text.length, text });
    at += text.length;
  }
  return out;
}

/** Reads an example: its tokens, and the values in it, one after another. Throws if it's none. */
export function parse(source: string): { tokens: Token[]; values: Value[] } {
  const tokens = tokenize(source);
  let i = 0;
  const is = (text: string) => tokens[i]?.type === 'punctuation' && tokens[i]!.text === text;
  const expect = (text: string) => {
    if (!is(text)) throw new Error(`expected ${text}, not ${tokens[i]?.text ?? 'the end'}`);
    i++;
  };

  function member(): Member {
    const key = tokens[i++]!;
    if (key.type !== 'string') throw new Error(`expected a member, not ${key.text}`);
    key.type = 'key';
    expect(':');
    return { key, name: JSON.parse(key.text), value: value() };
  }

  /** What's between two brackets, commas or none between, without what's left out. */
  function until<T>(end: string | null, read: () => T): T[] {
    const out: T[] = [];
    while (i < tokens.length && !(end && is(end))) {
      if (tokens[i]!.type === 'ellipsis' || is(',')) i++;
      else out.push(read());
    }
    if (end) expect(end);
    return out;
  }

  function value(): Value | undefined {
    const t = tokens[i++];
    if (!t) throw new Error('expected a value, not the end');
    if (t.text === '{') return { type: 'object', members: until('}', member) };
    if (t.text === '[') return { type: 'array', items: until(']', value).filter((v) => v !== undefined) };
    if (t.type === 'ellipsis') return undefined;
    if (t.type === 'placeholder') return { type: 'placeholder', token: t, name: t.text.slice(1, -1) };
    if (t.type === 'punctuation') throw new Error(`expected a value, not ${t.text}`);
    const v = JSON.parse(t.text);
    // A placeholder may be in quotes, so that the example is JSON.
    const name = typeof v === 'string' ? /^<([^<>]+)>$/.exec(v)?.[1] : undefined;
    return name === undefined ? { type: 'scalar', token: t, value: v } : { type: 'placeholder', token: t, name };
  }

  const fragment = tokens[0]?.type === 'string' && tokens[1]?.text === ':';
  const values: Value[] = fragment ? [{ type: 'object', members: until(null, member) }] : until(null, value).filter((v) => v !== undefined);
  return { tokens, values };
}

/** A value as JSON has it, what's named or left out being absent or its name. */
export function toJson(v: Value | undefined): unknown {
  if (!v) return undefined;
  if (v.type === 'object') return Object.fromEntries(v.members.map((m) => [m.name, toJson(m.value)]));
  if (v.type === 'array') return v.items.map(toJson);
  return v.type === 'scalar' ? v.value : `<${v.name}>`;
}

/** A member's value, if the value is an object that has it. */
export const memberOf = (v: Value | undefined, name: string): Value | undefined =>
  v?.type === 'object' ? v.members.find((m) => m.name === name)?.value : undefined;
