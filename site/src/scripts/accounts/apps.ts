// The apps elsewhere that use an account. Each has a connection, over which it asks
// this site to sign (14 §5.5), or a signing key as text (01 §11), made here for it
// to log in with. To the user both are connected apps, in one list.

import { ICONS } from '../../icons';
import { button, choices, el, type Sheet, sheet, type Step } from '../dialog';
import { copies, during, ref } from '../ref';
import { relays } from '../relays';
import { type Account, all, get, type Host, type MadeKey, working } from './db';
import { enter } from './dialogs';
import { codeStep } from './secret';

/** How long a key may last, in days. */
const LASTS = [
  { days: 30, text: 'For 30 days' },
  { days: 90, text: 'For 90 days' },
  { days: 365, text: 'For a year' },
];

export const day = (timestamp: unknown) => new Date(timestamp as string).toLocaleDateString(undefined, { dateStyle: 'medium' });

/** The apps that use an account. */
export async function using(a: Account): Promise<{ hosts: Host[]; keys: MadeKey[] }> {
  return { hosts: (await all('hosts')).filter((h) => h.grants.some(([id]) => id === a.identity)), keys: working(a) };
}

/** Connects an app, in whichever way it has. Only an account with its root here can make keys. */
export function connect(a: Account): void {
  sheet((s) => (a.via === 'here' ? ways(s, a) : link(s)));
}

function ways(s: Sheet, a: Account): Step {
  const back = () => s.show(ways(s, a));
  return {
    title: 'Connect an app',
    says: 'What does it do when you log in there? It never needs your secret code.',
    body: [
      choices([
        { icon: ICONS.phone, title: 'It shows a code or a link', says: 'This site signs for it, and asks you first', go: () => s.show(link(s, back)) },
        { icon: ICONS.key, title: 'It asks for a key', says: 'It signs by itself, until its key ends', go: () => withSecret(s, a, (now) => s.show(make(s, now, back)), back) },
      ]),
    ],
  };
}

function link(s: Sheet, back?: () => void): Step {
  const typed = el('textarea', '', 'line');
  typed.rows = 3;
  typed.spellcheck = false;
  typed.autocapitalize = 'off';
  typed.autocomplete = 'off';
  typed.placeholder = 'ankh+signer:…';
  typed.ariaLabel = 'The app’s link';
  const go = button('Connect', (b) =>
    during(b, 'Finding what it asks…', async () => {
      if (await ref('accept', typed.value)) s.close();
    }),
  );
  enter(typed, go);
  return {
    title: 'Paste the app’s link',
    says: 'Have the app log in with another device. The link is in the code that it shows, and starts with ankh+signer.',
    body: [typed],
    acts: [go],
    focus: typed,
    back,
  };
}

/** Goes on with the account once its secret is here, which making and revoking keys takes. */
function withSecret(s: Sheet, a: Account, next: (a: Account) => void, back?: () => void): void {
  if (a.secret !== undefined) return next(a);
  s.show(needsSecret(a, next, back));
}

const needsSecret = (a: Account, next: (a: Account) => void, back?: () => void): Step =>
  codeStep({
    title: 'Add your secret code',
    says: 'Making and revoking keys takes it, and it isn’t in this browser.',
    go: 'Add it',
    going: 'Checking it…',
    take: async (secret) => {
      await ref('keepSecret', a.identity, secret);
      next((await get('accounts', a.identity))!);
    },
    back,
  });

function make(s: Sheet, a: Account, back: () => void): Step {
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
  about.append(el('small', 'It can read on even after you disconnect it.'));
  reads.append(box, about);
  const go = button('Make the key', (b) =>
    during(b, 'Making the key…', async () => {
      const made = await ref('makeKey', a.identity, { label: label.value, days: Number(lasts.value), encryption: box.checked }, relays());
      s.show(give(s, label.value.trim(), box.checked, made));
    }),
  );
  go.disabled = true;
  label.addEventListener('input', () => (go.disabled = label.value.trim() === ''));
  enter(label, go);
  return {
    title: 'Make a key for it',
    says: `With it, an app can post, edit and delete as ${a.name}. It can’t take the account, or make other keys.`,
    body: [label, lasts, reads],
    acts: [go],
    focus: label,
    back,
  };
}

function give(s: Sheet, app: string, reads: boolean, { text, until }: { text: string; until: string }): Step {
  const shown = el('p', `${text.slice(0, 28)}…`, 'key-text');
  const copy = button('Copy the key', () => {});
  copies(copy, () => text);
  const done = button('Done', s.close, 'quiet');
  return {
    title: `The key for ${app}`,
    says: `Paste it there. Whoever has it can ${reads ? 'read your private messages, and post as you' : 'post as you'} until ${day(until)}, so give it to nobody else. It isn’t shown again.`,
    body: [shown],
    acts: [copy, done],
    focus: copy,
  };
}

/** Disconnects an app that has a key, by revoking it. */
export function disconnect(a: Account, key: MadeKey): void {
  sheet((s) => (a.secret === undefined ? needsSecret(a, (now) => s.show(revoke(s, now, key))) : revoke(s, a, key)));
}

function revoke(s: Sheet, a: Account, key: MadeKey): Step {
  const go = button(
    'Disconnect',
    (b) =>
      during(b, 'Revoking its key…', async () => {
        await ref('revokeKey', a.identity, key.keyRecord.slot!, relays());
        s.close();
      }),
    'danger',
  );
  const keep = button('Keep it', s.close, 'quiet');
  return {
    title: `Disconnect ${key.label}?`,
    says: `Its key is revoked, so it can’t post as you any more${key.reads ? ', but it can still read your private messages' : ''}. What it posted stays.`,
    acts: [go, keep],
    focus: keep,
  };
}
