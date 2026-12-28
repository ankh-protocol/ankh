// Pushing and pulling container images (kinds/container-image.md).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  CONTAINER_IMAGE_DEFINITION, CONTAINER_IMAGE_KIND, digestOf, isImageManifest, MAX_IMAGE_MANIFEST, parseAddress, parseImageManifest, parseImageName, parseLink, slotFrom, uriOf,
  type AnkhRecord, type Body, type ImageFile, type ImageManifest, type ImageRef,
} from '../../ref/src/index.ts';
import { bytes, document, FileServer, findHomes, firstOf, fromMirrors, later, namesUrl, publishToHomes, read, reasonOf, Relay, whoIs, type Homes, type Say } from '../../git/src/net.ts';
import { data, type Signs } from '../../git/src/signer.ts';
import { filesOf, type Layout } from './layout.ts';

/** How many files are fetched at once. */
const AT_ONCE = 4;
/** How many files a server is asked to keep in one request (15 §4). */
const MAX_KEEP = 1000;

interface ImageBody {
  name: string;
  tag: string;
  manifest: ImageRef;
  mirrors: string[];
}

export interface Platform {
  os: string;
  architecture: string;
  variant?: string;
}

/** `linux/arm64`, or `linux/arm/v7`. */
export function parsePlatform(text: string): Platform {
  const [os, architecture, variant, ...more] = text.split('/');
  if (!os || !architecture || variant === '' || more.length) throw new Error(`${text} isn't a platform, such as linux/arm64`);
  return { os, architecture, ...(variant === undefined ? {} : { variant }) };
}

/** What containers run on here: Linux, also in the virtual machine that they're in on other systems. */
export const HERE: Platform = { os: 'linux', architecture: ({ x64: 'amd64', ia32: '386' } as Record<string, string>)[process.arch] ?? process.arch };

async function homesFrom(identity: string, relays: readonly string[]): Promise<Homes> {
  if (relays.length === 0) throw new Error('no relay is known to look on: --relay https://relay.example.com');
  return findHomes(identity, relays);
}

// ---------------------------------------------------------------------------
// Pushing (kinds/container-image.md#pushing)

/** Every file of an image, each once, and each manifest after all that it names. */
export async function allFiles(layout: Layout, root: ImageRef): Promise<ImageRef[]> {
  const found = new Map<string, ImageRef>();
  const add = async (file: ImageRef): Promise<void> => {
    if (found.has(file.cid)) return;
    if (!(await layout.has(file))) throw new Error(`${layout.dir} lacks ${digestOf(file.cid)}, or has other bytes there: save the image again, for all its platforms`);
    if (isImageManifest(file)) for (const f of filesOf(layout.manifest(file))) await add(f);
    found.set(file.cid, file);
  };
  await add(root);
  return [...found.values()];
}

export interface PushOptions {
  /** Relays to look for the user's homes on. */
  relays: readonly string[];
  /** The file servers to put it on, if not the user's. */
  files: readonly string[];
  summary?: string;
  source?: string;
}

export async function push(layout: Layout, image: ImageRef, as: { name: string; tag: string }, signer: Signs, o: PushOptions, say: Say): Promise<AnkhRecord> {
  const files = await allFiles(layout, image);
  const homes = await homesFrom(signer.identity, o.relays);
  const servers = o.files.length ? o.files : homes.files;
  if (servers.length === 0) throw new Error('no file server is known to upload to: --files https://files.example.com');

  const took: string[] = [];
  const failed: string[] = [];
  for (const url of servers) {
    try {
      await upload(layout, files, new FileServer(url, signer), say);
      took.push(url);
    } catch (e) {
      failed.push(`${new URL(url).host}: ${reasonOf(e)}`);
    }
  }
  if (took.length === 0) throw new Error(failed.join('; '));
  for (const f of failed) say(`warning: not on every file server: ${f}`);

  const slot = slotFrom(CONTAINER_IMAGE_DEFINITION, { author: signer.identity, body: as })!;
  // Its first home says what it takes the place of, as pushes go there first.
  const old = await new Relay(homes.relays[0]!).at(signer.identity, CONTAINER_IMAGE_KIND, slot);
  const body: Body = {
    ...old?.body, ...as, manifest: { ...image }, mirrors: took.map((url) => `${url}/files/{cid}`),
    ...(o.summary === undefined ? {} : { summary: o.summary }), ...(o.source === undefined ? {} : { source: o.source }),
  };
  const now = later(old);
  const record = await signer.sign({ kind: CONTAINER_IMAGE_KIND, slot, published: old?.published ?? now, updated: now, body }, Relay.work(homes.relays));
  const taken = await publishToHomes(homes.relays, record, signer, old?.id ?? null, say);
  if (!taken) throw new Error(`someone else pushed ${as.name}:${as.tag} in the meantime: push again, if it's still yours to replace`);
  return taken;
}

/** Has a server keep every file, and sends those it lacks, in the order given. */
async function upload(layout: Layout, files: readonly ImageRef[], server: FileServer, say: Say): Promise<void> {
  const most = await server.maxBytes();
  const large = files.find((f) => f.size > most);
  if (large) throw new Error(`it takes files of ${bytes(most)} at most, and a layer has ${bytes(large.size)}`);
  const lacking = new Set<string>();
  for (let i = 0; i < files.length; i += MAX_KEEP) for (const cid of await server.keep(files.slice(i, i + MAX_KEEP).map(({ cid, size }) => ({ cid, size })))) lacking.add(cid);
  const send = files.filter((f) => lacking.has(f.cid));
  say(send.length === 0 ? `${new URL(server.url).host} has it all` : `Uploading ${bytes(send.reduce((n, f) => n + f.size, 0))} of ${bytes(files.reduce((n, f) => n + f.size, 0))} to ${new URL(server.url).host}`);
  for (const f of send) await server.put(f.cid, await layout.blob(f.cid), f.type);
}

// ---------------------------------------------------------------------------
// Pulling (kinds/container-image.md#pulling)

/** An image as its author's records have it: its manifest, and where its files are. */
export interface Found {
  name: string;
  tag: string;
  manifest: { cid: string; size?: number; type?: string };
  mirrors: string[];
}

/** Notes the version of a record that was seen, so that no relay can take the tag back to one before it. */
function see(record: AnkhRecord): void {
  const path = join(data, 'images.json');
  let seen: Record<string, string> = {};
  try {
    seen = JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>;
  } catch {
    // None were seen yet.
  }
  const address = uriOf(record);
  const last = seen[address];
  if (last !== undefined && record.updated! < last) throw new Error(`the relays have a version of this image from before ${last}, which was seen already. If its author did take it back, delete ${path}`);
  if (last === record.updated) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ ...seen, [address]: record.updated }));
}

/** Finds an image by its name, its address or a link to it (kinds/container-image.md#naming-an-image). */
export async function find(text: string, relays: readonly string[], get: (url: string) => Promise<unknown> = document): Promise<Found> {
  const link = parseLink(text);
  const address = link && parseAddress(link.uri);
  if (link && address) {
    if (address.kind !== CONTAINER_IMAGE_KIND) throw new Error('that address isn\'t of a container image');
    if (address.space !== undefined) throw new Error('images in spaces aren\'t supported yet');
    const homes = await homesFrom(address.author, [...link.relays, ...relays]);
    return current(await firstOf(homes.relays, (url) => new Relay(url).at(address.author, address.kind, address.slot)), text);
  }
  const named = parseImageName(text);
  if (!named) throw new Error(`${text} is neither ankh://name@domain/image:tag, nor an address or a link`);
  const { identity, hints } = whoIs(named.account, await get(namesUrl(named.account)));
  const homes = await homesFrom(identity, [...hints, ...relays]);
  const { name, tag, cid } = named;
  if (cid === undefined) {
    const slot = slotFrom(CONTAINER_IMAGE_DEFINITION, { author: identity, body: { name, tag } })!;
    return current(await firstOf(homes.relays, (url) => new Relay(url).at(identity, CONTAINER_IMAGE_KIND, slot)), text);
  }
  // By its digest: any of the image's tags says where its files are, though none may name it any more.
  const where = { kind: CONTAINER_IMAGE_KIND, author: identity, 'body.name': name };
  const tags = (await firstOf(homes.relays, async (url) => {
    const found = (await new Relay(url).query({ where, sort: { updated: -1 }, limit: 100 })).filter((r) => r.author === identity && r.kind === CONTAINER_IMAGE_KIND && r.body.name === name);
    return found.length ? found : undefined;
  }))?.map((r) => r.body as unknown as ImageBody) ?? [];
  if (tags.length === 0) throw new Error(`there's no image ${text}`);
  const exact = tags.find((t) => t.manifest.cid === cid);
  return { name, tag, manifest: exact?.manifest ?? { cid }, mirrors: exact?.mirrors ?? [...new Set(tags.flatMap((t) => t.mirrors))] };
}

function current(record: AnkhRecord | undefined, text: string): Found {
  if (!record) throw new Error(`there's no image ${text}`);
  see(record);
  const { name, tag, manifest, mirrors } = record.body as unknown as ImageBody;
  return { name, tag, manifest, mirrors };
}

const runsOn = (file: ImageFile, on: Platform) =>
  file.platform?.os === on.os && file.platform.architecture === on.architecture && (on.variant === undefined || file.platform.variant === on.variant);

/** Gets an image into a layout, for one platform, or for all that it's made for. Gives the manifest that it's by there. */
export async function pull(image: Found, layout: Layout, on: Platform | undefined, say: Say): Promise<ImageRef> {
  const manifests = new Map<string, Uint8Array>();
  const files = new Map<string, ImageRef>();
  const get = async (ref: Found['manifest']): Promise<{ file: ImageRef; manifest: ImageManifest }> => {
    const most = ref.size ?? MAX_IMAGE_MANIFEST;
    if (most > MAX_IMAGE_MANIFEST) throw new Error(`the manifest ${digestOf(ref.cid)} is larger than any may be`);
    const [sent, manifest] = await fromMirrors(image.mirrors, ref.cid, async (body) => {
      const sent = await read(body, most);
      return [sent, parseImageManifest(sent, ref)] as const;
    });
    manifests.set(ref.cid, sent);
    return { file: { cid: ref.cid, size: sent.length, type: manifest.type }, manifest };
  };
  /** The image itself, for `on`: the first in a list that runs there. */
  const choose = async (ref: Found['manifest']): Promise<ImageRef | undefined> => {
    const { file, manifest } = await get(ref);
    if ('manifests' in manifest && on) {
      const images = manifest.manifests.filter(isImageManifest);
      // One that doesn't say what it's for may be a list that does, or run anywhere.
      for (const f of [...images.filter((f) => runsOn(f, on)), ...images.filter((f) => !f.platform)]) {
        const found = await choose(f);
        if (found) return found;
      }
      return undefined;
    }
    for (const f of filesOf(manifest)) {
      if (!isImageManifest(f)) files.set(f.cid, f);
      else if (!manifests.has(f.cid)) await choose(f);
    }
    return file;
  };
  const chosen = await choose(image.manifest);
  if (!chosen) throw new Error(`it isn't made for ${on!.os}/${on!.architecture}: choose another with --platform, or --all`);

  const lacking: ImageRef[] = [];
  for (const f of files.values()) if (!(await layout.has(f))) lacking.push(f);
  if (lacking.length) say(`Fetching ${bytes(lacking.reduce((n, f) => n + f.size, 0))}`);
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let f = lacking.shift(); f; f = lacking.shift()) {
      const file = f;
      try {
        await fromMirrors(image.mirrors, file.cid, (body) => layout.write(file, body));
      } catch (e) {
        // Without it, the others are of no use.
        lacking.length = 0;
        throw e;
      }
    }
  }));
  // Manifests last, and lists after what's on them, so that whatever one names is there.
  const parts = (x: Uint8Array) => (async function* () { yield x; })();
  for (const [cid, sent] of [...manifests].reverse()) if (cid === chosen.cid || !on) await layout.write({ cid, size: sent.length }, parts(sent));
  // What programs call images that are from no registry.
  layout.name(chosen, `localhost/${image.name}:${image.tag}`);
  return chosen;
}
