// Accounts elsewhere: what each names itself, where it says which identities
// are its owner's, and what its key signs (kinds/linked-account.md). Fetching is up to
// clients: what's here reads what they got.

import { schnorr, secp256k1 } from '@noble/curves/secp256k1.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { base64, bech32, bech32m, hex as base16 } from '@scure/base';
import { isWellFormedIdentity } from './algs.ts';
import { concat, hex, isObject, utf8 } from './codec.ts';
import { isUrl, urlForm } from './kinds.ts';

/** An account, as its URI names it (kinds/linked-account.md#which-accounts). */
export type Account =
  | { type: 'name'; local: string; domain: string }
  | { type: 'github'; login: string }
  | { type: 'activitypub'; id: string }
  | { type: 'nostr'; publicKey: string }
  | { type: 'ethereum'; chain: string; address: string }
  | { type: 'bitcoin'; version: number; program: Uint8Array };

/** What a check finds (kinds/linked-account.md#checking): `unknown` is that it couldn't tell. */
export type LinkState = 'linked' | 'unlinked' | 'unknown';

/** An account record's `proof`: what the account's key signed. */
export interface AccountProof {
  signature: string;
  signed: string;
  until: string;
}

/** The kind of the Nostr event a Nostr account signs, which relays don't store. */
export const NOSTR_ACCOUNT_KIND = 26_540;

const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const NAME = new RegExp(`^acct:([a-z0-9._-]{1,64})@((?:${LABEL}\\.)+(?=[a-z0-9-]*[a-z])${LABEL})$`);
const GITHUB = /^https:\/\/github\.com\/([a-z0-9][a-z0-9_-]{0,38})$/;
const ETHEREUM = /^did:pkh:eip155:([1-9][0-9]{0,31}):(0x[0-9a-f]{40})$/;
const BITCOIN = /^did:pkh:bip122:000000000019d6689c085ae165831e93:(bc1[a-z0-9]+)$/;

function npub(text: string): string | undefined {
  try {
    const { prefix, bytes } = bech32.decodeToBytes(text);
    return prefix === 'npub' && bytes.length === 32 ? hex(bytes) : undefined;
  } catch {
    return undefined;
  }
}

/** A native SegWit address's version and program (BIP 141, BIP 350). */
function segwit(address: string): { version: number; program: Uint8Array } | undefined {
  for (const code of [bech32, bech32m]) {
    try {
      const { words } = code.decode(address as `${string}1${string}`, 90);
      const version = words[0]!;
      const program = code.fromWords(words.slice(1));
      if ((version === 0) !== (code === bech32) || version > 16) return undefined;
      if (program.length < 2 || program.length > 40 || (version === 0 && program.length !== 20 && program.length !== 32)) return undefined;
      return { version, program };
    } catch {
      // The other checksum, or neither.
    }
  }
  return undefined;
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
  const ethereum = ETHEREUM.exec(uri);
  if (ethereum) return { type: 'ethereum', chain: ethereum[1]!, address: ethereum[2]! };
  const bitcoin = BITCOIN.exec(uri);
  if (bitcoin) {
    const to = segwit(bitcoin[1]!);
    return to && { type: 'bitcoin', ...to };
  }
  if (!uri.startsWith('https://') || !isUrl(uri)) return undefined;
  if (new URL(uri).host !== 'github.com') return { type: 'activitypub', id: uri };
  const github = GITHUB.exec(uri);
  return github ? { type: 'github', login: github[1]! } : undefined;
}

/** The document that says whose an account is, or undefined if its key signs instead. */
export function accountDocument(account: Account): string | undefined {
  switch (account.type) {
    case 'name':
      return `https://${account.domain}/.well-known/ankh.json?name=${account.local}`;
    case 'github':
      return `https://api.github.com/users/${account.login}`;
    case 'activitypub':
      return account.id;
    default:
      return undefined;
  }
}

/** The types of actors ActivityStreams has. */
const ACTORS: ReadonlySet<unknown> = new Set(['Application', 'Group', 'Organization', 'Person', 'Service']);

/** The identities a text says are its author's, as `ankh=` and the identity. One that's only mentioned isn't. */
function identitiesIn(text: unknown): string[] {
  if (typeof text !== 'string') return [];
  return [...text.matchAll(/(?<![A-Za-z0-9_-])ankh=(did:key:[A-Za-z0-9_-]+)/g)].map((m) => m[1]!).filter(isWellFormedIdentity);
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
      return typeof document.login === 'string' && document.login.toLowerCase() === account.login ? identitiesIn(document.bio) : undefined;
    case 'activitypub': {
      if (typeof document.id !== 'string' || urlForm(document.id) !== account.id || ![document.type].flat().some((t) => ACTORS.has(t))) return undefined;
      const fields = Array.isArray(document.attachment) ? document.attachment : [document.attachment];
      return [document.summary, ...fields.map((f) => (isObject(f) ? f.value : undefined))].flatMap(identitiesIn);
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

/** What an account's key signs to say that it's an identity's (kinds/linked-account.md#signatures). */
export function accountStatement(identity: string, subject: string, { signed, until }: Pick<AccountProof, 'signed' | 'until'>): string {
  return `This account is linked to an Ankh identity.\nIdentity: ${identity}\nAccount: ${subject}\nSigned: ${signed}\nUntil: ${until}`;
}

/** Whether an account's key signed that it's an identity's, and at `now` still says so. */
export function checkAccountProof(identity: string, subject: string, proof: AccountProof | undefined, now: number): LinkState {
  const account = parseAccount(subject);
  if (!account || accountDocument(account)) return 'unknown';
  if (!proof || Date.parse(proof.until) <= now) return 'unlinked';
  const statement = accountStatement(identity, subject, proof);
  switch (account.type) {
    case 'nostr':
      return nostrSigned(account.publicKey, statement, Math.floor(Date.parse(proof.signed) / 1000), proof.signature) ? 'linked' : 'unlinked';
    case 'ethereum':
      if (!/^0x(?:[0-9a-f]{2})+$/.test(proof.signature)) return 'unlinked';
      // An address's own key is one account, on chain 1. Any other signature may be a contract's, which only its chain can tell (EIP-1271).
      return account.chain === '1' && ethereumSigner(statement, proof.signature) === account.address ? 'linked' : 'unknown';
    case 'bitcoin':
      return checkBip322(account, statement, proof.signature);
    default:
      return 'unknown';
  }
}

/** The id of the event a Nostr account signs (NIP-01). */
export function nostrAccountEventId(publicKey: string, statement: string, createdAt: number): Uint8Array {
  return sha256(utf8(JSON.stringify([0, publicKey, createdAt, NOSTR_ACCOUNT_KIND, [], statement])));
}

function nostrSigned(publicKey: string, statement: string, createdAt: number, signature: string): boolean {
  if (!/^[0-9a-f]{128}$/.test(signature)) return false;
  return schnorr.verify(base16.decode(signature), nostrAccountEventId(publicKey, statement, createdAt), base16.decode(publicKey));
}

/** What Ethereum's `personal_sign` signs the hash of (EIP-191). */
export function ethereumMessageHash(message: string): Uint8Array {
  const bytes = utf8(message);
  return keccak_256(concat(utf8(`\x19Ethereum Signed Message:\n${bytes.length}`), bytes));
}

/** The Ethereum address of a public key. */
export function ethereumAddress(publicKey: Uint8Array): string {
  return `0x${hex(keccak_256(secp256k1.Point.fromBytes(publicKey).toBytes(false).slice(1)).slice(12))}`;
}

function ethereumSigner(message: string, signature: string): string | undefined {
  const bytes = base16.decode(signature.slice(2));
  if (bytes.length !== 65) return undefined;
  const v = bytes[64]!;
  const recovery = v >= 27 ? v - 27 : v;
  if (recovery > 1) return undefined;
  try {
    return ethereumAddress(secp256k1.recoverPublicKey(concat(Uint8Array.of(recovery), bytes.slice(0, 64)), ethereumMessageHash(message), { prehash: false }));
  } catch {
    return undefined; // No key gives this signature.
  }
}

// BIP 322: the message is signed as a transaction that could never be sent.

const sha256d = (b: Uint8Array) => sha256(sha256(b));
const zeros = (n: number) => new Uint8Array(n);
const SIGHASH_ALL = 1;
/** The one output of `to_sign`: no value, to OP_RETURN. */
const OUTPUT = concat(zeros(8), Uint8Array.of(1, 0x6a));

/** `to_spend`'s output script and its outpoint, as `to_sign` spends it. */
function toSpend(version: number, program: Uint8Array, message: string): { script: Uint8Array; outpoint: Uint8Array } {
  const script = concat(Uint8Array.of(version === 0 ? 0 : 0x50 + version, program.length), program);
  const hash = schnorr.utils.taggedHash('BIP0322-signed-message', utf8(message));
  const tx = concat(
    zeros(4), Uint8Array.of(1), zeros(32), new Uint8Array(4).fill(0xff), Uint8Array.of(34, 0, 32), hash, zeros(4),
    Uint8Array.of(1), zeros(8), Uint8Array.of(script.length), script, zeros(4),
  );
  return { script, outpoint: concat(sha256d(tx), zeros(4)) };
}

/** The hash a P2WPKH address's key signs (BIP 143). */
export function bip322WpkhHash(program: Uint8Array, message: string): Uint8Array {
  const { outpoint } = toSpend(0, program, message);
  const code = concat(Uint8Array.of(0x19, 0x76, 0xa9, 0x14), program, Uint8Array.of(0x88, 0xac));
  return sha256d(concat(zeros(4), sha256d(outpoint), sha256d(zeros(4)), outpoint, code, zeros(8), zeros(4), sha256d(OUTPUT), zeros(4), Uint8Array.of(SIGHASH_ALL, 0, 0, 0)));
}

/** The hash a Taproot address's key signs (BIP 341). */
export function bip322TaprootHash(program: Uint8Array, message: string, type: number): Uint8Array {
  const { script, outpoint } = toSpend(1, program, message);
  return schnorr.utils.taggedHash('TapSighash', concat(
    Uint8Array.of(0, type), zeros(4), zeros(4),
    sha256(outpoint), sha256(zeros(8)), sha256(concat(Uint8Array.of(script.length), script)), sha256(zeros(4)), sha256(OUTPUT),
    zeros(1), zeros(4),
  ));
}

/** The items of a witness, or undefined if it's malformed. None that's read here is 253 bytes or more. */
function witness(bytes: Uint8Array): Uint8Array[] | 'long' | undefined {
  const items: Uint8Array[] = [];
  let at = 1;
  if (bytes.length === 0) return undefined;
  if (bytes[0]! >= 0xfd) return 'long';
  for (let i = 0; i < bytes[0]!; i++) {
    const length = bytes[at];
    if (length === undefined) return undefined;
    if (length >= 0xfd) return 'long';
    if (at + 1 + length > bytes.length) return undefined;
    items.push(bytes.slice(at + 1, at + 1 + length));
    at += 1 + length;
  }
  return at === bytes.length ? items : undefined;
}

/** Checks a `simple` signature (BIP 322) by the one key of a P2WPKH or Taproot address. A script's is unknown. */
export function checkBip322({ version, program }: { version: number; program: Uint8Array }, message: string, signature: string): LinkState {
  if (!signature.startsWith('smp')) return 'unlinked';
  let bytes: Uint8Array;
  try {
    bytes = base64.decode(signature.slice(3));
  } catch {
    return 'unlinked';
  }
  const items = witness(bytes);
  if (items === undefined) return 'unlinked';
  const isKeyHash = version === 0 && program.length === 20;
  if (!isKeyHash && !(version === 1 && program.length === 32 && items.length < 2)) return 'unknown';
  if (items === 'long') return 'unlinked';
  try {
    if (isKeyHash) {
      const [sig, key] = items;
      if (items.length !== 2 || (key!.length !== 33 && key!.length !== 65) || sig!.at(-1) !== SIGHASH_ALL) return 'unlinked';
      if (hex(ripemd160(sha256(key!))) !== hex(program)) return 'unlinked';
      return secp256k1.verify(sig!.slice(0, -1), bip322WpkhHash(program, message), key!, { prehash: false, format: 'der', lowS: true }) ? 'linked' : 'unlinked';
    }
    const sig = items[0];
    if (!sig || (sig.length !== 64 && !(sig.length === 65 && sig[64] === SIGHASH_ALL))) return 'unlinked';
    return schnorr.verify(sig.slice(0, 64), bip322TaprootHash(program, message, sig[64] ?? 0), program) ? 'linked' : 'unlinked';
  } catch {
    return 'unlinked'; // Not DER, or not a key.
  }
}
