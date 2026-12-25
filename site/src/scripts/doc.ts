// Pages with a sidebar. Going from one to another changes the page alone: the
// top bar and the sidebar stay as they are, scrolled where they were. Also
// highlights the section being read in "On this page".

import { onPage } from './page';

const sidebar = document.querySelector<HTMLElement>('.sidebar')!;
const menu = document.getElementById('menu-toggle') as HTMLInputElement;
const CURRENT = 'aria-current';

/** Scrolls a list just enough to have one of its links in view, or to its middle. */
function reveal(list: HTMLElement, link: HTMLElement | null | undefined, middle = false) {
  if (!link) return;
  const box = list.getBoundingClientRect();
  const at = link.getBoundingClientRect();
  const room = 24;
  if (at.top >= box.top + room && at.bottom <= box.bottom - room) return;
  if (middle) list.scrollTop += at.top - box.top - box.height / 2;
  else list.scrollTop += at.top < box.top + room ? at.top - box.top - room : at.bottom - box.bottom + room;
}

/** Marks the same links as current as another copy of the list does. False if they aren't the same links. */
function mark(selector: string, from: Document) {
  const ours = [...document.querySelectorAll<HTMLAnchorElement>(selector)];
  const theirs = [...from.querySelectorAll<HTMLAnchorElement>(selector)];
  if (ours.length !== theirs.length || ours.some((a, i) => a.getAttribute('href') !== theirs[i]!.getAttribute('href'))) return false;
  ours.forEach((a, i) => {
    const value = theirs[i]!.getAttribute(CURRENT);
    if (value) a.setAttribute(CURRENT, value);
    else a.removeAttribute(CURRENT);
  });
  return true;
}

document.addEventListener('astro:before-swap', (event) => {
  const next = event.newDocument;
  event.swap = () => {
    document.title = next.title;
    document.querySelector('main')!.replaceWith(next.querySelector('main')!);
    mark('.sections a', next);
    const same = mark('.sidebar a', next);
    if (!same) {
      sidebar.replaceChildren(...next.querySelector('.sidebar')!.childNodes);
      sidebar.scrollTop = 0;
    }
    menu.checked = false;
    reveal(sidebar, sidebar.querySelector<HTMLElement>(`[${CURRENT}]`), !same);
  };
});

// The page that's open is in the mobile menu too, and closes it.
sidebar.addEventListener('click', (e) => {
  if ((e.target as Element).closest(`a[${CURRENT}]`)) menu.checked = false;
});

// The current section is the last heading above the top third of the screen, or
// the page's last when it's scrolled to its end. The section it's in is open in
// "On this page" while it's read, and those opened by hand stay open.
onPage((signal) => {
  const toc = document.querySelector<HTMLElement>('.toc');
  if (!toc) return;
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
