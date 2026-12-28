// The site works without this; it adds the theme switch and copy buttons.

const root = document.documentElement;
const dark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => root.dataset.theme ?? (dark.matches ? 'dark' : 'light');

document.querySelector('.theme-toggle')?.addEventListener('click', () => {
  const next = theme() === 'dark' ? 'light' : 'dark';
  root.dataset.theme = next;
  try {
    localStorage.setItem('theme', next);
  } catch {}
});

document.addEventListener('click', async (e) => {
  const button = (e.target as Element).closest<HTMLButtonElement>('.copy');
  if (!button) return;
  // A kind's id, or the code of the block that it's on.
  const code = button.closest('.kind-id')?.querySelector('code') ?? button.closest('.code')!.querySelector('pre code')!;
  const label = (button.dataset.label ??= button.textContent ?? '');
  try {
    await navigator.clipboard.writeText(code.textContent ?? '');
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Failed';
  }
  setTimeout(() => (button.textContent = label), 1500);
});
