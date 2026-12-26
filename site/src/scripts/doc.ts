// Pages with a sidebar: closes the mobile menu, and highlights the section being
// read in "On this page".

import { onPage } from './page';
import { reveal } from './router';

const CURRENT = 'aria-current';

// The page that's open is in the mobile menu too, and closes it.
onPage('.sidebar', (sidebar, signal) => {
  sidebar.addEventListener('click', (e) => {
    if ((e.target as Element).closest(`a[${CURRENT}='page']`)) (document.getElementById('menu-toggle') as HTMLInputElement).checked = false;
  }, { signal });
});

// The current section is the last heading above the top third of the screen, or
// the page's last when it's scrolled to its end. The section it's in is open in
// "On this page" while it's read, and those opened by hand stay open.
onPage('.toc', (toc, signal) => {
  const list = toc.querySelector<HTMLElement>('.toc-list')!;
  const links = new Map([...toc.querySelectorAll('a')].map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
  const headings = [...links.keys()].map((id) => document.getElementById(id)).filter((h) => h !== null);
  const sectionOf = (el: Element) => el.closest<HTMLElement>('.toc-list > li')!;
  const byHand = new Set<HTMLElement>();
  const open = (section: HTMLElement, is: boolean) => {
    section.classList.toggle('open', is);
    section.querySelector('button')?.setAttribute('aria-expanded', String(is));
  };

  let current: HTMLElement | undefined;
  let reading = sectionOf(list.querySelector('a')!);
  const update = () => {
    const line = innerHeight / 3;
    const atEnd = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    const active = atEnd ? headings.at(-1) : (headings.findLast((h) => h.getBoundingClientRect().top <= line) ?? headings[0]);
    if (!active || active === current) return;
    if (current) links.get(current.id)!.removeAttribute(CURRENT);
    current = active;
    const link = links.get(active.id)!;
    link.setAttribute(CURRENT, 'true');
    const section = sectionOf(link);
    if (section !== reading) {
      if (!byHand.has(reading)) open(reading, false);
      open(section, true);
      reading = section;
    }
    reveal(list, link);
  };
  list.addEventListener('click', (e) => {
    const button = (e.target as Element).closest('button');
    if (!button) return;
    const section = sectionOf(button);
    const is = !section.classList.contains('open');
    open(section, is);
    if (is) byHand.add(section);
    else byHand.delete(section);
  });
  addEventListener('scroll', update, { passive: true, signal });
  update();
});
