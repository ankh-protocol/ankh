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

for (const button of document.querySelectorAll<HTMLButtonElement>('.code .copy')) {
  button.addEventListener('click', async () => {
    const code = button.closest('.code')!.querySelector('pre code')!;
    try {
      await navigator.clipboard.writeText(code.textContent ?? '');
      button.textContent = 'Copied';
    } catch {
      button.textContent = 'Failed';
    }
    setTimeout(() => (button.textContent = 'Copy'), 1500);
  });
}
