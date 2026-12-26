// Where the page is told in steps, whoever stops between two of them is taken on
// to the next, the way that they were going: nobody has to aim. It waits until
// they've stopped, gives way at once when they go on, and leaves the scrollbar alone.

/** How long nothing moves before it's a stop, in milliseconds. */
const STOPPED = 140;
/** As near to a step as this, in steps, is on it. One notch of a wheel is more. */
const NEAR = 0.03;
/** How far before the first step it already draws, in steps. */
const REACH = 0.45;

/** Where the page is, and its steps, in pixels: where the first is, how far it is to the next, and which is the last. */
export interface Steps {
  at: number;
  first: number;
  step: number;
  last: number;
}

export function settle(read: () => Steps, signal: AbortSignal) {
  let [timer, id, before, way] = [0, 0, scrollY, 0];
  /** Whether a wheel, a finger or a key moved the page, and whether a finger is on it. */
  let [meant, held] = [false, false];
  const stop = () => {
    clearTimeout(timer);
    cancelAnimationFrame(id);
    id = 0;
  };
  const glide = (by: number) => {
    const [from, began, long] = [scrollY, performance.now(), Math.min(1100, 450 + (Math.abs(by) / innerHeight) * 500)];
    let put = from;
    const go = (now: number) => {
      // Something else has moved it.
      if (Math.abs(scrollY - put) > 2) return stop();
      const t = Math.min(1, Math.max(0, (now - began) / long));
      put = from + by * (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
      scrollTo({ top: put, behavior: 'instant' });
      id = t < 1 ? requestAnimationFrame(go) : 0;
      before = scrollY;
    };
    id = requestAnimationFrame(go);
  };
  const stopped = () => {
    if (!meant || held || !way) return;
    meant = false;
    const { at, first, step, last } = read();
    const t = (at - first) / step;
    if (Math.abs(t - Math.round(t)) < NEAR) return;
    const to = way > 0 ? Math.ceil(t) : Math.floor(t);
    if (t < -REACH || to < 0 || to > last) return;
    glide(first + to * step - at);
  };
  const wait = () => {
    clearTimeout(timer);
    timer = window.setTimeout(stopped, STOPPED);
  };
  const on = (type: string, act: (e: Event) => void) => addEventListener(type, act, { passive: true, signal });
  on('scroll', () => {
    if (id) return;
    way = Math.sign(scrollY - before) || way;
    before = scrollY;
    wait();
  });
  for (const type of ['wheel', 'keydown', 'touchstart']) {
    on(type, () => {
      stop();
      [meant, held] = [true, type === 'touchstart'];
      wait();
    });
  }
  for (const type of ['touchend', 'touchcancel']) {
    on(type, () => {
      held = false;
      wait();
    });
  }
  on('mousedown', () => {
    stop();
    meant = false;
  });
  signal.addEventListener('abort', stop);
}
