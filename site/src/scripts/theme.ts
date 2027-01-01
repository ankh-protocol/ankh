// The theme that was chosen with the site's switch, over the system's.

/** The theme chosen, if one was. */
export function chosen(): string | undefined {
  try {
    return localStorage.getItem('theme') ?? undefined;
  } catch {
    return undefined;
  }
}

/** Has the browser tint itself for a theme, whatever the system's is. early/theme.js does the same. */
export function tint(theme: string) {
  const tags = [...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')];
  const on = (tag: HTMLMetaElement) => tag.dataset.astroTransitionPersist === `theme-${theme}`;
  // The one to use comes first, so that there's never none.
  for (const tag of tags.filter(on)) tag.media = 'all';
  for (const tag of tags.filter((t) => !on(t))) tag.media = 'not all';
}
