// kinds/container-image.md: container images. A record names an image's manifest, in OCI's
// own format, and what that names is on the same mirrors: OCI's digests and CIDs are of the
// same hash. Relays can't check a manifest, so whoever pulls an image does.

import { parseAccount, type Account } from './accounts.ts';
import { cidFromHash, cidHash, fail, hex, isObject, rawCid } from './codec.ts';
import { compilePattern } from './iregexp.ts';
import { FILE_TYPE_PATTERN, IMAGE_NAME_PATTERN, IMAGE_TAG_PATTERN, MAX_IMAGE_NAME, MAX_IMAGE_TAG } from './kinds.ts';

/** The media types of manifests that name an image for each platform, and of those that are one image (kinds/container-image.md#the-manifest). */
export const IMAGE_INDEX_TYPES: readonly string[] = ['application/vnd.oci.image.index.v1+json', 'application/vnd.docker.distribution.manifest.list.v2+json'];
export const IMAGE_MANIFEST_TYPES: readonly string[] = ['application/vnd.oci.image.manifest.v1+json', 'application/vnd.docker.distribution.manifest.v2+json'];
/** The largest manifest that every client takes. */
export const MAX_IMAGE_MANIFEST = 4_194_304;

/** What an image's record says of its manifest. */
export type ImageRef = { cid: string; size: number; type: string };

/** A file that a manifest names, with what it runs on if it says. */
export interface ImageFile extends ImageRef {
  platform?: { os: string; architecture: string; variant?: string };
}

/** A manifest: the images it's a list of, or the configuration and layers of one. */
export type ImageManifest = { type: string; manifests: ImageFile[] } | { type: string; config: ImageFile; layers: ImageFile[] };

const DIGEST = /^sha256:([0-9a-f]{64})$/;
const FILE_TYPE = compilePattern(FILE_TYPE_PATTERN);
const NAME = compilePattern(IMAGE_NAME_PATTERN);
const TAG = compilePattern(IMAGE_TAG_PATTERN);

/** The CID of what has an OCI digest (kinds/container-image.md#digests-and-cids). */
export function cidOfDigest(digest: unknown, at = 'digest'): string {
  const m = typeof digest === 'string' ? DIGEST.exec(digest) : null;
  if (m) return cidFromHash(Uint8Array.from(m[1]!.match(/../g)!, (b) => parseInt(b, 16)));
  if (typeof digest === 'string' && /^[a-z0-9]+([+._-][a-z0-9]+)*:[a-zA-Z0-9=_-]+$/.test(digest) && !/^sha256:/i.test(digest)) fail('unsupported', `${at}: only sha256 has a CID`);
  fail('invalid', `${at}: must be sha256: and 64 hex digits`);
}

/** The OCI digest of what has a CID. */
export const digestOf = (cid: string): string => `sha256:${hex(cidHash(cid))}`;

function checkFile(x: unknown, at: string): ImageFile {
  if (!isObject(x)) fail('invalid', `${at}: must be an object`);
  const { mediaType: type, digest, size, platform } = x;
  if (typeof type !== 'string' || type.length > 255 || !FILE_TYPE.matches(type)) fail('invalid', `${at}.mediaType: must be a media type, lowercase, without parameters`);
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) fail('invalid', `${at}.size: must be an integer from 0`);
  const file: ImageFile = { cid: cidOfDigest(digest, `${at}.digest`), size, type };
  if (platform === undefined) return file;
  if (!isObject(platform) || typeof platform.os !== 'string' || typeof platform.architecture !== 'string') fail('invalid', `${at}.platform: must say an os and an architecture`);
  const { os, architecture, variant } = platform;
  if (variant !== undefined && typeof variant !== 'string') fail('invalid', `${at}.platform.variant: must be a string`);
  return { ...file, platform: { os, architecture, ...(variant === undefined ? {} : { variant }) } };
}

const checkFiles = (x: unknown, at: string): ImageFile[] => {
  if (!Array.isArray(x)) fail('invalid', `${at}: must be an array`);
  return x.map((f, i) => checkFile(f, `${at}[${i}]`));
};

/**
 * The manifest these bytes are, checked against what names it (kinds/container-image.md#the-manifest).
 * Its size and type may be unknown, when only its digest is.
 */
export function parseImageManifest(bytes: Uint8Array, ref: { cid: string; size?: number; type?: string }): ImageManifest {
  if ((ref.size !== undefined && bytes.length !== ref.size) || rawCid(bytes) !== ref.cid) fail('invalid', 'manifest: not the bytes named');
  let x: unknown;
  try {
    x = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  } catch {
    fail('invalid', 'manifest: not UTF-8 JSON');
  }
  if (!isObject(x)) fail('invalid', 'manifest: must be an object');
  if (x.schemaVersion !== 2) fail('unsupported', 'manifest.schemaVersion: must be 2');
  // One that could be read as either would be another image to whoever reads it the other way.
  const list = x.manifests !== undefined;
  if (list && (x.config !== undefined || x.layers !== undefined)) fail('invalid', 'manifest: has both manifests, and a config or layers');
  if (x.mediaType !== undefined && ref.type !== undefined && x.mediaType !== ref.type) fail('invalid', 'manifest.mediaType: isn\'t what it\'s named as');
  const type = ref.type ?? x.mediaType ?? (list ? IMAGE_INDEX_TYPES : IMAGE_MANIFEST_TYPES)[0]!;
  if (IMAGE_INDEX_TYPES.includes(type as string)) return { type: type as string, manifests: checkFiles(x.manifests, 'manifest.manifests') };
  if (IMAGE_MANIFEST_TYPES.includes(type as string)) return { type: type as string, config: checkFile(x.config, 'manifest.config'), layers: checkFiles(x.layers, 'manifest.layers') };
  fail('unsupported', 'manifest: of a type this version doesn\'t know');
}

/** Is this file of a manifest one itself, with files of its own? */
export const isImageManifest = (file: Pick<ImageFile, 'type'>): boolean => IMAGE_INDEX_TYPES.includes(file.type) || IMAGE_MANIFEST_TYPES.includes(file.type);

/** An image as people write it (kinds/container-image.md#naming-an-image). */
export interface ImageName {
  /** Whose it is, by a name on a domain. */
  account: Extract<Account, { type: 'name' }>;
  name: string;
  tag: string;
  /** The CID of the manifest that it has to be, whatever the tag names now. */
  cid?: string;
}

/** A name and tag, such as `lantern:1.4.0`, whose tag is `latest` if it has none. */
export function parseImageTag(text: string): { name: string; tag: string } | undefined {
  const at = text.lastIndexOf(':');
  const [name, tag] = at < 0 ? [text, 'latest'] : [text.slice(0, at), text.slice(at + 1)];
  return name.length <= MAX_IMAGE_NAME && NAME.matches(name) && tag.length <= MAX_IMAGE_TAG && TAG.matches(tag) ? { name, tag } : undefined;
}

/** An image's name, such as `ankh://heidi@heidi.example/lantern:1.4.0`, or undefined if it's none. */
export function parseImageName(text: string): ImageName | undefined {
  const m = /^ankh:\/\/(?:([^@/]+)@)?([^@/]+)\/([^@]+)(?:@(sha256:[0-9a-f]{64}))?$/.exec(text);
  const account = m && parseAccount(`acct:${m[1] ?? '_'}@${m[2]}`);
  const named = m && parseImageTag(m[3]!);
  if (!named || account?.type !== 'name') return undefined;
  return { account, ...named, ...(m[4] === undefined ? {} : { cid: cidOfDigest(m[4]) }) };
}
