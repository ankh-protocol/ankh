// Each of this repository's kinds' definition at /files/<kind>.json, in the bytes that
// relays serve (07 §4.1): the exact canonical ones its CID names. A host of static
// files knows their type by that name. They're at /files/<kind> too, for whoever has
// only the kind, with whatever type the host gives. In dev, relay-dev.ts
// answers everything else under /files/ as a relay would.

import type { APIRoute, GetStaticPaths } from 'astro';
import { officialKinds } from '../../kinds';
import { REPO } from '../../paths';

export const getStaticPaths = (() => officialKinds(REPO).flatMap((k) => [`${k.id}.json`, k.id].map((id) => ({ params: { id }, props: { bytes: k.bytes } })))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) =>
  new Response(new Uint8Array(props.bytes), { headers: { 'Content-Type': 'application/json' } });
