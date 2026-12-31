// Accounts elsewhere: what each names itself, and where it says which identities
// are its owner's (kinds/linked-account.md). Fetching is up to clients: what's here reads
// what they got.

import { schnorr } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bech32, hex as base16 } from '@scure/base';
import { isWellFormedIdentity } from './algs.ts';
import { hex, isObject, utf8 } from './codec.ts';
import { isUrl, urlForm } from './kinds.ts';

/** An account, as its URI names it (kinds/linked-account.md#which-accounts). */
export type Account =
  | { type: 'name'; local: string; domain: string }
  | { type: 'github'; login: string }
  | { type: 'activitypub'; id: string }
  | { type: 'nostr'; publicKey: string };

/** The kind of the Nostr event that a Nostr account signs: ANKH on a telephone's keys, and a 0, as relays don't store the kinds from 20000 to 29999. */
export const NOSTR_ACCOUNT_KIND = 26_540;

const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const NAME = new RegExp(`^acct:([a-z0-9._-]{1,64})@((?:${LABEL}\\.)+(?=[a-z0-9-]*[a-z])${LABEL})$`);
const GITHUB = /^https:\/\/github\.com\/([a-z0-9][a-z0-9_-]{0,38})$/;
const GIST = /^[0-9a-f]{1,64}$/;

function npub(text: string): string | undefined {
  try {
    const { prefix, bytes } = bech32.decodeToBytes(text);
    return prefix === 'npub' && bytes.length === 32 ? hex(bytes) : undefined;
  } catch {
    return undefined;
  }
}

/** The account a URI names, or undefined if it's of no sort listed, or isn't in the one form it has. */
export function parseAccount(uri: string): Account | undefined {
  const name = NAME.exec(uri);
  if (name) return name[2]!.length <= 253 ? { type: 'name', local: name[1]!, domain: name[2]! } : undefined;
  if (uri.startsWith('nostr:')) {
    const text = uri.slice('nostr:'.length);
    const publicKey = text === text.toLowerCase() ? npub(text) : undefined;
    return publicKey === undefined ? undefined : { type: 'nostr', publicKey };
  }
  if (!uri.startsWith('https://') || !isUrl(uri)) return undefined;
  if (new URL(uri).host !== 'github.com') return { type: 'activitypub', id: uri };
  const github = GITHUB.exec(uri);
  return github ? { type: 'github', login: github[1]! } : undefined;
}

/**
 * The document that says whose an account is, or undefined if there's none to fetch: a Nostr
 * account signs instead, and a GitHub account's is the gist that a record's `proof` names.
 */
export function accountDocument(account: Account, proof?: string): string | undefined {
  switch (account.type) {
    case 'name':
      return `https://${account.domain}/.well-known/ankh.json?name=${account.local}`;
    case 'github':
      return proof !== undefined && GIST.test(proof) ? `https://api.github.com/gists/${proof}` : undefined;
    case 'activitypub':
      return account.id;
    case 'nostr':
      return undefined;
  }
}

/** What a GitHub account's gist says, and nothing else (kinds/linked-account.md#gists). It names the account, so a fork of it is no use to another. */
export const gistText = (login: string, identity: string): string => `The GitHub account ${login} is linked to the Ankh identity ${identity}`;

/** The types of actors ActivityStreams has. */
const ACTORS: ReadonlySet<unknown> = new Set(['Application', 'Group', 'Organization', 'Person', 'Service']);

/** The identity that one of a gist's files links an account to, if that's all it says. */
function inGist(login: string, file: unknown): string[] {
  if (!isObject(file) || typeof file.content !== 'string') return [];
  const text = file.content.trim();
  const identity = text.slice(text.lastIndexOf(' ') + 1);
  return isWellFormedIdentity(identity) && text === gistText(login, identity) ? [identity] : [];
}

/** The identity in a field of an actor's profile, if it's named Ankh. Servers may put its value in HTML. */
function inField(field: unknown): string[] {
  if (!isObject(field) || typeof field.name !== 'string' || typeof field.value !== 'string') return [];
  const identity = field.value.replace(/<[^>]*>/g, '').trim();
  return field.name.trim().toLowerCase() === 'ankh' && isWellFormedIdentity(identity) ? [identity] : [];
}

/**
 * The identities that an account's document names as its owner's, or undefined if it isn't
 * that account's document. It reads only what the account's owner writes: a page has others' words too.
 */
export function identitiesOf(account: Account, document: unknown): string[] | undefined {
  if (!isObject(document)) return undefined;
  switch (account.type) {
    case 'name': {
      if (!isObject(document.names)) return undefined;
      const identity = Object.hasOwn(document.names, account.local) ? document.names[account.local] : undefined;
      return typeof identity === 'string' && isWellFormedIdentity(identity) ? [identity] : [];
    }
    case 'github':
      if (!isObject(document.owner) || typeof document.owner.login !== 'string' || document.owner.login.toLowerCase() !== account.login) return undefined;
      return isObject(document.files) ? Object.values(document.files).flatMap((f) => inGist(account.login, f)) : undefined;
    case 'activitypub': {
      if (typeof document.id !== 'string' || urlForm(document.id) !== account.id || ![document.type].flat().some((t) => ACTORS.has(t))) return undefined;
      return [document.attachment].flat().flatMap(inField);
    }
    default:
      return undefined;
  }
}

/** Is this a relay's base URL in its one form (07 §1.1), over https? */
function isRelayUrl(x: unknown): x is string {
  if (typeof x !== 'string' || !x.startsWith('https://') || /[?#]|\/$/.test(x) || !URL.canParse(x)) return false;
  const url = new URL(x);
  return url.username === '' && url.password === '' && url.href.replace(/\/$/, '') === x;
}

/** Where a names file says to look for an identity's records (kinds/linked-account.md#names): hints, at most 3. */
export function relaysOf(document: unknown, identity: string): string[] {
  const relays = isObject(document) && isObject(document.relays) && Object.hasOwn(document.relays, identity) ? document.relays[identity] : undefined;
  if (!Array.isArray(relays)) return [];
  return relays.filter(isRelayUrl).slice(0, 3);
}

/** The id of a Nostr event (NIP-01). */
export function nostrEventId(e: { pubkey: string; created_at: number; kind: number; tags: string[][]; content: string }): string {
  return hex(sha256(utf8(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))));
}

/** Whether a record's `proof` is an event by which a Nostr account links itself to an identity (kinds/linked-account.md#nostr). */
export function checkNostrProof(publicKey: string, identity: string, proof: string): boolean {
  let e: unknown;
  try {
    e = JSON.parse(proof);
  } catch {
    return false;
  }
  if (!isObject(e) || e.kind !== NOSTR_ACCOUNT_KIND || e.pubkey !== publicKey) return false;
  const { created_at, tags, content, sig } = e;
  if (!Number.isSafeInteger(created_at) || typeof content !== 'string' || typeof sig !== 'string' || !/^[0-9a-f]{128}$/.test(sig)) return false;
  if (!Array.isArray(tags) || !tags.every((t) => Array.isArray(t) && t.every((x) => typeof x === 'string'))) return false;
  if (!tags.some((t) => t[0] === 'i' && t[1] === identity)) return false;
  const id = nostrEventId({ pubkey: publicKey, created_at: created_at as number, kind: NOSTR_ACCOUNT_KIND, tags, content });
  return e.id === id && schnorr.verify(base16.decode(sig), base16.decode(id), base16.decode(publicKey));
}
