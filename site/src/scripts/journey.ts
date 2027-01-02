// The homepage is one ankh's way down the page. It begins in its glory
// (scripts/ankh.ts), glides to a hill over a city and stands there, comes apart
// into the account's three keys and strikes together again (scripts/keys.ts), and
// last becomes a passage of light. A stage stays in the window for all of it, with
// the words going by before it, and here is where on the page each thing happens.
// It begins in the dark, and WebGL draws it from when the light breaks out. Where it
// can't, or takes too long, it's told in pictures (scripts/pictures.ts). For those who'd rather nothing moved it's a page.

import { VIEW } from '../art/ankh';
import { castAnkh } from './ankh';
import { close, drawn } from './cast';
import { castKeys } from './keys';
import { layPictures } from './pictures';
import { settle } from './settle';
import { type Shot, standingShot, tellKeys } from './story';

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (x: number) => ((x = clamp(x)), x * x * x * (x * (x * 6 - 15) + 10));
/** How far the ankh is turned when it's left alone. */
export const swaying = (now: number) => Math.sin((now / 1000) * 0.35) * 0.3;
/** Words beside the ankh, and not under it: the same as in styles/home.css. */
export const wide = matchMedia('(min-aspect-ratio: 51/50) and (min-width: 760px), (min-aspect-ratio: 51/50) and (max-height: 520px)');
/** A phone or a tablet. */
export const touched = matchMedia('(pointer: coarse)');
/** Whether words stay until just before the next, as nothing takes a finger on to them: the same as in styles/home.css. */
export const staying = () => !wide.matches || touched.matches;
export const still = matchMedia('(prefers-reduced-motion: reduce)');

/** Where the ankh stands: its middle on the stage, the pixels in one of its units, and how it's turned. */
export interface Pose {
  x: number;
  y: number;
  unit: number;
  turn: number;
  tilt: number;
}
/** A picture on the stage: its left and top, and its pixels beside its own. */
interface Placed {
  x: number;
  y: number;
  scale: number;
}
interface Plate extends Pose {
  w: number;
  h: number;
  /** The middle of what must be seen of it, from its top. */
  middle: number;
  /** Where the ground is under the ankh. */
  ground: number;
}
/** The pictures as they were rendered, and where in them the ankh is. */
const PLATES: Record<'city' | 'passage', Record<'wide' | 'tall', Plate>> = {
  city: {
    wide: { w: 2000, h: 1125, middle: 541, ground: 880, x: 1333, y: 553, unit: 327, turn: -0.024, tilt: 0.054 },
    tall: { w: 1080, h: 1920, middle: 0, ground: 1097, x: 540, y: 706, unit: 388, turn: -0.138, tilt: 0.01 },
  },
  passage: {
    wide: { w: 2000, h: 1125, middle: 512, ground: 890, x: 1400, y: 485, unit: 368, turn: 0, tilt: 0 },
    tall: { w: 1080, h: 1920, middle: 0, ground: 980, x: 540, y: 540, unit: 400, turn: 0, tilt: 0 },
  },
};

/** Everything that depends on how far down the page the reader is. */
export interface Moment {
  now: number;
  dt: number;
  /** The milliseconds since the last frame, however many. */
  since: number;
  w: number;
  h: number;
  /** From the hero to the hill: how far, how far across, and how far down on it. */
  arrive: number;
  over: number;
  down: number;
  /** Where the ankh is on its way there. */
  stands: Pose;
  city: { pose: Pose; placed: Placed; ground: number };
  /** How much of scripts/keys.ts's ankh there is, over the other. */
  handed: number;
  /** From the hill to where the ankh comes apart. */
  lift: number;
  /** Which part of the keys is told, from 0 to 4. */
  told: number;
  /** The same, before the first of them and after the last as well. */
  scrolled: number;
  /** How far the last words have gone. */
  proven: number;
  /** From the strike to the passage. */
  leave: number;
  passage: { pose: Pose };
  /** How much of the passage's picture there is. */
  through: number;
}
/** Something that WebGL draws, on a separate canvas. */
export interface Cast {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  /** Fits it to the page, with that much of the pixels it would have on a machine that keeps up. */
  measure: (share?: number) => void;
  draw: (m: Moment, shot: Shot | undefined) => void;
}

/** Until the light breaks out, in milliseconds, and how long WebGL has to be ready for it: less where it's likely to be slow once it is. */
const [DARK, PATIENCE] = [1100, touched.matches ? 3000 : 5000];
/** The milliseconds that a frame may take with half of its pixels: for all of them to be drawn, and for it to be drawn at all. */
const [QUICK, SLOW] = [40, 70];

/** Has a machine that can't keep up draw fewer pixels, not fewer frames, and all of them again when it can. Says when it's no use. */
function keeper(cast: Cast, share = 1) {
  let [slow, quick, crawling, stuck, patience] = [0, 0, 0, 0, 600];
  const from = performance.now() + 1500;
  const set = (to: number) => {
    [slow, quick] = [0, 0];
    cast.measure((share = to));
  };
  return (now: number, since: number): boolean => {
    // The first frames are slow on any, and say nothing.
    if (now < from) return true;
    // One may be something else's doing.
    if (since > 400) return ++stuck < 3;
    const late = since > 20;
    slow = late ? slow + 1 : Math.max(0, slow - 0.15);
    quick = late ? 0 : quick + 1;
    crawling = share <= 0.5 && since > 45 ? crawling + 1 : Math.max(0, crawling - 0.5);
    if (slow > 12 && share > 0.5) {
      // Each time that it was too much, it's longer until it's tried again.
      patience *= 1.6;
      set(Math.max(0.5, share * (since > 45 ? 0.7 : 0.84)));
    } else if (quick > patience && share < 1) set(Math.min(1, share / 0.84));
    return crawling < 24;
  };
}

/** Has a picture cover the stage, with the ankh that's in it where there's room for it. */
function cover(plate: Plate, w: number, h: number): Moment['city'] {
  const scale = Math.max(w / plate.w, h / plate.h);
  const x = clamp((wide.matches ? w * 0.7 : w / 2) - plate.x * scale, w - plate.w * scale, 0);
  const y = plate.middle ? clamp(h * 0.485 - plate.middle * scale, h - plate.h * scale, 0) : 0;
  return { placed: { x, y, scale }, ground: y + plate.ground * scale, pose: { ...plate, x: x + plate.x * scale, y: y + plate.y * scale, unit: plate.unit * scale } };
}

/** Sets out, until the signal says the page is left. */
export function setOut(place: HTMLElement, signal: AbortSignal) {
  const find = (s: string) => place.querySelector<HTMLElement>(s)!;
  if (still.matches) {
    for (const image of place.querySelectorAll<HTMLImageElement>('.back img, .piece')) image.loading = 'eager';
    return;
  }
  const [stage, hero, sign, who, first, second, proof, door] = ['.stage', '.hero', '.sign', '.who', '.keys-part', '.keys-part + .keys-part', '.proof', '.door'].map(find) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const [heroText, whoText, doorText, deep] = ['.hero-text', '.who .plate-text', '.door .plate-text', '.deep'].map(find) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const [shade, gold] = [find('.shade'), find('.gold')];
  const [city_, passage] = [find('.stage .city'), find('.passage')] as [HTMLImageElement, HTMLImageElement];
  const pictures = layPictures(place);
  const keys = tellKeys(place);
  /** What WebGL draws, when it's ready: the hero to the hill, and the keys. */
  const live: { hero?: Cast; keys?: Cast } = {};
  /** Whether the pictures are there, and have given way to the first of those. */
  let [shown, taken] = [false, false];
  /** When the light breaks out of the pictures. */
  let burst = 1e12;
  const began = performance.now();
  const keeps = new Map<Cast, ReturnType<typeof keeper>>();

  const size = { w: 1, h: 1 };
  /** Down the page, in pixels: where the words of each part are met, and where they're left. */
  const mark = { who: 1, whoEnd: 1, keys: 1, step: 1, proofEnd: 1, door: 1 };
  /** Where the ankh stands at first. */
  const at0: Pose = { x: 0, y: 0, unit: 1, turn: 0, tilt: 0 };
  let [city, last_] = [cover(PLATES.city.wide, 1, 1), cover(PLATES.passage.wide, 1, 1)];
  let loaded = false;
  /** Whether the pictures have been asked for. */
  let asked = false;
  const measure = () => {
    [size.w, size.h] = [stage.clientWidth, stage.clientHeight];
    const top = place.getBoundingClientRect().top;
    const from = (e: HTMLElement) => e.getBoundingClientRect().top - top;
    mark.who = from(who);
    mark.whoEnd = mark.who + who.offsetHeight - size.h;
    mark.step = from(second) - from(first);
    // The words stay for half a step to either side.
    mark.keys = from(first) + mark.step / 2;
    mark.proofEnd = from(proof) + proof.offsetHeight - size.h;
    mark.door = from(door);
    const shape = wide.matches ? 'wide' : 'tall';
    city = cover(PLATES.city[shape], size.w, size.h);
    last_ = cover(PLATES.passage[shape], size.w, size.h);
    for (const [image, plate, { placed }] of [[city_, PLATES.city, city], [passage, PLATES.passage, last_]] as const) {
      Object.assign(image.style, { left: `${placed.x}px`, top: `${placed.y}px`, width: `${plate[shape].w * placed.scale}px` });
      const src = image.dataset[shape]!;
      if ((image === passage ? loaded : asked) && !image.src.endsWith(src)) image.src = src;
    }
    const [h, s] = [hero.getBoundingClientRect(), sign.getBoundingClientRect()];
    at0.unit = s.height / VIEW.h;
    at0.x = s.left - h.left - VIEW.x * at0.unit;
    at0.y = s.top - h.top - VIEW.y * at0.unit;
    keys.measure();
    live.hero?.measure();
    live.keys?.measure();
  };

  let [id, last, at, speed] = [0, 0, -1, 0];
  let visible = true;
  const draw = (now: number) => {
    id = 0;
    // Sixty frames in a second are enough, on a screen that could show twice as many.
    if (now - last < 9) return wake();
    const since = now - last;
    const dt = Math.min(0.04, since / 1000);
    last = now;
    const { h } = size;
    const stay = staying();
    const top = -place.getBoundingClientRect().top;
    // It follows the page like something with weight, but doesn't go all the way down it to catch up.
    if (at < 0 || Math.abs(top - at) > 2.5 * h) [at, speed] = [top, 0];
    speed += ((top - at) * 64 - 16 * speed) * dt;
    at = Math.max(0, at + speed * dt);

    /** How far it is from one place on the page to another. */
    const along = (from: number, to: number) => clamp((at - from) / (to - from));
    const lifted = mark.whoEnd - 0.35 * h;
    const left = mark.proofEnd - 0.3 * h;
    // It glides across, and comes down on the hill last.
    const arrive = along(0.04 * h, mark.who);
    const [over, down] = [ease(arrive / 0.92), ease((arrive - 0.62) / 0.38)];
    const { pose } = city;
    const m: Moment = {
      now, dt, since, ...size, arrive, over, down,
      stands: {
        x: mix(at0.x, pose.x, over),
        y: mix(at0.y, pose.y, over) - 0.075 * h * ease(arrive / 0.6) * (1 - down),
        unit: mix(at0.unit, pose.unit, over),
        turn: mix(swaying(now), pose.turn, over),
        tilt: pose.tilt * over,
      },
      city,
      handed: along(mark.whoEnd - 0.75 * h, mark.whoEnd - 0.45 * h),
      lift: along(lifted, mark.keys),
      told: clamp((at - mark.keys) / mark.step, 0, 4),
      scrolled: (at - mark.keys) / mark.step,
      proven: stay ? along(mark.proofEnd - 0.3 * h, mark.proofEnd) : along(mark.proofEnd - 0.55 * h, mark.proofEnd - 0.25 * h),
      leave: along(left, mark.door - 0.35 * h),
      passage: last_,
      through: along(mark.door - 0.5 * h, mark.door - 0.12 * h),
    };
    const shot = keys.tell(m);
    const [early, late] = [m.handed < 1, m.handed > 0];
    // Once the ankh has left the hill, it still has the sand there to draw, without it.
    live.hero?.draw(m, shot);
    live.keys?.draw(m, shot);
    // Whoever goes down the page before there's anything to see isn't kept waiting.
    if (at > 0.04 * h && (late ? !live.keys : !live.hero)) illustrate();
    if (shown) pictures.lay(m, shot ?? standingShot(m.stands, h), !taken, m.through < 1 && ((early && !taken) || (late && !live.keys)), (now - burst) / 1000);
    // Only what's drawn is timed.
    const drawing = shot && live.keys ? live.keys : m.lift <= 0.62 ? live.hero : undefined;
    if (drawing && !keeps.get(drawing)!(now, since)) giveUp();

    const greeting = 1 - ease(stay ? along(0.2 * h, 0.45 * h) : along(0, 0.3 * h));
    heroText.style.opacity = String(greeting);
    heroText.style.visibility = greeting ? '' : 'hidden';
    const gone = ease(stay ? along(mark.whoEnd - 0.2 * h, mark.whoEnd) : along(mark.whoEnd - 0.5 * h, mark.whoEnd - 0.15 * h));
    /** Where its words are met. */
    const met = mark.who - (stay ? 0.3 * h : 0);
    shade.style.opacity = String(ease(along(met - 0.3 * h, met + 0.05 * h)) * (1 - gone));
    [...whoText.children].forEach((e, n) => {
      const come = ease(along(met - (0.2 - n * 0.07) * h, met + (0.08 + n * 0.07) * h));
      (e as HTMLElement).style.opacity = String(come * (1 - gone));
    });
    deep.style.opacity = String(ease(m.lift / 0.6));
    gold.style.opacity = String(live.keys && m.through < 1 ? m.handed : 0);
    passage.style.opacity = String(ease(m.through));
    doorText.style.opacity = String(ease(along(mark.door - 0.32 * h, mark.door - 0.04 * h)));
    wake();
  };
  function wake() {
    if (visible && !document.hidden) id ||= requestAnimationFrame(draw);
  }
  /** Goes on after it was out of sight, which isn't a slow frame. */
  const back = () => {
    last = performance.now();
    wake();
  };
  /** Has the pictures come, and the light break out of them if it hasn't yet. */
  function illustrate() {
    if (asked) return;
    asked = true;
    place.dataset.pictures = '';
    measure();
    void pictures.load(signal).then(() => {
      if (signal.aborted) return;
      shown = true;
      burst = place.dataset.lit === undefined && at < 0.04 * size.h ? Math.max(began + DARK, performance.now()) : -1e6;
      if (burst > 0) pictures.blast(burst);
      place.dataset.shown = '';
    });
  }
  /** Goes on in pictures. */
  function giveUp() {
    illustrate();
    delete place.dataset.lit;
    taken = false;
    for (const cast of [live.hero, live.keys]) if (cast) close(cast.gl);
    live.hero = live.keys = undefined;
    wake();
  }
  /** Has WebGL draw something from now on. */
  const take = (which: 'hero' | 'keys', cast: Cast) => {
    keeps.set(cast, keeper(cast));
    cast.canvas.addEventListener('webglcontextlost', () => signal.aborted || (live[which] === cast && giveUp()));
    signal.addEventListener('abort', () => close(cast.gl));
    cast.measure();
    live[which] = cast;
    wake();
  };
  const raise = async () => {
    const late = setTimeout(illustrate, PATIENCE);
    signal.addEventListener('abort', () => clearTimeout(late));
    let ankh = await castAnkh(place, signal).catch(() => undefined);
    if (signal.aborted) return;
    // What took a phone this long to have ready is no quicker to draw, and the pictures are there.
    if (ankh && asked && touched.matches) ankh = void close(ankh.gl);
    if (!ankh) illustrate();
    else {
      take('hero', ankh);
      // Drawn, but not yet seen: the first time is slow.
      const frame = async () => {
        const from = performance.now();
        await new Promise(requestAnimationFrame);
        await drawn(ankh!.gl);
        return performance.now() - from;
      };
      if (touched.matches) ankh.measure(0.5);
      await frame();
      if (touched.matches) {
        const took = Math.min(await frame(), await frame());
        if (signal.aborted || !live.hero) return;
        if (took > SLOW) {
          clearTimeout(late);
          loaded = true;
          giveUp();
          return measure();
        }
        const share = took > QUICK ? 0.5 : 1;
        ankh.measure(share);
        keeps.set(ankh, keeper(ankh, share));
      }
      if (signal.aborted || !live.hero) return;
      clearTimeout(late);
      ankh.breakOut(shown || at > 0.04 * size.h ? -1e6 : Math.max(began + DARK, performance.now() + 250));
      place.dataset.lit = '';
      setTimeout(() => (taken = !!live.hero), 900);
    }
    // What isn't seen at first waits until what is has come.
    loaded = true;
    measure();
    if (!ankh) return;
    // The opening isn't held up by what comes after it.
    await new Promise((done) => setTimeout(done, 2200));
    if (signal.aborted) return;
    void ankh.rest();
    const told = await castKeys(place, signal).catch(() => undefined);
    // On a phone, what's in pictures by now stays so.
    if (told && live.hero && !signal.aborted && !(asked && touched.matches)) take('keys', told);
    else if (told) close(told.gl);
  };

  measure();
  const resized = new ResizeObserver(() => {
    measure();
    wake();
  });
  const seen = new IntersectionObserver(([e]) => {
    visible = e!.isIntersecting;
    back();
  });
  resized.observe(stage);
  resized.observe(hero);
  seen.observe(place);
  document.addEventListener('visibilitychange', back, { signal });
  addEventListener('scroll', wake, { passive: true, signal });
  hero.addEventListener('pointerdown', (e) => {
    if (shown && !taken && !(e.target as Element).closest('a')) pictures.blast(performance.now());
  }, { passive: true, signal });
  settle(() => {
    const { who, keys, step, door } = mark;
    const end = document.documentElement.scrollHeight - innerHeight;
    return { at: -place.getBoundingClientRect().top, scenes: [0, who + 0.35 * size.h, ...[0, 1, 2, 3, 4].map((n) => keys + n * step), Math.min(door, end)] };
  }, signal);
  void raise();
  signal.addEventListener('abort', () => {
    visible = false;
    cancelAnimationFrame(id);
    resized.disconnect();
    seen.disconnect();
  });
  wake();
}
