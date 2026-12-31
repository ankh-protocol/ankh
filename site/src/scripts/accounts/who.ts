// Who's logged in, at the top of every page, with a menu to be someone else; or
// the buttons to log in and sign up. Anything with `data-join` opens those too.

import { ICONS } from '../../icons';
import { el } from '../dialog';
import { type Account, onChange } from './db';
import { logOut } from './dialogs';
import { accounts, face, short, use } from './index';
import { showSecret } from './secret';

const button = document.querySelector<HTMLButtonElement>('.account-button')!;
const menu = document.getElementById('who-menu')!;

function item(tag: 'a' | 'button', icon: string | HTMLElement, text: string, f?: () => void): HTMLElement {
  const e = el(tag);
  if (typeof icon === 'string') e.innerHTML = icon;
  else e.append(icon);
  e.append(el('span', text));
  e.addEventListener('click', () => {
    menu.hidePopover();
    f?.();
  });
  return e;
}

function link(icon: string, text: string, href: string) {
  const a = item('a', icon, text) as HTMLAnchorElement;
  a.href = href;
  return a;
}

/** Whether losing this browser would lose the account. */
export const unsaved = (a: Account) => a.secret !== undefined && !a.saved;

async function show() {
  const { list, current } = await accounts();
  menu.parentElement!.classList.toggle('nobody', !current);
  if (!current) {
    if (menu.matches(':popover-open')) menu.hidePopover();
    return;
  }
  button.replaceChildren(face(current));
  button.classList.toggle('due', unsaved(current));
  button.ariaLabel = `Your account: ${current.name}`;

  const me = el('a', '', 'me');
  me.href = '/tools/accounts/';
  me.addEventListener('click', () => menu.hidePopover());
  const said = el('span');
  said.append(el('strong', current.name), el('small', short(current.identity)));
  me.append(face(current), said);
  const save = item('button', ICONS.key, 'Save your secret code', () => showSecret(current));
  save.className = 'due';
  const add = item('button', ICONS.plus, 'Add an account');
  add.dataset.join = 'login';
  menu.replaceChildren(
    me,
    ...(unsaved(current) ? [save] : []),
    el('hr'),
    ...list.filter((a) => a !== current).map((a) => item('button', face(a), a.name, () => use(a.identity))),
    add,
    el('hr'),
    link(ICONS.settings, 'Settings', '/tools/accounts/'),
    link(ICONS.apps, 'Connected apps', '/tools/signer/'),
    item('button', ICONS.leave, 'Log out', () => logOut(current)),
  );
}

document.addEventListener('click', (e) => {
  const on = (e.target as Element).closest<HTMLElement>('[data-join]');
  if (on) void import('./join').then(({ join }) => join(on.dataset.join as 'signup' | 'login'));
});

// A browser that keeps nothing has no accounts, and says so when one is made.
const update = () => void show().catch(() => menu.parentElement!.classList.add('nobody'));
onChange(update);
update();
