// The homepage's ankh: one piece of polished gold, turning a little, before a
// glory of light. Its loop is a door, and the realms that come out of it are in
// scripts/realms.ts, drawn first on a picture of their own; the ankh is over it,
// and has it in its gold. It begins in the dark, and then the light breaks out.
// Without WebGL the page keeps its SVG.

import { FORM, VIEW } from '../art/ankh';
import { fit, program, stage } from './inlay';
import { LIGHT, REALMS, lattice, signs } from './realms';

const { loop, arms, stem, deep, bevel, boss } = FORM;
const f = (x: number) => x.toFixed(4);

/** What the ankh is made of, as distances in GLSL: its loop, and bars with their edges cut away. */
export const LIMBS = `/** How far a point is from the outline of the loop. */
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
}`;

const FRAGMENT = `
uniform sampler2D uScene;
uniform vec2 uSize;     // the canvas, in its own pixels
uniform vec3 uFrame;    // where the ankh's middle is on it, and the pixels in a unit
uniform vec2 uPointer;  // where the pointer's light is, in units
uniform vec2 uTurn;     // how the ankh is turned
uniform float uRise;    // how much of the light there is
uniform float uBurst;   // seconds since it last broke out
uniform float uDoors;
uniform vec4 uRings;    // seconds since each of the last blasts of light was thrown
${LIGHT}
mat2 spin(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec3 scene(vec2 uv, float lod) { return light(textureLod(uScene, uv, lod).rgb); }

${LIMBS}
float form(vec3 p) {
  float d = bar(drop(p.xy), p.z, ${f(loop.wide)} * (.72 + .28 * smoothstep(.1, .7, p.y)));
  float y = p.y - ${f(arms.y)};
  d = min(d, limb(abs(p.x), y, p.z, ${f(arms.from)}, ${f(arms.to)}, ${f(arms.long)}));
  d = min(d, limb(-y, p.x, p.z, ${f(stem.from)}, ${f(stem.to)}, ${f(stem.long)}));
  // A plain round over the crossing, where all of them meet.
  return min(d, bar(length(vec2(p.x, y)), p.z, ${f(boss)}) - .012);
}
/** What the gold has to reflect: soft lamps in a dark room, and the realm it's in. */
vec3 studio(vec3 r, vec2 uv) {
  float a = atan(r.x, r.z), lamp = a - (-.85 + uPointer.x * .4);
  vec3 c = vec3(.02) + vec3(.40) * pow(smoothstep(-.2, 1., r.y), 2.);
  c += vec3(2.7, 2.5, 2.2) * smoothstep(.34, .16, abs(lamp)) * smoothstep(-.8, .1, r.y);
  c += vec3(2.1, 1.9, 1.6) * smoothstep(.52, .70, r.y + uPointer.y * .12) * smoothstep(1., .8, r.y);
  c += vec3(1.) * smoothstep(.12, .04, abs(a - 1.05)) * smoothstep(-.5, .3, r.y);
  return c + scene(clamp(uv + r.xy * vec2(.30, .36), .03, .97), 4.) * .32;
}
/** The ankh along a ray through p, and how much of the pixel it covers. */
vec4 casting(vec2 p, float px, vec2 uv) {
  vec3 from = vec3(0, 0, 7), way = normalize(vec3(p, 0) - from);
  from.yz *= spin(uTurn.y); way.yz *= spin(uTurn.y);
  from.xz *= spin(uTurn.x); way.xz *= spin(uTurn.x);
  float t = 6.3, near = 1e3, at = t;
  for (int i = 0; i < 80; i++) {
    float d = form(from + way * t);
    if (d < near) { near = d; at = t; }
    if (d < .00012 || t > 7.8) break;
    t += max(d * .9, .00012);
  }
  float cover = 1. - smoothstep(px * .2, px * 1.3, near);
  if (cover <= 0.) return vec4(0, 0, 0, near > px * 6. ? -1. : 0.);
  vec3 q = from + way * at;
  // Wide enough that an edge is polished, and catches the light.
  vec2 e = vec2(.0030, -.0030);
  vec3 n = normalize(e.xyy * form(q + e.xyy) + e.yyx * form(q + e.yyx) + e.yxy * form(q + e.yxy) + e.xxx * form(q + e.xxx));
  // Its faces are a little hollow, so what they reflect sweeps along them.
  n = normalize(n + vec3(q.x * .55 + sin(q.y * 2.6 + .6) * .14, (q.y - .1) * .38, 0) + (vec3(noise(q.xy * 3.1), noise(q.yx * 3.1 + 9.), .5) - .5) * .05);
  vec3 r = reflect(way, n);
  r.xz *= spin(-uTurn.x); r.yz *= spin(-uTurn.y);
  float rim = pow(1. - max(dot(n, -way), 0.), 4.);
  vec3 c = mix(vec3(1., .57, .16), vec3(1., .88, .68), rim) * studio(r, uv) * .80 + vec3(.035, .012, .001);
  // The sun is behind it, and comes round the inside of the loop.
  float inside = exp(-max(length(q.xy - vec2(0, ${f(loop.y + loop.h)})) - ${f(loop.r - loop.wide)}, 0.) * 16.);
  c += vec3(2.6, 1.35, .35) * inside * (.25 + .75 * smoothstep(.95, .3, abs(n.z))) * uRise;
  return vec4(c, cover);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float px = 1. / uFrame.z;
  vec2 p = (gl_FragCoord.xy - uFrame.xy) * px, heart = vec2(0, ${f(loop.y + loop.h)}), v = p - heart;
  float far = length(v), flash = exp(-uBurst * 1.25);
  // The realms are drawn with fewer pixels than the page has, and sharpened for it.
  vec3 c = scene(uv, 0.);
  c = max(c + (c - scene(uv, 1.3)) * .45, c * .5);

  // Light that's bright enough goes out through the air in shafts.
  vec2 to = (uFrame.xy + heart * uFrame.z) / uSize - uv;
  vec3 shafts = vec3(0);
  float start = hash(gl_FragCoord.xy + fract(uTime) * 17.);
  for (int i = 0; i < 10; i++) {
    float t = (float(i) + start) / 10.;
    shafts += max(scene(uv + to * t * .94, 2.5) - .75, 0.) * (.25 + t);
  }
  c += min(shafts / 10., 3.) * .34;
  // And what's near it is gold.
  vec3 gilt = vec3(1.65, .92, .30);
  c = mix(c, dot(c, vec3(.3, .55, .15)) * gilt, .30 * exp(-far * 2.));
  // The glory: rays of gold, each its own length, soft at their sides.
  float angle = atan(v.x, v.y) / 6.28318, rays = 0.;
  float swell = 1. + .5 * exp(-fract(uDoors - 1.21) * 4.) * smoothstep(0., .06, fract(uDoors - 1.21));
  for (int i = 0; i < 2; i++) {
    float many = i == 0 ? 26. : 70., slot = (angle + uTime * (i == 0 ? .0018 : -.0024)) * many, id = mod(floor(slot), many);
    float len = .6 + 1.5 * hash(vec2(id, many)), side = abs(fract(slot) - .5) * 2.;
    rays += (1. - smoothstep(.0, .95, side)) * pow(max(1. - far / len, 0.), 1.7) * (.7 + .3 * sin(uTime * .6 + id * 2.4)) * (i == 0 ? .6 : .4);
  }
  c += gilt * rays * .62 * swell;
  c += gilt * (.62 * exp(-far * 3.2) + .10 * exp(-far * 1.1)) * (1. + flash * 3.);
  // The light in the loop never goes out, whatever is passing before it.
  c += vec3(6., 4.4, 2.3) * exp(-far * far * 240.) + vec3(1.9, 1.05, .34) * exp(-far * 8.) * .6;
  // A blast of light, thrown from the loop: wide, slow and soft.
  float touched = 0.;
  for (int i = 0; i < 4; i++) {
    float t = uRings[i], start = smoothstep(0., .35, t), wide = .07 + .15 * t, left = (far - .10 - 3.6 * (1. - exp(-t * .52))) / wide, fade = start * exp(-t * .62);
    c += (vec3(3.6, 2.4, 1.15) * exp(-left * left * 2.2) + vec3(1.8, 1.0, .36) * exp(-abs(left) * (left > 0. ? 1.3 : .55)) * .55) * fade;
    c += vec3(3.4, 2.4, 1.2) * exp(-far * mix(5., 2.2, min(t, 1.))) * start * exp(-t * 1.1);
    touched += start * exp(-t * 1.1);
  }
  // When it breaks out it's everywhere, and then draws back.
  c += vec3(4.2, 2.9, 1.5) * flash * exp(-far * mix(.25, 2.2, clamp(uBurst * .7, 0., 1.)));
  c *= uRise;
  c += vec3(3.4, 2.2, .9) * exp(-far * 34.) * (1. - uRise);

  // A soft shade behind the stem, so that it stands clear of what's as gold as it is.
  float stem = length(vec2(p.x, p.y - clamp(p.y, ${f(arms.y - stem.long)}, -.25)));
  c *= 1. - .55 * exp(-stem * stem * 14.) * uRise;

  // Dark at the foot of the page, where the words are, and under the menu.
  c *= mix(.10, 1., smoothstep(.05, .34, uv.y)) * mix(1., .42, smoothstep(.84, 1., uv.y));
  c *= 1. - .32 * dot(uv - .5, uv - .5) * 2.;
  c = film(c * .46);
  c = mix(c, c * c * (3. - 2. * c), .45);
  c = clamp(mix(vec3(dot(c, vec3(.3, .6, .1))), c, 1.22), 0., 1.);
  c = mix(vec3(.0392, .0157, .0784), c, smoothstep(0., .14, uv.y));

  // Four rays in a pixel, for a clean edge.
  if (abs(p.x) < .85 && abs(p.y) < 1.3) {
    vec4 gold = vec4(0);
    for (int i = 0; i < 4; i++) {
      vec2 o = (i == 0 ? vec2(.125, .375) : i == 1 ? vec2(.375, -.125) : i == 2 ? vec2(-.125, -.375) : vec2(-.375, .125)) * px;
      vec4 g = casting(p + o, px * .5, uv);
      // Nowhere near it, so the others aren't either.
      if (g.a < 0.) break;
      gold += vec4(film(g.rgb * (.06 + .94 * uRise) * (1. + flash * .6 + touched * .5)) * g.a, g.a) * .25;
    }
    c = c * (1. - gold.a) + gold.rgb;
  }
  // The light spills over the gold, as it does in a lens.
  c += vec3(.55, .32, .12) * exp(-far * 4.2) * uRise * (.35 + flash) * (1. - c);
  c += (hash(gl_FragCoord.xy + fract(uTime) * 61.) - .5) * .022;
  outColor = vec4(c, 1.);
}`;

const still = matchMedia('(prefers-reduced-motion: reduce)');
/** The most pixels the realms are drawn with. */
const PIXELS = 1.15e6;
/** Seconds from one realm to the next. */
const PASSAGE = 9;
/** Seconds of dark before the light first breaks out. */
const DARK = 1.3;
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Raises it, until the signal says the page is left. */
export function raiseAnkh(hero: HTMLElement, signal: AbortSignal) {
  const canvas = hero.querySelector('canvas')!;
  const frame = hero.querySelector<HTMLElement>('.sign')!;
  const drawn = stage(canvas, undefined, FRAGMENT);
  if (!drawn) return void (hero.dataset.flat = '');
  const { gl } = drawn;
  const realms = program(gl, REALMS);
  if (!realms) return void (hero.dataset.flat = '');
  const names = ['uSize', 'uFrame', 'uPointer', 'uTurn', 'uRise', 'uBurst', 'uRings', 'uTime', 'uDoors', 'uScene', 'uSigns', 'uLattice'] as const;
  const places = (p: WebGLProgram) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)])) as Record<(typeof names)[number], WebGLUniformLocation | null>;
  const [front, back] = [places(drawn.program), places(realms)];

  const [picture, carved, target] = [gl.createTexture(), gl.createTexture(), gl.createFramebuffer()];
  gl.activeTexture(gl.TEXTURE2);
  lattice(gl);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, carved);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  // They're cut with the site's font, so not until it's here.
  void signs().then((drawing) => {
    if (signal.aborted) return;
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, drawing);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.activeTexture(gl.TEXTURE0);
    wake();
  });
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, picture);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);

  /** The pixels of the realms' picture beside those of the canvas, across. */
  let share = 1;
  const size = { w: 0, h: 0 };
  /** The ankh's middle in the hero, and the CSS pixels in a unit. */
  const at = { x: 0, y: 0, unit: 1 };
  const measure = () => {
    fit(canvas, Math.min(1.5, 2600 / hero.clientWidth));
    const [h, s] = [hero.getBoundingClientRect(), frame.getBoundingClientRect()];
    at.unit = s.height / VIEW.h;
    at.x = s.left - h.left - VIEW.x * at.unit;
    at.y = s.top - h.top - VIEW.y * at.unit;
    const ratio = canvas.width / h.width;
    gl.useProgram(drawn.program);
    gl.uniform2f(front.uSize, canvas.width, canvas.height);
    gl.uniform3f(front.uFrame, at.x * ratio, (h.height - at.y) * ratio, at.unit * ratio);
    gl.uniform1i(front.uScene, 0);
    const small = Math.min(1, Math.sqrt(PIXELS / (canvas.width * canvas.height))) * share;
    [size.w, size.h] = [Math.max(1, Math.round(canvas.width * small)), Math.max(1, Math.round(canvas.height * small))];
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB10_A2, size.w, size.h, 0, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
    gl.useProgram(realms);
    gl.uniform3f(back.uFrame, at.x * ratio * small, (h.height - at.y + (loop.y + loop.h) * at.unit) * ratio * small, at.unit * ratio * small);
    gl.uniform1i(back.uSigns, 1);
    gl.uniform1i(back.uLattice, 2);
  };

  let pointer: { x: number; y: number } | undefined;
  let moved = -1e9;
  const lamp = { x: 0, y: 0 };
  let visible = true;
  let [last, id, slow, quick, patience] = [0, 0, 0, 0, 600];
  const begun = performance.now();
  const burst = begun + DARK * 1000;
  /** When each of the last blasts was thrown: the first with the light itself. */
  const rings = [burst, -1e6, -1e6, -1e6];

  const draw = (now: number) => {
    id = 0;
    // Sixty frames in a second are enough, on a screen that could show twice as many.
    if (now - last < 9) return wake();
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    // A machine that can't keep up gets fewer pixels, not fewer frames, and has them
    // back when it can. The first frames are slow on any, and say nothing.
    if (now - begun > 2500 && now - last < 400) {
      const late = now - last > 20;
      slow = late ? slow + 1 : Math.max(0, slow - 0.15);
      quick = late ? 0 : quick + 1;
      if (slow > 12 && share > 0.5) {
        share = Math.max(0.5, share * 0.84);
        // Each time that it was too much, it's longer until it's tried again.
        patience *= 1.6;
        [slow, quick] = [0, 0];
        measure();
      } else if (quick > patience && share < 1) {
        share = Math.min(1, share / 0.84);
        [slow, quick] = [0, 0];
        measure();
      }
    }
    last = now;

    const age = still.matches ? 1e3 : (now - begun) / 1000;
    const time = still.matches ? 12 : age + 20;
    // Left alone, the light sways.
    const goal = still.matches || now - moved > 5000 || !pointer ? { x: Math.sin(time * 0.3) * 0.5, y: 0.2 } : pointer;
    const follow = 1 - Math.exp(-dt * 2.6);
    lamp.x += (goal.x - lamp.x) * follow;
    lamp.y += (goal.y - lamp.y) * follow;
    const [x, y] = [lamp.x, lamp.y].map((k) => Math.max(-1.5, Math.min(1.5, k))) as [number, number];

    gl.useProgram(realms);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, size.w, size.h);
    gl.uniform1f(back.uTime, time);
    const doors = still.matches ? 2.62 : 2.45 + Math.max(0, age - DARK) / PASSAGE;
    gl.uniform1f(back.uDoors, doors);
    drawn.draw();
    gl.generateMipmap(gl.TEXTURE_2D);

    gl.useProgram(drawn.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(front.uPointer, x, y);
    gl.uniform2f(front.uTurn, still.matches ? 0.22 : Math.sin(time * 0.35) * 0.3 , 0);
    gl.uniform1f(front.uRise, age < DARK ? 0.03 * ease(age / DARK) : 0.03 + 0.97 * ease((age - DARK) / 0.4));
    gl.uniform1f(front.uBurst, still.matches || age < DARK ? 60 : (now - burst) / 1000);
    gl.uniform4fv(front.uRings, rings.map((t) => (still.matches || now < t ? 60 : (now - t) / 1000)));
    gl.uniform1f(front.uTime, time);
    gl.uniform1f(front.uDoors, doors);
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
  // It throws a blast of light when it's touched.
  hero.addEventListener('pointerdown', (e) => {
    const now = performance.now();
    if (now < burst || now - Math.max(...rings) < 450 || (e.target as Element).closest('a')) return;
    rings.pop();
    rings.unshift(now);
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
    hero.dataset.flat = '';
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
