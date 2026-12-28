// The Rosetta Stone (src/stone.ts): pointing at a part of the post, or choosing
// it below, fills it with gold in all three scripts and says what it is. The
// light on the stone follows the pointer. When it's first seen, a light passes
// over it, and then each part is shown once, until the reader does anything there.

import { cutStone } from './granite';
import { onPage } from './page';

/** Where the light is when nobody moves it, in widths of the stone. */
const REST = { x: 0.2, y: 0.02 };
/** Milliseconds for the light to pass, and for each part to be shown. */
const PASS = 1900;
const EACH = 2300;

onPage('.rosetta-stone', (stone, signal) => {
  const slab = stone.querySelector<HTMLElement>('.stone')!;
  const face = stone.querySelector<HTMLElement>('.stone-face')!;
  const note = stone.querySelector<HTMLElement>('.stone-note')!;
  const notes = new Map([...stone.querySelector('template')!.content.querySelectorAll<HTMLElement>('[data-part]')].map((p) => [p.dataset.part!, p.textContent!]));
  const parts = [...notes.keys()];
  const first = note.textContent;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let kept: string | undefined;
  let on: string | undefined;
  /** Has the stone drawn, once there's one to draw. */
  let wake = () => {};

  const show = (id: string | undefined) => {
    if (on === id) return;
    on = id;
    for (const el of stone.querySelectorAll<HTMLElement>('[data-part]')) {
      el.classList.toggle('on', el.dataset.part === id);
      if (el instanceof HTMLButtonElement) el.setAttribute('aria-pressed', String(el.dataset.part === id));
    }
    note.textContent = id ? notes.get(id)! : first;
    wake();
  };

  let tour: ReturnType<typeof setTimeout> | undefined;
  /** Shows each part from one on, and then none. It isn't read out, as nobody asked for it. */
  const lead = (i: number) => {
    note.ariaLive = i < parts.length ? 'off' : 'polite';
    show(parts[i]);
    tour = i < parts.length ? setTimeout(lead, EACH, i + 1) : undefined;
  };
  const stop = () => {
    clearTimeout(tour);
    tour = undefined;
    touched = true;
    note.ariaLive = 'polite';
  };
  let touched = false;
  signal.addEventListener('abort', () => clearTimeout(tour));

  const partOf = (e: Event) => (e.target as Element).closest?.<HTMLElement>('[data-part]')?.dataset.part;
  stone.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const id = partOf(e);
    // Passing over it on the way elsewhere doesn't end the tour.
    if (id) stop();
    if (!tour) show(id ?? kept);
  });
  stone.addEventListener('pointerleave', () => tour || show(kept));
  stone.addEventListener('click', (e) => {
    stop();
    const id = partOf(e);
    kept = id === kept ? undefined : id;
    show(kept);
  });

  /** Where the light is, and where it's going. */
  const lamp = { ...REST, bright: 1 };
  let goal = REST;
  /** When it began to pass over the stone, for whoever has just come to it. */
  let passing: number | undefined;
  const follow = (e: PointerEvent) => {
    const box = slab.getBoundingClientRect();
    goal = { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.width };
    wake();
  };
  slab.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && follow(e));
  slab.addEventListener('pointerdown', follow);
  slab.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    goal = REST;
    wake();
  });

  const canvas = slab.querySelector('canvas')!;
  let seen = false;
  /** Whether the stone is ready to be looked at: cut, or never to be. */
  let ready = false;
  const arrive = () => {
    if (!ready || !seen || passing !== undefined || still.matches) return;
    passing = performance.now();
    wake();
    tour = setTimeout(() => touched || lead(0), PASS + 300);
  };
  const watch = new IntersectionObserver(([entry]) => {
    seen = entry!.isIntersecting;
    stone.classList.toggle('seen', seen);
    arrive();
    wake();
  }, { rootMargin: '-25% 0px' });
  watch.observe(slab);
  signal.addEventListener('abort', () => watch.disconnect());

  void (async () => {
    // It's cut with the site's fonts, so not until they're here.
    await document.fonts.ready;
    const granite = signal.aborted ? undefined : await cutStone(canvas, face, parts, signal).catch(() => undefined);
    if (signal.aborted) return;
    ready = true;
    if (!granite) return arrive();

    const lit = parts.map(() => 0);
    let frame = 0;
    let last = 0;
    /** The size it was cut for: none, until the first is given. */
    let size = '';
    const draw = (now: number) => {
      frame = 0;
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      let moving = false;
      /** Takes a value on towards another, and says so while it has some way to go. */
      const near = (from: number, to: number, speed: number) => {
        if (still.matches || Math.abs(to - from) < 0.002) return to;
        moving = true;
        return from + (to - from) * (1 - Math.exp(-dt * speed));
      };
      const t = passing === undefined ? 1 : Math.min((now - passing) / PASS, 1);
      if (t < 1) {
        // From past its right, low, to where it stays.
        const eased = 1 - (1 - t) ** 3;
        lamp.x = 1.25 + (REST.x - 1.25) * eased;
        lamp.y = 0.75 + (REST.y - 0.75) * eased;
        lamp.bright = 0.25 + 0.75 * eased;
        moving = true;
      } else {
        lamp.x = near(lamp.x, goal.x, 7);
        lamp.y = near(lamp.y, goal.y, 7);
        lamp.bright = near(lamp.bright, 1, 7);
      }
      parts.forEach((id, i) => (lit[i] = near(lit[i]!, id === on ? 1 : 0, id === on ? 7 : 5)));
      granite.light(lamp, lit);
      if (moving) wake();
    };
    wake = () => {
      if (frame || !size || signal.aborted) return;
      frame = requestAnimationFrame((now) => {
        if (now - last > 200) last = now - 16;
        draw(now);
      });
    };
    const cut = () => {
      granite.size();
      draw(performance.now());
    };
    const sized = new ResizeObserver(() => {
      const now = `${canvas.clientWidth} ${canvas.clientHeight} ${devicePixelRatio}`;
      if (!canvas.clientWidth || size === now) return;
      size = now;
      cut();
      slab.classList.add('cut');
    });
    canvas.addEventListener('webglcontextlost', () => slab.classList.remove('cut'));
    signal.addEventListener('abort', () => {
      sized.disconnect();
      cancelAnimationFrame(frame);
    });
    sized.observe(canvas);
    arrive();
  })();
});
