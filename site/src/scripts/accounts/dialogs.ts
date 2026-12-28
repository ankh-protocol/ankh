// What's asked and shown of an account that's here: its name, its recovery
// phrase, and logging out of it. Getting one is in join.ts.

import { button, el, type Sheet, sheet, type Step } from '../dialog';
import { copies, during, ref } from '../ref';
import { type Account, change } from './db';

/** Has Enter in a field do what a button does. */
export function enter(field: HTMLElement, b: HTMLButtonElement): void {
  field.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    b.click();
  });
}

export function nameField(name = ''): HTMLInputElement {
  const input = el('input', '', 'line');
  input.value = name;
  input.maxLength = 64;
  input.autocomplete = 'off';
  input.placeholder = 'Your name';
  input.ariaLabel = 'Name';
  return input;
}

export function wordsField(): HTMLTextAreaElement {
  const typed = el('textarea', '', 'line');
  typed.rows = 4;
  typed.spellcheck = false;
  typed.autocapitalize = 'off';
  typed.autocomplete = 'off';
  typed.placeholder = '24 words, with spaces between them';
  typed.ariaLabel = 'Recovery phrase';
  return typed;
}

export function rename(a: Account): void {
  sheet(({ close }) => {
    const input = nameField(a.name);
    const save = button('Save', (b) =>
      during(b, 'Saving…', async () => {
        await change('accounts', a.identity, { name: input.value.trim() });
        close();
      }),
    );
    input.addEventListener('input', () => (save.disabled = input.value.trim() === ''));
    enter(input, save);
    input.select();
    return { title: 'Change your name', says: 'Only you see this one. The name others see is in your profile.', body: [input], acts: [save], focus: input };
  });
}

function download(a: Account, words: string): void {
  const link = el('a');
  link.href = URL.createObjectURL(new Blob([`Ankh recovery phrase of ${a.name}\n${a.identity}\n\n${words}\n\nWhoever has these words has the account. Keep them secret.\n`], { type: 'text/plain' }));
  link.download = 'ankh-recovery-phrase.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** Shows an account's phrase, to be saved. `next` follows, whether or not it was. */
export function phraseStep(a: Account, words: string, next: () => void, more: HTMLElement[] = []): Step {
  const list = el('ol', '', 'words');
  list.append(...words.split(' ').map((w) => el('li', w)));
  const ways = el('div', '', 'pair');
  const copy = button('Copy', () => {}, 'quiet');
  copies(copy, () => words);
  ways.append(copy, button('Download', () => download(a, words), 'quiet'));
  const saved = button('I’ve saved it', (b) =>
    during(b, 'Saving…', async () => {
      await change('accounts', a.identity, { saved: true });
      next();
    }),
  );
  return {
    title: a.saved ? 'Your recovery phrase' : 'Save your recovery phrase',
    says: 'These 24 words are your account. They’re the only way back in if you lose this browser, and nobody can reset them. Keep them safe, and secret.',
    body: [list, ways],
    acts: a.saved ? [button('Done', next), ...more] : [saved, button('Remind me later', next, 'quiet')],
  };
}

function takeOff(a: Account, { show, close }: Sheet): void {
  const off = button(
    'Remove it from this browser',
    (b) =>
      during(b, 'Removing…', async () => {
        await change('accounts', a.identity, { words: undefined });
        close();
      }),
    'danger',
  );
  const keep = button('Keep it', close, 'quiet');
  show({
    title: 'Remove the phrase?',
    says: 'You stay logged in, and whoever gets into this browser can’t take the account for good. The site can’t show you the phrase again, so be sure you’ve saved it.',
    acts: [off, keep],
    focus: keep,
  });
}

/** Shows the phrase of an account that's here, or takes it if this browser hasn't got it. */
export function phrase(a: Account): void {
  sheet((s) => {
    if (a.words !== undefined) return phraseStep(a, a.words, s.close, [button('Remove it from this browser', () => takeOff(a, s), 'quiet')]);
    const typed = wordsField();
    const add = button('Add it', (b) =>
      during(b, 'Checking it…', async () => {
        await ref('keepWords', a.identity, typed.value);
        s.close();
      }),
    );
    return { title: 'Add your recovery phrase', says: 'It isn’t in this browser, and can’t be worked out from what is. If you saved it, you can add it here.', body: [typed], acts: [add], focus: typed };
  });
}

export function logOut(a: Account): void {
  sheet((s) => {
    const out = (text: string, look: 'main' | 'danger') =>
      button(
        text,
        (b) =>
          during(b, 'Logging out…', async () => {
            await ref('forget', a.identity);
            s.close();
          }),
        look,
      );
    if (a.via !== 'here') return { title: `Log out of ${a.name}?`, says: 'You can log in again the same way.', acts: [out('Log out', 'main'), button('Cancel', s.close, 'quiet')] };
    const { words } = a;
    if (words !== undefined && !a.saved)
      return {
        title: 'Save your recovery phrase first',
        says: `If you log out without it, ${a.name} is gone for good. Nobody can get it back for you.`,
        acts: [button('Save it now', () => s.show(phraseStep(a, words, s.close))), out('Log out and lose it', 'danger')],
      };
    const cancel = button('Cancel', s.close, 'quiet');
    return {
      title: `Log out of ${a.name}?`,
      says: a.saved ? 'You need your recovery phrase to log in again. Apps connected to this account stop working.' : 'Without its recovery phrase, which isn’t in this browser, the account is gone for good. Apps connected to it stop working.',
      acts: [out('Log out', a.saved ? 'main' : 'danger'), cancel],
      focus: cancel,
    };
  });
}
