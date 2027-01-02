// The homepage's ankh in pictures, for where WebGL can't draw it, or not fast enough
// to watch. They're of what WebGL draws, from the same camera (scripts/story.ts): the
// realms are a film, and the ankh has been drawn from 25 sides, to turn as it does
// there. The film is an image, since some browsers let no video begin by itself.

import { VIEW } from '../art/ankh';
import { layGlow } from './glow';
import { type Moment, clamp, ease, touched } from './journey';
import { JEWELS, STEPS, type Shot, type Vec, paced, turner } from './story';

/** Where a picture is on its plane: its left and its top, how wide it is, and how deep the plane is. */
interface Plane {
  left: number;
  top: number;
  wide: number;
  z: number;
}
/** The pieces of the ankh, as wide as they were drawn. styles/home.css has them there too, until this moves them. */
const PIECES = {
  loop: { left: -0.43, top: 1.12, wide: 0.86, z: 0 },
  stem: { left: -0.18, top: 0.16, wide: 0.36, z: 0 },
  arms: { left: -0.65, top: 0.28, wide: 1.3, z: 0 },
} satisfies Record<string, Plane>;
/** Which key each is, from the top. */
const KEYS = { loop: 0, stem: 2, arms: 1 } as const;
/** Those of it from each side, all in one: so many across and down, from one side to the other. */
const SIDES = { across: 5, all: 25, far: 0.3 };
const WHOLE: Plane = { left: VIEW.x, top: -VIEW.y, wide: VIEW.w, z: 0 };
const LIGHT: Plane = { left: -1.2, top: 1.7, wide: 2.4, z: 0 };
/** The pixels in a unit of a picture before it's moved. */
const UNIT = 400;
/** How far the fire's edge is from the middle of its door, in its picture's pixels, clockwise from the top. */
const EDGE = [218, 222, 222, 238, 244, 246, 232, 230, 246, 248, 244, 230, 228, 228, 232, 248, 268, 256, 242, 232, 230, 226, 228, 220, 216, 218, 218, 226, 238, 264, 296, 312, 322, 342, 374, 404, 464, 428, 376, 340, 280, 250, 248, 256, 234, 212, 204, 206, 216, 220, 222, 218, 222, 214, 216, 218, 214, 212, 220, 226, 234, 232, 238, 236, 232, 230, 234, 248, 254, 252, 242, 222];
/** Half as wide as the glory's picture is, in the ankh's units. */
const GLORY = 8 / 3;

const show = (e: HTMLElement, much: number) => {
  e.style.visibility = much > 0.004 ? 'visible' : 'hidden';
  e.style.opacity = String(Math.min(1, much));
};

/** How high the sand is heaped against its foot, so far from its middle: as in scripts/cast.ts. */
const heap = (x: number) => 0.05 * Math.exp(-(((x + 0.07) / 0.13) ** 2)) + 0.034 * Math.exp(-(((x - 0.13) / 0.09) ** 2)) + 0.003 * Math.sin(x * 70);
/** Has a picture seen by the camera, on its plane and moved up it. What of it is under the ground is in the sand. */
function lay(e: HTMLElement, plane: Plane, up: number, { axesOf, eyeOf, middle, focal }: Pick<Shot, 'axesOf' | 'eyeOf' | 'middle' | 'focal'>, h: number, ground?: number) {
  const corner: Vec = [plane.left - eyeOf[0], plane.top + up - eyeOf[1], plane.z - eyeOf[2]];
  // Its corner, and a pixel across it and down it, to the camera's right, up and back.
  const [x, y, z] = axesOf.map((a) => [a[0] / UNIT, -a[1] / UNIT, a[0] * corner[0] + a[1] * corner[1] + a[2] * corner[2]]) as [Vec, Vec, Vec];
  const rows = [0, 1, 2].map((i) => [-middle.x * z[i]! + focal * x[i]!, -(h - middle.y) * z[i]! - focal * y[i]!, -z[i]!]) as [Vec, Vec, Vec];
  const by = rows[2][2];
  const [a, b, c] = rows.map((r) => r.map((v) => (v / by).toPrecision(8))) as [string[], string[], string[]];
  const across = plane.wide * UNIT;
  e.style.width = `${across}px`;
  e.style.transform = `matrix3d(${a[0]},${a[1]},0,${a[2]},${b[0]},${b[1]},0,${b[2]},0,0,1,0,${c[0]},${c[1]},0,1)`;
  if (ground === undefined) return void (e.style.clipPath = '');
  const edge = Array.from({ length: 41 }, (_, i) => {
    const at = (i / 20 - 1) * 0.16;
    const u = (at - plane.left) * UNIT;
    const v = (ground * (rows[0][2] * u + rows[2][2]) - rows[0][1] * u - rows[2][1]) / (rows[1][1] - ground * rows[1][2]);
    return `${u.toFixed(1)}px ${(v - heap(at) * UNIT).toFixed(1)}px`;
  });
  e.style.clipPath = `polygon(-9px -9px, ${across + 9}px -9px, ${across + 9}px ${edge.at(-1)!.split(' ')[1]}, ${edge.reverse().join(', ')}, -9px ${edge.at(-1)!.split(' ')[1]})`;
}
/** Has something round, 200 pixels wide, be so wide somewhere. */
const round = (e: HTMLElement, x: number, y: number, radius: number) => (e.style.transform = `translate(${x}px, ${y}px) scale(${radius / 100})`);

/** What draws on a canvas, or nothing in a browser that's set to refuse any. */
export function penOf(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}

/** The dust, as the shader in scripts/keys.ts has it, but less of it. Gives what draws it with a pen, that has so many pixels to each of the page's. */
function layDust() {
  const path = paced();
  // A phone takes as long over all of them as it has for three frames.
  const seeds = Array.from({ length: touched.matches ? 320 : 1500 }, () => [Math.random(), Math.random(), Math.random(), Math.random()] as const);
  const mote = document.createElement('canvas');
  const dab = penOf(mote);
  if (!dab) return () => {};
  mote.width = mote.height = 32;
  const light = dab.createRadialGradient(16, 16, 0, 16, 16, 16);
  for (const [at, much] of [[0, 1], [0.2, 0.5], [0.5, 0.12], [1, 0]] as const) light.addColorStop(at, `rgba(255, 214, 122, ${much})`);
  dab.fillStyle = light;
  dab.fillRect(0, 0, 32, 32);

  return (pen: CanvasRenderingContext2D, m: Moment, { eye, axes, middle, focal, met }: Shot, much: number, share: number) => {
    pen.globalCompositeOperation = 'lighter';
    const time = m.now / 1000;
    for (const [a, b, c, d] of seeds) {
      const round_ = b * 6.28318;
      let p: Vec;
      let fade = 1 - 0.75 * clamp((m.told - 3.3) / 0.3);
      if (met < 0) {
        const far = 0.15 * c ** 1.7;
        const quick = 0.5 + d;
        const u = (a + time * 0.01 * quick + m.told * 0.05 * quick) % 1;
        const k = u * (STEPS - 0.001);
        const n = Math.floor(k) * 3;
        const sway = Math.sin(time * 0.5 * quick + a * 60 + u * 22) * 0.035;
        const on = (i: number) => path[n + i]! + (path[n + 3 + i]! - path[n + i]!) * (k % 1);
        p = [on(0) + Math.cos(round_) * far + sway, on(1) + Math.sin(round_) * far + sway * 0.6, on(2) + (((d * 37) % 1) - 0.5) * far * 2];
      } else {
        const far = 0.25 + 3.4 * c ** 1.5;
        const out = 1 - Math.exp(-met * (0.8 + d * 1.4));
        p = [Math.cos(round_) * far * out, Math.sin(round_) * far * out + 0.68 - 0.0175 * met * met, (a - 0.35) * far * 1.1 * out];
        fade = Math.min(1, met * 8) * Math.exp(-met * 0.62);
      }
      const q = p.map((v, i) => v - eye[i]!) as Vec;
      const [x, y, z] = axes.map((v) => v[0] * q[0] + v[1] * q[1] + v[2] * q[2]) as Vec;
      if (z > -0.2) continue;
      const size = Math.min(40, ((met < 0 ? 0.05 : 0.06) * m.h) / -z);
      pen.globalAlpha = fade * 0.9 * much;
      pen.drawImage(mote, (middle.x - (focal * x) / z - size / 2) * share, (m.h - middle.y + (focal * y) / z - size / 2) * share, size * share, size * share);
    }
  };
}

export function layPictures(place: HTMLElement) {
  const find = <E extends HTMLElement = HTMLElement>(s: string) => place.querySelector<E>(`.stage ${s}`)!;
  const [back, city, shadow, fire, glory, light] = ['.back', '.city', '.shadow', '.fire', '.glory', '.light'].map((s) => find(s)) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const [film, turning] = [find<HTMLImageElement>('.film'), find('.turning')];
  const sides = [...turning.children] as HTMLElement[];
  const star = find('.star');
  const blasts = [...place.querySelectorAll<HTMLElement>('.stage .blast')];
  /** When each blast was thrown from the hero. */
  const thrown = blasts.map(() => -1e9);
  const dust = layDust();
  const dusty = find<HTMLCanvasElement>('.dust');
  const pen = penOf(dusty);
  /** Draws all that's soft at once, on a phone. */
  const glow = touched.matches ? layGlow(place, dust) : undefined;
  const pieces = (['loop', 'stem', 'arms'] as const).map((name) => ({ e: find(`.${name}`), n: KEYS[name], plane: PIECES[name] }));
  const jewels = [...place.querySelectorAll<HTMLElement>('.stage .jewel-of')];
  const planes = JEWELS.map(({ at, size }): Plane => ({ left: at[0] - size[0] / 2, top: at[1] + size[1] / 2, wide: size[0], z: at[2] }));

  /** Where the middle of the loop is at first. */
  let home: Shot['heart'] | undefined;

  /** Whether those are there. */
  let turns = false;
  /** Shows it as it is from one side: the two that are nearest, one over the other. */
  let drawn = -1;
  const turnTo = (turn: number) => {
    const at = clamp((turn / SIDES.far + 1) / 2) * (SIDES.all - 1);
    if (Math.abs(at - drawn) < 0.02) return;
    drawn = at;
    sides.forEach((side, i) => {
      const n = Math.min(Math.floor(at) + i, SIDES.all - 1);
      const step = 100 / (SIDES.across - 1);
      side.style.backgroundPosition = `${(n % SIDES.across) * step}% ${Math.floor(n / SIDES.across) * step}%`;
      if (i) side.style.opacity = String(at % 1);
    });
  };
  /** Resolves when there's enough to begin with. */
  const load = async (signal: AbortSignal) => {
    const [tall, wide] = [matchMedia('(max-aspect-ratio: 13/20)'), matchMedia('(min-aspect-ratio: 29/20)')];
    const roll = async () => {
      // The other two are so large that a browser on a phone or a tablet has been stopped for the memory they took.
      if (touched.matches && !tall.matches) return void (film.style.visibility = '');
      film.src = film.dataset[tall.matches ? 'tall' : wide.matches ? 'wide' : 'square']!;
      await film.decode().then(() => (film.style.visibility = 'inherit'), () => {});
    };
    for (const shape of [tall, wide]) shape.addEventListener('change', () => void roll(), { signal });
    const rolling = Promise.race([roll(), new Promise((done) => setTimeout(done, 6000))]);
    const turned = async () => {
      const sheet = new Image();
      sheet.src = turning.dataset[touched.matches ? 'small' : 'large']!;
      await sheet.decode().then(() => (turns = true), () => {});
      for (const side of sides) side.style.backgroundImage = `url(${sheet.src})`;
    };
    const all = [...place.querySelectorAll<HTMLImageElement>('.stage img[loading]')];
    for (const image of all) image.loading = 'eager';
    await Promise.all([rolling, turned()]);
  };

  /** Whether there's a realm or a city to be shown, and an ankh, and how many seconds it is since the light broke out. */
  const layAll = (m: Moment, shot: Shot, land: boolean, ankh: boolean, age: number) => {
    const { w, h, city: { placed, pose, ground } } = m;
    const come = clamp((m.arrive - 0.03) / 0.8);
    // How far the city's door is open, and whether all of the page is in it.
    const { x, y, unit } = shot.heart;
    // The picture of the fire is 1024 wide, its door as wide as 240 of those, and its middle at (512, 360).
    const by = (0.012 * Math.exp(come * 7.4) * unit) / 240;
    const covered = [[-x, -y], [w - x, -y], [-x, h - y], [w - x, h - y]].every(([a, b]) => {
      const n = ((Math.atan2(a!, b!) / (2 * Math.PI) + 1) % 1) * EDGE.length;
      return Math.min(EDGE[Math.floor(n) % EDGE.length]!, EDGE[Math.ceil(n) % EDGE.length]!) * by > Math.hypot(a!, b!) * 1.08;
    });
    const open = come >= 1 || covered;
    const realm = land && !open;
    const rise = ease(age / 0.5);
    show(back, realm ? rise : 0);
    if (realm) {
      // What's behind the ankh goes with it, as far as there's enough of it.
      home ??= { x, y, unit };
      if (come <= 0) Object.assign(home, { x, y, unit });
      const room = Math.max(0, (film.clientWidth - w) / 2);
      back.style.setProperty('--moved', `${clamp(x - home.x, -room, room)}px, ${Math.min(0, home.y - y)}px`);
    }
    show(city, land && come > 0 && m.lift < 0.62 ? 1 : 0);
    show(shadow, land && m.lift < 0.62 ? m.down * (1 - ease(m.lift / 0.35)) : 0);
    shadow.style.transform = `translate(${pose.x}px, ${ground}px) scale(${(pose.unit * 0.42) / 100}, ${(pose.unit * 0.12) / 100})`;
    show(fire, realm && come > 0 ? ease((1 - come) / 0.2) : 0);
    if (land && come > 0) {
      const edge = EDGE.map((far, n) => {
        const angle = (n / EDGE.length) * 2 * Math.PI;
        return `${(x - placed.x + far * by * Math.sin(angle)).toFixed(1)}px ${(h - y - placed.y - far * by * Math.cos(angle)).toFixed(1)}px`;
      });
      city.style.clipPath = !open ? `polygon(${edge.join()})` : '';
      fire.style.transform = `translate(${x - 512 * by}px, ${h - y - 360 * by}px) scale(${by})`;
    }

    const gold = (1 - ease((shot.dawn - 0.6) / 0.3)) * (ankh ? rise : 0);
    const sand = come >= 0.6 ? ground + 3 * ease(m.lift) * h : undefined;
    // In one piece it turns, and its pieces are under it only while it's coming apart, or together.
    const whole = turns ? shot.whole : 0;
    show(turning, whole * gold);
    if (whole * gold > 0) {
      turnTo(shot.turn);
      const back_ = turner(-shot.turn, 0);
      lay(turning, WHOLE, 0, { ...shot, eyeOf: back_(shot.eyeOf), axesOf: shot.axesOf.map(back_) }, h, sand);
    }
    for (const { e, n, plane } of pieces) {
      const much = whole < 1 ? (0.2 + 0.8 * shot.lit[n]!) * gold : 0;
      show(e, much);
      if (much > 0) lay(e, plane, shot.apart * (1 - n), shot, h, n === 2 ? sand : undefined);
    }
    jewels.forEach((e, n) => {
      const much = shot.shown[n]! * gold;
      show(e, much);
      if (much > 0) lay(e, planes[n]!, shot.apart * (1 - n), shot, h);
    });
    const motes = shot.dust * gold * (shot.met > 7 ? 0 : 1);
    if (!glow && pen) {
      show(dusty, motes);
      if (motes > 0.004) {
        const [wide, high] = [Math.round(m.w), Math.round(m.h)];
        if (dusty.width !== wide || dusty.height !== high) [dusty.width, dusty.height] = [wide, high];
        pen.clearRect(0, 0, wide, high);
        dust(pen, m, shot, 1, 1);
      }
    }
    const dawn = ankh ? ease((shot.dawn - 0.2) / 0.5) : 0;
    show(light, dawn);
    if (dawn > 0) lay(light, LIGHT, 0, shot, h);

    // The glory, and the blasts: from the hero, and when the pieces meet.
    let flash = ankh ? Math.exp(-shot.burst * 1.25) + (age > 0 && come < 1 ? Math.exp(-age * 1.25) : 0) : 0;
    const rings: [much: number, radius: number][] = [];
    blasts.forEach((e, n) => {
      const t = n || shot.burst > 59 ? (m.now - thrown[n]!) / 1000 : 60;
      const met = n === 0 && shot.burst <= 59;
      const start = ease(t / 0.35);
      const much = met ? clamp(shot.burst / 0.1) * Math.exp(-shot.burst * 0.95) * clamp((3.6 - shot.burst) / 2.4) : t > 0 && come < 1 ? start * Math.exp(-t * 0.62) * clamp((5 - t) / 2) : 0;
      const radius = (met ? 0.1 + 4.4 * (1 - Math.exp(-shot.burst * 0.8)) : 0.1 + 3.6 * (1 - Math.exp(-t * 0.52))) * 1.22 * unit;
      rings.push([ankh ? much : 0, radius]);
      if (!glow) {
        show(e, ankh ? much : 0);
        round(e, x, h - y, radius);
      }
      if (ankh && t > 0 && come < 1) flash += 0.6 * start * Math.exp(-t * 1.1);
    });
    // The light in the loop.
    const sun = [ankh && !realm ? Math.min(1, shot.glory * 1.5) * (1 - shot.dawn) : 0, 0.34 * unit] as const;
    const rays = [ankh ? shot.glory + flash : 0, GLORY * unit * (1 + 0.35 * shot.glory + Math.min(1.5, flash))] as const;
    if (glow) return glow(m, shot, { rays, sun, rings, motes });
    show(star, sun[0]);
    round(star, x, h - y, sun[1]);
    show(glory, rays[0]);
    round(glory, x, h - y, rays[1]);
  };
  /** Throws a blast of light from the hero. */
  const blast = (at: number) => {
    if (at - Math.max(...thrown) < 450) return;
    thrown[thrown.indexOf(Math.min(...thrown))] = at;
  };
  return { load, lay: layAll, blast };
}
