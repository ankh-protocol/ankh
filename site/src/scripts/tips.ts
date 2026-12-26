// What the pieces of the examples are, shown when one is pointed at, tapped, or
// reached by the keyboard. The page has only each piece's place in its list of
// tips (src/explain/blocks.ts), which is fetched the first time it's needed.
//
// Pointing at a piece shows its tip while the pointer is on either; a click or
// tap keeps it until the next one elsewhere, or Escape. Each block is one stop
// of the Tab key, the arrow keys go through its pieces, and Enter goes to the
// link in a piece's tip.
//
// A kind's example has a drawing above it (src/explain/preview.ts). What's
// shown of a field in one is marked in the other.

import { onPage } from './page';

const PIECE = '[data-tip]';

onPage('article[data-tips]', (article, signal) => {
  const blocks = article.querySelectorAll<HTMLElement>(`:is(.code, .preview):has(${PIECE})`);
  if (!blocks.length) return;

  let list: Promise<string[]> | undefined;
  const load = () =>
    (list ??= fetch(article.dataset.tips!)
      .then((r) => (r.ok ? (r.json() as Promise<string[]>) : Promise.reject(new Error(String(r.status)))))
      .catch((e) => {
        list = undefined;
        throw e;
      }));

  const box = document.createElement('div');
  box.className = 'tip';
  box.id = 'tip';
  box.role = 'tooltip';
  box.hidden = true;
  document.body.append(box);
  signal.addEventListener('abort', () => (clearTimeout(timer), box.remove()));

  /** What shows the same field as a piece: in the example for one of the drawing, and in the drawing for one of the example. */
  const twinsOf = (piece: HTMLElement): HTMLElement[] => {
    const { field } = piece.dataset;
    const here = piece.closest('.code, .preview');
    if (!field || !here) return [];
    const drawn = here.matches('.preview');
    const there = [...((drawn ? here.nextElementSibling : here.previousElementSibling)?.querySelectorAll<HTMLElement>('[data-field]') ?? [])];
    const inside = there.filter((t) => `${t.dataset.field!}/`.startsWith(`${field}/`));
    if (drawn || inside.length) return inside;
    // What has no part of its own is in the part for what it's in.
    const around = there.filter((t) => field.startsWith(`${t.dataset.field!}/`));
    const nearest = Math.max(...around.map((t) => t.dataset.field!.length));
    return around.filter((t) => t.dataset.field!.length === nearest);
  };

  let shown: HTMLElement | undefined;
  let twins: HTMLElement[] = [];
  let kept = false;
  let timer = 0;

  const hide = () => {
    clearTimeout(timer);
    shown?.classList.remove('on');
    shown?.removeAttribute('aria-describedby');
    for (const t of twins) t.classList.remove('twin');
    twins = [];
    shown = undefined;
    kept = false;
    box.hidden = true;
  };

  /**
   * Above the piece, as a pointer, which may be large, or a finger covers what's below it.
   * Below if there's no room, and then further off if it's pointed at. Always within the window.
   */
  const place = (piece: HTMLElement, x?: number) => {
    // A long string may be on several lines, or run out of the block: go by the part pointed at.
    const rect = piece.getClientRects()[0] ?? piece.getBoundingClientRect();
    const { width, height } = box.getBoundingClientRect();
    const edge = 8;
    const start = x === undefined ? rect.left : Math.max(rect.left, Math.min(x - 24, rect.right - 24));
    const left = Math.max(edge, Math.min(start, document.documentElement.clientWidth - width - edge));
    const above = rect.top - height - 6;
    // The page's header stays over the top of the window.
    const ceiling = (document.querySelector('header')?.getBoundingClientRect().bottom ?? 0) + edge;
    const top = above >= ceiling ? above : rect.bottom + (x === undefined ? 6 : 32);
    box.style.left = `${left + scrollX}px`;
    box.style.top = `${top + scrollY}px`;
  };

  const show = async (piece: HTMLElement, keep: boolean, x?: number) => {
    clearTimeout(timer);
    if (piece === shown) {
      kept ||= keep;
      return;
    }
    hide();
    shown = piece;
    kept = keep;
    piece.classList.add('on');
    twins = twinsOf(piece);
    for (const t of twins) t.classList.add('twin');
    let tip: string | undefined;
    try {
      tip = (await load())[Number(piece.dataset.tip)];
    } catch {
      tip = '<p>The explanations didn’t load.</p>';
    }
    // Another may have been asked for since.
    if (shown !== piece || !tip) return;
    box.innerHTML = tip;
    box.hidden = false;
    piece.setAttribute('aria-describedby', box.id);
    place(piece, x);
  };

  const pieceOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>(PIECE) : null);
  const later = (f: () => void, ms: number) => {
    clearTimeout(timer);
    timer = window.setTimeout(f, ms);
  };

  article.addEventListener('pointerover', (e) => {
    const piece = pieceOf(e.target);
    if (!piece || e.pointerType !== 'mouse' || kept) return;
    void load().catch(() => {});
    // Moving on from one shows the next at once.
    if (piece !== shown) later(() => void show(piece, false, e.clientX), shown ? 40 : 140);
    else clearTimeout(timer);
  });
  article.addEventListener('pointerout', (e) => {
    if (e.pointerType === 'mouse' && !kept && pieceOf(e.target)) later(hide, 300);
  });
  // The pointer may go into the tip, to follow its links.
  box.addEventListener('pointerenter', () => clearTimeout(timer));
  box.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && !kept) later(hide, 300);
  });

  document.addEventListener('click', (e) => {
    if (e.target instanceof Node && box.contains(e.target)) {
      if ((e.target as Element).closest?.('a')) hide();
      return;
    }
    const piece = pieceOf(e.target);
    // Text being selected isn't a click.
    if (piece && !getSelection()?.toString()) {
      if (piece === shown && kept) hide();
      else void show(piece, true, e.clientX);
    } else if (!piece) hide();
  }, { signal });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !shown) return;
    if (box.contains(document.activeElement)) shown.focus();
    hide();
  }, { signal });
  addEventListener('resize', hide, { signal });
  box.addEventListener('focusout', (e) => {
    if (e.relatedTarget instanceof Node && !box.contains(e.relatedTarget) && e.relatedTarget !== shown) hide();
  });

  for (const block of blocks) {
    const pieces = [...block.querySelectorAll<HTMLElement>(PIECE)];
    pieces[0]!.tabIndex = 0;
    block.addEventListener('focusin', (e) => {
      const piece = pieceOf(e.target);
      if (piece?.matches(':focus-visible')) void show(piece, true);
    });
    block.addEventListener('focusout', (e) => {
      if (!(e.relatedTarget instanceof Node && (block.contains(e.relatedTarget) || box.contains(e.relatedTarget)))) hide();
    });
    block.addEventListener('keydown', (e) => {
      const at = pieces.indexOf(e.target as HTMLElement);
      if (e.key === 'Enter' && at >= 0) {
        void show(pieces[at]!, true).then(() => box.querySelector<HTMLElement>('.tip-more, a')?.focus());
        return;
      }
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      const next = at >= 0 && step ? pieces[at + step] : undefined;
      if (!next) return;
      e.preventDefault();
      pieces[at]!.tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
      next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    // What scrolls under a tip leaves it behind.
    block.addEventListener('scroll', () => !kept && hide(), { passive: true, capture: true });
  }
});
