// Who's signed in, at the top of every page, and the menu to be someone else.

import { ICONS } from '../../icons';
import { onChange } from './db';
import { accounts, face, use } from './index';

const button = document.querySelector<HTMLButtonElement>('.who')!;
const menu = document.getElementById('who-menu')!;

function link(href: string, text: string) {
  const a = document.createElement('a');
  a.href = href;
  a.textContent = text;
  return a;
}

async function show() {
  const { list, current } = await accounts();
  if (current) button.replaceChildren(face(current));
  else button.innerHTML = ICONS.person;
  button.ariaLabel = current ? `Accounts: ${current.name}` : 'Accounts';
  const buttons = list.map((a) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.ariaPressed = String(a === current);
    const name = document.createElement('span');
    name.textContent = a.name;
    b.append(face(a), name);
    b.addEventListener('click', () => {
      use(a.identity);
      menu.hidePopover();
    });
    return b;
  });
  const none = document.createElement('p');
  none.textContent = 'You have no account in this browser yet.';
  menu.replaceChildren(...(current ? buttons : [none]), link('/tools/accounts/', current ? 'Manage accounts' : 'Make one, or sign in'), ...(current ? [link('/tools/signer/', 'Use them in other apps')] : []));
}

menu.addEventListener('click', (e) => {
  if ((e.target as Element).closest('a')) menu.hidePopover();
});
// A browser that keeps nothing has no accounts.
const update = () => void show().catch(() => {});
onChange(update);
update();
