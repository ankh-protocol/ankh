// An account's secret, which it's kept as and logged in to with: a code to copy (01 §10.1).

import { button, el, type Sheet, sheet, type Step } from '../dialog';
import { copies, during, ref } from '../ref';
import { type Account, change } from './db';
import { enter } from './dialogs';

/** Shows an account's secret, to be saved. `next` follows, whether or not it was. */
export function secretStep(a: Account, secret: string, next: () => void, more: HTMLElement[] = []): Step {
  const saved = button(
    'I’ve saved it',
    (b) =>
      during(b, 'Saving…', async () => {
        await change('accounts', a.identity, { saved: true });
        next();
      }),
    'quiet',
  );
  // What to do next is the main button: to copy it, and then to go on.
  const copy = button('Copy the code', () => {
    copy.classList.add('quiet');
    saved.classList.remove('quiet');
  });
  copies(copy, () => secret);
  return {
    title: a.saved ? 'Your secret code' : 'Save your secret code',
    says: 'This code is your account. It’s the only way back in if you lose this browser, and nobody can replace it. Keep it somewhere safe, such as a password manager, and never share it.',
    body: [el('p', secret, 'key-text')],
    acts: a.saved ? [copy, button('Done', next, 'quiet'), ...more] : [copy, saved, button('Remind me later', next, 'quiet')],
    focus: copy,
  };
}

/** What's asked for a secret, and what's done with it. */
interface Wanted {
  title: string;
  says: string;
  /** What's in the field until something is typed: how an account's own code starts, unless it says otherwise. */
  hint?: string;
  go: string;
  going: string;
  take: (secret: string) => Promise<unknown>;
  back?: () => void;
}

/** Takes the code. */
export function codeStep(wanted: Wanted): Step {
  const typed = el('textarea', '', 'line');
  typed.rows = 2;
  typed.spellcheck = false;
  typed.autocapitalize = 'off';
  typed.autocomplete = 'off';
  typed.placeholder = wanted.hint ?? 'ankh-secret:…';
  typed.ariaLabel = 'Secret code';
  const go = button(wanted.go, (b) => during(b, wanted.going, () => wanted.take(typed.value)));
  enter(typed, go);
  return { title: wanted.title, says: wanted.says, body: [typed], acts: [go], focus: typed, back: wanted.back };
}

function takeOff(a: Account, { show, close }: Sheet): void {
  const off = button(
    'Remove it from this browser',
    (b) =>
      during(b, 'Removing…', async () => {
        await change('accounts', a.identity, { secret: undefined });
        close();
      }),
    'danger',
  );
  const keep = button('Keep it', close, 'quiet');
  show({
    title: 'Remove your secret code?',
    says: 'You stay logged in, and whoever gets into this browser can’t take the account for good. The site can’t show it to you again, so be sure you’ve saved it.',
    acts: [off, keep],
    focus: keep,
  });
}

/** Shows the secret of an account that's here, or takes it if this browser hasn't got it. */
export function showSecret(a: Account): void {
  sheet((s) => {
    if (a.secret !== undefined) return secretStep(a, a.secret, s.close, a.saved ? [button('Remove it from this browser', () => takeOff(a, s), 'quiet')] : []);
    return codeStep({
      title: 'Add your secret code',
      says: 'It isn’t in this browser, and can’t be worked out from what is. If you saved it, you can add it here.',
      go: 'Add it',
      going: 'Checking it…',
      take: async (secret) => {
        await ref('keepSecret', a.identity, secret);
        s.close();
      },
    });
  });
}
