// Each of this repository's kinds' definition at /files/<kind>, in the bytes that
// relays serve (07 §4.1): the exact canonical ones its CID names. A host of static files
// can't tell that they're JSON, so links to them have a name to save them as. In dev, relay-dev.ts
// answers everything else under /files/ as a relay would.

import type { APIRoute, GetStaticPaths } from 'astro';
import { officialKinds } from '../../kinds';
import { REPO } from '../../paths';

export const getStaticPaths = (() => officialKinds(REPO).map((k) => ({ params: { id: k.id }, props: { bytes: k.bytes } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) =>
  new Response(new Uint8Array(props.bytes), { headers: { 'Content-Type': 'application/json' } });
