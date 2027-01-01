// The theme that was chosen, before anything is drawn.
try {
  const theme = localStorage.getItem('theme');
  if (theme) {
    document.documentElement.dataset.theme = theme;
    // The browser's own color too, as tint() in ../theme.ts does.
    const tags = [...document.querySelectorAll('meta[name=theme-color]')];
    const on = (tag) => tag.dataset.astroTransitionPersist === `theme-${theme}`;
    for (const tag of tags.filter(on)) tag.media = 'all';
    for (const tag of tags.filter((t) => !on(t))) tag.media = 'not all';
  }
} catch {}
