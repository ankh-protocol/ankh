// Signing up and logging in, from any page: one thing at a time.

import { ICONS } from '../../icons';
import { button, choices, el, type Sheet, sheet, type Step } from '../dialog';
import { copies, during, ref } from '../ref';
import { relays, setRelays } from '../relays';
import { change, get } from './db';
import { enter, nameField } from './dialogs';
import { extension, face, signInWithExtension, use } from './index';
import { qr } from './qr';
import { codeStep, secretStep } from './secret';

/** Opens either, which leads to the other. */
export function join(at: 'signup' | 'login'): void {
  sheet((s) => (at === 'login' ? login(s) : signUp(s)));
}

/** The ankh in the night, over how either starts. */
function night(): HTMLElement {
  const art = el('div', '', 'night');
  art.dataset.realm = 'cosmos';
  art.append(document.querySelector('.brand .ankh')!.cloneNode(true));
  return art;
}

function instead(says: string, text: string, f: () => void): HTMLElement {
  const p = el('p', `${says} `, 'aside');
  p.append(button(text, f, 'plain'));
  return p;
}

// ---------------------------------------------------------------------------
// A new account

/** Its keys take seconds to make, so that starts while the user types a name. */
function signUp(s: Sheet): Step {
  let making: Promise<string> | undefined;
  const make = () => {
    making ??= ref('create', relays());
    making.catch(() => (making = undefined));
    return making;
  };
  void make().catch(() => {});
  const input = nameField();
  const go = button('Sign up', (b) =>
    during(b, 'Creating your account…', async () => {
      await make();
      const id = await ref('keepMade', input.value, relays());
      use(id);
      const account = (await get('accounts', id))!;
      s.show(secretStep(account, account.secret!, () => s.show(done(s, account))));
    }),
  );
  go.disabled = true;
  input.addEventListener('input', () => (go.disabled = input.value.trim() === ''));
  enter(input, go);
  return {
    art: night(),
    title: 'Create your account',
    says: 'One account for every app on Ankh. No email, and no password.',
    body: [input],
    acts: [go, instead('Already have an account?', 'Log in', () => s.show(login(s)))],
    focus: input,
  };
}

function done(s: Sheet, account: { identity: string; name: string }): Step {
  const art = el('div', '', 'portrait');
  art.append(face(account));
  const post = el('a', 'Write your first post', 'act');
  post.href = '/tools/sign/';
  // Already there, it goes nowhere.
  post.addEventListener('click', s.close);
  return { art, title: `Welcome, ${account.name}`, says: 'You’re logged in. Your account is at the top of every page.', acts: [post, button('Not now', s.close, 'quiet')] };
}

// ---------------------------------------------------------------------------
// One that the user has

function login(s: Sheet): Step {
  const ways = choices([
    { icon: ICONS.key, title: 'Secret code', says: 'The one you saved when you signed up', go: () => s.show(restore(s)) },
    { icon: ICONS.phone, title: 'Another device', says: 'Scan a code with the app that has your account', go: () => s.show(device(s)) },
    ...(extension()
      ? [{ icon: ICONS.puzzle, title: 'Browser extension', says: 'It asks you which account to use', go: (b: HTMLButtonElement) => during(b, 'Waiting for your extension…', async () => entered(s, await signInWithExtension())) }]
      : []),
    { icon: ICONS.clipboard, title: 'Key', says: 'One that you made for this site', go: () => s.show(key(s)) },
  ]);
  return { art: night(), title: 'Log in', body: [ways], acts: [instead('New to Ankh?', 'Sign up', () => s.show(signUp(s)))] };
}

/** Logged in: it's called what its profile says, once a relay has said so. */
function entered(s: Sheet, identity: string): void {
  use(identity);
  void ref('profileName', identity, relays()).then(
    (n) => (n ? change('accounts', identity, { name: n }) : undefined),
    () => {},
  );
  s.close();
}

const restore = (s: Sheet): Step =>
  codeStep({
    title: 'Enter your secret code',
    says: 'You saved it when you created your account. It starts with ankh-secret, and stays in this browser.',
    go: 'Log in',
    going: 'Logging in…',
    take: async (secret) => entered(s, await ref('restore', secret, relays())),
    back: () => s.show(login(s)),
  });

/** Takes a key that was made for this site. */
function key(s: Sheet): Step {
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
      if (relays().length === 0 && found.relays.length > 0) setRelays(found.relays);
      entered(s, found.identity);
    }),
  );
  enter(typed, go);
  return {
    title: 'Paste a key',
    says: 'Make one for this site in the app that has your account. It starts with ankh-key, and stays in this browser.',
    body: [typed],
    acts: [go],
    focus: typed,
    back: () => s.show(login(s)),
  };
}

/** Shows a code for a signer to scan, which both meet at a relay for. */
function device(s: Sheet): Step {
  const back = () => s.show(login(s));
  if (relays().length === 0) {
    const url = el('input', '', 'line');
    url.type = 'url';
    url.placeholder = 'https://relay.example.com';
    url.ariaLabel = 'Relay';
    const go = button('Continue', (b) =>
      during(b, 'Checking it…', async () => {
        const list = await ref('relayList', url.value);
        if (list.length === 0) throw new Error('Type the address of a relay.');
        setRelays(list);
        s.show(device(s));
      }),
    );
    enter(url, go);
    return { title: 'Choose a relay', says: 'Your two devices meet at a relay, and this browser has none yet. Use one that you trust.', body: [url], acts: [go], focus: url, back };
  }
  const code = el('div', '', 'qr');
  code.ariaBusy = 'true';
  const said = el('p', 'Making a code…', 'aside');
  said.ariaLive = 'polite';
  const copy = button('Copy the link', () => {}, 'quiet');
  let link = '';
  let here = true;
  let waiting = true;
  copy.disabled = true;
  copies(copy, () => link);
  void (async () => {
    try {
      link = (await ref('invite', relays())).uri;
      if (!here) return void ref('uninvite');
      code.innerHTML = qr(link);
      code.ariaBusy = 'false';
      copy.disabled = false;
      said.textContent = 'Waiting for your other device…';
      if (!(await ref('invited')) || !here) return;
      const identity = await ref('takeInvited');
      waiting = false;
      if (here) entered(s, identity);
    } catch (e) {
      code.hidden = link === '';
      said.className = 'wrong';
      said.textContent = (e as Error).message;
    }
  })();
  return {
    title: 'Scan this code',
    says: 'Open the app that has your account on your other device, and scan it there, or paste the link. Your keys stay on that device.',
    body: [code, said],
    acts: [copy],
    back,
    left: () => {
      here = false;
      if (waiting && link) void ref('uninvite').catch(() => {});
    },
  };
}
