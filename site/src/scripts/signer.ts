// Plays the simulation of a signer (sim/signer.ts), over and over while it's in
// view, until someone pauses it or picks a step. Each step has a state that it
// ends in, which is all that's shown where motion is to be reduced.

import { onPage } from './page';

type Signer = 'idle' | 'pick' | 'ask' | 'allowed';
type App = 'out' | 'in' | 'write' | 'wait' | 'signed' | 'posted';
interface State {
  signer: Signer;
  app: App;
  lcd: string;
}
/** What moves: `show` puts things in a state, `tap` presses something, `send` moves a note along a wire. */
interface Acts {
  show(s: Partial<State>): void;
  wait(ms: number): Promise<void>;
  tap(what: string): Promise<void>;
  send(wire: 'signer' | 'relay', to: 'app' | 'away', signed?: boolean): Promise<void>;
}

const STEPS: { end: State; act: (a: Acts) => Promise<void> }[] = [
  {
    end: { signer: 'idle', app: 'in', lcd: 'ready' },
    async act({ show, wait, tap, send }) {
      show({ signer: 'idle', app: 'out', lcd: 'ready' });
      await wait(700);
      await tap('connect');
      await send('signer', 'away');
      show({ signer: 'pick' });
      await wait(1100);
      await tap('pick');
      show({ signer: 'idle' });
      await send('signer', 'app');
    },
  },
  {
    end: { signer: 'ask', app: 'wait', lcd: 'ready' },
    async act({ show, wait, tap, send }) {
      show({ signer: 'idle', app: 'write', lcd: 'ready' });
      await wait(900);
      await tap('post');
      show({ app: 'wait' });
      await send('signer', 'away');
    },
  },
  {
    end: { signer: 'allowed', app: 'wait', lcd: 'ready' },
    async act({ show, wait, tap }) {
      show({ signer: 'ask', app: 'wait', lcd: 'ready' });
      await wait(1300);
      await tap('allow');
    },
  },
  {
    end: { signer: 'idle', app: 'signed', lcd: 'ready' },
    async act({ show, wait, send }) {
      show({ signer: 'allowed', app: 'wait', lcd: 'ready' });
      await wait(400);
      await send('signer', 'app', true);
    },
  },
  {
    end: { signer: 'idle', app: 'posted', lcd: '1 new post' },
    async act({ show, wait, send }) {
      show({ signer: 'idle', app: 'signed', lcd: 'ready' });
      await wait(400);
      await send('relay', 'away', true);
    },
  },
];

/** How long each step is left to be read before the next, once it has moved. */
const READ = [3200, 3600, 3000, 3600, 4600];

onPage('[data-sim=signer]', (sim, signal) => {
  const $ = <T extends Element = HTMLElement>(s: string) => sim.querySelector<T>(s)!;
  const $$ = <T extends Element = HTMLElement>(s: string) => [...sim.querySelectorAll<T>(s)];
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const play = $<HTMLButtonElement>('.asks-play');
  const says = $('.sim-says');
  const stage = $('.asks-stage');

  let step = 0;
  let playing = !still.matches;
  let inView = false;
  let moving: AbortController | undefined;

  const show = (s: Partial<State>) => {
    if (s.signer) sim.dataset.signer = s.signer;
    if (s.app) sim.dataset.app = s.app;
    if (s.lcd) $('.lcd').textContent = s.lcd;
  };

  const acts = (stop: AbortSignal): Acts => {
    const wait = (ms: number) =>
      new Promise<void>((done, stopped) => {
        const end = () => {
          clearTimeout(timer);
          stopped(stop.reason);
        };
        const timer = setTimeout(() => {
          stop.removeEventListener('abort', end);
          done();
        }, ms);
        stop.addEventListener('abort', end, { once: true });
      });
    const animate = async (el: Element, frames: Keyframe[], options: KeyframeAnimationOptions) => {
      const a = el.animate(frames, options);
      try {
        await wait(Number(options.duration));
      } finally {
        a.cancel();
      }
    };
    return {
      show,
      wait,
      tap: (what) => animate($(`[data-tap=${what}]`), [{ boxShadow: '0 0 0 0 #f6b73c', transform: 'none' }, { boxShadow: '0 0 0 5px #f6b73c', transform: 'scale(0.94)', offset: 0.5 }, { boxShadow: '0 0 0 10px transparent', transform: 'none' }], { duration: 600 }),
      send: async (id, to, signed = false) => {
        const wire = $(`[data-wire=${id}]`);
        const note = wire.querySelector<HTMLElement>('.asks-note-paper')!;
        // Across, or down where they're one above the other. The signer comes first, so what goes to it goes back.
        const side = getComputedStyle(stage).flexDirection === 'row' ? 'left' : 'top';
        const [from, end] = id === 'signer' && to === 'away' ? ['100%', '0%'] : ['0%', '100%'];
        note.classList.toggle('signed', signed);
        wire.classList.add('lit');
        try {
          await animate(note, [{ [side]: from, opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { [side]: end, opacity: 0 }], { duration: 1500, easing: 'cubic-bezier(0.45, 0, 0.4, 1)' });
        } finally {
          wire.classList.remove('lit');
        }
      },
    };
  };

  const stop = () => {
    moving?.abort();
    moving = undefined;
  };

  /** Goes to a step, acts it, and on to the next if it's playing. */
  const go = async (to: number) => {
    stop();
    step = to;
    for (const el of $$('[data-says], [data-sent]')) el.hidden = Number(el.dataset.says ?? el.dataset.sent) !== to;
    for (const d of $$('[data-go]')) {
      const i = Number(d.dataset.go);
      d.classList.toggle('done', i < to);
      if (i === to) d.setAttribute('aria-current', 'step');
      else d.removeAttribute('aria-current');
    }
    const mine = (moving = new AbortController());
    try {
      if (!still.matches) await STEPS[to]!.act(acts(mine.signal));
      show(STEPS[to]!.end);
      if (!playing) return;
      await acts(mine.signal).wait(READ[to]!);
      void go((to + 1) % STEPS.length);
    } catch (e) {
      if (!mine.signal.aborted) throw e;
    }
  };

  const setPlaying = (on: boolean) => {
    playing = on;
    play.textContent = on ? 'Pause' : 'Play';
    // Read out only what someone asked for.
    says.setAttribute('aria-live', on ? 'off' : 'polite');
  };

  const on = (el: Element, type: string, f: () => void) => el.addEventListener(type, f, { signal });
  on(play, 'click', () => {
    setPlaying(!playing);
    if (playing) return void go(step);
    stop();
    show(STEPS[step]!.end);
  });
  on($('.asks-next'), 'click', () => {
    setPlaying(false);
    void go((step + 1) % STEPS.length);
  });
  for (const d of $$('[data-go]')) {
    on(d, 'click', () => {
      setPlaying(false);
      void go(Number(d.dataset.go));
    });
  }
  const vias = $$('.sim-ways button');
  for (const b of vias) {
    on(b, 'click', () => {
      sim.dataset.via = b.dataset.to;
      for (const x of vias) x.setAttribute('aria-pressed', String(x === b));
      // The same step again, by the other way.
      void go(step);
    });
  }

  const seen = new IntersectionObserver(
    ([entry]) => {
      const now = entry!.isIntersecting;
      if (now === inView) return;
      inView = now;
      if (!playing) return;
      if (now) void go(step);
      else stop();
    },
    { threshold: 0.35 },
  );
  seen.observe(sim);
  signal.addEventListener('abort', () => {
    seen.disconnect();
    stop();
  });

  setPlaying(playing);
  if (!playing) void go(0);
});
