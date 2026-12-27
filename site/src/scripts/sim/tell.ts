// Tells the story of a moving picture (sim/story.ts), one form of it after another
// while it's in view. The form and the scene are names on it, which its styles
// draw, and what has `data-when` is there in the scenes that lists, and what has
// `data-for` in those forms. So a story only says when each scene comes, what's pressed, and where the
// things are that go from place to place. Where motion is to be reduced, each form
// is a still of one scene, and the dots go from one to another.

/** Something that goes along places, which it's at 0, 1 and so on of. */
export interface Rider {
  /** Has it there at once. */
  put(at: number): void;
  /** Sends it there, in a second. */
  go(to: number): void;
}

export interface Telling {
  scene(name: string): void;
  /** Waits, for only as long as it's running. */
  wait(ms: number): Promise<void>;
  press(button: HTMLElement): Promise<void>;
}

export interface Story {
  /** Puts everything where it starts, while there's nothing to see. */
  begin(): void;
  /** From the first scene to the last, which goes away by itself. */
  tell(telling: Telling): Promise<void>;
  /** Puts everything where it is in a still, and gives the still's scene. */
  still(): string;
}

/** `make` is given what makes a rider of an element, by the places it goes along in the form that's shown. */
export function tellStory(sim: HTMLElement, signal: AbortSignal, make: (ride: (el: HTMLElement, places: () => HTMLElement[]) => Rider) => Story) {
  const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
  const stage = $('.story-stage');
  const finger = $('.story-finger');
  const pause = $('.story-pause');
  const dots = [...sim.querySelectorAll<HTMLElement>('.story-dot')];
  const forms = dots.map((d) => d.dataset.show!);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let paused = false;
  let inView = false;
  /** Wakes the story when it may go on. */
  let wake: (() => void) | undefined;
  /** Stops the story that's being told, for another to start. */
  let telling = new AbortController();
  /** Whether there's something to see, which goes away before what's next. */
  let shown = false;
  const runs = () => inView && !paused;

  const middle = (el: HTMLElement) => {
    const [s, r] = [stage.getBoundingClientRect(), el.getBoundingClientRect()];
    return { x: r.left - s.left + r.width / 2, y: r.top - s.top + r.height / 2 };
  };
  const putAt = (el: HTMLElement, { x, y }: { x: number; y: number }) => {
    el.style.translate = `calc(${x}px - 50%) calc(${y}px - 50%)`;
  };

  // The places may be moving too, so where a rider is between them is found anew
  // in each frame.
  const riders: ((now: number) => void)[] = [];
  const story = make((el, places) => {
    let at = 0;
    let flight: { from: number; to: number; start: number } | undefined;
    riders.push((now) => {
      if (flight) {
        const t = Math.min(1, Math.max(0, (now - flight.start) / 1000));
        at = flight.from + (flight.to - flight.from) * (t * t * (3 - 2 * t));
        if (t === 1) flight = undefined;
      }
      const all = places();
      const [a, b] = [middle(all[Math.floor(at)]!), middle(all[Math.ceil(at)]!)];
      const part = at % 1;
      putAt(el, { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part });
    });
    return {
      put(to) {
        flight = undefined;
        at = to;
      },
      go(to) {
        flight = { from: at, to, start: performance.now() };
      },
    };
  });
  const lay = (now = performance.now()) => {
    for (const r of riders) r(now);
  };
  const frame = (now: number) => {
    if (signal.aborted) return;
    if (inView) lay(now);
    requestAnimationFrame(frame);
  };

  const lists = (el: HTMLElement, list: 'when' | 'for', name: string) => el.dataset[list]!.split(' ').includes(name);
  const scene = (name: string) => {
    sim.dataset.scene = name;
    for (const el of sim.querySelectorAll<HTMLElement>('[data-when]')) el.classList.toggle('there', lists(el, 'when', name));
  };
  const show = (form: string) => {
    sim.dataset.form = form;
    for (const el of sim.querySelectorAll<HTMLElement>('[data-for]')) el.hidden = !lists(el, 'for', form);
    for (const dot of dots) {
      if (dot.dataset.show === form) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    }
  };

  const tell = async (first: string) => {
    telling.abort();
    telling = new AbortController();
    const stop = telling.signal;
    const wait = async (ms: number) => {
      for (let left = ms; left > 0; left -= 50) {
        while (!runs() && !stop.aborted) await new Promise<void>((go) => (wake = go));
        stop.throwIfAborted();
        await new Promise((go) => setTimeout(go, 50));
      }
      stop.throwIfAborted();
    };
    const press = async (button: HTMLElement) => {
      putAt(finger, middle(button));
      finger.animate([{ opacity: 0, scale: 1.7 }, { opacity: 1, scale: 1, offset: 0.4 }, { opacity: 1, scale: 0.8, offset: 0.6 }, { opacity: 0, scale: 1.3 }], 900);
      await wait(500);
      button.animate([{ scale: 1 }, { scale: 0.92 }, { scale: 1 }], 250);
      await wait(400);
    };

    for (let i = forms.indexOf(first); ; i = (i + 1) % forms.length) {
      scene('gone');
      if (shown) await wait(450);
      shown = true;
      sim.classList.add('at-once');
      show(forms[i]!);
      story.begin();
      // Its first scene is there whole, and it all comes together.
      const told = story.tell({ scene, wait, press });
      lay();
      void stage.offsetWidth;
      sim.classList.remove('at-once');
      for (const el of [stage, $('.story-says')]) el.animate([{ opacity: 0 }, { opacity: 1 }], 400);
      await told;
    }
  };

  const start = (form: string) => {
    if (reduced) {
      show(form);
      scene(story.still());
      lay();
      return;
    }
    tell(form).catch((e) => {
      if (!(e instanceof DOMException && e.name === 'AbortError')) throw e;
    });
    wake?.();
  };

  for (const dot of dots) {
    dot.addEventListener(
      'click',
      () => {
        paused = false;
        pause.textContent = 'Pause';
        start(dot.dataset.show!);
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

  start(forms[0]!);
  requestAnimationFrame(frame);
}
