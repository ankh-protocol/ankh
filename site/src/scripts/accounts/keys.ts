// Keys for other apps: a signing key as text (01 §11), made here for an app to
// log in with, revoked here, and taken here from another app that made one.

import { ICONS } from '../../icons';
import { button, el, type Sheet, sheet, type Step } from '../dialog';
import { copies, during, ref } from '../ref';
import { relays } from '../relays';
import { type Account, get, type MadeKey } from './db';
import { enter } from './dialogs';
import { pictureStep } from './secret';

/** How long a key may last, in days. */
const LASTS = [
  { days: 30, text: 'For 30 days' },
  { days: 90, text: 'For 90 days' },
  { days: 365, text: 'For a year' },
];

const day = (timestamp: unknown) => new Date(timestamp as string).toLocaleDateString(undefined, { dateStyle: 'medium' });

/** Those that still sign. */
export const working = (a: Account): MadeKey[] => (a.made ?? []).filter((m) => (m.keyRecord.body.until as string) > new Date().toISOString());

/** Until when a key made for this site signs, as its settings say. */
export const until = (a: Account): string => (a.keyRecord.body.until === undefined ? 'A key made for this site' : `A key, until ${day(a.keyRecord.body.until)}`);

/** Shows the keys that the user made for other apps, or takes the secret first if it isn't here. */
export function showKeys(a: Account): void {
  sheet((s) => {
    if (a.secret !== undefined) return list(s, a);
    return pictureStep(s, {
      title: 'Add your secret ankh',
      says: 'Making and revoking keys takes it, and it isn’t in this browser.',
      go: 'Add it',
      going: 'Checking it…',
      take: async (secret) => {
        await ref('keepSecret', a.identity, secret);
        s.show(list(s, (await get('accounts', a.identity))!));
      },
    });
  });
}

function list(s: Sheet, a: Account): Step {
  const keys = working(a);
  const rows = el('div', '', 'choices');
  for (const key of keys) {
    const row = button('', () => s.show(revoke(s, a, key)), 'plain');
    row.append(el('span', key.label), el('small', `Until ${day(key.keyRecord.body.until)}`));
    row.insertAdjacentHTML('beforeend', ICONS.chevron);
    rows.append(row);
  }
  return {
    title: 'Keys for other apps',
    says: 'An app that asks you to paste a key can have one of its own. It never needs your secret ankh, and you can revoke its key at any time.',
    body: keys.length > 0 ? [rows] : [],
    acts: [button('Make a key', () => s.show(make(s, a)))],
  };
}

function make(s: Sheet, a: Account): Step {
  const label = el('input', '', 'line');
  label.maxLength = 64;
  label.autocomplete = 'off';
  label.placeholder = 'Which app is it for?';
  label.ariaLabel = 'App';
  const lasts = el('select', '', 'line');
  lasts.ariaLabel = 'How long it works';
  for (const { days, text } of LASTS) lasts.append(new Option(text, String(days), days === 90, days === 90));
  const reads = el('label', '', 'tick');
  const box = el('input');
  box.type = 'checkbox';
  const about = el('span', 'Let it read my private messages');
  about.append(el('small', 'It can read on even after you revoke its key.'));
  reads.append(box, about);
  const go = button('Make the key', (b) =>
    during(b, 'Making the key…', async () => {
      const made = await ref('makeKey', a.identity, { label: label.value, days: Number(lasts.value), encryption: box.checked }, relays());
      s.show(give(s, a, label.value.trim(), box.checked, made));
    }),
  );
  go.disabled = true;
  label.addEventListener('input', () => (go.disabled = label.value.trim() === ''));
  enter(label, go);
  return {
    title: 'Make a key',
    says: `With it, an app can post, edit and delete as ${a.name}. It can’t take the account, or make other keys.`,
    body: [label, lasts, reads],
    acts: [go],
    focus: label,
    back: () => s.show(list(s, a)),
  };
}

function give(s: Sheet, a: Account, app: string, reads: boolean, { text, until }: { text: string; until: string }): Step {
  const shown = el('p', `${text.slice(0, 28)}…`, 'key-text');
  const copy = button('Copy the key', () => {});
  copies(copy, () => text);
  const done = button('Done', () => void get('accounts', a.identity).then((now) => s.show(list(s, now ?? a))), 'quiet');
  return {
    title: `The key for ${app}`,
    says: `Paste it there. Whoever has it can ${reads ? 'read your private messages, and post as you' : 'post as you'} until ${day(until)}, so give it to nobody else. It isn’t shown again.`,
    body: [shown],
    acts: [copy, done],
    focus: copy,
  };
}

function revoke(s: Sheet, a: Account, key: MadeKey): Step {
  const back = () => s.show(list(s, a));
  const go = button(
    'Revoke it',
    (b) =>
      during(b, 'Revoking…', async () => {
        await ref('revokeKey', a.identity, key.keyRecord.slot!, relays());
        s.show(list(s, (await get('accounts', a.identity))!));
      }),
    'danger',
  );
  const keep = button('Keep it', back, 'quiet');
  return {
    title: `Revoke the key for ${key.label}?`,
    says: key.reads ? 'The app can’t post as you any more, but can still read your private messages. What it posted stays.' : 'The app can’t post as you any more. What it posted stays.',
    acts: [go, keep],
    focus: keep,
    back,
  };
}

/** Takes a key that was made for this site. */
export function keyStep(s: Sheet, back: () => void, entered: (identity: string, relays: string[]) => void): Step {
  const typed = el('textarea', '', 'line');
  typed.rows = 3;
  typed.spellcheck = false;
  typed.autocapitalize = 'off';
  typed.autocomplete = 'off';
  typed.placeholder = 'ankh-key:…';
  typed.ariaLabel = 'Key';
  const go = button('Log in', (b) =>
    during(b, 'Logging in…', async () => {
      const text = typed.value;
      // A secret that was pasted by mistake doesn't stay on the page (01 §11).
      if (/^\s*ankh-secret:/.test(text)) typed.value = '';
      const found = await ref('takeKey', text, relays());
      entered(found.identity, found.relays);
    }),
  );
  enter(typed, go);
  return {
    title: 'Paste a key',
    says: 'Make one for this site in the app that has your account. It starts with ankh-key, and stays in this browser.',
    body: [typed],
    acts: [go],
    focus: typed,
    back,
  };
}
