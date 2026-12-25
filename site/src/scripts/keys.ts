// How an account works, told by the homepage's ankh coming apart: its loop is the
// root key, its arms a device's, and its stem the one for messages. As the page is
// scrolled a camera goes from one to the next, and at the end they strike together.
// The gold is cast as the hero's is (scripts/ankh.ts), the jewels are drawn once
// as pictures, and dust runs down the page ahead of the reader. Without WebGL, or
// for those who'd rather nothing moved, it's a page of text with the jewels as SVG.

import { FORM } from '../art/ankh';
import type { Art } from '../art/geometry';
import { ra } from '../art/ra';
import { scarab } from '../art/scarab';
import { sphinx } from '../art/sphinx';
import { LIMBS } from './ankh';
import { program, stage } from './inlay';

const { loop, arms, stem, boss } = FORM;
const f = (x: number) => x.toFixed(4);
const HEART = loop.y + loop.h;

type Vec = [number, number, number];

/** The jewels on the pieces: where each one's middle is, and how high it is. */
const JEWELS: { art: Art; at: Vec; high: number }[] = [
  { art: sphinx, at: [0, 0.665, -0.02], high: 0.3 },
  { art: ra, at: [0, 0.135, 0.17], high: 0.5 },
  { art: scarab, at: [0, -0.4, 0.15], high: 0.4 },
];
/** The boxes that the pieces are in. */
const BOXES: [Vec, Vec][] = [
  [[-0.43, -0.06, -0.12], [0.43, 1.12, 0.12]],
  [[-0.64, -0.08, -0.12], [0.64, 0.28, 0.12]],
  [[-0.18, -1.14, -0.12], [0.18, 0.16, 0.12]],
];
/** The size of the jewels' pictures, which are as wide as this. */
const PICTURE = 1024;
const [NEAR, FAR] = [0.05, 60];
/** How deep something is, by how far before the camera, for what's drawn after to be behind it. */
const DEPTH = `float depth(float z) { return (${f(FAR)} - ${f(NEAR * FAR)} / z) / ${f(FAR - NEAR)}; }`;

const vec3 = (v: Vec) => `vec3(${v.map(f).join(', ')})`;
const pick = (values: string[]) => `(n == 0 ? ${values[0]} : n == 1 ? ${values[1]} : ${values[2]})`;

const GOLD = `
precision highp sampler2DArray;
uniform sampler2DArray uJewels;
uniform vec2 uMiddle;   // where the camera looks, on the canvas
uniform float uFocal;   // the pixels in a unit that's one away
uniform vec3 uEye;      // the camera, as the ankh sees it
uniform mat3 uAxes;     // its right, its up and its back
uniform float uGap;     // how far apart the pieces are
uniform vec3 uLit;      // how brightly each is lit
uniform vec3 uShown;    // how much of each jewel there is
uniform vec3 uHeart;    // where the loop's middle is on the canvas, and the pixels in a unit there
uniform vec3 uTint;
uniform vec2 uPointer;
uniform float uRise;    // the light on the inside of the loop
uniform float uGlory;
uniform float uBurst;   // seconds since they struck together
${LIMBS}
${DEPTH}
/** One of the three pieces. */
float form(int n, vec3 p) {
  float y = p.y - ${f(arms.y)};
  if (n == 0) return bar(drop(p.xy), p.z, ${f(loop.wide)} * (.72 + .28 * smoothstep(.1, .7, p.y)));
  if (n == 1) return min(limb(abs(p.x), y, p.z, ${f(arms.from)}, ${f(arms.to)}, ${f(arms.long)}), bar(length(vec2(p.x, y)), p.z, ${f(boss)}) - .012);
  return limb(-y, p.x, p.z, ${f(stem.from)}, ${f(stem.to)}, ${f(stem.long)});
}
/** What the gold has to reflect: soft lamps in a dark room. */
vec3 studio(vec3 r) {
  float a = atan(r.x, r.z), lamp = a - (-.85 + uPointer.x * .4);
  vec3 c = vec3(.02) + vec3(.40) * pow(smoothstep(-.2, 1., r.y), 2.);
  c += vec3(2.7, 2.5, 2.2) * smoothstep(.34, .16, abs(lamp)) * smoothstep(-.8, .1, r.y);
  c += vec3(2.1, 1.9, 1.6) * smoothstep(.52, .70, r.y + uPointer.y * .12) * smoothstep(1., .8, r.y);
  c += vec3(1.) * smoothstep(.12, .04, abs(a - 1.05)) * smoothstep(-.5, .3, r.y);
  return c + uTint * (.12 + .95 * smoothstep(-.9, .9, r.y + r.x * .5));
}
/** A piece along a ray: its light, how much of the pixel it covers, and how far away it is. */
vec4 casting(int n, vec3 from, vec3 way, out float at) {
  vec3 a = (${pick(BOXES.map(([a]) => vec3(a)))} - from) / way, b = (${pick(BOXES.map(([, b]) => vec3(b)))} - from) / way;
  vec3 lo = min(a, b), hi = max(a, b);
  float t = max(max(lo.x, lo.y), lo.z), end = min(min(hi.x, hi.y), hi.z), near = 1e3;
  at = 1e3;
  if (t > end || end < 0.) return vec4(0);
  t = max(t, 0.);
  for (int i = 0; i < 90; i++) {
    float d = form(n, from + way * t);
    if (d < near) { near = d; at = t; }
    if (d < .0001 || t > end) break;
    t += max(d * .9, .0001);
  }
  float px = at / uFocal, cover = 1. - smoothstep(px * .15, px * 1.1, near);
  if (cover <= .003) { at = 1e3; return vec4(0); }
  vec3 q = from + way * at;
  vec2 e = vec2(.0030, -.0030);
  vec3 m = normalize(e.xyy * form(n, q + e.xyy) + e.yyx * form(n, q + e.yyx) + e.yxy * form(n, q + e.yxy) + e.xxx * form(n, q + e.xxx));
  m = normalize(m + vec3(q.x * .55 + sin(q.y * 2.6 + .6) * .14, (q.y - .1) * .38, 0) + (vec3(noise(q.xy * 3.1), noise(q.yx * 3.1 + 9.), .5) - .5) * .05);
  float rim = pow(1. - max(dot(m, -way), 0.), 4.);
  vec3 c = mix(vec3(1., .57, .16), vec3(1., .88, .68), rim) * studio(reflect(way, m)) * .80 + vec3(.035, .012, .001);
  float inside = exp(-max(length(q.xy - vec2(0, ${f(HEART)})) - ${f(loop.r - loop.wide)}, 0.) * 16.);
  c += vec3(2.6, 1.35, .35) * inside * (.25 + .75 * smoothstep(.95, .3, abs(m.z))) * uRise;
  return vec4(film(c * uLit[n] * (1. + 1.1 * exp(-uBurst * 1.6))) * cover, cover);
}
/** A jewel along a ray: its picture, over gold that's cut to its shape. */
vec4 jewel(int n, vec3 from, vec3 way, out float at) {
  vec3 mid = ${pick(JEWELS.map((j) => vec3(j.at)))};
  vec2 size = ${pick(JEWELS.map((j) => `vec2(${f((j.high * j.art.width) / j.art.height)}, ${f(j.high)})`))};
  at = (mid.z - from.z) / way.z;
  vec4 all = vec4(0);
  if (uShown[n] < .01 || at < 0.) { at = 1e3; return all; }
  float lod = log2(max(at / uFocal / size.x * ${f(PICTURE)}, 1.));
  for (int i = 0; i < 13 && all.a < .98; i++) {
    vec2 p = (from + way * (mid.z - float(i) * .0055 * size.y - from.z) / way.z).xy - mid.xy;
    if (abs(p.x) > size.x * .5 || abs(p.y) > size.y * .5) continue;
    vec4 c = textureLod(uJewels, vec3(p.x / size.x + .5, (p.y / size.y + .5) * size.y / size.x, n), lod);
    if (i > 0) c.rgb *= vec3(.62, .40, .10);
    all += c * (1. - all.a);
  }
  if (all.a < .01) at = 1e3;
  return all * uShown[n];
}

void main() {
  vec2 v = (gl_FragCoord.xy - uHeart.xy) / uHeart.z;
  float far = length(v), flash = exp(-uBurst * 1.25);
  // The glory behind it, as in the hero.
  vec3 gilt = vec3(1.65, .92, .30), c = vec3(0);
  float angle = atan(v.x, v.y) / 6.28318, rays = 0.;
  for (int i = 0; i < 2; i++) {
    float many = i == 0 ? 26. : 70., slot = (angle + uTime * (i == 0 ? .0018 : -.0024)) * many, id = mod(floor(slot), many);
    float len = (.6 + 1.5 * hash(vec2(id, many))) * (1. + .35 * uGlory + flash * 1.5), side = abs(fract(slot) - .5) * 2.;
    rays += (1. - smoothstep(.0, .95, side)) * pow(max(1. - far / len, 0.), 1.7) * (.7 + .3 * sin(uTime * .6 + id * 2.4)) * (i == 0 ? .6 : .4);
  }
  c += (gilt * rays * .95 + gilt * (.70 * exp(-far * 3.) + .13 * exp(-far)) * (1. + flash * 3.)) * uGlory;
  c += (vec3(6., 4.4, 2.3) * exp(-far * far * 240.) + vec3(1.9, 1.05, .34) * exp(-far * 8.) * .6) * max(uGlory, .10);
  // The blast when the pieces meet: a wide soft wave of light, out of the loop.
  float start = smoothstep(0., .10, uBurst), left = (far - .10 - 4.4 * (1. - exp(-uBurst * .80))) / (.16 + .42 * uBurst);
  vec3 blast = (vec3(1.7, 1.12, .52) * exp(-left * left * 1.6) + vec3(1.7, .98, .38) * exp(-abs(left) * (left > 0. ? 1.3 : .55)) * .55) * start * exp(-uBurst * .95) * smoothstep(3.6, 1.2, uBurst);
  blast += vec3(3.4, 2.4, 1.2) * exp(-far * mix(3.2, 2., min(uBurst, 1.))) * start * exp(-uBurst * 1.5);
  c = film((c + blast) * .46);
  c = mix(c, c * c * (3. - 2. * c), .25);
  c = max(c + (hash(gl_FragCoord.xy + fract(uTime) * 61.) - .5) * .012 * step(.02, c.r), 0.);
  outColor = vec4(c, clamp(max(c.r, max(c.g, c.b)), 0., 1.));

  vec3 way = normalize(uAxes * vec3((gl_FragCoord.xy - uMiddle) / uFocal, -1.));
  vec4 found[6];
  float at[6];
  float nearest = 1e3;
  for (int n = 0; n < 3; n++) {
    vec3 from = uEye - vec3(0, uGap * float(1 - n), 0);
    found[n] = casting(n, from, way, at[n]);
    found[n + 3] = jewel(n, from, way, at[n + 3]);
    if (found[n].a > .5) nearest = min(nearest, at[n]);
  }
  // What's nearer is over what's further.
  vec4 all = vec4(0);
  for (int k = 0; k < 6; k++) {
    int next = 0;
    for (int i = 1; i < 6; i++) if (at[i] < at[next]) next = i;
    if (at[next] > 999.) break;
    all += found[next] * (1. - all.a);
    at[next] = 1e3;
  }
  outColor = all + outColor * (1. - all.a);
  // And some of the light spills over the gold.
  vec3 spill = film((vec3(.55, .32, .12) * exp(-far * 4.2) * uGlory * (.35 + flash) + blast * .32) * .46);
  outColor += vec4(spill, max(spill.r, max(spill.g, spill.b))) * (1. - outColor);
  gl_FragDepth = nearest > 999. ? 1. : depth(nearest * dot(way, -uAxes[2]));
}`;

/** The points on the path that the dust runs down. */
const STEPS = 100;
const DUST = `#version 300 es
precision highp float;
in vec4 aSeed;
uniform vec3 uPath[${STEPS + 1}];
uniform vec2 uSize, uMiddle;
uniform float uFocal, uTime, uAt, uBurst;
uniform vec3 uEye;
uniform mat3 uAxes;
out float vFade;
${DEPTH}
void main() {
  vec3 p;
  float size = .0425, round = aSeed.y * 6.28318;
  if (uBurst < 0.) {
    // It follows the path, some of it further out than the rest, and wavers.
    float wide = .15 * pow(aSeed.z, 1.7), quick = .5 + aSeed.w, u = fract(aSeed.x + uTime * .01 * quick + uAt * .05 * quick);
    float k = min(u * ${f(STEPS)}, ${f(STEPS - 0.001)}), sway = sin(uTime * .5 * quick + aSeed.x * 60. + u * 22.) * .035;
    p = mix(uPath[int(k)], uPath[int(k) + 1], fract(k)) + vec3(cos(round) * wide + sway, sin(round) * wide + sway * .6, (fract(aSeed.w * 37.) - .5) * wide * 2.);
    vFade = 1. - .75 * smoothstep(3.3, 3.6, uAt);
  } else {
    // Thrown out of the loop when the pieces meet.
    float far = .25 + 3.4 * pow(aSeed.z, 1.5), out_ = 1. - exp(-uBurst * (.8 + aSeed.w * 1.4));
    p = vec3(cos(round) * far, sin(round) * far, (aSeed.x - .35) * far * 1.1) * out_ + vec3(0, .68 - .0175 * uBurst * uBurst, 0);
    size = .05;
    vFade = min(1., uBurst * 8.) * exp(-uBurst * .62);
  }
  vec3 q = (p - uEye) * uAxes;
  float z = -q.z;
  gl_Position = vec4(((uMiddle * 2. / uSize - 1.) * z + q.xy * uFocal * 2. / uSize), (depth(z) * 2. - 1.) * z, z);
  gl_PointSize = size * uSize.y / z;
}`;
const MOTE = `#version 300 es
precision highp float;
in float vFade;
out vec4 outColor;
void main() {
  float r = length(gl_PointCoord - .5) * 2.;
  float a = r < .2 ? mix(1., .45, r / .2) : r < .5 ? mix(.45, .1, (r - .2) / .3) : mix(.1, 0., min((r - .5) / .5, 1.));
  outColor = vec4(vec3(.92, .72, .36), .8) * a * vFade;
}`;
const [RUNNING, THROWN] = [5200, 2600];

const JEWEL = `
uniform float uHeight;
void main() {
  vec2 p = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y) * uPixel;
  vec4 c = inlay(p, vec3(uArt.x * .5, -400., 200.), vec3(0));
  outColor = vec4(film(c.rgb) * c.a, c.a);
}`;
/** A picture of a jewel, on a canvas of its own. */
function picture(art: Art) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [PICTURE, Math.round((PICTURE * art.height) / art.width)];
  const drawn = stage(canvas, art, JEWEL);
  if (!drawn) return undefined;
  const { gl, uniform } = drawn;
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.uniform3f(uniform('uLight'), art.width * 0.3, art.height * 0.2, 230);
  gl.uniform1f(uniform('uPixel'), art.width / canvas.width);
  gl.uniform1f(uniform('uHeight'), canvas.height);
  drawn.draw();
  return { canvas, close: drawn.close };
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (x: number) => ((x = clamp(x)), x * x * x * (x * (x * 6 - 15) + 10));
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

const PATH: Vec[] = [
  [-0.3, 2.2, -0.6], [0, 1.55, 0], [0, 1.05, 0], [0.75, 0.62, 0.35], [0.55, 0.25, 0.55], [-0.5, 0.05, 0.4],
  [-0.75, -0.35, 0.1], [-0.1, -0.72, 0.35], [0.42, -1.05, 0.2], [-0.15, -1.5, 0.35], [0.1, -2.2, 0.1],
];
/** The path as points that are equally far apart. */
function paced(): Float32Array {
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

const TINTS = [[0.3, 0.2, 0.17], [0.22, 0.18, 0.19], [0.22, 0.21, 0.16], [0.31, 0.17, 0.1], [0.4, 0.27, 0.15]];
/** When the pieces strike together: a little before the last of the words. */
const MEET = 3.66;
/** Words beside the pieces, and not under them: the same as in styles/home.css. */
const wide = matchMedia('(min-aspect-ratio: 51/50) and (min-width: 760px), (min-aspect-ratio: 51/50) and (max-height: 520px)');
const still = matchMedia('(prefers-reduced-motion: reduce)');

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

/** Tells it, until the signal says the page is left. */
export function tellKeys(place: HTMLElement, signal: AbortSignal) {
  if (still.matches) return void (place.dataset.flat = '');
  // It's far down the page, so nothing is made for it until it's nearly in view.
  const soon = new IntersectionObserver(
    ([e]) => {
      if (!e!.isIntersecting) return;
      soon.disconnect();
      begin(place, signal);
    },
    { rootMargin: '100%' },
  );
  soon.observe(place);
  signal.addEventListener('abort', () => soon.disconnect());
}

function begin(place: HTMLElement, signal: AbortSignal) {
  const canvas = place.querySelector('canvas')!;
  const tints = [...place.querySelectorAll<HTMLElement>('.keys-stage i')];
  const parts = [...place.querySelectorAll<HTMLElement>('.keys-part > div')];
  const lines = parts.map((p) => [...p.children].filter((e) => !e.matches('.jewel')) as HTMLElement[]);
  const flat = () => {
    place.dataset.flat = '';
    for (const e of [...parts, ...lines.flat()]) e.removeAttribute('style');
  };
  const drawn = stage(canvas, undefined, GOLD);
  const dust = drawn && program(drawn.gl, MOTE, DUST);
  if (!drawn || !dust) return flat();
  const { gl } = drawn;
  const NAMES = ['uMiddle', 'uFocal', 'uEye', 'uAxes', 'uGap', 'uLit', 'uShown', 'uHeart', 'uTint', 'uPointer', 'uRise', 'uGlory', 'uBurst', 'uTime', 'uPath', 'uSize', 'uAt'] as const;
  const places = (p: WebGLProgram) => Object.fromEntries(NAMES.map((n) => [n, gl.getUniformLocation(p, n)])) as Record<(typeof NAMES)[number], WebGLUniformLocation | null>;
  const [gold, motes] = [places(drawn.program), places(dust)];

  gl.useProgram(dust);
  gl.uniform3fv(motes.uPath, paced());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from({ length: RUNNING * 4 }, Math.random), gl.STATIC_DRAW);
  const seed = gl.getAttribLocation(dust, 'aSeed');
  const seeds = gl.createVertexArray();
  gl.bindVertexArray(seeds);
  gl.enableVertexAttribArray(seed);
  gl.vertexAttribPointer(seed, 4, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.enable(gl.DEPTH_TEST);

  gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture());
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 11, gl.RGBA8, PICTURE, PICTURE, 3);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  /** How much of each jewel is there: measuring one takes a moment, so they come one after another. */
  const made = [0, 0, 0];
  const cut = (n: number) => {
    if (signal.aborted || n > 2) return;
    const p = picture(JEWELS[n]!.art);
    if (p) {
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, n, p.canvas.width, p.canvas.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, p.canvas);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      p.close();
      made[n] = 1;
    }
    setTimeout(cut, 60, n + 1);
  };
  setTimeout(cut, 60, 0);

  /** The canvas's pixels beside those it would have on a machine that keeps up. */
  let share = 1;
  let gap = 0;
  let way = flight(0);
  const size = { w: 1, h: 1, step: 1, ratio: 1 };
  const measure = () => {
    [size.w, size.h] = [canvas.clientWidth, canvas.clientHeight];
    // Where the words of one part give way to the next's.
    size.step = parts[0]!.parentElement!.offsetHeight;
    // More of them than the screen has, if it has few, for a clean edge.
    size.ratio = clamp(devicePixelRatio, 1.5, 2) * share;
    [canvas.width, canvas.height] = [Math.round(size.w * size.ratio), Math.round(size.h * size.ratio)];
    gap = wide.matches ? 0.5 : 2.3;
    way = flight(gap);
  };

  let visible = false;
  let [id, last, slow, at, speed, met] = [0, 0, 0, -1, 0, -1];

  const draw = (now: number) => {
    id = 0;
    if (now - last < 9) return wake();
    const dt = Math.min(0.04, (now - last) / 1000);
    if (now - last < 400) slow = now - last > 20 ? slow + 1 : Math.max(0, slow - 0.15);
    if (slow > 12 && share > 0.5) {
      share *= 0.84;
      slow = 0;
      measure();
    }
    last = now;
    const time = now / 1000;
    const scrolled = -place.getBoundingClientRect().top / size.step;
    // The camera follows the page like something with weight.
    if (at < 0) at = clamp(scrolled, 0, 4);
    speed += ((scrolled - at) * 64 - 16 * speed) * dt;
    at += speed * dt;
    const t = clamp(at, 0, 4);

    if (t >= MEET) met = met < 0 ? 0 : met + dt;
    else if (t < MEET - 0.12) met = -1;
    const joined = met >= 0;
    // They draw apart, and then come together all at once.
    const u = clamp((t - 3.05) / (MEET - 3.05));
    const drawnBack = ease(t / 0.9) * gap + 0.42 * ease(u / 0.55);
    const pull = ease((u - 0.35) / 0.65);
    const whole = Math.max(1 - ease(t / 0.7), joined ? ease(met / 1.6) : 0);
    const turn = Math.sin(time * 0.35) * 0.3 * whole;
    const k = way(pace(t));
    if (joined) k[3]! *= 1 - 0.07 * Math.exp(-met * 2.2);
    const { eye, axes, middle } = look(k, size.w, size.h);
    const focal = canvas.height / 2 / Math.tan(Math.PI / 18);
    const apart = joined ? 0 : t > 3.05 ? drawnBack * (1 - clamp((u - 0.55) / 0.45) ** 3) : drawnBack;
    const to: Vec = [-eye[0], HEART + apart - eye[1], -eye[2]];
    const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const mid = [middle.x * size.ratio, middle.y * size.ratio] as const;
    const heart = axes.map((a) => dot(a, to)) as Vec;
    // The ankh turns, so from where it stands the camera does.
    const turned = ([x, y, z]: Vec): Vec => [x * Math.cos(turn) - z * Math.sin(turn), y, x * Math.sin(turn) + z * Math.cos(turn)];
    const i = Math.min(3, Math.floor(t));
    const burst = joined ? met : 60;

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(drawn.program);
    gl.uniform2f(gold.uMiddle, ...mid);
    gl.uniform1f(gold.uFocal, focal);
    gl.uniform3f(gold.uEye, ...turned(eye));
    gl.uniformMatrix3fv(gold.uAxes, false, axes.flatMap(turned));
    gl.uniform1f(gold.uGap, apart);
    gl.uniform3f(gold.uLit, ...([1, 2, 3].map((n) => mix(0.34, 1, Math.max(here(t, n, 1.3), 1 - ease(t / 0.8), pull, joined ? 1 : 0))) as Vec));
    gl.uniform3f(gold.uShown, ...(made.map((m, n) => m * here(t, n + 1)) as Vec));
    gl.uniform3f(gold.uHeart, mid[0] - (focal * heart[0]) / heart[2], mid[1] - (focal * heart[1]) / heart[2], focal / Math.hypot(...to));
    gl.uniform3f(gold.uTint, ...(TINTS[i]!.map((v, c) => mix(v, TINTS[i + 1]![c]!, ease(t - i))) as Vec));
    gl.uniform2f(gold.uPointer, Math.sin(time * 0.3) * 0.5, 0.2);
    gl.uniform1f(gold.uRise, Math.max(0.3, 1 - ease(t / 0.7), joined ? 1 : pull * 0.6));
    gl.uniform1f(gold.uGlory, Math.max((1 - ease(t / 0.6)) * 0.75, here(t, 1, 1.6) * 0.1, joined ? 0.55 + 0.45 * ease(met / 1.2) : pull * 0.22));
    gl.uniform1f(gold.uBurst, burst);
    gl.uniform1f(gold.uTime, time);
    gl.depthFunc(gl.ALWAYS);
    gl.depthMask(true);
    drawn.draw();

    gl.useProgram(dust);
    gl.bindVertexArray(seeds);
    gl.uniform2f(motes.uSize, canvas.width, canvas.height);
    gl.uniform2f(motes.uMiddle, ...mid);
    gl.uniform1f(motes.uFocal, focal);
    gl.uniform3f(motes.uEye, ...eye);
    gl.uniformMatrix3fv(motes.uAxes, false, axes.flat());
    gl.uniform1f(motes.uTime, time);
    gl.uniform1f(motes.uAt, t);
    gl.uniform1f(motes.uBurst, -1);
    gl.depthFunc(gl.LESS);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.drawArrays(gl.POINTS, 0, RUNNING);
    if (joined && met < 7) {
      gl.uniform1f(motes.uBurst, met);
      gl.drawArrays(gl.POINTS, 0, THROWN);
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);

    tints.forEach((e, n) => (e.style.opacity = String(here(t, n + 1, 1.15))));
    // Each line of a part comes in from its own side, a little after the one above it.
    lines.forEach((part, p) => {
      const since = scrolled - p;
      const side = [0, 1, -1, 1, 0][p]!;
      // The dark behind them goes with them.
      parts[p]!.style.setProperty('--there', String(ease((since + 0.45) / 0.3) * (1 - ease((since - 0.3) / 0.2))));
      part.forEach((e, n) => {
        const come = p === 0 ? 1 : ease((since + 0.45 - n * 0.05) / 0.24);
        const gone = p === 4 ? 0 : ease((since - 0.3 - n * 0.02) / 0.2);
        const shown = p === 4 ? (joined ? ease((met - 0.55 - n * 0.18) / 0.8) : 0) : come;
        e.style.opacity = String(shown * (1 - gone));
        e.style.transform = wide.matches
          ? `translate3d(${side * ((1 - come) * (7 + n * 2.5) - gone * 3)}vw, ${(1 - come) * 3}vh, 0)`
          : `translate3d(0, ${(1 - come) * 4}vh, 0)`;
      });
    });
    place.dataset.lit = '';
    wake();
  };
  function wake() {
    if (visible && !document.hidden) id ||= requestAnimationFrame(draw);
  }

  measure();
  const resized = new ResizeObserver(() => {
    measure();
    wake();
  });
  const seen = new IntersectionObserver(([e]) => {
    visible = e!.isIntersecting;
    // Come back to from elsewhere on the page, it's where the page is.
    if (!visible) [at, speed] = [-1, 0];
    wake();
  });
  resized.observe(canvas);
  seen.observe(place);
  document.addEventListener('visibilitychange', wake, { signal });
  const stop = () => {
    visible = false;
    cancelAnimationFrame(id);
    resized.disconnect();
    seen.disconnect();
  };
  canvas.addEventListener('webglcontextlost', () => {
    stop();
    if (!signal.aborted) flat();
  });
  signal.addEventListener('abort', () => {
    stop();
    drawn.close();
  });
}
