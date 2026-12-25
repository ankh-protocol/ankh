// The Rosetta Stone (src/stone.ts): pointing at a part of the post, or choosing
// it below, lights it in all three scripts and says what it is.

import { onPage } from './page';

onPage(() => {
  const stone = document.querySelector<HTMLElement>('.rosetta-stone');

  if (stone) {
    const note = stone.querySelector<HTMLElement>('.stone-note')!;
    const notes = new Map([...stone.querySelector('template')!.content.querySelectorAll<HTMLElement>('[data-part]')].map((p) => [p.dataset.part!, p.textContent!]));
    const first = note.textContent;
    let kept: string | undefined;

    const show = (id: string | undefined) => {
      if (stone.dataset.on === (id ?? '')) return;
      stone.dataset.on = id ?? '';
      for (const el of stone.querySelectorAll<HTMLElement>('[data-part]')) {
        el.classList.toggle('on', el.dataset.part === id);
        if (el instanceof HTMLButtonElement) el.setAttribute('aria-pressed', String(el.dataset.part === id));
      }
      note.textContent = id ? notes.get(id)! : first;
    };
    const partOf = (e: Event) => (e.target as Element).closest?.<HTMLElement>('[data-part]')?.dataset.part;

    stone.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'mouse') show(partOf(e) ?? kept);
    });
    stone.addEventListener('pointerleave', () => show(kept));
    stone.addEventListener('click', (e) => {
      const id = partOf(e);
      kept = id === kept ? undefined : id;
      show(kept);
    });
  }
});
