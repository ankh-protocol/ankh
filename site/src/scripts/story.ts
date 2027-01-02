// How an account works, told by the homepage's ankh coming apart: its loop is the
// root key, its arms a device's, and its stem the one for messages. As the page is
// scrolled a camera goes from one to the next, and at the end they strike together,
// and what they make turns to light. Here is where the camera and the pieces are,
// and the words with them; scripts/keys.ts casts it, and scripts/pictures.ts shows
// it where that can't be done.

import { FORM } from '../art/ankh';
import { type Moment, type Pose, clamp, ease, mix, staying, swaying, wide } from './journey';

export type Vec = [number, number, number];
export const HEART = FORM.loop.y + FORM.loop.h;
/** The jewels on the pieces: where each one's middle is, and how wide and high it is. */
export const JEWELS: { at: Vec; size: [number, number] }[] = [
  { at: [0, 0.665, -0.02], size: [0.3, 0.3] },
  { at: [0, 0.135, 0.17], size: [0.6611, 0.5] },
  { at: [0, -0.41, 0.15], size: [0.4713, 0.42] },
];
/** The middle of what's looked at of each piece. */
const FOCUS: Vec[] = [[0, 0.57, 0], [0, 0.12, 0.12], [0, -0.52, 0.1]];

/** How much of what's told at `i` is there, at `t`. */
const here = (t: number, i: number, quick = 1.9) => ease(1.15 - Math.abs(t - i) * quick);
/** It never stands still, but it goes slower past each piece than between them. */
const pace = (t: number) => Math.floor(t) + mix(t % 1, ease(t % 1), 0.72);

/** One smooth curve through rows of numbers, each of which begins with when it is. */
function curve(rows: number[][]) {
  const last = rows.length - 1;
  const lean = rows.map((row, i) => row.map((_, c) => (i === 0 || i === last ? 0 : (rows[i + 1]![c]! - rows[i - 1]![c]!) / (rows[i + 1]![0]! - rows[i - 1]![0]!))));
  return (t: number) => {
    let i = 0;
    while (i < last - 1 && t > rows[i + 1]![0]!) i++;
    const [a, b] = [rows[i]!, rows[i + 1]!];
    const d = b[0]! - a[0]!;
    const u = clamp((t - a[0]!) / d);
    const [u2, u3] = [u * u, u * u * u];
    return a.map((v, c) => (2 * u3 - 3 * u2 + 1) * v + (u3 - 2 * u2 + u) * d * lean[i]![c]! + (3 * u2 - 2 * u3) * b[c]! + (u3 - u2) * d * lean[i + 1]![c]!);
  };
}

const TINTS = [[0.3, 0.2, 0.17], [0.22, 0.18, 0.19], [0.22, 0.21, 0.16], [0.31, 0.17, 0.1], [0.4, 0.27, 0.15]];
/** When the pieces strike together: a little before the last of the words. */
const MEET = 3.66;
/** The camera's way: when, where it is, where it looks, how far aside that is on the screen, and how it leans. */
function flight(gap: number) {
  const [low, far] = [-0.26, 10.5];
  const y = [0.68 + gap, 0.12, -0.5 - gap] as const;
  return curve([
    [0, 0, low, far, 0, low, 0, 0, 0],
    [0.5, -0.9, 0.9, 5.4, 0, 0.62, 0, -0.1, 0.1],
    [1, -1.05, y[0] - 0.12, 3, 0, y[0] - 0.02, 0, -0.215, -0.05],
    [1.5, 0, 0.85, 4.7, 0, 0.62, 0, 0, -0.2],
    [2, 1.25, y[1] + 0.3, 3.35, 0, y[1], 0, 0.215, 0.06],
    [2.5, 0.1, -0.05, 4.7, 0, -0.42, 0, 0, 0.2],
    [3, -1.35, y[2] - 0.35, 3.6, 0, y[2] - 0.03, 0, -0.215, -0.07],
    [3.38, -0.3, -0.1, 8.2, 0, -0.05, 0, 0, 0.03],
    [MEET, 0, 0, 8.9, 0, -0.06, 0, 0, 0],
    [4, 0, low, far, 0, low, 0, 0, 0],
  ]);
}

/** Where the camera is at a moment, what it sees along, and where its middle is on a window of that size. */
function look(k: number[], w: number, h: number) {
  const at: Vec = [k[4]!, k[5]!, k[6]!];
  let from: Vec = [k[1]! - at[0], k[2]! - at[1], k[3]! - at[2]];
  const near = clamp((8.2 - Math.hypot(...from)) / 4.2);
  const middle = { x: w / 2, y: h / 2 };
  // Beside the words a piece has half of the width, however high the window is; over them, the upper part of it.
  let back: number;
  if (wide.matches) {
    back = mix(Math.max(1, (1.15 * h) / w), Math.max(1, (1.62 * h) / w), near);
    middle.x += k[7]! * w * mix(1, 1.08, clamp((1.62 * h) / w - 1));
  } else {
    back = mix(1.12, 1.95, near) * mix(Math.max(1, (0.62 * h) / w), Math.max(1, (h * 0.47) / w), near);
    middle.y += h * mix(0.075, 0.255, near);
  }
  from = from.map((v) => v * back) as Vec;
  const long = Math.hypot(...from);
  const z = from.map((v) => v / long) as Vec;
  const flat = Math.hypot(z[0], z[2]);
  const x: Vec = [z[2] / flat, 0, -z[0] / flat];
  const y: Vec = [z[1] * x[2], z[2] * x[0] - z[0] * x[2], -z[1] * x[0]];
  const [c, s] = [Math.cos(k[8]!), Math.sin(k[8]!)];
  return {
    eye: from.map((v, i) => v + at[i]!) as Vec,
    axes: [x.map((v, i) => v * c + y[i]! * s), y.map((v, i) => v * c - x[i]! * s), z] as [Vec, Vec, Vec],
    middle,
  };
}

/** A camera on the canvas, in the page's own pixels. */
interface Camera {
  eye: Vec;
  middle: { x: number; y: number };
  focal: number;
}
/** The camera that has the ankh where it stands elsewhere: the same as in scripts/ankh.ts. */
const standing = (p: Pose, h: number): Camera => ({ eye: [0, 0, 7], middle: { x: p.x, y: h - p.y }, focal: 7 * p.unit });
/** From one camera to another, when both look straight ahead. */
const between = (a: Camera, b: Camera, t: number): Camera => ({
  eye: [mix(a.eye[0], b.eye[0], t), mix(a.eye[1], b.eye[1], t), a.eye[2] * (b.eye[2] / a.eye[2]) ** t],
  middle: { x: mix(a.middle.x, b.middle.x, t), y: mix(a.middle.y, b.middle.y, t) },
  focal: a.focal * (b.focal / a.focal) ** t,
});

/** Where the dust runs down the page, ahead of the reader. */
const PATH: Vec[] = [
  [-0.3, 2.2, -0.6], [0, 1.55, 0], [0, 1.05, 0], [0.75, 0.62, 0.35], [0.55, 0.25, 0.55], [-0.5, 0.05, 0.4],
  [-0.75, -0.35, 0.1], [-0.1, -0.72, 0.35], [0.42, -1.05, 0.2], [-0.15, -1.5, 0.35], [0.1, -2.2, 0.1],
];
/** The path as points that are equally far apart. */
export const STEPS = 100;
export function paced(): Float32Array {
  const smooth = curve(PATH.map((p, i) => [i, ...p]));
  const fine = Array.from({ length: 1001 }, (_, i) => smooth((i / 1000) * (PATH.length - 1)).slice(1));
  const run = [0];
  for (let i = 1; i < fine.length; i++) run.push(run[i - 1]! + Math.hypot(...fine[i]!.map((v, c) => v - fine[i - 1]![c]!)));
  let k = 0;
  const points = Array.from({ length: STEPS + 1 }, (_, i) => {
    while (k < 1000 && run[k]! < (i / STEPS) * run[1000]!) k++;
    return fine[k]!;
  });
  return new Float32Array(points.flat());
}

/** What there is to see of the ankh at a moment, in the page's own pixels, from its foot. */
export interface Shot {
  /** The camera: where it is, its right, up and back, and where its middle is. */
  eye: Vec;
  axes: Vec[];
  middle: { x: number; y: number };
  focal: number;
  /** The same as the ankh sees them, which may be turned. */
  eyeOf: Vec;
  axesOf: Vec[];
  /** How far it's turned, and whether it's in one piece. */
  turn: number;
  whole: number;
  /** How far apart the pieces are, how brightly each is lit, and how much of each jewel there is. */
  apart: number;
  lit: Vec;
  shown: Vec;
  /** Where the loop's middle is, and the pixels in a unit there. */
  heart: { x: number; y: number; unit: number };
  tint: Vec;
  /** The light on the inside of the loop, and the glory behind it. */
  rise: number;
  glory: number;
  /** Seconds since they struck together, or below 0. */
  met: number;
  burst: number;
  /** How far the gold has turned to light. */
  dawn: number;
  dust: number;
}

/** The ankh as it stands somewhere, seen from straight before it. */
export function standingShot(pose: Pose, h: number): Shot {
  const { eye, middle, focal } = standing(pose, h);
  const turned = turner(pose.turn, pose.tilt);
  const axes: Vec[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  return {
    eye, axes, middle, focal, eyeOf: turned(eye), axesOf: axes.map(turned), turn: pose.turn, whole: 1, apart: 0, lit: [1, 1, 1], shown: [0, 0, 0],
    heart: { x: pose.x, y: middle.y + HEART * pose.unit, unit: pose.unit }, tint: TINTS[0] as Vec, rise: 1, glory: 0, met: -1, burst: 60, dawn: 0, dust: 0,
  };
}
/** The ankh turns, so from where it stands the camera does. */
export const turner = (turn: number, tilt: number) => ([x, y0, z0]: Vec): Vec => {
  const [y, z] = [y0 * Math.cos(tilt) - z0 * Math.sin(tilt), y0 * Math.sin(tilt) + z0 * Math.cos(tilt)];
  return [x * Math.cos(turn) - z * Math.sin(turn), y, x * Math.sin(turn) + z * Math.cos(turn)];
};

/** Has the keys told: gives what's to be seen at each moment, and moves the words. */
export function tellKeys(place: HTMLElement) {
  const tints = [...place.querySelectorAll<HTMLElement>('.deep i')];
  const floor = place.querySelector<HTMLElement>('.floor')!;
  const parts = [...place.querySelectorAll<HTMLElement>('.keys-part > div')];
  const lines = parts.map((p) => [...p.children].filter((e) => !e.matches('.jewel')) as HTMLElement[]);
  let gap = 0;
  let way = flight(0);
  const measure = () => {
    gap = wide.matches ? 0.5 : 2.3;
    way = flight(gap);
  };
  let met = -1;

  const tell = (m: Moment): Shot | undefined => {
    // It's to be there before it's seen, and isn't once the passage is.
    if (m.handed <= 0 || m.through >= 1) {
      // However it's come to, the links are read on the dark.
      floor.style.opacity = !wide.matches && m.through >= 1 ? '1' : '0';
      return undefined;
    }
    const { now, dt } = m;
    const size = m;
    const t = m.told;
    /** How far it is from the hill, and how far on its way to the passage. */
    const [risen, going] = [ease(m.lift), ease(m.leave)];

    if (t >= MEET) met = met < 0 ? 0 : met + dt;
    else if (t < MEET - 0.12) met = -1;
    const joined = met >= 0;
    // They draw apart, and then come together all at once.
    const u = clamp((t - 3.05) / (MEET - 3.05));
    const drawnBack = ease(t / 0.9) * gap + 0.42 * ease(u / 0.55);
    const pull = ease((u - 0.35) / 0.65);
    const whole = Math.max(1 - ease(t / 0.7), joined ? ease(met / 1.6) : 0);
    const stand = m.city.pose;
    const turn = mix(stand.turn, swaying(now) * whole, risen) * (1 - going);
    const tilt = stand.tilt * (1 - risen);
    const k = way(pace(t));
    if (joined) k[3]! *= 1 - 0.07 * Math.exp(-met * 2.2);
    const looking = look(k, size.w, size.h);
    let camera: Camera = { ...looking, focal: size.h / 2 / Math.tan(Math.PI / 18) };
    if (risen < 1) camera = between(standing(stand, size.h), camera, risen);
    if (going > 0) camera = between(camera, standing(m.passage.pose, size.h), going);
    const { axes } = looking;
    const { eye, middle } = camera;
    const focal = camera.focal;
    const apart = joined ? 0 : t > 3.05 ? drawnBack * (1 - clamp((u - 0.55) / 0.45) ** 3) : drawnBack;
    if (!wide.matches) {
      // Under it are the words, so each piece is in the middle of what's over them.
      const goal = { x: size.w / 2, y: size.h - Math.max(0.954 * size.w, 0.536 * size.h) * 0.52 };
      FOCUS.forEach(([x, y, z], n) => {
        const p: Vec = [x - eye[0], y + apart * (1 - n) - eye[1], z - eye[2]];
        const [across, up, back] = axes.map((a) => a[0] * p[0] + a[1] * p[1] + a[2] * p[2]) as Vec;
        const much = here(t, n + 1, 1.3);
        if (much <= 0 || back >= 0) return;
        middle.x += much * (goal.x - middle.x + (camera.focal * across) / back);
        middle.y += much * (goal.y - middle.y + (camera.focal * up) / back);
      });
    }
    const to: Vec = [-eye[0], HEART + apart - eye[1], -eye[2]];
    const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const heart = axes.map((a) => dot(a, to)) as Vec;
    const turned = turner(turn, tilt);
    const i = Math.min(3, Math.floor(t));
    // Its light is over by the passage, however fast that's come to.
    const burst = joined ? met + 5 * m.leave : 60;

    tints.forEach((e, n) => (e.style.opacity = String(here(t, n + 1, 1.15))));
    // Each line of a part comes in from its own side, a little after the one above it.
    let dark = m.through;
    // They're gone before the next piece comes by behind them, or where they stay, before the next words.
    const [from, until, quick] = staying() ? [0.5, 0.32, 0.12] : [0.42, 0.14, 0.2];
    lines.forEach((part, p) => {
      const past = m.scrolled - p;
      const side = [0, 1, -1, 1, 0][p]!;
      const there = ease((past + from) / 0.3) * (1 - ease((past - until) / quick));
      parts[p]!.style.setProperty('--there', String(there));
      if (p > 0 && p < 4) dark = Math.max(dark, there);
      part.forEach((e, n) => {
        const come = p === 4 ? 1 : ease((past + from - n * 0.05) / 0.24);
        const gone = p === 4 ? ease(m.proven * 1.2 - n * 0.2) : ease((past - until - n * 0.02) / quick);
        const shown = p === 4 ? (joined ? ease((met - 0.45 - n * 1.25) / 0.9) : 0) : come;
        e.style.opacity = String(shown * (1 - gone));
        e.style.transform = wide.matches
          ? `translate3d(${side * ((1 - come) * (7 + n * 2.5) - gone * 3)}vw, ${(1 - come) * 3}vh, 0)`
          : `translate3d(0, ${(1 - come) * 3 - gone * 2}vh, 0)`;
      });
    });
    // Under the ankh, it's the stage that darkens for them.
    floor.style.opacity = wide.matches ? '0' : String(dark);

    return {
      eye, axes, middle, focal, eyeOf: turned(eye), axesOf: axes.map(turned), turn, apart,
      whole: joined ? ease(met / 0.6) : 1 - ease(m.handed),
      lit: [1, 2, 3].map((n) => mix(0.34, 1, Math.max(here(t, n, 1.3), 1 - ease(t / 0.8), pull, joined ? 1 : 0))) as Vec,
      shown: [1, 2, 3].map((n) => here(t, n)) as Vec,
      heart: { x: middle.x - (focal * heart[0]) / heart[2], y: middle.y - (focal * heart[1]) / heart[2], unit: focal / Math.hypot(...to) },
      tint: TINTS[i]!.map((v, c) => mix(v, TINTS[i + 1]![c]!, ease(t - i))) as Vec,
      rise: mix(0.2, 1, risen) * Math.max(0.3, 1 - ease(t / 0.7), joined ? 1 : pull * 0.6),
      glory: risen * (1 - ease(m.leave / 0.7)) * Math.max((1 - ease(t / 0.6)) * 0.75, here(t, 1, 1.6) * 0.1, joined ? 0.55 + 0.45 * ease(met / 1.2) : pull * 0.22),
      met: joined ? met : -1,
      burst,
      dawn: clamp((m.leave - 0.3) / 0.62),
      dust: ease(m.lift * 1.4 - 0.4) * (1 - going),
    };
  };
  return { measure, tell };
}
