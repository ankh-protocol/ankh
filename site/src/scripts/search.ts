// The search box in the top bar, which the site works without (it stays
// hidden): fetches /search.json the first time it's used, and lists the
// sections that have every word typed, those with them in their heading first.
// "/" or Ctrl+K focuses it; the arrow keys and Enter choose a result.

import type { Section } from '../search';

interface Entry extends Section {
  lower: { page: string; heading: string; text: string };
}

const MAX = 20;
const SNIPPET = 160;

const form = document.querySelector<HTMLFormElement>('.search');
const input = form?.querySelector('input');
const list = form?.querySelector<HTMLUListElement>('.search-results');

if (form && input && list) {
  form.hidden = false;
  let index: Promise<Entry[]> | undefined;
  let results: Entry[] = [];
  let selected = -1;

  const load = () =>
    (index ??= fetch('/search.json')
      .then((r) => r.json() as Promise<Section[]>)
      .then((sections) =>
        sections.map((s) => ({ ...s, lower: { page: s.page.toLowerCase(), heading: s.heading.toLowerCase(), text: s.text.toLowerCase() } })),
      )
      .catch((e) => {
        index = undefined;
        throw e;
      }));

  const count = (haystack: string, needle: string) => {
    let n = 0;
    for (let i = haystack.indexOf(needle); i !== -1 && n < 10; i = haystack.indexOf(needle, i + needle.length)) n++;
    return n;
  };

  /** Every word must be somewhere in the section; matches in its heading count most. */
  const score = (e: Entry, words: string[], phrase: string) => {
    let total = 0;
    for (const w of words) {
      const h = e.lower.heading.includes(w) ? 10 : 0;
      const p = e.lower.page.includes(w) ? 4 : 0;
      const t = count(e.lower.text, w);
      if (!h && !p && !t) return 0;
      total += h + p + Math.min(t, 5);
    }
    if (words.length > 1 && (e.lower.heading.includes(phrase) || e.lower.text.includes(phrase))) total += 8;
    return total;
  };

  const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[c]};`);
  const pattern = (words: string[]) => new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  const mark = (s: string, re: RegExp) => escape(s).replace(re, '<mark>$1</mark>');

  /** The part of the text around the first word it has. */
  const snippet = (e: Entry, words: string[]) => {
    const at = Math.min(...words.map((w) => e.lower.text.indexOf(w)).filter((i) => i >= 0));
    if (!Number.isFinite(at)) return e.text.slice(0, SNIPPET) + (e.text.length > SNIPPET ? '…' : '');
    const start = Math.max(0, e.text.lastIndexOf(' ', Math.max(0, at - 40)) + 1);
    const end = Math.min(e.text.length, start + SNIPPET);
    return (start > 0 ? '…' : '') + e.text.slice(start, end) + (end < e.text.length ? '…' : '');
  };

  const select = (i: number) => {
    list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
    selected = i;
    const item = list.children[i] as HTMLElement | undefined;
    item?.setAttribute('aria-selected', 'true');
    item?.scrollIntoView({ block: 'nearest' });
    if (item) input.setAttribute('aria-activedescendant', item.id);
    else input.removeAttribute('aria-activedescendant');
  };

  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    select(-1);
  };

  const render = (query: string) => {
    list.replaceChildren();
    selected = -1;
    if (!query) return close();
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (!results.length) {
      list.innerHTML = `<li class="search-empty">No sections have “${escape(query)}”.</li>`;
      return;
    }
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const re = pattern(words);
    results.forEach((e, i) => {
      const li = document.createElement('li');
      li.id = `search-result-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      const a = document.createElement('a');
      a.href = e.url;
      a.innerHTML =
        `<span class="search-where">${escape(e.page)}${e.heading ? ` <span>›</span> ${mark(e.heading, re)}` : ''}</span>` +
        `<span class="search-text">${mark(snippet(e, words), re)}</span>`;
      li.append(a);
      li.addEventListener('mousemove', () => selected !== i && select(i));
      list.append(li);
    });
  };

  let latest = '';
  const search = async () => {
    const query = input.value.trim();
    latest = query;
    if (!query) return render('');
    let entries: Entry[];
    try {
      entries = await load();
    } catch {
      list.hidden = false;
      list.innerHTML = '<li class="search-empty">The search index didn’t load.</li>';
      return;
    }
    if (query !== latest) return;
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const phrase = words.join(' ');
    results = entries
      .map((e, i) => ({ e, i, s: score(e, words, phrase) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .slice(0, MAX)
      .map((r) => r.e);
    render(query);
  };

  input.addEventListener('focus', () => {
    void load().catch(() => {});
    if (input.value.trim()) void search();
  });
  input.addEventListener('input', () => void search());
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!results.length || list.hidden) return;
      const n = results.length;
      select(ev.key === 'ArrowDown' ? (selected + 1) % n : (selected - 1 + n) % n);
    } else if (ev.key === 'Escape') {
      if (!list.hidden) close();
      else input.blur();
    }
  });
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const target = results[Math.max(selected, 0)];
    if (!target || list.hidden) return;
    close();
    input.blur();
    location.href = target.url;
  });
  // A result on this page only moves to its section, so close the list.
  list.addEventListener('click', (ev) => {
    if ((ev.target as Element).closest('a')) {
      close();
      input.blur();
    }
  });
  form.addEventListener('focusout', (ev) => {
    if (!form.contains(ev.relatedTarget as Node)) close();
  });

  addEventListener('keydown', (ev) => {
    const typing = ev.target instanceof HTMLElement && (ev.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName));
    if ((ev.key === '/' && !typing) || (ev.key === 'k' && (ev.ctrlKey || ev.metaKey))) {
      ev.preventDefault();
      input.focus();
      input.select();
    }
  });
}
