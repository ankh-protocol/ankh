// All that's soft in the homepage's pictures, drawn on one small canvas: the dark
// behind the ankh, its glory, the blasts and the dust. Each is as large as the page,
// and a phone's GPU takes longer to lay one over the next than it has for a frame.
// Nobody can tell how few pixels light has. Where there's no canvas, or there's a
// GPU with time for it, they're the elements in styles/home.css, of the same colors.

import { type Moment, wide } from './journey';
import { penOf } from './pictures';
import type { Shot } from './story';

/** The pixels of the canvas to each of the page's. */
const SHARE = 0.5;

type Stops = [at: number, color: string][];
/** Something round, or as wide and high as it's drawn, that fades from its middle. */
function disc(stops: Stops): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const pen = penOf(canvas);
  if (!pen) return canvas;
  const fade = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, color] of stops) fade.addColorStop(at, color);
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 128, 128);
  return canvas;
}

/** How much there is of each, and its radius. */
interface Lights {
  rays: readonly [much: number, radius: number];
  sun: readonly [much: number, radius: number];
  rings: (readonly [much: number, radius: number])[];
  /** How much dust there is. */
  motes: number;
}

/** Gives what draws them, or nothing where there's no canvas. */
export function layGlow(place: HTMLElement, dust: (pen: CanvasRenderingContext2D, m: Moment, shot: Shot, much: number, share: number) => void) {
  const canvas = place.querySelector<HTMLCanvasElement>('.glow')!;
  const pen = penOf(canvas);
  if (!pen) return undefined;
  const deep = place.querySelector<HTMLElement>('.deep')!;
  const tints = [...deep.children] as HTMLElement[];
  const night = disc([[0, '#260d47'], [0.6, '#110524'], [1, '#07030f']]);
  // How wide each is beside the page, and its light.
  const hues = ([
    [0.48, [[0, '#123a8f'], [0.45, '#0a1547'], [1, 'rgba(10, 21, 71, 0)']]],
    [0.52, [[0, '#0b6a68'], [0.45, '#07333f'], [1, 'rgba(7, 51, 63, 0)']]],
    [0.48, [[0, '#8d2417'], [0.45, '#40101d'], [1, 'rgba(64, 16, 29, 0)']]],
  ] as [number, Stops][]).map(([across, stops]) => ({ across, disc: disc(stops) }));
  const star = disc([[0, '#fffef4'], [0.12, '#fff0b8'], [0.3, 'rgba(255, 206, 110, 0.75)'], [0.6, 'rgba(255, 170, 70, 0.25)'], [1, 'rgba(255, 170, 70, 0)']]);
  const ring = disc([[0, 'rgba(255, 190, 90, 0)'], [0.45, 'rgba(255, 190, 90, 0)'], [0.66, 'rgba(255, 190, 90, 0.35)'], [0.82, 'rgba(255, 238, 190, 0.9)'], [0.92, 'rgba(255, 180, 80, 0.3)'], [1, 'rgba(255, 180, 80, 0)']]);
  const glory = place.querySelector<HTMLImageElement>('.stage .glory')!;
  /** The glory, as small as it's drawn from. */
  let rays: HTMLCanvasElement | undefined;

  return (m: Moment, shot: Shot, lights: Lights) => {
    // Not before there are pictures: what WebGL draws has those elements behind it.
    place.dataset.glow ??= '';
    const [w, h] = [Math.round(m.w * SHARE), Math.round(m.h * SHARE)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    if (!rays && glory.complete && glory.naturalWidth) {
      rays = document.createElement('canvas');
      rays.width = rays.height = 400;
      penOf(rays)?.drawImage(glory, 0, 0, 400, 400);
    }
    pen.globalCompositeOperation = 'source-over';
    pen.clearRect(0, 0, w, h);
    const lay = (what: HTMLCanvasElement, much: number, x: number, y: number, across: number, down: number) => {
      if (much < 0.004) return;
      pen.globalAlpha = Math.min(1, much);
      pen.drawImage(what, x - across, y - down, 2 * across, 2 * down);
    };

    const dark = Number(deep.style.opacity);
    if (dark > 0.004) {
      pen.globalAlpha = dark;
      pen.fillStyle = '#07030f';
      pen.fillRect(0, 0, w, h);
      lay(night, dark, 0.5 * w, 0.45 * h, 0.6 * w, 0.75 * h);
      const [aside, high] = wide.matches ? [0.22, 0.5] : [0, 0.32];
      hues.forEach((hue, n) => lay(hue.disc, dark * Number(tints[n]!.style.opacity), (0.5 + (n === 1 ? aside : -aside)) * w, high * h, hue.across * w, 0.75 * h));
    }
    const [x, y] = [shot.heart.x * SHARE, h - shot.heart.y * SHARE];
    const round = (what: HTMLCanvasElement, [much, radius]: readonly [number, number]) => lay(what, much, x, y, radius * SHARE, radius * SHARE);
    if (rays) round(rays, lights.rays);
    round(star, lights.sun);
    for (const one of lights.rings) round(ring, one);
    if (lights.motes > 0.004) dust(pen, m, shot, lights.motes, SHARE);
  };
}
