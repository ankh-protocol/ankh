// The homepage's ankh: cast in gold, turning a little, and lit from the pointer.
// Behind it is smoke with a light in it, and in the smoke a face, of which only
// the eyes come through. They open once the ankh has been seen, follow the
// pointer, and have the ankh in them. Without WebGL the page keeps its SVG.

import { FORM, VIEW } from '../art/ankh';
import { fit, stage } from './inlay';

const { loop, arms, stem, deep } = FORM;
const f = (x: number) => x.toFixed(4);

const FRAGMENT = `
uniform vec2 uSize;     // the canvas, in its own pixels
uniform vec3 uFrame;    // where the ankh's middle is on it, and the pixels in a unit
uniform vec3 uEyes;     // how far each eye is from the middle and above it, and half its width
uniform vec2 uPointer;  // where the pointer is, in units
uniform vec2 uGaze;     // where the eyes look: at most 1 long
uniform vec2 uTurn;     // how the ankh is turned
uniform float uOpen, uRise;

mat2 spin(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

/* The ankh */

/** How far a point is from the outline of the loop. */
float drop(vec2 p) {
  p.x = abs(p.x); p.y -= ${f(loop.y)};
  const float r1 = ${f(loop.tip)}, r2 = ${f(loop.r)}, h = ${f(loop.h)};
  float b = (r1 - r2) / h, a = sqrt(1. - b * b), k = dot(p, vec2(-b, a));
  if (k < 0.) return length(p) - r1;
  if (k > a * h) return length(p - vec2(0, h)) - r2;
  return dot(p, vec2(a, b)) - r1;
}
/** A bar with a soft ridge along it: 0 on its surface, by how far across and how deep. */
float bar(float across, float z, float wide) {
  vec2 q = pow(vec2(abs(across) / wide, abs(z) / ${f(deep)}) + 1e-4, vec2(1.55));
  return (pow(q.x + q.y, 1. / 1.55) - 1.) * min(wide, ${f(deep)}) * .8;
}
/** A limb of it: a bar that widens to a cut end. */
float limb(float along, float across, float z, float from, float to, float len) {
  float t = clamp(along / len, 0., 1.);
  float d = bar(across, z, mix(from, to, t * t));
  float end = (along - len) * .8 + abs(z) * .35 + .01;
  float k = clamp(.5 + .5 * (d - end) / .018, 0., 1.);
  return max(mix(end, d, k) + k * (1. - k) * .018, -along - .02);
}
/** The nearer of two, run together where they meet as if they'd been cast in one. */
float fuse(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float form(vec3 p) {
  float d = bar(drop(p.xy), p.z, ${f(loop.wide)} * (.72 + .28 * smoothstep(.1, .7, p.y)));
  float y = p.y - ${f(arms.y)};
  d = fuse(d, limb(abs(p.x), y, p.z, ${f(arms.from)}, ${f(arms.to)}, ${f(arms.long)}), .03);
  d = fuse(d, limb(-y, p.x, p.z, ${f(stem.from)}, ${f(stem.to)}, ${f(stem.long)}), .03);
  // A boss over the crossing, where all of them meet.
  return fuse(d, (length(vec3(p.x, y - .012, p.z * .86)) - ${f(FORM.boss)}) * .9, .045);
}
/** What the gold has to reflect: a dark studio, violet below, with tall lamps in it. */
vec3 studio(vec3 r) {
  vec3 c = mix(vec3(.13, .012, .16), vec3(.012, .006, .035), smoothstep(-.7, .35, r.y));
  c += vec3(.8, .12, .5) * exp(-pow((r.y + .3) * 6., 2.)) * .35;
  float a = atan(r.x, r.z);
  float lamp = a - (-.95 + uPointer.x * .32);
  c += vec3(1.9, 1.7, 1.45) * smoothstep(.34, .2, abs(lamp)) * smoothstep(-.55, .25, r.y) * 1.5;
  c += vec3(1.4, .75, 1.3) * smoothstep(.14, .05, abs(a - 1.25)) * .9;
  c += vec3(1.7, 1.4, 1.) * smoothstep(.45, .85, r.y + uPointer.y * .12) * 1.1;
  return c;
}
/** The ankh along a ray through p, and how much of the pixel it covers. */
vec4 casting(vec2 p, float px) {
  if (abs(p.x) > .85 || abs(p.y) > 1.3) return vec4(0);
  vec3 from = vec3(0, 0, 7), way = normalize(vec3(p, 0) - from);
  from.yz *= spin(uTurn.y); way.yz *= spin(uTurn.y);
  from.xz *= spin(uTurn.x); way.xz *= spin(uTurn.x);
  float t = 6.3, near = 1e3, at = t;
  for (int i = 0; i < 56; i++) {
    float d = form(from + way * t);
    if (d < near) { near = d; at = t; }
    if (d < .0008 || t > 7.8) break;
    t += max(d * .8, .0015);
  }
  float cover = 1. - smoothstep(px * .2, px * 1.3, near);
  if (cover <= 0.) return vec4(0);
  vec3 q = from + way * at;
  vec2 e = vec2(.0035, -.0035);
  vec3 n = normalize(e.xyy * form(q + e.xyy) + e.yyx * form(q + e.yyx) + e.yxy * form(q + e.yxy) + e.xxx * form(q + e.xxx));
  // Never quite even, so what it reflects runs like water.
  n = normalize(n + (vec3(noise(q.xy * 7.), noise(q.yx * 7. + 9.), .5) - .5) * .13);
  vec3 r = reflect(way, n);
  // Back to where the lamps are.
  r.xz *= spin(-uTurn.x); r.yz *= spin(-uTurn.y);
  float rim = pow(1. - max(dot(n, -way), 0.), 4.);
  vec3 tint = mix(vec3(1., .57, .15), vec3(1., .85, .9), rim);
  vec3 c = tint * (studio(r) + vec3(.05, .03, .02));
  // Gold in gold: what it has of its own light is deeper.
  c += vec3(.42, .125, .012) * (.16 + .3 * max(n.y, 0.) + .3 * smoothstep(.75, 1., dot(n, -way)));
  // Its sides have the smoke's light on them, and it's darker towards the foot.
  c += vec3(.35, .04, .30) * pow(1. - max(dot(n, -way), 0.), 2.) * .5;
  c *= mix(.45, 1., smoothstep(-1.1, .2, q.y));
  return vec4(c, cover);
}

/* The face */

float arc(float x, float lean) { float s = clamp(x * .5 + .5, 0., 1.); return pow(max(sin(3.14159 * pow(s, lean)), 0.), .85); }

/** The skin's light at a point by one eye, x from the nose outwards, and what's painted on it. */
vec3 face(vec2 q, float side) {
  float tilt = .13 * q.x;
  float wide = arc(q.x, .86);
  float up = tilt + .33 * wide * uOpen - .11 * (1. - uOpen) * wide, down = tilt - .2 * wide;
  float inside = min(up - q.y, q.y - down);
  float reach = smoothstep(1.12, .7, abs(q.x));

  // Skin: the lid, the hollow over it, the bone of the brow, and the cheek.
  float fold = tilt + .2 + .47 * arc(q.x * .93, .86);
  float light = .30 * exp(-pow((q.y - mix(up, fold, .5)) * 5.5, 2.)) * reach;
  light += .24 * exp(-pow((q.y - .83 - tilt * 1.6) * 4.6, 2.) - pow((q.x - .5) * 1.05, 2.));
  light += .13 * exp(-pow((q.y + .72) * 1.7, 2.) - pow((q.x - .42) * 1.0, 2.));
  light += .08;
  light *= 1. - .75 * exp(-pow((q.y - fold) * 15., 2.)) * reach;
  vec3 c = mix(vec3(.30, .05, .55), vec3(.86, .34, .84), smoothstep(.05, .45, light)) * light * .85;

  // The brow, drawn out in one stroke.
  float b = (q.x + .95) / 2.35;
  float brow = q.y - (.80 + .40 * sin(clamp(b, 0., 1.) * 2.35) * .75 + .02);
  float thick = .105 * smoothstep(-.04, .16, b) * (1. - .92 * smoothstep(.3, 1.02, b));
  c *= 1. - .9 * smoothstep(thick + .05, thick * .4, abs(brow)) * step(0., b) * step(b, 1.03);

  // The eye itself, wet and in shadow under the lid.
  vec2 look = vec2(uGaze.x * side * .3, uGaze.y * .11 + .085 + tilt * .2);
  vec2 v = q - look;
  float d = length(v) / .335;
  vec3 ball = vec3(.36, .22, .56) * (.62 - .42 * q.x * q.x);
  float a = atan(v.y, v.x);
  float thread = noise(vec2(a * 11., d * 2.5)) * .6 + noise(vec2(a * 27., d * 4.)) * .4;
  vec3 iris = mix(vec3(1.35, .52, .07), vec3(.30, .04, .24), smoothstep(.42, .95, d + (thread - .5) * .3)) * (.45 + .85 * thread);
  iris *= .75 + .6 * smoothstep(.3, -.8, v.y / .335);
  iris *= smoothstep(1., .84, d);
  ball = mix(ball, iris, smoothstep(1.03, .95, d));
  ball = mix(ball, vec3(.004, .0, .01), smoothstep(.47, .42, d));
  // What it's looking at.
  vec2 g = v * vec2(side, 1.) / .335 * 1.3 - vec2(-.03, .03);
  float key = min(abs(length((g - vec2(0, .15)) * vec2(1.35, 1.)) - .105), min(length(vec2(g.x, g.y - clamp(g.y, -.3, .03))), length(vec2(g.x - clamp(g.x, -.15, .15), g.y - .02))));
  ball += vec3(2.3, 1.25, .35) * (smoothstep(.034, .012, key) * .42 + .05 * exp(-key * 16.));
  ball += vec3(1.5, 1.25, 1.6) * smoothstep(.17, .08, length(v * vec2(side, 1.) / .335 - vec2(-.42, .48)));
  ball *= mix(.12, 1., smoothstep(0., .2, up - q.y));
  c = mix(c, ball, smoothstep(0., .02, inside));

  // Kohl: along both lids, and out past the corner.
  float upper = abs(q.y - up - .035) - (.03 + .055 * smoothstep(-1., .9, q.x)) * smoothstep(1.06, .98, abs(q.x));
  float lower = abs(q.y - down + .012) - .02 * smoothstep(-1., .4, q.x) * smoothstep(1.06, .98, abs(q.x));
  float o = q.x - .9;
  float tail = abs(q.y - (.125 + .1 * o + .16 * o * o)) - .062 * smoothstep(0., .1, o) * (1. - smoothstep(.15, 1.05, o));
  float kohl = min(max(upper, abs(q.x) - 1.03), max(lower, abs(q.x) - 1.03));
  if (o > 0.) kohl = min(kohl, max(tail, o - 1.));
  return c * (1. - .97 * smoothstep(.03, -.008, kohl));
}

/* The smoke */

void main() {
  float unit = uFrame.z, px = 1. / unit;
  vec2 p = (gl_FragCoord.xy - uFrame.xy) * px;
  vec2 heart = vec2(0, .5);
  float now = uTime * .05;

  vec2 drift = vec2(fbm(p * .85 + vec2(now, -now * .6)), fbm(p * .85 + vec2(7.3 - now * .7, 3.1)));
  float smoke = fbm(p * 1.15 + drift * 2.6 + vec2(-now * .4, -now * 1.3));
  float wisp = fbm(p * vec2(2.1, 1.5) + drift * 4.2 + vec2(now * .8, -now * 2.2) + 11.);
  float body = smoothstep(.22, .78, smoke), veil = smoothstep(.38, .82, wisp);

  // A light behind the ankh, which the smoke is lit by.
  float far = length((p - heart) * vec2(.82, 1.));
  float lamp = exp(-far * 1.35) * uRise;
  float angle = atan(p.x, p.y - heart.y);
  float rays = .55 + .9 * noise(vec2(angle * 7., now * 2.)) * noise(vec2(angle * 17. + 4., 9. - now * 3.));
  vec3 violet = vec3(.20, .035, .52), rose = vec3(.95, .13, .52);
  vec3 c = vec3(.010, .003, .026) + violet * body * body * (.09 + lamp * 1.15);
  c += rose * veil * lamp * .42 + mix(violet, rose, .55) * lamp * rays * .5;
  c += vec3(1.3, .62, .42) * exp(-far * far * 7.) * .5 * uRise;

  // The face comes and goes in it.
  vec2 lens = (drift - .5) * .10;
  vec2 q = p + lens - vec2(0, uEyes.y);
  float side = q.x < 0. ? -1. : 1.;
  vec2 eye = vec2(abs(q.x) - uEyes.x, q.y) / uEyes.z;
  float seen = exp(-pow(length((eye - vec2(.05, .1)) * vec2(.62, .74)), 4.));
  seen *= smoothstep(0., .35, uOpen);
  float hid = smoothstep(.40, .74, wisp + (smoke - .5) * .5) * (.72 + .2 * sin(uTime * .21));
  c = mix(c, face(eye, side) + c * .22, seen * .94 * (1. - hid * .75));
  // A wisp of the smoke is in front of it.
  c += mix(violet, rose, veil) * veil * seen * .10;

  // The ankh, its shadow in the smoke, and its light on it.
  vec2 s = p - vec2(uTurn.x * .1, -.03);
  float shade = min(abs(drop(s)), min(length(vec2(s.x - clamp(s.x, -${f(arms.long)}, ${f(arms.long)}), s.y - ${f(arms.y)})), length(vec2(s.x, s.y - clamp(s.y, -1.1, ${f(arms.y)})))));
  c *= 1. - .62 * exp(-pow(shade * 5.5, 2.));
  c += vec3(1., .40, .12) * exp(-shade * 6.) * .10 * uRise;
  vec4 gold = casting(p, px);
  c = mix(c, gold.rgb * mix(.25, 1., uRise), gold.a);

  // A star where the lamp catches it, as if through gauze.
  vec2 star = p - vec2(-.235 + uTurn.x * .1, .925);
  star *= spin(.2);
  float glint = (.55 + .45 * sin(uTime * .7)) * uRise;
  float l = length(star);
  float cross = exp(-abs(star.x) * 190. - abs(star.y) * 6.5) + exp(-abs(star.y) * 190. - abs(star.x) * 9.);
  c += vec3(1.5, 1.25, 1.2) * (cross * 1.1 + exp(-l * 34.) * .9 + exp(-l * 7.) * .12) * glint;

  // Its foot is lost in mist, where the words are.
  float low = smoothstep(.36, .10, gl_FragCoord.y / uSize.y + (wisp - .5) * .22);
  c = mix(c, violet * (.10 + .32 * veil) * (.4 + uRise * .6), low * .97);

  vec2 uv = gl_FragCoord.xy / uSize;
  c *= .25 + .75 * pow(clamp(16. * uv.x * (1. - uv.x) * (uv.y + .12) * (1.1 - uv.y), 0., 1.), .42);
  c = film(c * 1.12);
  // Down to the page's own color, and a grain like a sleeve's.
  c = mix(vec3(.0392, .0157, .0784), c, smoothstep(0., .16, uv.y));
  c += (hash(gl_FragCoord.xy + fract(uTime) * 61.) - .5) * .035;
  outColor = vec4(c, 1.);
}`;

const still = matchMedia('(prefers-reduced-motion: reduce)');
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Raises it, until the signal says the page is left. */
export function raiseAnkh(hero: HTMLElement, signal: AbortSignal) {
  const canvas = hero.querySelector('canvas')!;
  const frame = hero.querySelector<HTMLElement>('.sign')!;
  const drawn = stage(canvas, undefined, FRAGMENT);
  if (!drawn) return;
  const { gl, uniform } = drawn;
  const [uSize, uFrame, uEyes, uPointer, uGaze, uTurn, uOpen, uRise, uTime] = ['uSize', 'uFrame', 'uEyes', 'uPointer', 'uGaze', 'uTurn', 'uOpen', 'uRise', 'uTime'].map(uniform);

  let most = 1.5;
  /** The ankh's middle in the hero, and the CSS pixels in a unit. */
  const at = { x: 0, y: 0, unit: 1 };
  const eyes = { x: 0, y: 0 };
  const measure = () => {
    fit(canvas, most);
    const [h, s] = [hero.getBoundingClientRect(), frame.getBoundingClientRect()];
    at.unit = s.height / VIEW.h;
    at.x = s.left - h.left - VIEW.x * at.unit;
    at.y = s.top - h.top - VIEW.y * at.unit;
    const ratio = canvas.width / h.width;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uSize!, canvas.width, canvas.height);
    gl.uniform3f(uFrame!, at.x * ratio, (h.height - at.y) * ratio, at.unit * ratio);
    // Either side of the loop where there's room, and otherwise under the arms.
    const room = h.width / 2 / at.unit;
    if (room > 1.15) {
      const wide = Math.min(0.5, (room - 0.45) / 2.6);
      [eyes.x, eyes.y] = [0.47 + wide * 1.12, 0.46];
      gl.uniform3f(uEyes!, eyes.x, eyes.y, wide);
    } else {
      const wide = Math.min(0.27, (room - 0.1) / 2.35);
      [eyes.x, eyes.y] = [0.1 + wide * 1.08, -0.32];
      gl.uniform3f(uEyes!, eyes.x, eyes.y, wide);
    }
  };

  let pointer: { x: number; y: number } | undefined;
  let moved = -1e9;
  const light = { x: 0, y: 0 };
  const gaze = { x: 0, y: 0 };
  let visible = true;
  let [last, id, slow, shut, blink] = [0, 0, 0, 0, 6];
  const begun = performance.now();

  const draw = (now: number) => {
    id = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    // A machine that can't keep up gets fewer pixels, not fewer frames.
    if (now - last > 30 && now - last < 400) slow++;
    else slow = Math.max(0, slow - 0.5);
    if (slow > 20 && most > 0.5) {
      most *= 0.75;
      slow = 0;
      measure();
    }
    last = now;

    const age = still.matches ? 1e3 : (now - begun) / 1000;
    const time = still.matches ? 12 : now / 1000;
    // Left alone, the light sways and the eyes look at whoever is there.
    const idle = still.matches || now - moved > 5000 || !pointer;
    const goal = idle ? { x: Math.sin(time * 0.3) * 0.5, y: 0.2 } : pointer!;
    const follow = 1 - Math.exp(-dt * 2.6);
    light.x += (goal.x - light.x) * follow;
    light.y += (goal.y - light.y) * follow;
    const [dx, dy] = idle ? [0, 0] : [pointer!.x, pointer!.y - eyes.y];
    const l = Math.hypot(dx, dy) + 0.7;
    const quick = 1 - Math.exp(-dt * 7);
    gaze.x += (dx / l - gaze.x) * quick;
    gaze.y += (dy / l - gaze.y) * quick;
    blink -= dt;
    if (blink < -0.14) blink = 4 + Math.random() * 6;
    shut += ((blink < 0 && !still.matches ? 1 : 0) - shut) * (1 - Math.exp(-dt * (blink < 0 ? 30 : 11)));

    gl.uniform2f(uPointer!, Math.max(-1.5, Math.min(1.5, light.x)), Math.max(-1.5, Math.min(1.5, light.y)));
    gl.uniform2f(uGaze!, gaze.x, gaze.y);
    gl.uniform2f(uTurn!, still.matches ? 0.22 : Math.sin(time * 0.35) * 0.3 + light.x * 0.1, light.y * 0.05);
    gl.uniform1f(uRise!, ease(age / 2.4));
    gl.uniform1f(uOpen!, ease((age - 1.6) / 2.6) * (1 - shut));
    gl.uniform1f(uTime!, time);
    drawn.draw();
    hero.dataset.lit = '';
    if (visible && !document.hidden && !still.matches) wake();
  };
  function wake() {
    if (visible) id ||= requestAnimationFrame(draw);
  }

  measure();
  addEventListener('pointermove', (e) => {
    const h = hero.getBoundingClientRect();
    pointer = { x: (e.clientX - h.left - at.x) / at.unit, y: (h.top + at.y - e.clientY) / at.unit };
    moved = performance.now();
  }, { passive: true, signal });
  const resized = new ResizeObserver(() => {
    measure();
    wake();
  });
  const seen = new IntersectionObserver(([e]) => {
    visible = e!.isIntersecting;
    wake();
  });
  resized.observe(hero);
  seen.observe(hero);
  document.addEventListener('visibilitychange', wake, { signal });
  still.addEventListener('change', wake, { signal });
  canvas.addEventListener('webglcontextlost', () => {
    visible = false;
    delete hero.dataset.lit;
  });
  signal.addEventListener('abort', () => {
    visible = false;
    cancelAnimationFrame(id);
    resized.disconnect();
    seen.disconnect();
    drawn.close();
  });
  wake();
}
