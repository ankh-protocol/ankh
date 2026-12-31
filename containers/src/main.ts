#!/usr/bin/env node
// `ankh-image`: container images on Ankh, from the command line (kinds/container-image.md).

import { parseArgs } from 'node:util';
import { CONTAINER_IMAGE_KIND, digestOf, isRelayUrl, parseImageTag, uriOf } from '../../ref/src/index.ts';
import { reasonOf } from './net.ts';
import { Wire, type Program } from './signer.ts';
import { find, HERE, parsePlatform, pull, push } from './image.ts';
import { Layout } from './layout.ts';

const USAGE = `ankh-image <command>

  push <folder> <name>[:<tag>]    Upload an image, and have a tag of yours name it
       [--summary <text>] [--source <url>]
       [--ref <name>]             Which image, if the folder has several
  pull <image> <folder>           Get one: ankh://heidi@heidi.example/lantern:1.4.0,
                                  that with @sha256:… after it, or a link
       [--platform linux/arm64]   For another machine than this
       [--all]                    For every machine that it's made for

  --relay <url>   A relay to look for people's homes on. Or ANKH_RELAYS, with spaces between
  --files <url>   A relay to upload files to, in place of yours. Or ANKH_FILES

The folder is in OCI's image layout:
  podman save --format oci-dir -o lantern localhost/lantern
  podman pull oci:lantern:localhost/lantern:latest`;

const PROGRAM: Program = { name: 'Container images', file: 'containers.json', kinds: [CONTAINER_IMAGE_KIND] };
const say = (line: string) => process.stderr.write(`ankh-image: ${line}\n`);

function urls(given: string[] | undefined, variable: string): string[] {
  const all = given ?? process.env[variable]?.split(/\s+/).filter((x) => x !== '') ?? [];
  for (const url of all) if (!isRelayUrl(url)) throw new Error(`${url} isn't a relay's URL, which is like https://relay.example.com, with nothing after it`);
  return all;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      relay: { type: 'string', multiple: true }, files: { type: 'string', multiple: true }, ref: { type: 'string' }, summary: { type: 'string' }, source: { type: 'string' },
      platform: { type: 'string' }, all: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
  const [command, first, second, ...more] = positionals;
  if (values.help || command === undefined) return console.log(USAGE);
  if ((command !== 'push' && command !== 'pull') || first === undefined || second === undefined || more.length) throw new Error('it takes push or pull, and two things: ankh-image --help');
  const relays = urls(values.relay, 'ANKH_RELAYS');

  if (command === 'pull') {
    const layout = Layout.make(second);
    const chosen = await pull(await find(first, relays), layout, values.all ? undefined : values.platform === undefined ? HERE : parsePlatform(values.platform), say);
    console.log(digestOf(chosen.cid));
    return;
  }
  const as = parseImageTag(second);
  if (!as) throw new Error(`${second} isn't a name and tag, such as lantern:1.4.0`);
  const layout = Layout.open(first);
  const image = layout.image(values.ref);
  const files = urls(values.files, 'ANKH_FILES');
  const wire = new Wire(PROGRAM, files);
  try {
    const record = await push(layout, image, as, await wire.own(), { relays, files, summary: values.summary, source: values.source }, say);
    console.log(`${uriOf(record)}\n${digestOf(image.cid)}`);
  } finally {
    wire.close();
  }
}

try {
  await main();
} catch (e) {
  say(reasonOf(e));
  process.exitCode = 1;
}
