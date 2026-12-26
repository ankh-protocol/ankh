// Moves the picture of what a signer does (sim/signer.ts), over and over while
// it's in view. A scene is a name on it, which styles/signer.css draws, so this
// only says when each comes, where the paper is, and what's pressed. Where motion
// is to be reduced it stays at the signing, with all the words over it.

import { onPage } from './page';

type Place = 'app' | 'signer';

onPage('[data-sim=signer]', (sim, signal) => {
  const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
  const stage = $('.signing-stage');
  const paper = $('.signing-paper');
  const finger = $('.signing-finger');
  const pause = $('.signing-pause');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let place: Place = 'app';
  let paused = false;
  let inView = false;
  /** Wakes the story when it may go on. */
  let wake: (() => void) | undefined;
  const runs = () => inView && !paused;

  const middle = (el: HTMLElement) => {
    const [s, r] = [stage.getBoundingClientRect(), el.getBoundingClientRect()];
    return { x: r.left - s.left + r.width / 2, y: r.top - s.top + r.height / 2 };
  };
  const putAt = (el: HTMLElement, at: HTMLElement) => {
    const { x, y } = middle(at);
    el.style.translate = `calc(${x}px - 50%) calc(${y}px - 50%)`;
  };
  const lay = () => putAt(paper, $(`[data-place=${place}]`));
  const move = (to: Place) => {
    place = to;
    lay();
  };

  const scene = (name: string, says: number) => {
    sim.dataset.scene = name;
    sim.dataset.says = String(says);
  };

  /** Waits, for only as long as it's running. */
  const wait = async (ms: number) => {
    for (let left = ms; left > 0; left -= 50) {
      while (!runs() && !signal.aborted) await new Promise<void>((go) => (wake = go));
      signal.throwIfAborted();
      await new Promise((go) => setTimeout(go, 50));
    }
    signal.throwIfAborted();
  };

  const press = async (what: string) => {
    const button = $(`[data-press=${what}]`);
    putAt(finger, button);
    finger.animate([{ opacity: 0, scale: 1.7 }, { opacity: 1, scale: 1, offset: 0.4 }, { opacity: 1, scale: 0.8, offset: 0.6 }, { opacity: 0, scale: 1.3 }], 900);
    await wait(500);
    button.animate([{ scale: 1 }, { scale: 0.92 }, { scale: 1 }], 250);
    await wait(400);
  };

  const story = async () => {
    for (;;) {
      scene('write', 0);
      move('app');
      await wait(2400);
      await press('post');
      scene('ask', 1);
      await wait(900);
      move('signer');
      await wait(3200);
      scene('approve', 2);
      await wait(600);
      await press('sign');
      scene('sign', 2);
      await wait(2800);
      scene('back', 3);
      await wait(500);
      move('app');
      await wait(1300);
      scene('posted', 3);
      await wait(4200);
      scene('gone', 3);
      await wait(500);
    }
  };

  const resized = new ResizeObserver(() => {
    // It's there at once when what's under it moves.
    paper.style.transition = 'none';
    lay();
    void paper.offsetWidth;
    paper.style.transition = '';
  });
  resized.observe(stage);
  signal.addEventListener('abort', () => {
    resized.disconnect();
    wake?.();
  });

  if (still) {
    scene('sign', 2);
    move('signer');
    return;
  }

  pause.addEventListener(
    'click',
    () => {
      paused = !paused;
      pause.textContent = paused ? 'Play' : 'Pause';
      if (runs()) wake?.();
    },
    { signal },
  );
  const seen = new IntersectionObserver(
    ([entry]) => {
      inView = entry!.isIntersecting;
      if (runs()) wake?.();
    },
    { threshold: 0.4 },
  );
  seen.observe(stage);
  signal.addEventListener('abort', () => seen.disconnect());

  story().catch((e) => {
    if (!signal.aborted) throw e;
  });
});
