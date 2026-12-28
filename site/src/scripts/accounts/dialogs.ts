// What the accounts page asks and shows in dialogs: an account's name, its
// recovery words, and whether to remove it.

import { el, open } from '../dialog';
import { copies, during, ref } from '../ref';
import { type Account, change } from './db';

export function rename(a: Account, signal: AbortSignal): void {
  const label = el('label', 'What to call it, here alone', 'field-name');
  const input = el('input', '', 'line small');
  input.value = a.name;
  input.maxLength = 64;
  input.autocomplete = 'off';
  input.autofocus = true;
  label.append(input);
  open(`Rename ${a.name}`, [label], signal, ({ act, close }) => {
    const save = act('Rename', (b) =>
      during(b, 'Renaming…', async () => {
        await change('accounts', a.identity, { name: input.value.trim() });
        close();
      }),
    );
    act('Cancel', close, true);
    input.addEventListener('input', () => (save.disabled = input.value.trim() === ''));
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      save.click();
    });
    input.select();
  });
}

/** Shows the words of an account that's here, or takes them if this browser hasn't got them. */
export function recovery(a: Account, signal: AbortSignal): void {
  const { words } = a;
  if (words === undefined) return missing(a, signal);
  const list = el('ol', '', 'words');
  list.append(...words.split(' ').map((w) => el('li', w)));
  const says = 'They are the account: whoever has them is you, for ever. Write them down, in order, and keep them somewhere other than this browser, which loses them if its data is cleared.';
  open(`The recovery words of ${a.name}`, [says, list], signal, ({ act, close }) => {
    if (a.saved) act('Done', close);
    else
      act('I’ve saved them', (b) =>
        during(b, 'Noting it…', async () => {
          await change('accounts', a.identity, { saved: true });
          close();
        }),
      );
    copies(act('Copy', () => {}, true), () => words);
    if (a.saved)
      act('Take them off this browser', () => {
        close();
        takeOff(a, signal);
      }, true);
    else act('Later', close, true);
  });
}

function takeOff(a: Account, signal: AbortSignal): void {
  const says = [
    `${a.name} goes on signing here, with keys made from its words. Whoever gets into this browser then can’t take the account for good.`,
    'The site can’t show the words again, so be sure that you have them elsewhere.',
  ];
  open('Take the words off this browser?', says, signal, ({ act, close }) => {
    act('Take them off', (b) =>
      during(b, 'Taking them off…', async () => {
        await change('accounts', a.identity, { words: undefined });
        close();
      }),
    );
    act('Cancel', close, true).autofocus = true;
  });
}

function missing(a: Account, signal: AbortSignal): void {
  const label = el('label', 'The words', 'field-name');
  const typed = el('textarea');
  typed.rows = 3;
  typed.spellcheck = false;
  typed.autocapitalize = 'off';
  typed.autocomplete = 'off';
  label.append(typed);
  const says = 'This browser has only keys made from them, and nothing can turn those back into the words. If you have them, type them to keep them here too.';
  open(`The words of ${a.name} aren’t here`, [says, label], signal, ({ act, close }) => {
    act('Keep them here', (b) =>
      during(b, 'Checking them…', async () => {
        await ref('keepWords', a.identity, typed.value);
        close();
      }),
    );
    act('Cancel', close, true);
  });
}

export function remove(a: Account, signal: AbortSignal): void {
  const unsaved = a.words !== undefined && !a.saved;
  const says =
    a.via !== 'here'
      ? ['Its signer keeps it, so you can sign in again.']
      : [
          unsaved ? el('p', 'You haven’t said that you saved its recovery words. Without them, it’s gone for good.', 'wrong') : 'Only its recovery words bring it back. Without them, it’s gone for good.',
          'Apps that use it through this site stop.',
        ];
  open(`Remove ${a.name} from this browser?`, says, signal, ({ act, close }) => {
    act('Remove it', (b) =>
      during(b, 'Removing…', async () => {
        await ref('forget', a.identity);
        close();
      }),
    );
    if (unsaved)
      act('Show its words', () => {
        close();
        recovery(a, signal);
      }, true);
    act('Cancel', close, true).autofocus = true;
  });
}
