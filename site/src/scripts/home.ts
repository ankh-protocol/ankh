// The homepage's moving parts: the eye, the jewellery, and the name whose keys
// can be broken and issued again.

import { cartouche } from '../glyphs';
import { openEye } from './eye';
import './jewels';
import { onPage } from './page';

onPage('.hero', (hero, signal) => void openEye(hero, signal));

onPage('.altar', (altar) => {
  const input = altar.querySelector('input')!;
  const ring = altar.querySelector<HTMLElement>('.cartouche')!;
  const note = altar.querySelector<HTMLElement>('.altar-note')!;
  const keys = [...altar.querySelectorAll<HTMLButtonElement>('.seals button')];

  const name = () => input.value.trim() || 'Nobody';
  const COUNT = ['No keys sign', 'One key signs', 'Two keys sign', 'Three keys sign'];
  const count = () => COUNT[keys.filter((k) => !k.classList.contains('broken')).length]!;

  input.addEventListener('input', () => {
    ring.innerHTML = cartouche(name());
    note.textContent = `${count()} for ${name()}.`;
  });

  for (const key of keys) {
    key.addEventListener('click', () => {
      const broken = key.classList.toggle('broken');
      const device = key.querySelector('.seal-name')!.textContent!.toLowerCase();
      key.querySelector('.seal-do')!.textContent = broken ? 'Issue a new one' : 'Revoke';
      note.textContent = broken
        ? `The ${device}’s key is revoked. ${name()} is still ${name()}. ${count()}.`
        : `A new key for the ${device}. ${count()} for ${name()}.`;
    });
  }
});
