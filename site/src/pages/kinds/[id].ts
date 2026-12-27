// Each of this repository's kinds' definition at /kinds/<kind>, in the bytes that
// relays serve (07 §4.1): the exact canonical ones its CID names. Whatever headers
// come with them are the host's. In dev, relay-dev.ts
// answers everything else under /kinds/ as a relay would.

import type { APIRoute, GetStaticPaths } from 'astro';
import { officialKinds } from '../../kinds';

export const getStaticPaths = (() => officialKinds().map((k) => ({ params: { id: k.id }, props: { bytes: k.bytes } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) =>
  new Response(new Uint8Array(props.bytes), { headers: { 'Content-Type': 'application/json' } });
