// Moves the simulation of a push (sim/push.ts). Each step has a state that it
// ends in, which any step can be put in at once, and what's seen on the way
// there when it follows the one before. The post is signed, sealed, opened and
// checked by the reference implementation.

import { onPage } from './page';
import { ref } from './ref';

type Place = 'heidi' | 'relay' | 'service' | 'apple' | 'ivy';
type Way = 'phone' | 'web';
type Look = 'open' | 'sealed';
/** Something sent: from, to, what it's called, and whether it's sealed. */
type Leg = [Place, Place, string, Look?];

interface State {
  ivy: 'ask' | 'on' | 'off' | 'alert' | 'read';
  heidi: 'writing' | 'sent';
  /** What the app says of itself in its settings. */
  status: string;
  lcd: Partial<Record<Place, string>>;
  /** Where the push is, while there's one. */
  push?: Place;
}

interface Step {
  /** Whose knowledge is shown. */
  look: Place;
  legs?: Record<Way, Leg[]> | Leg[];
  end: Partial<State>;
  /** What to press on a device to go on. */
  press?: string;
}

const START: State = { ivy: 'ask', heidi: 'writing', status: '', lcd: { relay: 'ready', service: 'ready', apple: 'ready' } };

const STEPS: Step[] = [
  { look: 'ivy', end: {}, press: 'ask' },
  {
    look: 'service',
    legs: {
      phone: [['apple', 'ivy', 'token'], ['ivy', 'service', 'token, public key'], ['service', 'ivy', 'URL']],
      web: [['ivy', 'service', 'public key'], ['service', 'ivy', 'URL']],
    },
    end: { ivy: 'on', status: 'Has its target', lcd: { service: 'gave a URL' } },
  },
  {
    look: 'relay',
    legs: [['ivy', 'relay', 'target, query'], ['relay', 'ivy', 'id, expires']],
    end: { status: 'Registered with relay.example.com', lcd: { relay: '1 device' } },
  },
  { look: 'ivy', end: { ivy: 'off' }, press: 'post' },
  { look: 'heidi', legs: [['heidi', 'relay', 'post']], end: { heidi: 'sent', lcd: { relay: '1 new post' } } },
  { look: 'relay', end: { push: 'relay', lcd: { relay: 'it matches' } } },
  { look: 'service', legs: [['relay', 'service', '2,800 bytes', 'sealed']], end: { push: 'service', lcd: { relay: 'pushed', service: 'can’t read' } } },
  {
    look: 'apple',
    legs: { phone: [['service', 'apple', '', 'sealed'], ['apple', 'ivy', '', 'sealed']], web: [['service', 'ivy', '', 'sealed']] },
    end: { push: 'ivy', lcd: { service: 'passed on', apple: 'delivered' } },
  },
  { look: 'ivy', end: { ivy: 'alert', push: undefined }, press: 'open' },
  { look: 'ivy', legs: [['ivy', 'relay', 'query'], ['relay', 'ivy', 'records']], end: { ivy: 'read', lcd: { relay: 'answered' } } },
];

const LAST = STEPS.length - 1;
const PLACES: Place[] = ['heidi', 'relay', 'service', 'apple', 'ivy'];
/** The wires that posts and pushes go by, always drawn. The app's own requests have theirs only in their steps. */
const WIRES: Record<Way, string[]> = {
  phone: ['heidi-relay', 'relay-service', 'service-apple', 'apple-ivy'],
  web: ['heidi-relay', 'relay-service', 'service-ivy'],
};
const wireOf = (a: Place, b: Place) => (PLACES.indexOf(a) < PLACES.indexOf(b) ? `${a}-${b}` : `${b}-${a}`);

onPage('[data-sim=push]', (sim, signal) => {
  const $ = <T extends Element = HTMLElement>(s: string) => sim.querySelector<T>(s)!;
  const $$ = <T extends Element = HTMLElement>(s: string) => [...sim.querySelectorAll<T>(s)];
  const stage = $('.sim-stage');
  const wires = $<SVGSVGElement>('.sim-wires');
  const packet = $('.packet');
  const [back, next] = [$<HTMLButtonElement>('.sim-back'), $<HTMLButtonElement>('.sim-next')];
  const words = $<HTMLTextAreaElement>('textarea');
  const places = Object.fromEntries(PLACES.map((p) => [p, $(`[data-at=${p}]`)])) as Record<Place, HTMLElement>;
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  let way: Way = 'phone';
  let step = 0;
  /** Where the push rests. */
  let push: Place | undefined;
  /** What's moving, which stops when another step is gone to. */
  let moving: AbortController | undefined;

  const legsOf = (i: number): Leg[] => {
    const legs = STEPS[i]!.legs ?? [];
    return Array.isArray(legs) ? legs : legs[way];
  };
  const stateAt = (i: number): State =>
    STEPS.slice(0, i + 1).reduce<State>((s, { end }) => ({ ...s, ...end, lcd: { ...s.lcd, ...end.lcd } }), START);

  // Wires, from where things are

  const paths = new Map<string, string>();

  const point = (p: Place) => {
    const from = stage.getBoundingClientRect();
    const rack = places[p].querySelector('.rack');
    const box = (rack ?? places[p].querySelector('.lid')!).getBoundingClientRect();
    return {
      server: !!rack,
      x: Math.round(box.left - from.left + box.width / 2),
      y: Math.round(box.top - from.top + box.height / 2),
      top: box.top - from.top,
      bottom: box.bottom - from.top,
    };
  };

  const layOut = () => {
    paths.clear();
    const points = PLACES.filter((p) => p !== 'apple' || way === 'phone').map((name) => ({ name, ...point(name) }));
    // Between the servers and the devices there's room to go across.
    const under = Math.max(...points.filter((p) => p.server).map((p) => p.bottom));
    points.forEach((p, i) => {
      for (const q of points.slice(i + 1)) {
        const middle = Math.round((under + (p.server ? q : p).top) / 2);
        const line = p.server === q.server ? `L${q.x} ${q.y}` : `C${p.x} ${middle} ${q.x} ${middle} ${q.x} ${q.y}`;
        paths.set(`${p.name}-${q.name}`, `M${p.x} ${p.y}${line}`);
      }
    });
    wires.setAttribute('viewBox', `0 0 ${stage.clientWidth} ${stage.clientHeight}`);
    drawWires();
    rest();
  };

  const drawWires = () => {
    const lit = new Set(legsOf(step).map(([a, b]) => wireOf(a, b)));
    wires.innerHTML = [...new Set([...WIRES[way], ...lit])]
      .map((w) => `<path d="${paths.get(w)}" data-wire="${w}"${lit.has(w) ? ' class="lit"' : ''}/>`)
      .join('');
  };

  // Things sent

  const dress = (look: Look, label = '') => {
    packet.dataset.look = look;
    packet.querySelector('span')!.textContent = label;
  };

  const putAt = (p: Place) => {
    const { x, y } = point(p);
    packet.style.offsetPath = `path("M${x} ${y}L${x + 1} ${y}")`;
    packet.style.offsetDistance = '0%';
    packet.classList.add('there');
  };

  /** Puts the push where it is, or away. */
  const rest = () => {
    if (!push) return packet.classList.remove('there');
    dress('sealed');
    putAt(push);
  };

  const animate = async (el: Element, frames: Keyframe[], options: KeyframeAnimationOptions, stop: AbortSignal) => {
    const a = el.animate(frames, options);
    const end = () => a.cancel();
    stop.addEventListener('abort', end);
    try {
      await a.finished;
    } finally {
      stop.removeEventListener('abort', end);
    }
    stop.throwIfAborted();
  };

  const send = async ([a, b, label, look = 'open']: Leg, stop: AbortSignal) => {
    const wire = wireOf(a, b);
    const [from, to] = wire.startsWith(`${a}-`) ? ['0%', '100%'] : ['100%', '0%'];
    dress(look, label);
    packet.style.offsetPath = `path("${paths.get(wire)}")`;
    packet.style.offsetDistance = to;
    packet.classList.add('there');
    const length = wires.querySelector<SVGPathElement>(`[data-wire="${wire}"]`)!.getTotalLength();
    // A push is there before and after; a request comes out of one place and goes into the other.
    const away = look === 'sealed' ? { transform: 'scale(1)', opacity: 1 } : { transform: 'scale(0.3)', opacity: 0 };
    const going = { transform: 'scale(1)', opacity: 1 };
    const time = { duration: 750 + length * 2.4, easing: 'cubic-bezier(0.45, 0, 0.4, 1)' };
    await Promise.all([
      animate(packet, [{ offsetDistance: from }, { offsetDistance: to }], time, stop),
      animate(packet, [away, { ...going, offset: 0.2 }, { ...going, offset: 0.8 }, away], { duration: time.duration }, stop),
    ]);
    if (look === 'open') packet.classList.remove('there');
    places[b].querySelector('.rack, .lid')!.animate([{ filter: 'brightness(1.5)' }, { filter: 'none' }], 500);
  };

  /** What's seen in a step, until it's as it ends. */
  const act = async (i: number, stop: AbortSignal) => {
    const [before, end] = [stateAt(i - 1), stateAt(i)];
    if (i === 1) show({ ...before, ivy: 'on', status: 'Getting a target…' });
    else if (i === 2) show({ ...before, status: 'Registering…' });
    else if (i === 4) show({ ...before, heidi: 'sent' });
    else if (i === 5) {
      // The post is found, and put in an envelope.
      show({ ...before, lcd: end.lcd });
      dress('open', 'post');
      putAt('relay');
      const big = 'scale(1.5)';
      const edge = 'scale(0, 1.5)';
      await animate(packet, [{ transform: 'scale(0.3)', opacity: 0 }, { transform: big, opacity: 1, offset: 0.4 }, { transform: big, offset: 0.85 }, { transform: edge }], { duration: 1200 }, stop);
      dress('sealed', 'sealed');
      await animate(packet, [{ transform: edge }, { transform: big, offset: 0.2 }, { transform: big, offset: 0.8 }, { transform: 'scale(1)' }], { duration: 1200 }, stop);
    } else if (i === 8) {
      // It wakes, opens what came, and checks it.
      show(before);
      sim.dataset.ivy = 'waking';
      dress('sealed', 'opening');
      await animate(packet, [{ transform: 'scale(1)' }, { transform: 'scale(1.5) rotate(-7deg)', offset: 0.4 }, { transform: 'scale(1.5) rotate(7deg)', offset: 0.7 }, { transform: 'scale(0, 1.5)' }], { duration: 1000 }, stop);
      dress('open', 'checked');
      await animate(packet, [{ transform: 'scale(0, 1.5)' }, { transform: 'scale(1.5)', opacity: 1, offset: 0.25 }, { transform: 'scale(1.5)', opacity: 1, offset: 0.8 }, { transform: 'scale(1.8)', opacity: 0 }], { duration: 1100 }, stop);
    } else if (i === 9) show({ ...before, ivy: 'on', status: 'Asking the relay…' });
    else show(i === 3 ? end : before);
    for (const leg of legsOf(i)) await send(leg, stop);
  };

  // What's shown

  const show = (s: State) => {
    sim.dataset.ivy = s.ivy;
    sim.dataset.heidi = s.heidi;
    $('[data-status]').textContent = s.status;
    for (const p of ['relay', 'service', 'apple'] as const) places[p].querySelector('.lcd')!.textContent = s.lcd[p]!;
    push = s.push;
    rest();
  };

  const pick = (place: Place) => {
    for (const b of $$('[data-pick]')) b.setAttribute('aria-pressed', String(b.dataset.pick === place));
    for (const k of $$('[data-knows]')) k.hidden = k.dataset.knows !== place;
    const facts = $$(`[data-knows=${place}] li`);
    const from = (li: HTMLElement) => Number(li.dataset.from);
    for (const li of facts) {
      li.hidden = from(li) > step;
      li.classList.toggle('new', step > 0 && from(li) === step);
    }
    // That there's nothing yet is said only until there's something.
    const [first] = facts;
    if (first!.classList.contains('dim') && facts.some((li) => li !== first && !li.hidden)) first!.hidden = true;
    // Once it's opened, a push is no longer only sealed.
    if (place === 'ivy' && step >= 8) for (const li of facts) if (li.classList.contains('dim')) li.hidden = true;
  };

  const go = async (to: number) => {
    const follows = to === step + 1;
    moving?.abort();
    moving = undefined;
    step = to;
    for (const s of $$('[data-says]')) s.hidden = Number(s.dataset.says) !== to;
    for (const d of $$('[data-go]')) {
      const i = Number(d.dataset.go);
      d.classList.toggle('done', i < to);
      if (i === to) d.setAttribute('aria-current', 'step');
      else d.removeAttribute('aria-current');
    }
    back.disabled = to === 0;
    next.textContent = to === LAST ? 'Again' : 'Next';
    for (const b of $$<HTMLButtonElement>('[data-do]')) b.disabled = b.dataset.do !== STEPS[to]!.press;
    const { look } = STEPS[to]!;
    pick(look === 'apple' && way === 'web' ? 'ivy' : look);
    drawWires();
    if (to > 0) void make();
    if (follows && !still.matches) {
      const mine = (moving = new AbortController());
      try {
        await act(to, mine.signal);
      } catch (e) {
        if (mine.signal.aborted) return;
        throw e;
      }
      moving = undefined;
    }
    show(stateAt(to));
  };

  // What the reference implementation makes of it

  const tell = (made: Record<string, string>) => {
    for (const [name, text] of Object.entries(made)) for (const o of $$(`[data-made=${name}]`)) o.textContent = text;
  };
  let targetFor: Way | undefined;
  let pushed: string | undefined;
  const make = async () => {
    try {
      if (targetFor !== way) {
        const mine = (targetFor = way);
        pushed = undefined;
        const target = await ref('pushTarget', way === 'phone' ? 'https://push.example.com/push/' : 'https://push.browser.example/');
        if (mine !== targetFor || signal.aborted) return;
        tell(target);
      }
      if (step < 4 || pushed === words.value) return;
      const mine = (pushed = words.value);
      tell({ record: '…', sealed: '…', size: '…', opened: '…', valid: '…' });
      const made = await ref('push', mine);
      if (mine === pushed && !signal.aborted) tell(made);
    } catch (e) {
      targetFor = pushed = undefined;
      console.error(e);
    }
  };

  // What can be pressed

  const on = (el: Element, type: string, f: (e: Event) => void) => el.addEventListener(type, f, { signal });

  on(next, 'click', () => void go(step === LAST ? 0 : step + 1));
  on(back, 'click', () => void go(step - 1));
  for (const d of $$('[data-go]')) on(d, 'click', () => void go(Number(d.dataset.go)));
  for (const b of $$('[data-do]')) {
    on(b, 'click', (e) => {
      e.stopPropagation();
      void go(step + 1);
      // What was pressed goes away.
      next.focus({ preventScroll: true });
    });
  }
  for (const p of PLACES) on(places[p], 'click', () => pick(p));

  const ways = $$('.sim-ways button');
  for (const b of ways) {
    on(b, 'click', () => {
      way = b.dataset.to as Way;
      sim.dataset.way = way;
      for (const x of ways) x.setAttribute('aria-pressed', String(x === b));
      layOut();
      void go(0);
    });
  }

  const said = () => {
    if (!words.value.trim()) words.value = words.defaultValue;
    for (const s of $$('.said')) s.textContent = words.value;
  };
  on(words, 'change', said);

  const clock = () => {
    const now = new Date();
    $('.time').textContent = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    $('.day').textContent = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
  };
  const ticking = setInterval(clock, 10_000);
  const resized = new ResizeObserver(layOut);
  resized.observe(stage);
  signal.addEventListener('abort', () => {
    moving?.abort();
    clearInterval(ticking);
    resized.disconnect();
  });

  clock();
  // A browser may keep what was typed when the page is loaded again.
  said();
  layOut();
  void go(0);
});
