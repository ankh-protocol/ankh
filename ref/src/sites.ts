// 11: sites. A site's record names a manifest, which lists its files. Relays
// can't check a manifest, so those who show a site do.

import { canonical, fail, isObject, isWellFormedCid, rawCid, utf8 } from './codec.ts';
import { FILE_TYPE_PATTERN } from './kinds.ts';
import { compilePattern } from './iregexp.ts';

/** A file of a site: what its bytes are, whatever the server they come from says. */
export interface SiteFile {
  cid: string;
  size: number;
  type: string;
}

/** 11 §2: a site's files by path, and the path of the one that answers for unknown paths, if any. */
export interface Manifest {
  files: Record<string, SiteFile>;
  fallback?: string;
}

/** What a site's record says of its manifest (11 §1). */
export type ManifestRef = { cid: string; size: number };

/** 11 §4: the answer to a request for a path. */
export type SiteAnswer = { status: 200 | 404; path: string } | { status: 308; location: string } | { status: 404 };

const FILE_TYPE = compilePattern(FILE_TYPE_PATTERN);
const isSize = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;

/** Is this a path a manifest may list (11 §2)? */
export function isSitePath(x: unknown): x is string {
  if (typeof x !== 'string' || !x.isWellFormed() || !x.startsWith('/') || /[\u0000-\u001f\u007f\\]/.test(x)) return false;
  return x.slice(1).split('/').every((s) => s !== '' && s !== '.' && s !== '..');
}

/** Checks a manifest against 11 §2. Members it doesn't name are ignored. */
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
  if (x.fallback !== undefined && (typeof x.fallback !== 'string' || !Object.hasOwn(x.files, x.fallback))) fail('invalid', 'manifest.fallback: must be a path in files');
}

/** The bytes of a manifest to upload, and what the site's record says of them. */
export function encodeManifest(manifest: Manifest): { bytes: Uint8Array; manifest: ManifestRef } {
  checkManifest(manifest);
  const bytes = utf8(canonical(manifest));
  return { bytes, manifest: { cid: rawCid(bytes), size: bytes.length } };
}

/** Are these the bytes a record says its manifest has, or a manifest says a file has (11 §3)? */
export function isFile(bytes: Uint8Array, file: ManifestRef): boolean {
  return bytes.length === file.size && rawCid(bytes) === file.cid;
}

/** The manifest these bytes are, checked against what the site's record says of it (11 §2, §3). */
export function parseManifest(bytes: Uint8Array, ref: ManifestRef): Manifest {
  if (!isFile(bytes, ref)) fail('invalid', 'manifest: not the bytes its record names');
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
  checkManifest(x);
  return x;
}

/** What a site answers to a request for a path, percent-encoded as in a URL, with its query if any (11 §4). */
export function resolveSitePath(manifest: Manifest, target: string): SiteAnswer {
  const [, requested, query] = /^([^?#]*)(\?[^#]*)?/.exec(target)!;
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
    return { status: 308, location: `${requested}/${query ?? ''}` };
  }
  if (manifest.fallback !== undefined) return { status: 200, path: manifest.fallback };
  if (has('/404.html')) return { status: 404, path: '/404.html' };
  return { status: 404 };
}
