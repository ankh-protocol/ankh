// kinds/site.md: sites. A site's record names a manifest, which lists its files. Relays
// can't check a manifest, so those who show a site do.

import { canonical, cidHash, fail, hex, isCid, isObject, isWellFormedCid, rawCid, utf8 } from './codec.ts';
import { percentEncode } from './http.ts';
import { FILE_TYPE_PATTERN, MIRROR_PATTERN } from './kinds.ts';
import { compilePattern } from './iregexp.ts';

/** A file of a site: what its bytes are, whatever the server they come from says. */
export interface SiteFile {
  cid: string;
  size: number;
  type: string;
}

/** kinds/site.md#the-manifest: a site's files by path. */
export interface Manifest {
  files: Record<string, SiteFile>;
}

/** What a site's record says of its manifest (kinds/site.md). */
export type ManifestRef = { cid: string; size: number };

/** kinds/site.md#paths: the answer to a request for a path: the path of the file to send, if any, or where to redirect. */
export type SiteAnswer = { status: 200 | 404 | 410 | 451; path: string } | { status: 301 | 302 | 303 | 307 | 308; location: string } | { status: 404 | 410 | 451 | 500 };

/** kinds/site.md#redirects: a rule of a site's redirects file. */
export interface RedirectRule {
  /** The segments of `from`, percent-decoded; the names of those that match any segment, apart. */
  from: ({ text: string } | { name: string })[];
  /** Does `from` end in `*`? */
  splat: boolean;
  to: string;
  status: 200 | 301 | 302 | 303 | 307 | 308 | 404 | 410 | 451;
}

export const REDIRECTS_PATH = '/_redirects';
export const MAX_REDIRECTS_BYTES = 65_536;

const FILE_TYPE = compilePattern(FILE_TYPE_PATTERN);
const MIRROR = compilePattern(MIRROR_PATTERN);
const isSize = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;

/** Is this a path a manifest may list (kinds/site.md#the-manifest)? */
export function isSitePath(x: unknown): x is string {
  if (typeof x !== 'string' || !x.isWellFormed() || !x.startsWith('/') || /[\u0000-\u001f\u007f\\]/.test(x)) return false;
  return x.slice(1).split('/').every((s) => s !== '' && s !== '.' && s !== '..');
}

/** Checks a manifest against kinds/site.md#the-manifest. Members it doesn't name are ignored. */
export function checkManifest(x: unknown): asserts x is Manifest {
  if (!isObject(x)) fail('invalid', 'manifest: must be an object');
  if (!isObject(x.files) || Object.keys(x.files).length === 0) fail('invalid', 'manifest.files: must be an object with at least one file');
  for (const [path, file] of Object.entries(x.files)) {
    const at = `manifest.files[${JSON.stringify(path)}]`;
    if (!isSitePath(path)) fail('invalid', `${at}: not a path`);
    if (!isObject(file)) fail('invalid', `${at}: must be an object`);
    if (!isWellFormedCid(file.cid)) fail('invalid', `${at}.cid: must be a CID`);
    if (!isSize(file.size)) fail('invalid', `${at}.size: must be an integer from 0`);
    if (typeof file.type !== 'string' || file.type.length > 255 || !FILE_TYPE.matches(file.type)) fail('invalid', `${at}.type: must be a media type, lowercase, without parameters`);
  }
}

/** The bytes of a manifest to upload, and what the site's record says of them. */
export function encodeManifest(manifest: Manifest): { bytes: Uint8Array; manifest: ManifestRef } {
  checkManifest(manifest);
  const bytes = utf8(canonical(manifest));
  return { bytes, manifest: { cid: rawCid(bytes), size: bytes.length } };
}

/** Where one of a site's `mirrors` has the file with this CID (kinds/site.md#mirrors). */
export function fileUrl(mirror: string, cid: string): string {
  if (!MIRROR.matches(mirror)) fail('invalid', 'mirrors: must be an https URL with one {sha256} or {cid}');
  if (!isCid(cid)) fail('unsupported', 'cid: not of a type this version supports');
  return mirror.replace('{sha256}', hex(cidHash(cid))).replace('{cid}', cid);
}

/** Are these the bytes a record says its manifest has, or a manifest says a file has (kinds/site.md#fetching)? */
export function isFile(bytes: Uint8Array, file: ManifestRef): boolean {
  return bytes.length === file.size && rawCid(bytes) === file.cid;
}

/** The JSON of a manifest, whose bytes are its canonical form, and nothing else of it checked. */
export function manifestJson(bytes: Uint8Array): unknown {
  let text: string;
  let x: unknown;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    x = JSON.parse(text);
  } catch {
    fail('invalid', 'manifest: not UTF-8 JSON');
  }
  // Also refuses members given twice, which JSON.parse reads as one.
  if (canonical(x) !== text) fail('invalid', 'manifest: not in canonical form');
  return x;
}

/** The manifest these bytes are, checked against what the site's record says of it (kinds/site.md#the-manifest, kinds/site.md#fetching). */
export function parseManifest(bytes: Uint8Array, ref: ManifestRef): Manifest {
  if (!isFile(bytes, ref)) fail('invalid', 'manifest: not the bytes its record names');
  const x = manifestJson(bytes);
  checkManifest(x);
  return x;
}

const STATUSES: ReadonlySet<string> = new Set(['200', '301', '302', '303', '307', '308', '404', '410', '451']);
const SCHEMES: ReadonlySet<string> = new Set(['http:', 'https:', 'ipfs:', 'ipns:']);
const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
/** Only to read paths in a site as URLs. */
const BASE = 'https://site.invalid';

const isRedirect = (status: number): status is 301 | 302 | 303 | 307 | 308 => status >= 300 && status < 400;
const segmentsOf = (path: string) => path.replace(/\/$/, '').split('/').slice(1);

/** The rules of a site's redirects file, or an error if it breaks any of kinds/site.md#redirects's. */
export function parseRedirects(bytes: Uint8Array): RedirectRule[] {
  if (bytes.length > MAX_REDIRECTS_BYTES) fail('invalid', `redirects: must be at most ${MAX_REDIRECTS_BYTES} bytes`);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    fail('invalid', 'redirects: not UTF-8');
  }
  const rules: RedirectRule[] = [];
  for (const [i, whole] of text.split(/\r?\n/).entries()) {
    const line = whole.replace(/^[ \t]+|[ \t]+$/g, '');
    if (line === '' || line.startsWith('#')) continue;
    const no = (message: string) => fail('invalid', `redirects, line ${i + 1}: ${message}`);
    const [from, to, status = '301', ...more] = line.split(/[ \t]+/);
    if (to === undefined || more.length > 0) no('must be a path, where it goes, and optionally a status');
    if (!STATUSES.has(status)) no(`${status} is not a status it can have`);
    rules.push({ ...parseFrom(from!, no), to: checkTo(to!, Number(status), no), status: Number(status) as RedirectRule['status'] });
  }
  return rules;
}

function parseFrom(from: string, no: (message: string) => never): Pick<RedirectRule, 'from' | 'splat'> {
  if (!from.startsWith('/')) no('what it matches must start with /');
  const segments = segmentsOf(from);
  const splat = segments.at(-1) === '*';
  if (splat) segments.pop();
  const names = new Set<string>();
  return {
    splat,
    from: segments.map((s) => {
      if (s.includes('*')) no('* must be the last segment');
      if (s.startsWith(':')) {
        const name = s.slice(1);
        if (!NAME.test(name) || name === 'splat') no(`${s} is not a name it can give`);
        if (names.has(name)) no(`${s} is given twice`);
        names.add(name);
        return { name };
      }
      try {
        return { text: decodeURIComponent(s) };
      } catch {
        return no('what it matches is not percent-encoded UTF-8');
      }
    }),
  };
}

function checkTo(to: string, status: number, no: (message: string) => never): string {
  if (to.startsWith('/')) return to;
  if (!isRedirect(status)) no(`a rule with status ${status} must go to a path in the site`);
  if (!URL.canParse(to) || !SCHEMES.has(new URL(to).protocol)) no('it must go to a path that starts with /, or an http, https, ipfs or ipns URL');
  return to;
}

/** What each name of a rule stands for, percent-encoded, if the rule matches a decoded path. */
function matchRule(rule: RedirectRule, path: string): Map<string, string> | undefined {
  const segments = segmentsOf(path);
  if (rule.splat ? segments.length <= rule.from.length : segments.length !== rule.from.length) return undefined;
  const found = new Map<string, string>();
  for (const [i, s] of rule.from.entries()) {
    if ('text' in s ? s.text !== segments[i] : segments[i] === '') return undefined;
    if ('name' in s) found.set(s.name, percentEncode(segments[i]!));
  }
  if (rule.splat) found.set('splat', segments.slice(rule.from.length).map(percentEncode).join('/'));
  return found;
}

/** A query's parameters, each as written, with its name decoded. */
const parametersOf = (query: string) => query.replace(/^\?/, '').split('&').filter((p) => p !== '').map((text) => ({ text, name: [...new URLSearchParams(text).keys()][0] }));

/** Answers a path by a rule that matches it (kinds/site.md#redirects). */
function applyRule(rule: RedirectRule, found: Map<string, string>, query: string, manifest: Manifest): SiteAnswer {
  let to = rule.to.replace(/:([A-Za-z][A-Za-z0-9_]*)/g, (whole, name: string) => found.get(name) ?? whole);
  const inSite = rule.to.startsWith('/');
  // What it matched may start with /, and //host would be another site; so too once .. is resolved, below.
  if (inSite) to = to.replace(/^[/\\]+/, '/');
  if (!URL.canParse(to, BASE)) return { status: 500 };
  const url = new URL(to, BASE);
  if (isRedirect(rule.status)) {
    const asked = parametersOf(query);
    if (asked.length > 0) {
      const names = new Set(asked.map((p) => p.name));
      url.search = [...parametersOf(url.search).filter((p) => !names.has(p.name)), ...asked].map((p) => p.text).join('&');
    }
    return { status: rule.status, location: inSite ? url.pathname.replace(/^\/+/, '/') + url.search + url.hash : url.href };
  }
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return { status: 500 };
  }
  if (path.endsWith('/')) path += 'index.html';
  if (Object.hasOwn(manifest.files, path)) return { status: rule.status, path };
  return { status: rule.status === 200 ? 404 : rule.status };
}

/**
 * What a site answers to a request for a path, percent-encoded as in a URL,
 * with its query if any (kinds/site.md#paths). `redirects` is the bytes of the file at
 * /_redirects, which a site that lists one needs.
 */
export function resolveSitePath(manifest: Manifest, target: string, redirects?: Uint8Array): SiteAnswer {
  const [, requested, query = ''] = /^([^?#]*)(\?[^#]*)?/.exec(target)!;
  let path: string;
  try {
    path = decodeURIComponent(requested!);
  } catch {
    return { status: 404 };
  }
  const has = (p: string) => Object.hasOwn(manifest.files, p);
  if (has(path)) return { status: 200, path };
  if (path.endsWith('/')) {
    if (has(`${path}index.html`)) return { status: 200, path: `${path}index.html` };
  } else if (has(`${path}/index.html`)) {
    return { status: 308, location: `${requested}/${query}` };
  }
  if (!has(REDIRECTS_PATH)) return { status: 404 };
  if (!redirects) throw new Error('this site has a /_redirects, which its answer depends on');
  let rules: RedirectRule[];
  try {
    rules = parseRedirects(redirects);
  } catch {
    return { status: 500 };
  }
  for (const rule of rules) {
    const found = matchRule(rule, path);
    if (found) return applyRule(rule, found, query, manifest);
  }
  return { status: 404 };
}
