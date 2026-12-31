// Says what each name and value in an example is. An example's type, given
// after its language in the Markdown (```json record), is a schema of
// ref/schemas/ or a kind, or a path into one (`post.body`). From there this
// goes down the example and the schema together, by a kind's definition once
// inside a body, and gives each token its tip.

import { anatomy } from './anatomy';
import { type Definition, type Docs, type Kind, type Meaning, type Schema, sentence, type Type } from './docs';
import { type Member, memberOf, type Token, toJson, type Value } from './json';
import type { Tip } from './tip';

export type Tips = Map<Token, Tip>;

/** What a value is in: the kind of the record or definition around it. */
interface In {
  kind?: string;
  definition?: Definition;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);
/** Is this a query's filter, or one in a record (03 §5.17)? They're written the same way. */
const isFilter = (s: Schema) => s.ref === 'filter' || s.ref === 'record-filter';

export class Explainer {
  readonly tips: Tips = new Map();
  /** Names it had nothing to say of. */
  readonly unexplained: string[] = [];
  /** The kind of the last record explained: a request's, when its response says what was opened of it. */
  private latest: In = {};
  private readonly docs: Docs;
  /** Kinds defined on the same page, by name. */
  private readonly local: ReadonlyMap<string, Definition>;

  constructor(docs: Docs, local: ReadonlyMap<string, Definition>) {
    this.docs = docs;
    this.local = local;
  }

  /** Explains a value by the type its block names, one of several if it names several. */
  explain(value: Value, types: string[]): void {
    const root = types.length > 1 ? this.pick(value, types.map((t) => ({ $ref: `#/$defs/${t}` }))) : undefined;
    if (root) return this.schema(value, root, {});
    const [first, ...path] = types[0]!.split('.') as [string, ...string[]];
    if (first === 'type' && path[0] === 'fields') return this.types(value, {}, []);
    if (this.docs.schemas[first] && path[0] !== 'body') {
      let s: Schema = this.resolve({ $ref: `#/$defs/${first}` });
      for (const name of path) s = this.resolve(s.properties![name]!);
      return this.schema(value, path.length ? s : { $ref: `#/$defs/${first}` }, {});
    }
    const kind = this.docs.kinds.get(first);
    if (!kind?.definition || path[0] !== 'body') throw new Error(`no type ${types[0]}`);
    let type = kind.definition.body;
    for (const name of path.slice(1)) type = this.deref(type, kind.definition).fields![name]!;
    if (type.type === 'encrypted' || (type.type === 'array' && value.type === 'object')) type = type.of!;
    this.value(value, type, { kind: first, definition: kind.definition }, path.slice(1), undefined);
  }

  // -------------------------------------------------------------------------
  // By a schema

  /** A schema with what its `$ref` leads to, whose words give way to its own. */
  private resolve(s: Schema): Schema {
    if (!s.$ref) return s;
    const name = s.$ref.slice('#/$defs/'.length);
    const { $ref: _, ...own } = s;
    return { ...this.resolve(this.docs.schemas[name]!), ref: name, ...own };
  }

  private at(s: Schema): string | undefined {
    const d = s.externalDocs;
    return d && (/^\d\d §/.test(d.description) ? d.description : d.url.replace('../../', ''));
  }

  /** The schema of several that fits a value best. */
  private pick(v: Value | undefined, options: Schema[]): Schema | undefined {
    const json = toJson(v);
    let best: { schema: Schema; score: number } | undefined;
    for (const schema of options) {
      const s = this.resolve(schema);
      if (s.anyOf && !s.type) {
        const inner = this.pick(v, s.anyOf);
        if (!inner) continue;
      }
      const score = this.score(v, json, s);
      if (score > (best?.score ?? -1)) best = { schema: s.anyOf && !s.properties ? (this.pick(v, s.anyOf) ?? schema) : schema, score };
    }
    return best?.schema;
  }

  private score(v: Value | undefined, json: unknown, s: Schema): number {
    if ('const' in s) return s.const === json ? 5 : -1;
    if (v?.type === 'placeholder') return s.ref === 'kind' ? 2 : s.type === 'string' ? 1 : 0;
    const type = Array.isArray(json) ? 'array' : json === null ? 'null' : Number.isInteger(json) ? 'integer' : typeof json;
    if (s.anyOf && !s.type) return Math.max(...s.anyOf.map((x) => this.score(v, json, this.resolve(x))));
    if (s.type && ![s.type].flat().includes(type)) return -1;
    if (v?.type === 'array') return s.items && v.items[0] ? this.score(v.items[0], toJson(v.items[0]), this.resolve(s.items)) : 0;
    if (v?.type !== 'object') return s.ref ? 2 : 1;
    let n = 0;
    for (const m of v.members) {
      const p = s.properties?.[m.name];
      if (p && 'const' in this.resolve(p) && this.resolve(p).const !== toJson(m.value)) return -1;
      n += p ? 2 : s.additionalProperties === false && !s.patternProperties ? -2 : 0;
    }
    return Math.max(n, 0);
  }

  /** What a schema takes, in a few words. */
  private typeOf(schema: Schema): string {
    const s = this.resolve(schema);
    if (s.ref && !['condition', 'operators', 'filter', 'record-filter'].includes(String(s.ref)) && this.docs.schemas[String(s.ref)]!.title) {
      const title = this.docs.schemas[String(s.ref)]!.title!;
      return /^[A-Z][a-z]/.test(title) ? title.toLowerCase() : title;
    }
    if (s.title && s.type === 'string') return s.title;
    if (isFilter(s)) return 'filter';
    if (s.type === 'array') return `array of ${this.typeOf(s.items!)}`.replace(/of (string|integer|filter|path|CID|record|kind definition|include|rule|challenge|permission|identity)$/, (_, t: string) => `of ${t === 'identity' ? 'identities' : `${t}s`}`);
    if (s.anyOf) {
      const types = [...new Set(s.anyOf.map((x) => this.typeOf(x)))];
      return types.length > 3 ? '' : types.join(' or ');
    }
    if ('const' in s) return typeof s.const;
    if (s.type) return [s.type].flat().join(', ').replace(/, ([^,]*)$/, ' or $1');
    return '';
  }

  private schemaTip(name: string, s: Schema, required = false): Tip {
    const type = this.typeOf(s);
    return { name, type: [type, required ? 'required' : ''].filter(Boolean).join(' · '), words: s.description, at: this.at(s) };
  }

  private schema(v: Value | undefined, given: Schema, within: In, key?: Tip): void {
    if (!v) return;
    let s = this.resolve(given);
    if (isFilter(s)) return this.filter(v, within, key);
    if (s.ref === 'type') return this.type(v, within, [], key);
    if (s.ref === 'definition') return this.definition(v, s);
    // By what the value looks like, but keeping what's said of the whole.
    if (s.anyOf && !s.properties && !(v.type === 'scalar' && s.oneOf)) {
      const found = this.pick(v, s.anyOf);
      if (found) s = { ...this.resolve(found), ...(v.type === 'object' ? {} : { description: s.description, externalDocs: s.externalDocs }) };
      if (isFilter(s)) return this.filter(v, within, key);
    }
    if (v.type === 'array') return v.items.forEach((x) => this.schema(x, s.items ?? {}, within, key));
    if (v.type !== 'object') return this.scalar(v, s, within, key);

    // A record, whole or in part, whatever its schema is called.
    const isRecord = Boolean(s.properties?.author && s.properties.kind && s.properties.published);
    if (isRecord) within = this.kindOf(memberOf(v, 'kind'));
    else if (['query', 'count-query', 'include'].includes(String(s.ref))) within = this.filterKind(memberOf(v, 'where'));
    if (isRecord && s.ref !== 'template') this.latest = within;
    for (const m of v.members) {
      const p = s.properties?.[m.name];
      if (s.ref === 'opened' && m.name === 'fields') {
        this.tips.set(m.key, this.schemaTip('fields', p!, true));
        this.opened(m.value, this.latest);
        continue;
      }
      if (m.name === 'body' && isRecord) {
        this.tips.set(m.key, this.schemaTip('body', p!, true));
        this.value(m.value, within.definition?.body, within, [], this.tips.get(m.key));
        continue;
      }
      if ((s.ref === 'query' || s.ref === 'include') && (m.name === 'sort' || m.name === 'fields') && m.value?.type === 'object') {
        const tip = this.schemaTip(m.name, p!);
        this.tips.set(m.key, tip);
        for (const x of m.value.members) {
          this.tips.set(x.key, this.path(x.name, within));
          this.schema(x.value, (p as { additionalProperties: Schema }).additionalProperties, within, tip);
        }
        continue;
      }
      const other = Object.entries(s.patternProperties ?? {}).find(([re]) => new RegExp(re).test(m.name))?.[1] ?? s.additionalProperties;
      const found = p ?? (typeof other === 'object' ? other : undefined);
      if (!found) {
        // What's in something free in form is a part of it.
        if (key && !s.properties) this.tips.set(m.key, { ...key, name: m.name });
        else this.unknown(m.name);
        this.schema(m.value, {}, within, key);
        continue;
      }
      // A map's own words are of its values, and what's under a name of it has them.
      const tip = !p && !this.resolve(found).description && key ? { ...key, name: m.name } : this.schemaTip(m.name, this.resolve(found), p !== undefined && s.required?.includes(m.name));
      this.tips.set(m.key, tip);
      this.schema(m.value, found, within, tip);
    }
  }

  /** A string, number or the like: what the value itself means, or its form, or else what it's the value of. */
  private scalar(v: Exclude<Value, { type: 'object' | 'array' }>, s: Schema, within: In, key?: Tip): void {
    const kind = this.kindTip(v);
    if (kind) return void this.tips.set(v.token, kind);
    if (v.type === 'scalar') {
      const options = [...(s.oneOf ?? []), ...(s.anyOf ?? []).flatMap((x) => x.oneOf ?? []), ...('const' in s ? [s] : [])];
      const one = options.find((x) => x.const === v.value);
      if (one?.description) return void this.tips.set(v.token, { name: String(v.value), type: key && one !== s ? `a value of ${key.name}` : undefined, words: one.description, at: this.at(one) ?? this.at(s) ?? key?.at });
      if (typeof v.value === 'string') {
        if (s.title === 'path') return void this.tips.set(v.token, this.path(v.value, within));
        const form = s.ref ? this.docs.schemas[String(s.ref)] : undefined;
        if (form?.type === 'string') return void this.tips.set(v.token, this.form(v.value, String(s.ref), form.title!, form.description!, this.at(form)));
        const guessed = this.guess(v.value);
        if (guessed) return void this.tips.set(v.token, guessed);
      }
    }
    if (key) this.tips.set(v.token, key);
  }

  /** What a string of one of the protocol's forms is. */
  private form(text: string, format: string, type: string, words: string, at?: string): Tip {
    return { name: text, type, words, parts: anatomy(format, text), at };
  }

  /** A string whose schema doesn't say its form, but which plainly has one. */
  private guess(text: string): Tip | undefined {
    const name = /^did:/.test(text) ? 'identity' : /^ankh:/.test(text) ? 'uri' : /^bafkrei/.test(text) ? 'cid' : /^\d{4}-\d\d-\d\dT/.test(text) ? 'timestamp' : undefined;
    const s = name && this.docs.schemas[name];
    return s ? this.form(text, name, s.title!, s.description!, this.at(s)) : undefined;
  }

  // -------------------------------------------------------------------------
  // Kinds

  private known(name: string): In {
    return { kind: name, definition: this.docs.kinds.get(name)?.definition ?? this.local.get(name) ?? this.docs.examples.get(name) };
  }

  /** The kind that a value names, as `<post>` or by its id. */
  private kindOf(v: Value | undefined): In {
    if (v?.type === 'placeholder') return this.known(v.name);
    const kind = v?.type === 'scalar' ? this.docs.kindIds.get(String(v.value)) : undefined;
    return kind ? { kind: kind.name, definition: kind.definition } : {};
  }

  private kindTip(v: Value): Tip | undefined {
    if (v.type !== 'placeholder' && v.type !== 'scalar') return undefined;
    const kind: Kind | undefined = v.type === 'placeholder' ? this.docs.kinds.get(v.name) : this.docs.kindIds.get(String(v.value));
    if (kind?.is) return { name: v.type === 'placeholder' ? v.token.text.replaceAll('"', '') : kind.name, type: 'kind', words: `${kind.is}. ${v.type === 'placeholder' ? 'This stands for the kind’s id: the CID of its definition.' : 'The id is the CID of its definition.'}`, at: kind.at };
    if (v.type !== 'placeholder') return undefined;
    if (this.local.has(v.name) || /^(settings|rating|example-notes)$/.test(v.name)) return { name: `<${v.name}>`, type: 'kind', words: `An example kind, named \`${v.name}\`. This stands for its id: the CID of its definition.`, at: '03 §2' };
    if (/'s$/.test(v.name) && this.docs.kinds.has(v.name.slice(0, -2))) return { name: v.name.slice(0, -2), type: 'definition', words: 'That kind’s whole definition.', at: this.docs.kinds.get(v.name.slice(0, -2))!.at };
    if (/^(me|identity|author)$|identity$/.test(v.name)) return { name: `<${v.name}>`, type: 'identity', words: `Stands for an identity’s DID: ${v.name === 'me' ? 'that of whoever asks' : v.name === 'identity' ? 'whichever it’s about' : v.name}.`, at: '01 §1' };
    return undefined;
  }

  /** The kind that all of what a filter matches is of, if it says one. */
  private filterKind(where: Value | undefined): In {
    const kind = memberOf(where, 'kind');
    if (kind) return this.kindOf(kind);
    return {};
  }

  // -------------------------------------------------------------------------
  // Bodies, by their kind's definition

  private deref(t: Type, d: Definition | undefined): Type {
    return t.type === 'ref' ? { ...(d?.types?.[t.to!] ?? { type: t.to! }), ref: t.to } : t;
  }

  /** What a type holds, in a few words. */
  private words(t: Type): string {
    const length = (one: string, many?: string) =>
      t.min !== undefined && t.max !== undefined && t.min !== t.max ? `${t.min.toLocaleString('en-US')} to ${plural(t.max, one, many)}` : t.max === 0 ? 'empty' : t.max !== undefined ? `at most ${plural(t.max, one, many)}` : t.min !== undefined ? `at least ${plural(t.min, one, many)}` : '';
    switch (t.type) {
      case 'string':
        return ['string', t.values ? '' : length('character')].filter(Boolean).join(', ');
      case 'url':
        return ['URL or URI', length('character')].filter(Boolean).join(', ');
      case 'base64url':
        return ['base64url', length('byte')].filter(Boolean).join(', ');
      case 'integer':
        return t.min !== undefined && t.max !== undefined ? `integer, ${t.min.toLocaleString('en-US')} to ${t.max.toLocaleString('en-US')}` : t.max !== undefined ? `integer, at most ${t.max.toLocaleString('en-US')}` : t.min ? `integer, at least ${t.min}` : 'integer';
      case 'array': {
        const of = t.of ? this.words({ ...t.of, min: undefined, max: undefined }) : 'something';
        return [`array of ${t.of?.type === 'ref' ? t.of.to : of}`, length('element')].filter(Boolean).join(', ');
      }
      case 'ref':
        return t.to!;
      case 'cid':
        return 'CID';
      case 'union':
        return t.variants ? `one of ${Object.keys(t.variants).join(', ')}` : 'union';
      default:
        return t.type;
    }
  }

  private fieldTip(name: string, t: Type | undefined, required: boolean, meaning: Meaning | undefined, within: In): Tip {
    const about = t && this.docs.schemas.type!.properties!.type!.oneOf!.find((x) => x.const === t.type);
    return {
      name,
      type: [t ? this.words(t) : '', required ? 'required' : ''].filter(Boolean).join(' · ') || undefined,
      words: meaning ? sentence(capital(meaning.words)) : t ? `${within.kind ? `A field of \`${within.kind}\`. ` : ''}${about?.description ?? ''}` : `A field${within.kind ? ` of \`${within.kind}\`` : ''}, as its kind’s definition says.`,
      from: meaning?.from,
      at: meaning?.at ?? (about ? this.at(about) : '02 §3'),
    };
  }

  /** What a signer opened of a record of a kind, by field. */
  private opened(v: Value | undefined, within: In): void {
    if (v?.type !== 'object') return;
    for (const m of v.members) {
      const t = within.definition?.body.fields?.[m.name];
      if (t?.type !== 'encrypted' && t?.type !== 'sealed') {
        this.unknown(m.name);
        continue;
      }
      const tip: Tip = { name: m.name, type: t.type, words: t.type === 'sealed' ? 'The record that was sealed in this field.' : 'What was encrypted in this field.', at: '14 §3.4' };
      this.tips.set(m.key, tip);
      if (t.type === 'sealed') this.schema(m.value, { $ref: '#/$defs/result' }, {});
      else this.value(m.value, t.of, within, [m.name], tip);
    }
  }

  /** A value in a body. `path` is the names on the way to it, without its places in arrays. */
  private value(v: Value | undefined, given: Type | undefined, within: In, path: string[], key: Tip | undefined): void {
    if (!v) return;
    let t = given && this.deref(given, within.definition);
    if (v.type === 'array') return v.items.forEach((x) => this.value(x, t?.of, within, path, key));
    if (t?.type === 'filter') return this.filter(v, {}, key);
    if (v.type === 'object') {
      if (t?.type === 'union') {
        const name = memberOf(v, 'variant');
        const chosen = name?.type === 'scalar' ? t.variants?.[String(name.value)] : undefined;
        t = chosen ? this.deref(chosen, within.definition) : { type: 'object' };
        t = { ...t, fields: { variant: { type: 'string' }, ...t.fields }, required: ['variant', ...(t.required ?? [])] };
      }
      for (const m of v.members) {
        const type = t?.type === 'map' ? t.of : t?.fields?.[m.name];
        const meaning = this.docs.field(within.kind, [...path, m.name]);
        const tip = this.fieldTip(m.name, type && this.named(type, within), t?.required?.includes(m.name) ?? false, meaning, within);
        this.tips.set(m.key, tip);
        this.value(m.value, type, within, [...path, m.name], tip);
      }
      return;
    }
    const kind = this.kindTip(v);
    if (kind) return void this.tips.set(v.token, kind);
    if (v.type === 'scalar' && typeof v.value === 'string') {
      const parts = t && anatomy(t.type, v.value);
      const about = t && this.docs.schemas.type!.properties!.type!.oneOf!.find((x) => x.const === t!.type);
      if (parts) return void this.tips.set(v.token, { name: v.value, type: t!.type === 'url' ? 'URI' : this.words(t!), words: about?.description, parts, at: about && this.at(about) });
      const guessed = !t || t.type === 'string' ? this.guess(v.value) : undefined;
      if (guessed) return void this.tips.set(v.token, guessed);
    }
    if (key) this.tips.set(v.token, key);
  }

  /** A type to show: a `ref` by its name. */
  private named(t: Type, within: In): Type {
    if (t.type !== 'ref') return t;
    const d = this.deref(t, within.definition);
    return d.type === 'object' || d.type === 'union' ? t : d;
  }

  // -------------------------------------------------------------------------
  // Definitions

  private definition(v: Value, s: Schema): void {
    const json = toJson(v) as Definition;
    const within: In = { kind: typeof json.name === 'string' ? json.name : undefined, definition: json };
    if (v.type !== 'object') return this.scalar(v as never, s, within);
    for (const m of v.members) {
      const p = s.properties?.[m.name];
      if (!p) {
        this.unknown(m.name);
        continue;
      }
      const tip = this.schemaTip(m.name, this.resolve(p), s.required?.includes(m.name));
      this.tips.set(m.key, tip);
      if (m.name === 'types') this.types(m.value, within, [], tip);
      else if (m.name === 'body') this.type(m.value, within, [], tip);
      else if (m.name === 'slot') this.type(m.value, within, ['slot'], tip);
      else this.schema(m.value, p, within, tip);
    }
  }

  /** A type in a definition. `path` is as in a body, from the name of the type or field it's in. */
  private type(v: Value | undefined, within: In, path: string[], key?: Tip): void {
    if (!v) return;
    const s = this.resolve({ $ref: '#/$defs/type' });
    if (v.type !== 'object') return this.scalar(v as never, s, within, key);
    for (const m of v.members) {
      const p = s.properties?.[m.name];
      if (!p) {
        this.unknown(m.name);
        continue;
      }
      const tip = this.schemaTip(m.name, this.resolve(p), m.name === 'type');
      this.tips.set(m.key, tip);
      if (m.name === 'fields') this.types(m.value, within, path, tip, (toJson(v) as Type).required);
      else if (m.name === 'variants') this.variants(m, within, path, tip);
      else if (m.name === 'of') this.type(m.value, within, path, tip);
      else if (m.name === 'to' && m.value?.type === 'scalar') {
        const to = String(m.value.value);
        const type = within.definition?.types?.[to];
        this.tips.set(m.value.token, /^(slot$|body\.)/.test(to) ? this.path(to, within) : type ? this.fieldTip(to, type, false, { words: 'A type that this definition has in `types`.', from: '', at: '03 §3.4' }, within) : tip);
      } else if (m.name === 'required' || m.name === 'requiredAny') this.members(m.value, tip);
      else this.schema(m.value, p, within, tip);
    }
  }

  /** Names of members, which are explained where they're defined. */
  private members(v: Value | undefined, tip: Tip): void {
    if (v?.type === 'array') v.items.forEach((x) => this.members(x, tip));
    else if (v?.type === 'scalar') this.tips.set(v.token, tip);
  }

  /** Types by name: a kind's or an object's fields, or a definition's `types`. */
  private types(v: Value | undefined, within: In, path: string[], key?: Tip, required?: string[]): void {
    if (v?.type !== 'object') return;
    for (const m of v.members) {
      const t = toJson(m.value) as Type | undefined;
      const isType = key?.name === 'types';
      const meaning = isType ? { words: 'A type that this definition uses by this name.', from: '', at: '03 §3.4' } : (this.defining(within, [...path, m.name]) ?? this.docs.field(within.kind, [...path, m.name]));
      const known = t && typeof t.type === 'string' ? t : undefined;
      const tip = this.fieldTip(m.name, known, required?.includes(m.name) ?? false, meaning, within);
      this.tips.set(m.key, tip);
      this.type(m.value, within, [...path, m.name], tip);
    }
  }

  /** What a field means in the definition of definitions (03 §8.2): what the schemas say of it. */
  private defining(within: In, path: string[]): Meaning | undefined {
    const d = within.definition;
    if (d?.name || !d?.types?.type || !d.body?.fields?.deleters) return undefined;
    const { type, definition } = this.docs.schemas as { type: Schema; definition: Schema };
    let s: Schema | undefined = path[0] === 'type' && path.length > 1 ? type : definition;
    for (const name of s === type ? path.slice(1) : path) s = s && this.resolve(s).properties?.[name];
    s = s && this.resolve(s);
    return s?.description ? { words: s.description, from: '', at: this.at(s) ?? '03 §3' } : undefined;
  }

  private variants(m: Member, within: In, path: string[], tip: Tip): void {
    if (m.value?.type !== 'object') return;
    for (const x of m.value.members) {
      this.tips.set(x.key, { name: x.name, type: 'variant', words: 'One of the objects it may be, under the name that its `variant` has.', at: tip.at });
      this.type(x.value, within, path, tip);
    }
  }

  // -------------------------------------------------------------------------
  // Filters

  /** What's at a path from the top of a record: `author`, `meta.seq`, `body.topics`. */
  private path(name: string, within: In): Tip {
    const { record, meta } = this.docs.schemas as { record: Schema; meta: Schema };
    if (name.startsWith('meta.')) {
      const s = meta.properties![name.slice('meta.'.length)];
      return s ? this.schemaTip(name, s) : { name, words: (meta.additionalProperties as Schema).description, at: '10 §1' };
    }
    if (name.startsWith('body.')) {
      const steps = name.split('.').slice(1);
      const t = this.typeAt(steps, within);
      const tip = this.fieldTip(name, t && this.named(t, within), false, this.docs.field(within.kind, steps), within);
      return { ...tip, words: tip.words ?? 'A field of the body.' };
    }
    const s = record.properties![name];
    if (!s) {
      this.unknown(name);
      return { name };
    }
    return this.schemaTip(name, s);
  }

  private typeAt(steps: string[], within: In): Type | undefined {
    let t: Type | undefined = within.definition?.body;
    for (const step of steps) {
      t = t && this.deref(t, within.definition);
      while (t?.type === 'array') t = t.of && this.deref(t.of, within.definition);
      t = t?.fields?.[step];
    }
    return t;
  }

  /** `inside` is the path to what a filter in `$elemMatch` is on, whose names are of its elements' members. */
  private filter(v: Value, outer: In, key?: Tip, inside?: string): void {
    if (v.type !== 'object') {
      if (v.type !== 'array' && key) this.tips.set(v.token, key);
      return;
    }
    const s = this.resolve({ $ref: '#/$defs/filter' });
    const within = !inside && memberOf(v, 'kind') ? this.filterKind(v) : outer;
    for (const m of v.members) {
      if (m.name.startsWith('$')) {
        const p = s.properties?.[m.name] ?? this.docs.schemas.operators!.properties![m.name];
        if (!p) this.unknown(m.name);
        const tip = p ? this.schemaTip(m.name, this.resolve(p)) : { name: m.name };
        this.tips.set(m.key, tip);
        if (m.value?.type === 'array') m.value.items.forEach((x) => (x.type === 'object' ? this.filter(x, within, tip, inside) : this.scalar(x as never, {}, within, tip)));
        else if (m.value) this.condition(m.value, undefined, within, tip);
        continue;
      }
      const path = inside ? `${inside}.${m.name}` : m.name;
      const tip = this.path(path, within);
      this.tips.set(m.key, tip);
      const about = path.startsWith('body.') ? undefined : m.name.startsWith('meta.') ? this.docs.schemas.meta!.properties![m.name.slice(5)] : this.docs.schemas.record!.properties![m.name];
      this.condition(m.value, about, within, tip, path);
    }
  }

  /** What a path must be: a value of the form its schema says, or operators. */
  private condition(v: Value | undefined, about: Schema | undefined, within: In, key: Tip, path?: string): void {
    if (!v) return;
    if (v.type === 'array') return v.items.forEach((x) => this.condition(x, about, within, key, path));
    if (v.type !== 'object') {
      const s = about && this.resolve(about);
      return this.scalar(v, s?.anyOf ? this.resolve(s.anyOf[0]!) : s?.type === 'array' ? {} : (s ?? {}), within, key);
    }
    const from = memberOf(v, '$from');
    const { subquery, 'page-values': page, operators } = this.docs.schemas as Record<string, Schema>;
    for (const m of v.members) {
      const p = m.name === '$select' && !from ? page!.properties!.$select : (operators!.properties![m.name] ?? subquery!.properties![m.name]);
      if (!p) {
        this.unknown(m.name);
        continue;
      }
      const s = this.resolve(p);
      const tip = this.schemaTip(m.name, m.name === '$in' || m.name === '$nin' ? { ...s, anyOf: undefined, type: undefined } : s);
      this.tips.set(m.key, tip);
      if (m.name === '$from') this.filter(m.value!, {}, tip);
      else if (m.name === '$select') {
        if (m.value?.type === 'scalar') this.tips.set(m.value.token, this.path(String(m.value.value), from ? this.filterKind(from) : {}));
        else if (m.value?.type === 'placeholder') this.tips.set(m.value.token, tip);
      } else if (m.name === '$exists') this.schema(m.value, p, within, tip);
      else if (m.name === '$elemMatch' && m.value?.type === 'object' && m.value.members.some((x) => !x.name.startsWith('$') || /^\$(and|or)$/.test(x.name))) this.filter(m.value, within, tip, path);
      else this.condition(m.value, about, within, tip, path);
    }
  }

  private unknown(name: string): void {
    this.unexplained.push(name);
  }
}
