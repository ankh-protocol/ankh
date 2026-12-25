// Runs a page's own script when it opens, and again for each page that takes
// its place without the browser loading it (doc.ts). Its signal says when the
// page is left, for what's set on the window or the document.

export function onPage(start: (signal: AbortSignal) => void) {
  let left: AbortController | undefined;
  const run = () => {
    left?.abort();
    left = new AbortController();
    start(left.signal);
  };
  run();
  document.addEventListener('astro:after-swap', run);
}
