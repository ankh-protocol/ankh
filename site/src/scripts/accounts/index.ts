// The accounts, as pages use them: which one is current, and having any of
// them sign, wherever its keys are.

import type { AnkhRecord } from '../../../../ref/src/record.ts';
import type { SignerRequest } from '../../../../ref/src/signer.ts';
import { plain, ref } from '../ref';
import { type Account, all, announce, get, put } from './db';

const CURRENT = 'ankh-account';

/** All accounts, and the one that signs unless another is picked. */
export async function accounts(): Promise<{ list: Account[]; current?: Account }> {
  const list = await all('accounts');
  const id = localStorage.getItem(CURRENT);
  return { list, current: list.find((a) => a.identity === id) ?? list[0] };
}

export function use(identity: string): void {
  localStorage.setItem(CURRENT, identity);
  announce();
}

type Provider = (request: SignerRequest) => Promise<unknown>;

/** A browser extension's signer, if there's one (13 §5.2). */
export const extension = (): Provider | undefined => (window as { ankh?: { signer?: Provider } }).ankh?.signer;

/** Has an account's signer do something. */
export async function ask(account: Account, request: SignerRequest): Promise<unknown> {
  if (account.via === 'extension') {
    const signer = extension();
    if (!signer) throw new Error('This account is in a browser extension, which isn’t answering. Is it on?');
    return signer(request);
  }
  const answer = await ref('ask', account.identity, request);
  if ('error' in answer) throw new Error(plain(answer.error.message ?? answer.error.code));
  return answer.result;
}

/** Has an account sign a record, given with what its definitions are. */
export async function sign(account: Account, record: object, definitions: unknown[]): Promise<AnkhRecord> {
  const signed = (await ask(account, { method: 'sign', params: { identity: account.identity, record, definitions } })) as AnkhRecord;
  if (signed.key !== account.keyRecord.slot) throw new Error('The signer has another key now. Remove this account and sign in again.');
  const v = await ref('check', signed, account.keyRecord, definitions);
  if (v.state !== 'valid') throw new Error(`The signer gave a record that isn’t valid: ${v.why}.`);
  return signed;
}

/** Signs in with the browser extension. */
export async function signInWithExtension(name: string): Promise<string> {
  const signer = extension();
  if (!signer) throw new Error('There’s no extension that signs for Ankh in this browser.');
  const { identity, keyRecord } = (await signer({ method: 'connect', params: { client: { name: 'Ankh', url: location.origin } } })) as { identity: string; keyRecord: AnkhRecord };
  if (!(await ref('isKeyOf', identity, keyRecord))) throw new Error('The extension gave no valid key.');
  if (await get('accounts', identity)) throw new Error('This account is here already.');
  await put('accounts', { identity, name: name.trim().slice(0, 64) || 'My account', added: new Date().toISOString(), via: 'extension', keyRecord });
  return identity;
}

/** An account's picture: its first letter, in a color of its identity's own. */
export function face({ identity, name }: { identity: string; name: string }): HTMLElement {
  const span = document.createElement('span');
  span.className = 'face';
  span.ariaHidden = 'true';
  span.textContent = [...name][0] ?? '?';
  let hue = 0;
  for (const c of identity) hue = (hue * 31 + c.charCodeAt(0)) % 360;
  span.style.setProperty('--hue', String(hue));
  return span;
}

/** An identity, short: its end, as they all start the same. */
export const short = (identity: string) => `…${identity.slice(-8)}`;
