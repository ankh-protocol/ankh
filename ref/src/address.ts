// 02 §5.1 and 04 §1: addresses, `ankh:<identity>/<kind>/<slot>`, and in a
// space (12 §2), the space's address followed by `/<identity>/<kind>/<slot>`;
// and regular records' URIs, `ankh:<identity>/<id>`, in a space after its
// address. Links (02 §5.3) are either, or a person, with relays to find it on.

import { isWellFormedIdentity } from './algs.ts';
import { decodeSlot, encodeSlot, isCid, isWellFormedCid } from './codec.ts';
// Used only inside functions: kinds.ts imports this module too.
import { SPACE_KIND } from './kinds.ts';

/** 02 §2.5: a slot is at most 512 characters. */
export const MAX_SLOT_LENGTH = 512;

const SCHEME = 'ankh:';

/** The parts of an address (04 §1). `space` is absent for an address outside every space. */
export interface Address {
  space?: string;
  author: string;
  kind: string;
  slot: string;
}

/**
 * 02 §5.1: an address as one string, with each slot percent-encoded:
 * `ankh:<author>/<kind>/<slot>`, or in a space, the space's address followed
 * by `/<author>/<kind>/<slot>`. A space record, which is in itself, has the
 * short form.
 */
export function formatAddress(author: string, kind: string, slot: string, space?: string): string {
  const triple = `${author}/${kind}/${encodeSlot(slot)}`;
  const short = SCHEME + triple;
  if (space === undefined || (kind === SPACE_KIND && space === short)) return short;
  return `${space}/${triple}`;
}

/**
 * One `<author>/<kind>/<slot>` triple, as three path segments: a well-formed
 * identity and kind (02 §5.1), whether or not this version supports them, so
 * that an address of a later version's identity or kind is still one.
 */
function parseTriple(parts: string[]): Address | undefined {
  const [author, kind, encoded] = parts as [string, string, string];
  const slot = decodeSlot(encoded);
  if (!isWellFormedIdentity(author) || !isWellFormedCid(kind) || slot === undefined || [...slot].length > MAX_SLOT_LENGTH) return undefined;
  return { author, kind, slot };
}

/** Could this kind be `space`: is it the kind, or one this version doesn't support, which a later version's may be (02 §5.1)? */
const maybeSpace = (kind: string) => kind === SPACE_KIND || !isCid(kind);

/**
 * 02 §5.1: the parts of an address in its one canonical form: an identity, a
 * kind (a CID, 03 §2) and a slot, and the space it is in, if any (12 §2).
 * A space record's address is its own space. Undefined if it isn't one. The
 * identity and kinds need only be well-formed (02 §5.1).
 */
export function parseAddress(s: unknown): Address | undefined {
  if (typeof s !== 'string' || !s.startsWith(SCHEME)) return undefined;
  const parts = s.slice(SCHEME.length).split('/');
  if (parts.length === 3) {
    const a = parseTriple(parts);
    return a && a.kind === SPACE_KIND ? { ...a, space: s } : a;
  }
  if (parts.length !== 6) return undefined;
  const space = parseTriple(parts.slice(0, 3));
  const a = parseTriple(parts.slice(3));
  // A space is never inside another (12 §1).
  if (!space || !maybeSpace(space.kind) || !a || a.kind === SPACE_KIND) return undefined;
  return { ...a, space: SCHEME + parts.slice(0, 3).join('/') };
}

/** The parts of a regular record's URI (02 §5.1). `space` is absent for a record outside every space. */
export interface RecordUri {
  space?: string;
  author: string;
  id: string;
}

/** 02 §5.1: a regular record's URI, `ankh:<author>/<id>`, or in a space, the space's address followed by `/<author>/<id>`. */
export function formatRecordUri(author: string, id: string, space?: string): string {
  return space === undefined ? `${SCHEME}${author}/${id}` : `${space}/${author}/${id}`;
}

/**
 * 02 §5.1: the parts of a regular record's URI in its one form: an identity and
 * an id, both well-formed, after the address of the space it is in, if any.
 * Undefined if it isn't one.
 */
export function parseRecordUri(s: unknown): RecordUri | undefined {
  if (typeof s !== 'string' || !s.startsWith(SCHEME)) return undefined;
  const parts = s.slice(SCHEME.length).split('/');
  if (parts.length !== 2 && parts.length !== 5) return undefined;
  const [author, id] = parts.slice(-2) as [string, string];
  if (!isWellFormedIdentity(author) || !isWellFormedCid(id)) return undefined;
  if (parts.length === 2) return { author, id };
  const space = parseTriple(parts.slice(0, 3));
  if (!space || !maybeSpace(space.kind)) return undefined;
  return { author, id, space: SCHEME + parts.slice(0, 3).join('/') };
}

/** Is this a well-formed address in its one form (02 §5.1)? */
export function isAddress(x: unknown): x is string {
  return parseAddress(x) !== undefined;
}

/** 12 §1: the owner and slot of a space, from its address. Undefined if it isn't a space record's address. */
export function parseSpace(s: unknown): { owner: string; slot: string } | undefined {
  const a = parseAddress(s);
  return a && a.kind === SPACE_KIND && a.space === s ? { owner: a.author, slot: a.slot } : undefined;
}

/** 02 §5.3: how many of a link's relays count. */
export const MAX_LINK_RELAYS = 4;

/** A link's parts (02 §5.3): what it leads to, relays to find it on, and its other parameters, the first of each name. */
export interface Link {
  uri: string;
  relays: string[];
  parameters: Record<string, string>;
}

/** 07 §1.1: is this an `https` base URL, as the URL Standard serializes it, without a `/` at its end? */
function isRelayUrl(s: string): boolean {
  if (!s.startsWith('https://') || /[?#]/.test(s) || s.endsWith('/') || !URL.canParse(s)) return false;
  const { href, username, password } = new URL(s);
  return !username && !password && (href === s || href === `${s}/`);
}

/** What a parameter's value may have as it is: what a query may (RFC 3986 §3.4), but for what separates parameters, and `+`, which some read as a space. */
const parameterValue = (s: string) => encodeURIComponent(s).replace(/%(?:2F|3A|40|3F|2C|3B|24)/g, (x) => decodeURIComponent(x));

/** 02 §5.3: a link to a record or an address by its URI, or to a person by their DID. */
export function formatLink(to: string, relays: readonly string[] = [], parameters: Readonly<Record<string, string>> = {}): string {
  const uri = isWellFormedIdentity(to) ? SCHEME + to : to;
  const all = [...relays.map((r) => ['relay', r] as const), ...Object.entries(parameters)];
  return uri + all.map(([name, value], i) => `${i ? '&' : '?'}${name}=${parameterValue(value)}`).join('');
}

/** 02 §5.3: the parts of a link, a person's `uri` being their DID. Undefined if it leads to nothing with a URI. */
export function parseLink(s: unknown): Link | undefined {
  if (typeof s !== 'string' || !s.startsWith(SCHEME)) return undefined;
  const [before] = s.split('#', 1) as [string];
  const at = before.indexOf('?');
  const named = at < 0 ? before : before.slice(0, at);
  const person = named.slice(SCHEME.length);
  const uri = isWellFormedIdentity(person) ? person : isAddress(named) || parseRecordUri(named) ? named : undefined;
  if (uri === undefined) return undefined;
  const relays = new Set<string>();
  const parameters = new Map<string, string>();
  for (const [name, value] of new URLSearchParams(at < 0 ? '' : before.slice(at))) {
    if (name === 'relay') {
      if (relays.size < MAX_LINK_RELAYS && isRelayUrl(value)) relays.add(value);
    } else if (!parameters.has(name)) parameters.set(name, value);
  }
  return { uri, relays: [...relays], parameters: Object.fromEntries(parameters) };
}
