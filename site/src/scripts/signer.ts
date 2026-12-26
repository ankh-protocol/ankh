// Moves the picture of what a signer does (sim/signer.ts), one form of it after
// another while it's in view. The form and the scene are names on it, which
// styles/signer.css draws, so this only says when each comes, where the paper is,
// and what's pressed. Where motion is to be reduced, each form is a still of the
// signing, and the dots go from one to another.

import { onPage } from './page';

const FORMS = ['extension', 'devices', 'phone'] as const;
type Form = (typeof FORMS)[number];
/** Which device the app is on, and which the signer. */
const DEVICES: Record<Form, [app: string, signer: string]> = {
  extension: ['laptop', 'laptop'],
  devices: ['laptop', 'phone'],
  phone: ['phone', 'phone'],
};

onPage('[data-sim=signer]', (sim, signal) => {
  const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
  const stage = $('.signing-stage');
  const paper = $('.signing-paper');
  const finger = $('.signing-finger');
  const pause = $('.signing-pause');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let form: Form = 'extension';
  let paused = false;
  let inView = false;
  /** Wakes the story when it may go on. */
  let wake: (() => void) | undefined;
  /** Stops the story that's being told, for another to start. */
  let telling = new AbortController();
  const runs = () => inView && !paused;

  const part = (who: 'app' | 'signer', what: string) => $(`.signing-${DEVICES[form][who === 'app' ? 0 : 1]} .signing-${who} ${what}`);
  const middle = (el: HTMLElement) => {
    const [s, r] = [stage.getBoundingClientRect(), el.getBoundingClientRect()];
    return { x: r.left - s.left + r.width / 2, y: r.top - s.top + r.height / 2 };
  };
  const putAt = (el: HTMLElement, { x, y }: { x: number; y: number }) => {
    el.style.translate = `calc(${x}px - 50%) calc(${y}px - 50%)`;
  };

  // The paper is some way from the app to the signer. Both may be moving, so its
  // place is found anew in each frame.
  let way = 0;
  let flight: { from: number; to: number; start: number } | undefined;
  const lay = () => {
    const [a, b] = [middle(part('app', '.signing-place')), middle(part('signer', '.signing-place'))];
    putAt(paper, { x: a.x + (b.x - a.x) * way, y: a.y + (b.y - a.y) * way });
  };
  const frame = (now: number) => {
    if (signal.aborted) return;
    if (flight) {
      const t = Math.min(1, Math.max(0, (now - flight.start) / 1000));
      way = flight.from + (flight.to - flight.from) * (t * t * (3 - 2 * t));
      if (t === 1) flight = undefined;
    }
    if (inView) lay();
    requestAnimationFrame(frame);
  };
  const fly = (to: number) => (flight = { from: way, to, start: performance.now() });

  const scene = (name: string) => (sim.dataset.scene = name);
  const show = (next: Form) => {
    form = next;
    sim.dataset.form = next;
    for (const dot of sim.querySelectorAll<HTMLElement>('.signing-dot')) {
      if (dot.dataset.show === next) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    }
  };

  const tell = async (first: Form) => {
    telling.abort();
    telling = new AbortController();
    const stop = telling.signal;

    /** Waits, for only as long as it's running. */
    const wait = async (ms: number) => {
      for (let left = ms; left > 0; left -= 50) {
        while (!runs() && !stop.aborted) await new Promise<void>((go) => (wake = go));
        stop.throwIfAborted();
        await new Promise((go) => setTimeout(go, 50));
      }
      stop.throwIfAborted();
    };
    const press = async (who: 'app' | 'signer') => {
      const button = part(who, '.signing-button');
      putAt(finger, middle(button));
      finger.animate([{ opacity: 0, scale: 1.7 }, { opacity: 1, scale: 1, offset: 0.4 }, { opacity: 1, scale: 0.8, offset: 0.6 }, { opacity: 0, scale: 1.3 }], 900);
      await wait(500);
      button.animate([{ scale: 1 }, { scale: 0.92 }, { scale: 1 }], 250);
      await wait(400);
    };

    for (let i = FORMS.indexOf(first); ; i = (i + 1) % FORMS.length) {
      // Everything's put in its place while there's nothing to see.
      scene('gone');
      await wait(450);
      sim.classList.add('at-once');
      show(FORMS[i]!);
      flight = undefined;
      way = 0;
      lay();
      void stage.offsetWidth;
      sim.classList.remove('at-once');
      scene('write');
      await wait(1900);
      await press('app');
      scene('ask');
      await wait(1000);
      fly(1);
      await wait(2300);
      await press('signer');
      scene('sign');
      await wait(2000);
      scene('back');
      fly(0);
      await wait(1100);
      scene('posted');
      await wait(2600);
    }
  };
  const start = (first: Form) => {
    if (still) {
      show(first);
      scene('sign');
      way = 1;
      lay();
      return;
    }
    tell(first).catch((e) => {
      if (!(e instanceof DOMException && e.name === 'AbortError')) throw e;
    });
    wake?.();
  };

  for (const dot of sim.querySelectorAll<HTMLElement>('.signing-dot')) {
    dot.addEventListener(
      'click',
      () => {
        paused = false;
        pause.textContent = 'Pause';
        start(dot.dataset.show as Form);
      },
      { signal },
    );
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
    { threshold: 0.3 },
  );
  seen.observe(stage);
  signal.addEventListener('abort', () => {
    seen.disconnect();
    telling.abort();
    wake?.();
  });

  start('extension');
  requestAnimationFrame(frame);
});
