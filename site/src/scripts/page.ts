// Runs what a page needs when it opens, and again each time a page that needs it
// takes another's place without the browser loading it (router.ts). It's given
// the element it's for, and a signal that says when the page is left: whatever
// it set on the window or the document, or has running, stops with that.

export function onPage(selector: string, start: (place: HTMLElement, signal: AbortSignal) => void) {
  let left: AbortController | undefined;
  const run = () => {
    left?.abort();
    left = new AbortController();
    const place = document.querySelector<HTMLElement>(selector);
    if (place) start(place, left.signal);
  };
  run();
  document.addEventListener('astro:after-swap', run);
}
