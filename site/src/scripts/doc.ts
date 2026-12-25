// On pages with a sidebar: starts it at the page being read, and highlights the
// section being read in "On this page".

// Following a link in the mobile menu closes it.
const menu = document.getElementById('menu-toggle') as HTMLInputElement;
for (const link of document.querySelectorAll('.sidebar a')) link.addEventListener('click', () => (menu.checked = false));

// A page far down the contents is in view when it opens, in the middle of the sidebar.
const sidebar = document.querySelector<HTMLElement>('.sidebar')!;
const here = sidebar.querySelector('[aria-current="page"]')?.getBoundingClientRect();
const box = sidebar.getBoundingClientRect();
if (here && here.bottom > box.bottom) sidebar.scrollTop += here.top - box.top - box.height / 2;

// The current section is the last heading above the top third of the screen.
const links = new Map([...document.querySelectorAll<HTMLAnchorElement>('.toc a')].map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
const headings = [...links.keys()].map((id) => document.getElementById(id)).filter((h): h is HTMLElement => h !== null);
if (headings.length) {
  let current: HTMLElement | undefined;
  const update = () => {
    const line = innerHeight / 3;
    let active = headings[0];
    for (const h of headings) if (h.getBoundingClientRect().top <= line) active = h;
    if (active === current) return;
    if (current) links.get(current.id)?.removeAttribute('aria-current');
    links.get(active.id)!.setAttribute('aria-current', 'true');
    current = active;
  };
  addEventListener('scroll', update, { passive: true });
  update();
}
