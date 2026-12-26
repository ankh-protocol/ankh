// The homepage is told in scenes. Whoever stops between two of them is taken on to
// the next, the way that they were going: nobody has to aim. It gives way at once
// when they go on, and leaves the scrollbar alone.

/** How long nothing moves before it's a stop, in milliseconds. */
const STOPPED = 90;
/** As near to a scene as this, in windows, is at it. One notch of a wheel is more. */
const NEAR = 0.04;
const KEYS = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' ']);

/** Says how far down the page it is, and where its scenes are, from the first to the last, in pixels. */
export function settle(read: () => { at: number; scenes: number[] }, signal: AbortSignal) {
  let [timer, id, before, way] = [0, 0, scrollY, 0];
  /** Whether a wheel, a finger or a key moved the page, and whether a finger is on it. */
  let [meant, held] = [false, false];
  const stop = () => {
    clearTimeout(timer);
    cancelAnimationFrame(id);
    id = 0;
  };
  const glide = (by: number) => {
    const [from, began, long] = [scrollY, performance.now(), Math.min(1300, 400 + (Math.abs(by) / innerHeight) * 650)];
    let put = from;
    const go = (now: number) => {
      // Something else has moved it.
      if (Math.abs(scrollY - put) > 2) return stop();
      const t = Math.min(1, Math.max(0, (now - began) / long));
      put = from + by * (0.5 - Math.cos(Math.PI * t) / 2);
      scrollTo({ top: put, behavior: 'instant' });
      id = t < 1 ? requestAnimationFrame(go) : 0;
      before = scrollY;
    };
    id = requestAnimationFrame(go);
  };
  const stopped = () => {
    if (!meant || held || !way) return;
    meant = false;
    const { at, scenes } = read();
    // What's under the last scene's top is read as any page is.
    if (at > scenes.at(-1)! || scenes.some((s) => Math.abs(s - at) < NEAR * innerHeight)) return;
    const to = way > 0 ? scenes.find((s) => s > at) : scenes.findLast((s) => s < at);
    if (to !== undefined) glide(to - at);
  };
  const wait = () => {
    clearTimeout(timer);
    timer = window.setTimeout(stopped, STOPPED);
  };
  const on = <K extends keyof WindowEventMap>(type: K, act: (e: WindowEventMap[K]) => void) => addEventListener(type, act, { passive: true, signal });
  const take = (finger: boolean) => {
    stop();
    [meant, held] = [true, finger];
    wait();
  };
  const drop = () => {
    held = false;
    wait();
  };
  on('scroll', () => {
    if (id) return;
    way = Math.sign(scrollY - before) || way;
    before = scrollY;
    wait();
  });
  on('wheel', () => take(false));
  on('keydown', (e) => KEYS.has(e.key) && take(false));
  on('touchstart', () => take(true));
  on('touchend', drop);
  on('touchcancel', drop);
  on('mousedown', () => {
    stop();
    meant = false;
  });
  signal.addEventListener('abort', stop);
}
