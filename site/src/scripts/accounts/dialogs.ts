// What's asked of an account that's here: its name, and logging out of it. Its
// secret is in secret.ts, and getting an account in join.ts.

import { button, el, sheet } from '../dialog';
import { during, ref } from '../ref';
import { type Account, change, working } from './db';
import { secretStep } from './secret';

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
    if (a.via !== 'here') return { title: `Log out of ${a.name}?`, says: a.via === 'key' ? 'To log in again, you need the secret code that you used, or a new one.' : 'You can log in again the same way.', acts: [out('Log out', 'main'), button('Cancel', s.close, 'quiet')] };
    const { secret } = a;
    if (secret !== undefined && !a.saved)
      return {
        title: 'Save your secret code first',
        says: `If you log out without it, ${a.name} is gone for good. Nobody can get it back for you.`,
        acts: [button('Save it now', () => s.show(secretStep(a, secret, s.close))), out('Log out and lose it', 'danger')],
      };
    const cancel = button('Cancel', s.close, 'quiet');
    const apps = working(a).length > 0 ? 'Connected apps that have a key go on working until it ends, unless you disconnect them first. Any others stop.' : 'Connected apps stop working.';
    return {
      title: `Log out of ${a.name}?`,
      says: `${a.saved ? 'You need your secret code to log in again.' : 'Without its secret code, which isn’t in this browser, the account is gone for good.'} ${apps}`,
      acts: [out('Log out', a.saved ? 'main' : 'danger'), cancel],
      focus: cancel,
    };
  });
}
