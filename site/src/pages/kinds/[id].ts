// Each of this repository's kinds' definition at /kinds/<kind>, as relays serve it (05
// §4.1): the exact canonical bytes its CID names. In dev, relay-dev.ts
// answers everything else under /kinds/ as a relay would.

import type { APIRoute, GetStaticPaths } from 'astro';
import { officialKinds } from '../../kinds';

export const getStaticPaths = (() => officialKinds().map((k) => ({ params: { id: k.id }, props: { bytes: k.bytes } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) =>
  new Response(new Uint8Array(props.bytes), { headers: { 'Content-Type': 'application/ankh-definition+json' } });
