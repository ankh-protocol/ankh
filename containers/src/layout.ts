// A folder in OCI's image layout, which is how images go to and from the programs
// that make and run them (https://github.com/opencontainers/image-spec/blob/main/image-layout.md).

import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, openAsBlob, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { cidFromHash, digestOf, IMAGE_INDEX_TYPES, isImageManifest, MAX_IMAGE_MANIFEST, parseImageManifest, rawCid, type ImageFile, type ImageManifest, type ImageRef } from '../../ref/src/index.ts';

const REF_NAME = 'org.opencontainers.image.ref.name';

interface Descriptor {
  mediaType: string;
  digest: string;
  size: number;
  annotations?: Record<string, string>;
}

const nameOf = (d: Descriptor) => d.annotations?.[REF_NAME];

export class Layout {
  readonly dir: string;

  private constructor(dir: string) {
    this.dir = dir;
  }

  static open(dir: string): Layout {
    if (existsSync(dir) && !statSync(dir).isDirectory()) throw new Error(`${dir} is a file: unpack it to a folder first, if it's an OCI archive`);
    if (!existsSync(join(dir, 'oci-layout')) || !existsSync(join(dir, 'index.json'))) throw new Error(`${dir} isn't in OCI's image layout: podman save --format oci-dir -o ${dir} <image>`);
    return new Layout(dir);
  }

  /** One to pull into: a new folder, or one that has images already. */
  static make(dir: string): Layout {
    if (existsSync(join(dir, 'oci-layout'))) return Layout.open(dir);
    if (existsSync(dir) && (!statSync(dir).isDirectory() || readdirSync(dir).length > 0)) throw new Error(`${dir} has something else in it`);
    mkdirSync(join(dir, 'blobs/sha256'), { recursive: true });
    writeFileSync(join(dir, 'index.json'), JSON.stringify({ schemaVersion: 2, mediaType: IMAGE_INDEX_TYPES[0], manifests: [] }));
    writeFileSync(join(dir, 'oci-layout'), JSON.stringify({ imageLayoutVersion: '1.0.0' }));
    return new Layout(dir);
  }

  private get index(): { manifests: Descriptor[] } {
    return JSON.parse(readFileSync(join(this.dir, 'index.json'), 'utf8')) as { manifests: Descriptor[] };
  }

  path(cid: string): string {
    return join(this.dir, 'blobs', digestOf(cid).replace(':', '/'));
  }

  /** The image in it, or of several, the one with this name. */
  image(name?: string): ImageRef {
    // Its index is a manifest like any other, but for its name.
    const bytes = readFileSync(join(this.dir, 'index.json'));
    const found = parseImageManifest(bytes, { cid: rawCid(bytes), type: IMAGE_INDEX_TYPES[0]! });
    if (!('manifests' in found)) throw new Error(`${this.dir}/index.json isn't an index`);
    const { manifests } = this.index;
    const images = found.manifests.filter((f, i) => isImageManifest(f) && (name === undefined || nameOf(manifests[i]!) === name));
    const [first, ...others] = [...new Map(images.map((f) => [f.cid, f])).values()];
    if (first && others.length === 0) return { cid: first.cid, size: first.size, type: first.type };
    const names = manifests.map((m) => nameOf(m) ?? m.digest).join(', ');
    throw new Error(first ? `${this.dir} has several images: say which with --ref, of ${names}` : name === undefined ? `${this.dir} has no image` : `${this.dir} has no image ${name}, but ${names}`);
  }

  manifest(file: ImageRef): ImageManifest {
    if (file.size > MAX_IMAGE_MANIFEST) throw new Error(`the manifest ${digestOf(file.cid)} is larger than any may be`);
    return parseImageManifest(readFileSync(this.path(file.cid)), file);
  }

  /** Does it have this file, whole? */
  async has(file: { cid: string; size: number }): Promise<boolean> {
    const path = this.path(file.cid);
    if (!existsSync(path) || statSync(path).size !== file.size) return false;
    const hash = createHash('sha256');
    for await (const part of createReadStream(path)) hash.update(part as Uint8Array);
    return cidFromHash(hash.digest()) === file.cid;
  }

  /** A file's bytes to send, which are read as they go. */
  blob(cid: string): Promise<Blob> {
    return openAsBlob(this.path(cid));
  }

  /** Writes a file as it comes. It's in its place only once it's all there, and is what it should be. */
  async write(file: { cid: string; size: number }, body: AsyncIterable<Uint8Array>): Promise<void> {
    const path = this.path(file.cid);
    const part = `${path}.${randomUUID()}`;
    const hash = createHash('sha256');
    let length = 0;
    const checked = new Transform({
      transform(chunk: Uint8Array, _, done) {
        hash.update(chunk);
        length += chunk.length;
        if (length > file.size) done(new Error(`it sent more than ${file.size} bytes`));
        else done(null, chunk);
      },
    });
    try {
      await pipeline(Readable.from(body), checked, createWriteStream(part));
      if (length !== file.size || cidFromHash(hash.digest()) !== file.cid) throw new Error(`not the bytes of ${digestOf(file.cid)}`);
      renameSync(part, path);
    } finally {
      rmSync(part, { force: true });
    }
  }

  /** Has it name an image, in place of the one that had the name. */
  name(file: ImageRef, name: string): void {
    const index = this.index;
    const manifests = [...index.manifests.filter((m) => nameOf(m) !== name), { mediaType: file.type, digest: digestOf(file.cid), size: file.size, annotations: { [REF_NAME]: name } }];
    const path = join(this.dir, 'index.json');
    writeFileSync(`${path}.new`, JSON.stringify({ ...index, manifests }));
    renameSync(`${path}.new`, path);
  }
}

/** The files that a manifest names. */
export const filesOf = (m: ImageManifest): ImageFile[] => ('manifests' in m ? m.manifests : [m.config, ...m.layers]);
