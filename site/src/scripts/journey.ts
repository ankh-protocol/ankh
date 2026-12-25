// The homepage is one ankh's way down the page. It begins in its glory
// (scripts/ankh.ts), glides to a hill over a city and stands there, comes apart
// into the account's three keys and strikes together again (scripts/keys.ts), and
// last becomes a passage of light. A stage stays in the window for all of it, with
// the words going by before it, and here is where on the page each thing happens.
// For those who'd rather nothing moved it's a page of pictures and text.

import { raiseAnkh } from './ankh';
import { tellKeys } from './keys';

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (x: number) => ((x = clamp(x)), x * x * x * (x * (x * 6 - 15) + 10));
/** Words beside the ankh, and not under it: the same as in styles/home.css. */
export const wide = matchMedia('(min-aspect-ratio: 51/50) and (min-width: 760px), (min-aspect-ratio: 51/50) and (max-height: 520px)');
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
export interface Placed {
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
  /** From the hero to the hill. */
  arrive: number;
  city: { pose: Pose; placed: Placed; ground: number };
  /** How much of scripts/keys.ts's ankh there is, over the other. */
  handed: number;
  /** From the hill to where the ankh comes apart. */
  lift: number;
  /** Which part of the keys is told, from 0 to 4: as the camera has it, and as the page is. */
  told: number;
  scrolled: number;
  /** How far the last words have gone. */
  proven: number;
  /** From the strike to the passage. */
  leave: number;
  passage: { pose: Pose };
  /** How much of the passage's picture there is. */
  through: number;
}
export interface Act {
  measure: () => void;
  draw: (m: Moment) => void;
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
  const [stage, hero, who, first, second, proof, door] = ['.stage', '.hero', '.who', '.keys-part', '.keys-part + .keys-part', '.proof', '.door'].map(find) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const [heroText, whoText, doorText, deep] = ['.hero-text', '.who .plate-text', '.door .plate-text', '.deep'].map(find) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const [shade, gold] = [find('.shade'), find('.gold')];
  const passage = place.querySelector<HTMLImageElement>('.passage')!;
  const flat = () => {
    acts.length = 0;
    place.dataset.flat = '';
    for (const e of [heroText, whoText, ...whoText.children, doorText] as HTMLElement[]) e.removeAttribute('style');
  };
  const acts: Act[] = [];
  const ankh = raiseAnkh(place, signal, flat);
  if (!ankh) return flat();
  acts.push(ankh);
  if (!still.matches) {
    const keys = tellKeys(place, signal, flat);
    if (!keys) return flat();
    acts.push(keys);
  }

  const size = { w: 1, h: 1 };
  /** Down the page, in pixels: where the words of each part are met, and where they're left. */
  const mark = { who: 1, whoEnd: 1, keys: 1, step: 1, proofEnd: 1, door: 1 };
  let [city, last_] = [cover(PLATES.city.wide, 1, 1), cover(PLATES.passage.wide, 1, 1)];
  const measure = () => {
    [size.w, size.h] = [stage.clientWidth, stage.clientHeight];
    const top = place.getBoundingClientRect().top;
    const from = (e: HTMLElement) => e.getBoundingClientRect().top - top;
    mark.who = from(who);
    mark.whoEnd = mark.who + who.offsetHeight - size.h;
    mark.step = from(second) - from(first);
    // Beside the ankh the words go by, and are in the middle of the window then; under it they stay, half a step to either side.
    mark.keys = from(first) + (wide.matches ? (mark.step - size.h) / 2 : mark.step / 2);
    mark.proofEnd = from(proof) + proof.offsetHeight - size.h;
    mark.door = from(door);
    const shape = wide.matches ? 'wide' : 'tall';
    city = cover(PLATES.city[shape], size.w, size.h);
    last_ = cover(PLATES.passage[shape], size.w, size.h);
    const { x, y, scale } = last_.placed;
    Object.assign(passage.style, { left: `${x}px`, top: `${y}px`, width: `${PLATES.passage[shape].w * scale}px` });
    const src = passage.dataset[shape]!;
    if (!still.matches && !passage.src.endsWith(src)) passage.src = src;
    for (const act of acts) act.measure();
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
    const top = still.matches ? 0 : -place.getBoundingClientRect().top;
    // It follows the page like something with weight, but doesn't go all the way down it to catch up.
    if (at < 0 || Math.abs(top - at) > 2.5 * h) [at, speed] = [top, 0];
    speed += ((top - at) * 64 - 16 * speed) * dt;
    at = Math.max(0, at + speed * dt);

    /** How far it is from one place on the page to another. */
    const along = (from: number, to: number) => clamp((at - from) / (to - from));
    const lifted = mark.whoEnd - 0.35 * h;
    const left = mark.proofEnd - 0.3 * h;
    const m: Moment = {
      now, dt, since, ...size,
      arrive: along(0.04 * h, mark.who),
      city,
      handed: along(mark.whoEnd - 0.75 * h, mark.whoEnd - 0.45 * h),
      lift: along(lifted, mark.keys),
      told: clamp((at - mark.keys) / mark.step, 0, 4),
      scrolled: (top - mark.keys) / mark.step,
      proven: along(mark.proofEnd - 0.55 * h, mark.proofEnd - 0.25 * h),
      leave: along(left, mark.door - 0.35 * h),
      passage: last_,
      through: along(mark.door - 0.5 * h, mark.door - 0.12 * h),
    };
    for (const act of acts) act.draw(m);

    if (!still.matches) {
      heroText.style.opacity = String(1 - ease(along(0, 0.4 * h)));
      const gone = ease(along(mark.whoEnd - 0.5 * h, mark.whoEnd - 0.15 * h));
      shade.style.opacity = String(ease(along(mark.who - 0.3 * h, mark.who + 0.05 * h)) * (1 - gone));
      [...whoText.children].forEach((e, n) => {
        const come = ease(along(mark.who - (0.2 - n * 0.07) * h, mark.who + (0.08 + n * 0.07) * h));
        (e as HTMLElement).style.opacity = String(come * (1 - gone));
      });
      deep.style.opacity = String(ease(m.lift / 0.6));
      gold.style.opacity = String(m.through < 1 ? m.handed : 0);
      passage.style.opacity = String(ease(m.through));
      doorText.style.opacity = String(ease(along(mark.door - 0.55 * h, mark.door - 0.12 * h)));
    }
    place.dataset.lit = '';
    if (!still.matches) wake();
  };
  function wake() {
    if (visible && !document.hidden && acts.length) id ||= requestAnimationFrame(draw);
  }

  measure();
  const resized = new ResizeObserver(() => {
    measure();
    wake();
  });
  const seen = new IntersectionObserver(([e]) => {
    visible = e!.isIntersecting;
    wake();
  });
  resized.observe(stage);
  resized.observe(hero);
  seen.observe(place);
  document.addEventListener('visibilitychange', wake, { signal });
  // Something that's come, such as the city's picture, is to be shown even if nothing moves.
  place.addEventListener('came', wake, { signal });
  signal.addEventListener('abort', () => {
    visible = false;
    cancelAnimationFrame(id);
    resized.disconnect();
    seen.disconnect();
  });
  wake();
}
