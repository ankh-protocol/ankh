// The homepage's ankh: cut in gold, turning a little, and lit from the pointer.
// Its loop is a door, and what comes out of it, realm after realm, is in
// scripts/realms.ts. Without WebGL the page keeps its SVG.

import { FORM, VIEW } from '../art/ankh';
import { CARVED } from '../glyphs';
import { goldwork } from './goldwork';
import { fit, stage } from './inlay';
import { REALMS } from './realms';

const { loop, arms, stem, deep, bevel, boss } = FORM;
const f = (x: number) => x.toFixed(4);

const FRAGMENT = `
uniform vec2 uSize;     // the canvas, in its own pixels
uniform vec3 uFrame;    // where the ankh's middle is on it, and the pixels in a unit
uniform vec2 uPointer;  // where the pointer is, in units
uniform vec2 uTurn;     // how the ankh is turned
uniform float uDoors;    // how many realms have come, and how far the next has
uniform float uRise;     // how much of the light there is
uniform float uBurst;    // seconds since it last broke out
uniform sampler2D uRelief, uStones;
float gPixel;           // a pixel, in the units of whatever is being painted
vec4 work(vec2 p, float lod) {
  vec2 uv = vec2(p.x - (${f(VIEW.x)}), ${f(-VIEW.y)} - p.y) / vec2(${f(VIEW.w)}, ${f(VIEW.h)});
  return vec4(textureLod(uStones, uv, lod).rgb, textureLod(uRelief, uv, lod).r);
}
${REALMS}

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
/** A bar with a flat face and its edges cut away, by how far across and how deep. */
float bar(float across, float z, float wide) {
  float a = abs(across) - wide, d = abs(z) - ${f(deep)};
  return max(max(a, d), (a + d + ${f(bevel)}) * .7071);
}
/** A limb of it: a bar that widens to a cut end. */
float limb(float along, float across, float z, float from, float to, float len) {
  float t = clamp(along / len, 0., 1.);
  return max(max(bar(across, z, mix(from, to, t * t)), bar(along, z, len)), -along - .02);
}
/** The nearer of two, run together where they meet as if they'd been cast in one. */
float fuse(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float form(vec3 p) {
  float d = bar(drop(p.xy), p.z, ${f(loop.wide)} * (.72 + .28 * smoothstep(.1, .7, p.y)));
  float y = p.y - ${f(arms.y)};
  d = fuse(d, limb(abs(p.x), y, p.z, ${f(arms.from)}, ${f(arms.to)}, ${f(arms.long)}), .008);
  d = fuse(d, limb(-y, p.x, p.z, ${f(stem.from)}, ${f(stem.to)}, ${f(stem.long)}), .008);
  // A sun over the crossing, where all of them meet: a round stone in a setting.
  float across = length(vec2(p.x, y));
  float setting = bar(across, p.z, ${f(boss)} + .0) - .012;
  float sun = (length(vec3(p.x, y, p.z * .62)) - ${f(boss * 0.86)}) * .8;
  return min(d, min(setting, sun));
}
/** What the gold has to reflect: a dark studio with hard-edged lamps, and the realm it's in. */
vec3 studio(vec3 r, vec3 glow) {
  vec3 c = vec3(.012) + vec3(.42) * pow(smoothstep(-.2, 1., r.y), 2.) + vec3(.34, .22, .16) * smoothstep(-.35, -.95, r.y);
  float a = atan(r.x, r.z);
  float lamp = a - (-.85 + uPointer.x * .4);
  c += vec3(3.2) * smoothstep(.27, .22, abs(lamp)) * smoothstep(-.75, -.1, r.y);
  c += vec3(.75) * exp(-pow(lamp * 2.1, 2.));
  c += vec3(2.4) * smoothstep(.05, .035, abs(lamp - .46));
  c += vec3(1.5) * smoothstep(.09, .06, abs(a - 1.05)) * smoothstep(-.5, .2, r.y);
  c += vec3(2.6) * smoothstep(.60, .64, r.y + uPointer.y * .12) * smoothstep(.93, .80, r.y);
  c *= smoothstep(.0, .05, abs(r.y + .10)) * .75 + .25;
  // The realm it's in, a little, from the right and below.
  c += glow * (smoothstep(.45, 1., r.x) * .22 + smoothstep(-.5, -.95, r.y) * .14);
  return c;
}
/** The ankh along a ray through p, and how much of the pixel it covers. */
vec4 casting(vec2 p, float px, vec3 glow) {
  if (abs(p.x) > .85 || abs(p.y) > 1.3) return vec4(0);
  vec3 from = vec3(0, 0, 7), way = normalize(vec3(p, 0) - from);
  from.yz *= spin(uTurn.y); way.yz *= spin(uTurn.y);
  from.xz *= spin(uTurn.x); way.xz *= spin(uTurn.x);
  float t = 6.3, near = 1e3, at = t;
  for (int i = 0; i < 80; i++) {
    float d = form(from + way * t);
    if (d < near) { near = d; at = t; }
    if (d < .00012 || t > 7.8) break;
    t += max(d * .85, .00012);
  }
  float cover = 1. - smoothstep(px * .2, px * 1.3, near);
  if (cover <= 0.) return vec4(0);
  vec3 q = from + way * at;
  vec2 e = vec2(.0012, -.0012);
  vec3 n = normalize(e.xyy * form(q + e.xyy) + e.yyx * form(q + e.yyx) + e.yxy * form(q + e.yxy) + e.xxx * form(q + e.xxx));
  // The work on its face, and beaten gold between.
  vec2 mid = q.xy - vec2(0, ${f(arms.y)});
  float core = length(mid), lod = max(log2(px * 2. * 1100.), 0.);
  float face = smoothstep(.8, .97, n.z) * smoothstep(${f(boss + 0.012)}, ${f(boss + 0.016)}, core);
  vec4 w = work(q.xy, lod);
  const vec2 s = vec2(.0014, 0);
  vec2 slope = vec2(work(q.xy + s, lod).a - work(q.xy - s, lod).a, work(q.xy + s.yx, lod).a - work(q.xy - s.yx, lod).a) / (2. * s.x);
  n.xy -= slope * .0085 * face;
  float stone = smoothstep(.03, .22, max(w.r, max(w.g, w.b))) * face;
  n = normalize(n + vec3(q.x * .5 + sin(q.y * 2.6 + .6) * .12, (q.y - .1) * .34, 0) + (vec3(noise(q.xy * 60.), noise(q.yx * 60. + 9.), .5) - .5) * .05 * (1. - stone));
  vec3 r = reflect(way, n);
  // Back to where the lamps are.
  r.xz *= spin(-uTurn.x); r.yz *= spin(-uTurn.y);
  float rim = pow(1. - max(dot(n, -way), 0.), 4.);
  vec3 tint = mix(vec3(1., .56, .11), vec3(1., .86, .6), rim);
  vec3 c = tint * studio(r, glow) * .72 + vec3(.075, .022, .001);
  // What's cut is in shadow, and grains stand out of it.
  c *= mix(1., mix(.22, 1.22, smoothstep(.12, .9, w.a)), face);
  if (stone > 0.) {
    vec3 hue = pow(w.rgb, vec3(2.2));
    float vein = fbm(q.xy * 46.);
    float lit = max(dot(n, normalize(vec3(-.5 + uPointer.x * .5, .65, .75))), 0.);
    vec3 gem = hue * (.45 + .9 * vein) * (.35 + 1.9 * lit + .5 * uRise);
    gem += vec3(1., .62, .2) * smoothstep(.74, .8, noise(q.xy * 210.)) * smoothstep(.05, .2, hue.b - hue.r) * .5;
    gem += studio(r, glow) * (.05 + .3 * rim);
    c = mix(c, gem, stone);
  }
  // The sun: fire under crystal, in a ring of grains.
  if (core < ${f(boss + 0.012)} && n.z > -.2) {
    float turn = atan(mid.x, mid.y), k = core / ${f(boss * 0.8)};
    vec2 g = vec2(fract(turn * 40. / 6.28318) - .5, (core - ${f(boss * 0.93)}) / .0145);
    float bead = 1. - smoothstep(.25, .5, length(g * vec2(1., .9)));
    vec3 ring = vec3(1., .56, .11) * (.18 + 1.7 * bead * (.45 + .55 * dot(normalize(vec3(g, .5)), normalize(vec3(-.5, .7, .6)))));
    float fire = fbm(vec2(turn * 3.2 + sin(k * 6. - uTime * .3), k * 2.6 - uTime * .35));
    float spokes = .6 + .4 * cos(turn * 16.) * smoothstep(.2, .7, k);
    vec3 heart = mix(vec3(3.6, 2.7, 1.5), vec3(2.3, .72, .06), smoothstep(.1, .85, k + (fire - .5) * .5)) * (.55 + .75 * fire) * spokes;
    heart *= mix(1., .35, smoothstep(.72, 1., k)) * (.35 + 1.1 * uRise);
    heart += studio(r, glow) * .16;
    c = mix(heart, ring, smoothstep(.97, 1., k));
  }
  return vec4(c, cover);
}

void main() {
  float unit = uFrame.z, px = 1. / unit;
  vec2 p = (gl_FragCoord.xy - uFrame.xy) * px;
  vec2 v = p - vec2(0, ${f(loop.y + loop.h)});
  float far = door(v), out_ = length(v);
  // What broke out goes over everything as a ring, and bends what it passes.
  float front = uBurst * 2.1 + .1;
  float wave = exp(-pow((out_ - front) * 6., 2.)) * exp(-uBurst * .75);
  float flash = exp(-uBurst * 1.5);
  vec3 c = beyond(v * (1. - wave * .16), uDoors, uPointer, px);

  // The glory: everything near it is turned to gold, and rays go out, each its own length.
  float swell = 1. + .45 * exp(-fract(uDoors - 1.21) * 4.) * smoothstep(0., .06, fract(uDoors - 1.21)) + flash * 2.2;
  float angle = atan(v.x, v.y) / 6.28318, near = exp(-out_ * 1.05);
  vec3 gilt = vec3(1.75, .92, .20);
  c = mix(c, dot(c, vec3(.35, .5, .15)) * gilt * 1.25 + gilt * .10, clamp(near * .80 * swell, 0., .72));
  float rays = 0.;
  for (int i = 0; i < 3; i++) {
    float many = i == 0 ? 24. : i == 1 ? 60. : 132.;
    float slot = (angle + uTime * (i == 1 ? -.0022 : .0016)) * many, id = mod(floor(slot), many);
    float len = (.75 + 1.6 * hash(vec2(id, many))) * (i == 0 ? 1.25 : 1.) * (.8 + .2 * swell);
    float f = abs(fract(slot) - .5) * 2.;
    float thin = 1. - smoothstep(.30, .62, f + out_ * .10);
    rays += thin * pow(max(1. - out_ / len, 0.), 1.3) * (.65 + .35 * sin(uTime * .8 + id * 2.4)) * (i == 0 ? .55 : i == 1 ? .42 : .30);
  }
  c += gilt * rays * .85 * swell;
  c += vec3(2.4, 1.45, .45) * exp(-out_ * 4.2) * .55 * swell;
  // Rings of fine light round it, as round a saint.
  for (int i = 0; i < 2; i++) {
    float R = i == 0 ? .66 : .71;
    c += vec3(2.6, 1.6, .6) * (exp(-abs(out_ - R) * 260.) * .8 + exp(-abs(out_ - R) * 28.) * .10) * min(swell, 2.);
  }
  float pearl = abs(fract(angle * 90.) - .5) / 90. * 6.28318 * .685;
  c += vec3(2.6, 1.8, .8) * smoothstep(.0095, .004, length(vec2(pearl, out_ - .685))) * min(swell, 2.);
  c += vec3(3.4, 2.3, 1.) * (wave * 1.3 + flash * exp(-out_ * .9) * 1.5);
  // Where doors are too small to tell apart, there's only light.
  c = mix(c, vec3(4.2, 3.3, 2.), exp(-far * far * 700.));

  // The ankh stands clear of it: a thin shade round it, and then itself.
  vec2 s = p - vec2(uTurn.x * .06, -.02);
  float shade = min(abs(drop(s)), min(length(vec2(s.x - clamp(s.x, -${f(arms.long)}, ${f(arms.long)}), s.y - ${f(arms.y)})), length(vec2(s.x, s.y - clamp(s.y, ${f(arms.y - stem.long)}, ${f(arms.y)})))));
  c *= 1. - .5 * exp(-pow(shade * 5.5, 2.));
  vec3 glow = thrown(floor(uDoors - log(.9 / .03) / NEST));
  // Four rays in a pixel, for a clean edge.
  vec4 gold = vec4(0);
  if (abs(p.x) < .85 && abs(p.y) < 1.3) {
    for (int i = 0; i < 4; i++) {
      vec2 o = (i == 0 ? vec2(.125, .375) : i == 1 ? vec2(.375, -.125) : i == 2 ? vec2(-.125, -.375) : vec2(-.375, .125)) * px;
      vec4 g = casting(p + o, px * .5, glow);
      gold += vec4(film(g.rgb * (.10 + .90 * uRise) * (1. + flash * .5)) * g.a, g.a) * .25;
      // Nothing near: the other rays would miss too.
      if (i == 0 && g.a <= 0. && shade > .2) break;
    }
  }

  vec2 uv = gl_FragCoord.xy / uSize;
  // Dark at the foot of the page, where the words are, and under the menu.
  c *= mix(.05, 1., smoothstep(.06, .34, uv.y)) * mix(1., .22, smoothstep(.84, .98, uv.y));
  // Film takes the color out of what's bright, so it's put back.
  c = film(c * .46 * uRise);
  c = clamp(mix(vec3(dot(c, vec3(.3, .6, .1))), c, 1.42), 0., 1.);
  c = mix(vec3(.0392, .0157, .0784), c, smoothstep(0., .14, uv.y));
  c = c * (1. - gold.a) + gold.rgb;

  // A star where a lamp catches it.
  vec2 star = p - vec2(-.262 + uTurn.x * .1, .955);
  star *= spin(.2);
  float glint = (.5 + .5 * sin(uTime * .9) + flash) * uRise;
  c += vec3(1., .93, .8) * (exp(-abs(star.x) * 230. - abs(star.y) * 8.) + exp(-abs(star.y) * 230. - abs(star.x) * 11.) + exp(-length(star) * 42.) * .8) * glint;
  outColor = vec4(c, 1.);
}`;

const still = matchMedia('(prefers-reduced-motion: reduce)');
/** Seconds from one realm to the next. */
const PASSAGE = 7;
/** Seconds of dark before the light first breaks out. */
const DARK = 1.3;
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Raises it, until the signal says the page is left. */
export async function raiseAnkh(hero: HTMLElement, signal: AbortSignal) {
  const canvas = hero.querySelector('canvas')!;
  const frame = hero.querySelector<HTMLElement>('.sign')!;
  const drawn = stage(canvas, undefined, FRAGMENT);
  if (!drawn) return;
  const { gl, uniform } = drawn;
  const [uSize, uFrame, uPointer, uTurn, uDoors, uRise, uBurst, uTime] = ['uSize', 'uFrame', 'uPointer', 'uTurn', 'uDoors', 'uRise', 'uBurst', 'uTime'].map(uniform);

  const lay = () => {
    const { relief, stones } = goldwork();
    for (const [i, name, canvas] of [[0, 'uRelief', relief], [1, 'uStones', stones]] as const) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.uniform1i(uniform(name), i);
    }
  };
  // The signs are cut with the site's font, so nothing is until it's here.
  await document.fonts.load('40px Hieroglyphs', CARVED.join('')).catch(() => {});
  if (signal.aborted) return drawn.close();
  lay();

  let most = 2;
  /** The ankh's middle in the hero, and the CSS pixels in a unit. */
  const at = { x: 0, y: 0, unit: 1 };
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
  };

  let pointer: { x: number; y: number } | undefined;
  let moved = -1e9;
  const light = { x: 0, y: 0 };
  let visible = true;
  let [last, id, slow] = [0, 0, 0];
  const begun = performance.now();
  let burst = begun + DARK * 1000;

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
    // Left alone, the light sways.
    const idle = still.matches || now - moved > 5000 || !pointer;
    const goal = idle ? { x: Math.sin(time * 0.3) * 0.5, y: 0.2 } : pointer!;
    const follow = 1 - Math.exp(-dt * 2.6);
    light.x += (goal.x - light.x) * follow;
    light.y += (goal.y - light.y) * follow;

    gl.uniform2f(uPointer!, Math.max(-1.5, Math.min(1.5, light.x)), Math.max(-1.5, Math.min(1.5, light.y)));
    gl.uniform2f(uTurn!, still.matches ? 0.22 : Math.sin(time * 0.35) * 0.3 + light.x * 0.1, light.y * 0.05);
    gl.uniform1f(uRise!, age < DARK ? 0.05 * ease(age / DARK) : 0.05 + 0.95 * ease((age - DARK) / 0.35));
    gl.uniform1f(uDoors!, still.matches ? 2.62 : 2.5 + age / PASSAGE);
    gl.uniform1f(uBurst!, still.matches || age < DARK ? 60 : (now - burst) / 1000);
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
  // It answers when it's touched, but never so often that it flickers.
  hero.addEventListener('pointerdown', (e) => {
    const now = performance.now();
    if (now - burst > 1500 && !(e.target as Element).closest('a')) burst = now;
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
