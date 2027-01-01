// Going from page to page: the next one is fetched, and what differs is put in
// place of what's there. The top bar always stays, and so does the sidebar
// between pages that have one, scrolled where it was.

import { swapFunctions } from 'astro:transitions/client';
import { chosen } from './theme';

const CURRENT = 'aria-current';
const root = document.documentElement;

/** Scrolls a list just enough to have one of its links in view, or to its middle. */
export function reveal(list: HTMLElement, link: HTMLElement | null | undefined, middle = false) {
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

/** Gives the browser the next page's colors, in the tags that are there. Which of them it uses is up to the theme. */
function recolor(next: Document) {
  for (const ours of document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')) {
    const id = ours.dataset.astroTransitionPersist;
    const theirs = next.querySelector<HTMLMetaElement>(`meta[data-astro-transition-persist='${id}']`);
    if (theirs && theirs.content !== ours.content) ours.content = theirs.content;
  }
}

document.addEventListener('astro:before-swap', (event) => {
  const next = event.newDocument;
  event.swap = () => {
    const [from, to] = [document.body.className, next.body.className];
    swapFunctions.deselectScripts(next);
    recolor(next);
    swapFunctions.swapHeadElements(next);
    document.body.className = to;
    // The homepage is always dark, and the others as they were.
    if (to === 'home') root.dataset.theme = 'dark';
    else if (from === 'home') {
      const theme = chosen();
      if (theme) root.dataset.theme = theme;
      else delete root.dataset.theme;
    }

    mark('.sections a', next);
    const sidebar = document.querySelector<HTMLElement>('.sidebar');
    const theirs = next.querySelector<HTMLElement>('.sidebar');
    let same = false;
    if (sidebar && theirs) {
      document.querySelector('main')!.replaceWith(next.querySelector('main')!);
      same = mark('.sidebar a', next);
      if (!same) {
        sidebar.replaceChildren(...theirs.childNodes);
        sidebar.scrollTop = 0;
      }
    } else document.getElementById('content')!.replaceChildren(...next.getElementById('content')!.childNodes);
    (document.getElementById('menu-toggle') as HTMLInputElement).checked = false;
    const list = document.querySelector<HTMLElement>('.sidebar');
    if (list) reveal(list, list.querySelector<HTMLElement>(`[${CURRENT}='page']`), !same);
  };
});
