// 14: what a relay that stores files is asked and answers: files by their CIDs, kept for whoever uploads them. A
// definition is one too (07 §4.1). The bytes and who keeps them are the relay's (../../relay/).

import { operationKind } from './auth.ts';
import { fail, isCid, isObject, isWellFormedCid } from './codec.ts';
import type { ErrorCode } from './http.ts';
import { compilePattern } from './iregexp.ts';
import { MIRROR_PATTERN } from './kinds.ts';

/** The operations on files (14 §8). */
export const FILE_OPERATIONS = {
  upload: operationKind('file-upload'),
  list: operationKind('file-list'),
  delete: operationKind('file-delete'),
} as const;

/** The most files one request to keep them may name (14 §4). */
export const MAX_KEEP = 1_000;
/** The least that the largest file a relay takes may be, and what it is if it doesn't say (14 §7). */
export const MIN_FILE_LIMIT = 16_777_216;

/** What a relay says in `/info` of the files it takes, as `files` (14 §7). */
export interface FilesInfo {
  maxBytes?: number;
  types?: string[];
  restricted?: boolean;
  keep?: number | 'forever';
  resumable?: boolean;
}

/** A file as its relay lists it, and answers to an upload (14 §3, §5). */
export interface KeptFile {
  cid: string;
  size: number;
  type: string;
  uploaded: string;
}

/** The body of `POST /files` (14 §4). */
export interface KeepRequest {
  files: { cid: string; size: number }[];
  from?: string[];
}

/** What became of one file of a request to keep it (14 §4). */
export type KeepState = { cid: string; state: 'kept' | 'fetching' | 'missing' } | { cid: string; state: 'refused'; error: { code: ErrorCode } };

const MIRROR = compilePattern(MIRROR_PATTERN);
const isCount = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
/** A media type, or all of one top-level type. */
const TYPES = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/(\*|[a-z0-9][a-z0-9!#$&^_.+-]*)$/;

/** The media types that extensions in a file's URL stand for (14 §2.1). For a type with several, the first is the one to use. */
export const FILE_EXTENSIONS: Readonly<Record<string, string>> = {
  avif: 'image/avif',
  gif: 'image/gif',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jxl: 'image/jxl',
  png: 'image/png',
  webp: 'image/webp',
  mov: 'video/quicktime',
  mp4: 'video/mp4',
  webm: 'video/webm',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  apk: 'application/vnd.android.package-archive',
  bin: 'application/octet-stream',
  flatpak: 'application/vnd.flatpak',
  json: 'application/json',
  pdf: 'application/pdf',
  txt: 'text/plain',
  vtt: 'text/vtt',
  zip: 'application/zip',
};

/** How many of a file's first bytes `typeOfBytes` looks at. */
export const TYPE_BYTES = 64;

/** What files of a type start with, a `.` being any byte. Each is long enough that no other file does by chance. */
const STARTS: readonly (readonly [RegExp, string])[] = [
  [/^....ftyp(avif|avis)/s, 'image/avif'],
  [/^GIF8[79]a/, 'image/gif'],
  [/^\xff\xd8\xff/, 'image/jpeg'],
  [/^\0\0\0\x0cJXL \r\n\x87\n/, 'image/jxl'],
  [/^\x89PNG\r\n\x1a\n/, 'image/png'],
  [/^RIFF....WEBP/s, 'image/webp'],
  [/^....ftypqt {2}/s, 'video/quicktime'],
  [/^....ftyp(iso[m2-9]|mp4[12]|avc1|dash|M4V )/s, 'video/mp4'],
  [/^\x1a\x45\xdf\xa3.*\x42\x82.webm/s, 'video/webm'],
  [/^fLaC/, 'audio/flac'],
  [/^....ftypM4A /s, 'audio/mp4'],
  [/^ID3/, 'audio/mpeg'],
  [/^OggS.{24}(OpusHead|\x01vorbis)/s, 'audio/ogg'],
  [/^RIFF....WAVE/s, 'audio/wav'],
  [/^%PDF-/, 'application/pdf'],
  [/^(\xef\xbb\xbf)?WEBVTT[ \t\r\n]/, 'text/vtt'],
  [/^PK\x03\x04/, 'application/zip'],
];

/** The media type that a file is read as without an extension (14 §2), by its first `TYPE_BYTES` bytes. */
export function typeOfBytes(start: Uint8Array): string {
  const text = String.fromCharCode(...start.subarray(0, TYPE_BYTES));
  return STARTS.find(([pattern]) => pattern.test(text))?.[1] ?? 'application/octet-stream';
}

/**
 * Where the relay at a base URL has a file (14 §1), with the extension of its media type, if that's given and has one
 * (14 §2.1). Leave out the type of what's in an encrypted file: its relay isn't to know (06 §3).
 */
export function fileAt(base: string, cid: string, type?: string): string {
  const extension = Object.keys(FILE_EXTENSIONS).find((x) => FILE_EXTENSIONS[x] === type);
  return `${base}/files/${cid}${extension === undefined ? '' : `.${extension}`}`;
}

/** Check the CID that names a file: `unsupported` if it's only well-formed (14 §1). */
export function checkFileCid(cid: unknown): asserts cid is string {
  if (!isWellFormedCid(cid)) fail('invalid', 'not a CID in the form 05 §2 allows');
  if (!isCid(cid)) fail('unsupported', 'a file is named by a CID of raw and sha2-256');
}

/**
 * Read what a `GET` has after `/files/`: a CID, and maybe an extension (14 §2.1), with the media type that stands for
 * if it's one of those listed. Throws `invalid:` or `unsupported:`.
 */
export function readFileName(name: string): { cid: string; type?: string } {
  const [, cid, extension] = /^([^.]*)(?:\.([a-z0-9]{1,8}))?$/.exec(name) ?? fail('invalid', 'a file\'s URL ends with its CID, or with an extension after it, of 1 to 8 of a-z and 0-9');
  checkFileCid(cid);
  return extension !== undefined && Object.hasOwn(FILE_EXTENSIONS, extension) ? { cid, type: FILE_EXTENSIONS[extension]! } : { cid };
}

/** Read the body of `POST /files` (14 §4). A CID of another type is left in it, for its own answer. Throws `invalid:`. */
export function readKeepRequest(body: unknown, o: { loopback?: boolean } = {}): KeepRequest {
  if (!isObject(body)) fail('invalid', 'a request to keep files is an object with files');
  for (const m of Object.keys(body)) if (m !== 'files' && m !== 'from') fail('invalid', `a request to keep files has files and from, not ${m}`);
  const { files, from } = body;
  if (!Array.isArray(files) || files.length < 1 || files.length > MAX_KEEP) fail('invalid', `files is an array of 1 to ${MAX_KEEP}`);
  const seen = new Set<string>();
  for (const [i, f] of files.entries()) {
    if (!isObject(f) || !isWellFormedCid(f.cid) || !isCount(f.size) || Object.keys(f).length !== 2) fail('invalid', `files[${i}] has a cid and a size, and nothing else`);
    if (seen.has(f.cid)) fail('invalid', `files[${i}]: ${f.cid} is there twice`);
    seen.add(f.cid);
  }
  if (from !== undefined) {
    if (!Array.isArray(from) || from.length < 1 || from.length > 8 || new Set(from).size !== from.length) fail('invalid', 'from is an array of 1 to 8 URLs, each once');
    for (const u of from) {
      // On loopback, only for trying a relay out.
      const url = o.loopback && typeof u === 'string' ? u.replace(/^http:/, 'https:') : u;
      if (typeof url !== 'string' || url.length > 2048 || !MIRROR.matches(url)) fail('invalid', 'from: each is an https URL with one {sha256} or {cid}');
    }
  }
  return body as unknown as KeepRequest;
}

/** Does a relay whose `/info` has this take files of a type (14 §7)? */
export function takesType(info: FilesInfo, type: string): boolean {
  return info.types === undefined || info.types.some((t) => t === type || (t.endsWith('/*') && type.startsWith(t.slice(0, -1))));
}

/** Check a relay's `files` in `/info` (14 §7). Members it doesn't know are ignored. Throws `invalid:`. */
export function checkFilesInfo(x: unknown): FilesInfo {
  if (!isObject(x)) fail('invalid', 'files is an object');
  if ('maxBytes' in x && !(isCount(x.maxBytes) && x.maxBytes >= MIN_FILE_LIMIT)) fail('invalid', `files: maxBytes is at least ${MIN_FILE_LIMIT}`);
  if ('types' in x && !(Array.isArray(x.types) && x.types.every((t) => typeof t === 'string' && TYPES.test(t)))) fail('invalid', 'files: types is an array of media types');
  for (const m of ['restricted', 'resumable']) if (m in x && typeof x[m] !== 'boolean') fail('invalid', `files: ${m} is true or false`);
  if ('keep' in x && x.keep !== 'forever' && !(isCount(x.keep) && x.keep > 0)) fail('invalid', 'files: keep is a number of days, or "forever"');
  return x as FilesInfo;
}

/** The media type of a kind's definition, which is a file (07 §4.1). */
export const DEFINITION_TYPE = 'application/json';

/** A request's headers that matter to reading a file. */
export interface FileRequest {
  range?: string | undefined;
  ifRange?: string | undefined;
  ifNoneMatch?: string | undefined;
}

/** How to answer who reads a file: the bytes from `start` to before `end`, unless it's 304 or 416. */
export interface FileAnswer {
  status: 200 | 206 | 304 | 416;
  headers: Record<string, string>;
  start: number;
  end: number;
}

/** How a relay that has a file answers a `GET` for it (14 §2). For `HEAD`, leave out `range`. The headers are all but CORS's. */
export function fileAnswer(cid: string, file: { size: number; type: string }, request: FileRequest = {}): FileAnswer {
  const etag = `"${cid}"`;
  const { size } = file;
  const headers: Record<string, string> = {
    ETag: etag,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Content-Type': file.type,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': 'sandbox',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  };
  const answer = (status: FileAnswer['status'], start = 0, end = 0): FileAnswer => ({ status, headers, start, end });
  const whole = () => {
    headers['Content-Length'] = String(size);
    return answer(200, 0, size);
  };
  if (request.ifNoneMatch?.split(',').some((t) => ['*', etag].includes(t.trim().replace(/^W\//, '')))) return answer(304);
  // Several ranges, or one in a form that isn't known, get the whole, as HTTP lets it.
  const asked = (request.ifRange ?? etag) === etag ? /^bytes=(\d*)-(\d*)$/.exec(request.range ?? '') : null;
  if (!asked) return whole();
  const [from, to] = [asked[1]!, asked[2]!];
  // One that ends before it starts, or has neither, isn't a range.
  if (from === '' ? to === '' : to !== '' && Number(to) < Number(from)) return whole();
  const start = from === '' ? Math.max(0, size - Number(to)) : Number(from);
  const end = from === '' || to === '' ? size : Math.min(size, Number(to) + 1);
  if (start >= size) {
    return { status: 416, headers: { 'Content-Range': `bytes */${size}` }, start: 0, end: 0 };
  }
  headers['Content-Range'] = `bytes ${start}-${end - 1}/${size}`;
  headers['Content-Length'] = String(end - start);
  return answer(206, start, end);
}
