// The realms behind the homepage's ankh. Its loop is a door: each realm begins as
// small as a point in it, in the loop's own shape and ringed with fire, and grows
// until it's all there is, by when the next is coming through. So there's always
// one in another, without end. Each is painted by a function of a point (0 in the
// middle of the door, about 1.5 at the edge of the page, y upwards) and the time.
// The light is always in the middle, what's far is lost in haze, and nothing has
// an outline. scripts/ankh.ts draws this on a picture of its own, and lights the
// page by it.

import { FORM } from '../art/ankh';
import { CARVED } from '../glyphs';
import { INLAY } from './inlay';

const { h, r, tip } = FORM.loop;
const down = (r - tip) / h;

const PAINTERS = ['desert', 'sea', 'bloom', 'north', 'storm', 'cosmos'];

/** The light in a pixel is stored as its root, so what's dark keeps its shades. */
export const LIGHT = `
const float BRIGHTEST = 9.;
vec3 store(vec3 c) { return sqrt(clamp(c / BRIGHTEST, 0., 1.)); }
vec3 light(vec3 c) { return c * c * BRIGHTEST; }`;

/** The signs cut down the storm's obelisks, as a picture to be laid on them. */
export async function signs(): Promise<HTMLCanvasElement> {
  await document.fonts.load('40px Hieroglyphs', CARVED.join('')).catch(() => {});
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [128, 1024];
  const ctx = canvas.getContext('2d')!;
  ctx.fillRect(0, 0, 128, 1024);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2.5;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const room = 820 / CARVED.length;
  CARVED.forEach((sign, i) => {
    ctx.font = '100px Hieroglyphs';
    ctx.font = `${Math.min(room * 0.8, (80 * 100) / ctx.measureText(sign).width)}px Hieroglyphs`;
    ctx.strokeText(sign, 64, 150 + room * (i + 0.5));
  });
  return canvas;
}

export const REALMS = `${INLAY}
uniform sampler2D uSigns;
uniform vec3 uFrame;    // where the middle of the loop is on the picture, and the pixels in a unit
uniform float uDoors;   // how many realms have come, and how far the next has
${LIGHT}
const float DOORS = ${PAINTERS.length}.;
/** How much wider a door is than the next one in it, as a logarithm. */
const float NEST = 1.9;
float gPixel;           // a pixel, in the units of what's being painted

/** Covered below 0, with an edge as soft as a pixel, or softer. */
float in_(float d, float soft) { return smoothstep(max(gPixel, soft), -max(gPixel, soft), d); }
/** How much of a pattern so many times a unit can still be seen. */
float fine(float many) { return clamp(1.6 - many * gPixel * 2.4, 0., 1.); }
/** Noise with sharp crests. */
float crest(float x, float seed) {
  float s = 0., a = .55;
  for (int i = 0; i < 5; i++) { s += a * (1. - abs(2. * noise(vec2(x, seed)) - 1.)); x = x * 2.07 + 3.1; seed += 7.; a *= .46; }
  return s;
}
/** Folds of cloud: how much there is, and how lit it is from the middle. */
vec2 cloud(vec2 p, vec2 from, float now) {
  vec2 w = vec2(fbm(p + vec2(now * .03, 2.)), fbm(p + vec2(5.2, now * .025)));
  vec2 g = p + w * 1.5;
  float d = fbm(g * 1.3), lit = fbm(g * 1.3 + from * .22);
  return vec2(d + .22 * (fbm(g * 4.1) - .47), clamp(.5 + (d - lit) * 3.4, 0., 1.));
}
float stars(vec2 q, float many) {
  vec2 g = q * many, i = floor(g), f = fract(g) - .5;
  float k = hash(i + 3.);
  vec2 o = (vec2(hash(i + 11.), hash(i + 27.)) - .5) * .7;
  float much = smoothstep(.70, 1., k);
  return exp(-dot(f - o, f - o) * mix(420., 90., much * much)) * much * (.75 + .25 * sin(uTime * 1.6 + k * 90.));
}
/** Birds, far off. */
float birds(vec2 q, float now, vec2 at) {
  float all = 0.;
  for (int i = 0; i < 6; i++) {
    float k = float(i);
    vec2 b = q - at - vec2(mod(now * .02 + k * .05 * (mod(k, 2.) * 2. - 1.), 1.4) - .7, k * .017 + .015 * sin(now * .4 + k));
    float s = .013 + .006 * hash(vec2(k, 4.)), x = abs(b.x) / s;
    float wing = b.y / s - (x - x * x * .55) * (.75 + .4 * sin(now * 3.4 + k * 2.));
    all = max(all, smoothstep(.20, .04, abs(wing) + x * .06) * smoothstep(1., .85, x));
  }
  return all;
}

/** Pyramids in the haze before a great sun, and dunes in rows, each lit along its crest. */
vec3 desert(vec2 q, float now) {
  const float H = -.15;
  float up = q.y - H, d = length(q - vec2(0, .14));
  vec3 haze = vec3(1.75, .72, .24);
  vec3 c = mix(haze, vec3(1.15, .22, .24), smoothstep(0., .55, up));
  c = mix(c, vec3(.20, .045, .30), smoothstep(.35, 1.25, up));
  c = mix(c, vec3(.045, .02, .15), smoothstep(1., 1.9, up));
  vec2 sky = cloud(vec2(q.x * .9 + now * .008, q.y * 3.4), vec2(-q.x, -.6), now);
  float veil = smoothstep(.46, .78, sky.x) * smoothstep(.05, .35, up);
  c = mix(c, mix(vec3(.42, .07, .24), vec3(2.2, .85, .35), sky.y), veil * .62);
  c += vec3(1.5, .62, .16) * exp(-d * 2.1) * .8;
  // The sun, brighter towards its foot where it's in the dust.
  float disc = in_(d - .40, .004);
  c = mix(c, mix(vec3(2.9, 1.25, .30), vec3(3.4, 2.3, 1.0), smoothstep(-.3, .5, q.y)) * (1. - veil * .28), disc * .93);
  c += vec3(1.7, .7, .2) * exp(-max(d - .40, 0.) * 9.) * .5;
  for (int i = 0; i < 4; i++) {
    // From the back: where its middle is, how high, how steep, and how much haze is before it.
    vec4 at = i == 0 ? vec4(-1.32, .24, .84, .70) : i == 1 ? vec4(1.16, .30, .84, .60) : i == 2 ? vec4(.60, .40, .86, .44) : vec4(-.52, .62, .82, .24);
    float x = q.x - at.x, top = at.y - abs(x) * at.z;
    float shape = in_((up - top) * .76, .0015);
    if (shape <= 0.) continue;
    float to = sign(-at.x), side = x * to - at.y * .10 - (top - up) * .06, sun = smoothstep(-.003, .003, side);
    float course = up * 95. / at.z, seen = fine(150.);
    float rows = mix(1., .90 + .14 * smoothstep(.1, .7, fract(course)) + .10 * (hash(vec2(floor(course), at.x)) - .5), seen);
    float worn = .82 + .36 * fbm(vec2(x * 16., up * 34.) + at.x * 9.);
    vec3 lit = mix(vec3(1.55, .58, .16), vec3(2.3, 1.15, .42), smoothstep(0., at.y, up)) * rows * worn;
    vec3 dark = mix(vec3(.34, .06, .20), vec3(.14, .025, .17), smoothstep(0., at.y, up)) * rows * worn;
    vec3 p = mix(dark, lit, sun);
    p = mix(p, vec3(3.6, 2.3, .9), smoothstep(at.y * .91, at.y * .93, up) * (.35 + .65 * sun));
    p += vec3(2.2, 1.1, .4) * exp(-abs(side) * 90.) * .35;
    p = mix(p, haze * 1.05, clamp(at.w + exp(-up * 9.) * .75, 0., 1.));
    c = mix(c, p, shape);
  }
  for (int i = 0; i < 6; i++) {
    float k = float(i), size = 1.5 / (1. + k * .55), x = q.x * size + now * .012 * (1. + k * .5) + k * 5.7;
    float base = H + .03 - .052 * k - .026 * k * k, tall = .045 + .034 * k;
    float n = noise(vec2(x, k)), ridge = 1. - abs(2. * n - 1.), top = base + tall * (ridge * ridge * 1.5 - .5) + .3 * tall * noise(vec2(x * .5, k + 9.));
    float cover = in_(q.y - top, .0015);
    if (cover <= 0.) continue;
    float below = top - q.y, near = (k + 1.) / 6.;
    // One side of a crest has the light, and the line between them wanders down it.
    float turn = noise(vec2(x + below * 1.1 * size, k)) - noise(vec2(x + below * 1.1 * size + .06, k));
    float lit = smoothstep(-.035, .045, turn * sign(-q.x - .001) * -1. * smoothstep(0., .25, abs(q.x)) + .018);
    float ripple = sin((below * (44. - k * 4.) + noise(vec2(q.x * 5., below * 7.) + k) * 3.4 + q.x * 5.) * 4.) * fine(46.);
    vec3 s = mix(vec3(.30, .035, .19), vec3(1.75, .58, .13), lit * exp(-below * 1.3));
    s *= 1. + ripple * .09 * near * (.4 + lit);
    s += vec3(2.4, 1.15, .36) * exp(-below * 85.) * (.35 + .5 * lit);
    s += vec3(1.5, .5, .1) * exp(-length(q - vec2(0, H)) * 3.) * .5;
    c = mix(c, mix(haze, s, .22 + .78 * near), cover);
  }
  return mix(c, vec3(.16, .02, .14), birds(q, now, vec2(.15, .52)) * .8);
}

/** How far a point is from a rock: a stack with an arch worn through it. */
float stack(vec2 s, vec4 o, float k) {
  float x = s.x - o.x;
  float rough = (fbm(vec2(s.x * 2.6, s.y * 5.2) + k * 9.) - .47) * .17 + (fbm(s * 13. + k * 5.) - .47) * .032;
  float body = (pow(pow(abs(x) / (o.y * (1. - .22 * s.y / o.z)), 2.6) + pow(max(s.y, 0.) / o.z, 2.6), 1. / 2.6) - 1.) * o.y;
  float arch = o.w - length(vec2(x + .02, max(s.y - o.z * .34, 0.)));
  return max(body, arch) - rough;
}
/** Stone arches in a still, warm sea, under towers of cloud. */
vec3 sea(vec2 q, float now) {
  const float H = -.14;
  float up = q.y - H, under = max(-up, 0.);
  float z = .16 / (.02 + under);
  vec2 g = vec2(q.x * z, z * 1.7);
  vec2 chop = up < 0. ? vec2(fbm(g * 5. + vec2(now * .2, now * .7)), fbm(g * vec2(3., 8.) + vec2(4., -now * .5))) - .47 : vec2(0);
  // The water has all of it again, broken and drawn out.
  vec2 s = vec2(q.x + chop.x * (.05 + under * .16), up < 0. ? under * 1.15 + chop.y * (.03 + under * .30) : up);
  s.y = abs(s.y);
  vec3 haze = vec3(1.75, .92, .62);
  vec3 c = mix(haze, vec3(.36, .70, .88), smoothstep(.03, .52, s.y));
  c = mix(c, vec3(.035, .20, .52), smoothstep(.4, 1.2, s.y));
  c = mix(c, vec3(.012, .05, .22), smoothstep(1., 1.8, s.y));
  float moon = length(s - vec2(-.60, .72));
  float maria = fbm(s * 7. + 3.);
  if (up > 0.) c = mix(c, vec3(1.5, 1.35, 1.2) * (.62 + .60 * maria) * smoothstep(-.24, .16, s.x + .60 + s.y - .72 + .1), in_(moon - .15, .003) * .85);
  c += vec3(.8, .7, .6) * exp(-moon * 6.) * .25;
  vec2 tower = cloud(vec2(s.x * 1.25 + now * .012, s.y * 2.1 + 3.), vec2(-s.x, .2 - s.y), now);
  float much = smoothstep(.40, .66, tower.x + .16 * smoothstep(.55, .08, s.y)) * smoothstep(.0, .16, s.y) * smoothstep(1.4, .5, s.y);
  c = mix(c, mix(vec3(.46, .20, .46), vec3(2.3, 1.15, .74), tower.y * tower.y * 1.15), much * .88);
  c += vec3(1.6, .8, .35) * exp(-length(s - vec2(0, .10)) * 3.) * .7;
  for (int i = 0; i < 4; i++) {
    // From the back: where it is, how wide and how high, how wide its arch, and how much haze is before it.
    float k = float(i), far = i == 0 ? .74 : i == 1 ? .58 : i == 2 ? .20 : .10;
    vec4 o = i == 0 ? vec4(.36, .13, .19, .0) : i == 1 ? vec4(-.46, .16, .27, .055) : i == 2 ? vec4(.98, .34, .60, .135) : vec4(-1.12, .36, .52, .125);
    if (abs(s.x - o.x) > o.y * 1.7 || s.y > o.z * 1.5) continue;
    float d = stack(s, o, k), cover = in_(d, .0025);
    if (cover <= 0.) continue;
    const vec2 e = vec2(.007, 0);
    vec2 slope = vec2(stack(s + e, o, k) - d, stack(s + e.yx, o, k) - d) / e.x;
    float round_ = smoothstep(0., -.11, d);
    vec3 n = normalize(vec3(slope * (1.15 - round_), .30 + round_ * .8));
    float sun = max(dot(n, normalize(vec3(-s.x * 1.4, .34 - s.y * .5, .28))), 0.);
    float bed = fbm(vec2(s.x * 2.2, (s.y + (s.x - o.x) * .16) * 24.) + k * 7.), grain = fbm(s * 38. + k);
    vec3 stone = mix(vec3(.13, .055, .22), vec3(1.55, .58, .34), pow(sun, 1.2)) * (.62 + .70 * bed) * (.82 + .36 * grain);
    stone += vec3(.10, .22, .34) * max(n.y, 0.) * .7;
    float green = smoothstep(.12, .55, n.y + (grain - .5) * .7) * smoothstep(o.z * .55, o.z * .85, s.y);
    stone = mix(stone, mix(vec3(.02, .10, .09), vec3(.42, .62, .16), sun * (.5 + grain * .7)), green * .8);
    if (i > 1) {
      float fall = s.x - o.x + (i == 2 ? .235 : -.25) + .012 * noise(vec2(s.y * 4., k));
      float drawn_ = exp(-fall * fall * 6500.) * smoothstep(o.z * .74, o.z * .66, s.y);
      stone = mix(stone, vec3(1.35, 1.45, 1.5) * (.55 + .7 * noise(vec2(fall * 420., s.y * 6. + now * 1.3))), drawn_ * .85);
      stone += vec3(1.2, 1., .85) * exp(-fall * fall * 160. - s.y * 15.) * .55;
    }
    // Mist lies at its foot.
    stone = mix(stone, haze, clamp(far + exp(-s.y * 17.) * .55, 0., 1.));
    c = mix(c, stone, cover);
  }
  if (up < 0.) {
    c = mix(c * vec3(.66, .90, .96), vec3(.008, .17, .27), smoothstep(.02, .95, under) * .80);
    c += vec3(.02, .22, .24) * smoothstep(.0, .22, chop.y) * smoothstep(.1, .8, under);
    float glade = exp(-pow(q.x / (.10 + under * .42), 2.));
    c += vec3(3.2, 1.9, .9) * smoothstep(.06, .24, chop.y + chop.x * .5) * glade * exp(-under * 1.1);
    float pale = exp(-pow((q.x + .60) / (.05 + under * .16), 2.));
    c += vec3(1.1, 1.1, 1.1) * smoothstep(.06, .22, chop.y) * pale * .7;
    c = mix(c, haze, exp(-under * 26.) * .7);
  }
  return mix(c, vec3(.16, .08, .26), birds(q, now, vec2(-.05, .46)) * .75);
}

/** The lotus that the sun came out of, opening for ever, with the light through its petals. */
vec3 bloom(vec2 q, float now) {
  float d = length(q), a = atan(q.x, q.y);
  vec2 deep = cloud(q * 1.2, -q, now);
  vec3 c = mix(vec3(.03, .30, .42), vec3(.02, .03, .16), smoothstep(.2, 1.7, d)) * (.5 + deep.x);
  float grow = now * .11;
  for (int i = 9; i >= 0; i--) {
    float k = float(i) - fract(grow), ring = floor(grow) + float(i);
    float size = .13 * exp(k * .345), turn = a + ring * 1.7 + now * .015 + .05 * sin(now * .3 + ring);
    const float N = 11.;
    float f = (fract(turn * N / 6.28318) - .5) * 2., id = mod(floor(turn * N / 6.28318), N);
    // Each a little its own: longer or shorter, and curling.
    float own = hash(vec2(id, ring)), b = f + (own - .5) * .18 * smoothstep(.4, 1., d / size);
    float edge = size * (1. + (own - .5) * .10) * (1. - .30 * b * b - .26 * pow(abs(b), 5.) - .10 * exp(-abs(b) * 9.) * -1. - .06);
    float t = d / edge, cover = in_(d - edge, .0015) * smoothstep(9.4, 7.6, k);
    // What's behind is in its shade.
    c *= 1. - .55 * exp(-max(d - edge, 0.) / size * 9.) * (1. - cover) * smoothstep(9.4, 7.6, k);
    if (cover <= 0.) continue;
    float pick = mod(ring, 5.);
    vec3 root = pick < 1. ? vec3(1.9, .62, .10) : pick < 2. ? vec3(1.1, .04, .26) : pick < 3. ? vec3(1.7, .26, .12) : pick < 4. ? vec3(.40, .05, .62) : vec3(1.5, .10, .30);
    vec3 end = pick < 1. ? vec3(2.0, 1.25, .62) : pick < 2. ? vec3(1.75, .42, .72) : pick < 3. ? vec3(2.0, .92, .66) : pick < 4. ? vec3(.95, .48, 1.55) : vec3(1.9, .82, 1.05);
    float bowl = sqrt(max(1. - b * b * .85, 0.));
    vec3 petal = mix(root, end, smoothstep(.40, 1.02, t + (1. - bowl) * .30));
    float veins = fbm(vec2(b * (9. + 5. * t) + own * 20., t * 1.6 + ring)) - .47, fold = exp(-b * b * 60.);
    petal *= (.42 + .72 * bowl) * (1. + veins * .75) * (1. - fold * .22 * smoothstep(1., .5, t));
    petal *= mix(.16, 1., smoothstep(.60, .96, t));
    // Light comes through it where it's thin, and catches its lip.
    petal += end * vec3(1.2, .8, .6) * pow(clamp(t, 0., 1.), 7.) * .55;
    petal += vec3(2.4, 1.7, 1.0) * smoothstep(.030, .0, (edge - d) / size) * .55 * (.4 + .6 * bowl);
    petal *= mix(1.15, .62, smoothstep(2., 8., k)) * mix(.12, 1., smoothstep(1., .78, abs(f)));
    c = mix(c, petal, cover);
  }
  c += vec3(2.6, 1.35, .40) * exp(-d * 5.) * .8;
  // Pollen, rising through the light.
  for (int i = 0; i < 2; i++) {
    float t = fract(now * .05 + float(i) * .5);
    c += vec3(2.6, 1.8, .8) * stars(q * mix(1.7, .7, t) + float(i) * 9. + 9., 11.) * sin(t * 3.14159) * 1.3;
  }
  return c;
}

/** Ranges of snow under an aurora, each paler than the one before it, and the lake that has them twice. */
vec3 north(vec2 q, float now) {
  const float H = -.18;
  float up = q.y - H, under = max(-up, 0.), z = .14 / (.03 + under);
  float wave = up < 0. ? fbm(vec2(q.x * z * 4., z * 11. + now * .3)) - .47 : 0.;
  vec2 s = vec2(q.x + wave * (.02 + under * .07), abs(up + wave * (.012 + under * .12)));
  vec3 mist = vec3(.16, .52, .60);
  vec3 c = mix(vec3(.13, .42, .50), vec3(.016, .055, .20), smoothstep(0., .7, s.y));
  c = mix(c, vec3(.006, .010, .055), smoothstep(.5, 1.7, s.y));
  c += vec3(1.1, 1.25, 1.5) * (stars(s, 19.) + stars(s + 5., 37.) * .7) * smoothstep(.2, .7, s.y) * 1.3;
  for (int i = 0; i < 3; i++) {
    float k = float(i), flow = noise(vec2(s.x * .9 + k * 3. - now * .02, now * .03 + k));
    float low = .40 + k * .17 + (flow - .5) * .62 + .05 * sin(s.x * 5. + now * .15 + k * 2.), over = s.y - low;
    float thread = fbm(vec2(s.x * 13. + flow * 9. + over * 1.2, now * .10 + k * 4.)), broad = noise(vec2(s.x * 2.6 - now * .05, k + 6.));
    float curtain = smoothstep(-.05, .035, over) * exp(-max(over, 0.) * (3.0 - k * .4)) * (.25 + 1.5 * thread) * (.25 + broad);
    c += mix(mix(vec3(.10, 1.7, .72), vec3(.08, .75, 1.1), smoothstep(.0, .35, over)), vec3(.95, .16, 1.15), smoothstep(.18, .75, over)) * curtain * (.95 - k * .2);
  }
  for (int i = 0; i < 5; i++) {
    float k = float(i), x = s.x * (1.15 + k * .16) + k * 4.37 + 1.3;
    float vale = .42 + .58 * smoothstep(.05, 1.15, abs(s.x)), top = (.64 - k * .118) * vale * crest(x * (1.15 + k * .22), k * 3.) * 1.12;
    float cover = in_((s.y - top) * .7, .0015);
    if (cover <= 0.) continue;
    float below = top - s.y;
    // Spurs run down from the crest to either side, and each has a lit face.
    float lean = crest(x * (1.15 + k * .22) + .012, k * 3.) - crest(x * (1.15 + k * .22) - .012, k * 3.);
    float w = x * 7. - sign(lean) * below * 9. + (fbm(vec2(x * 9., below * 13.) + k) - .47) * .9;
    float spur = crest(w * .55, k + 20.) - crest(w * .55 + .07, k + 20.);
    float lit = clamp(.46 + spur * 1.5 - lean * sign(s.x + .001) * 1.6, 0., 1.);
    float streak = fbm(vec2(w * 2.6, below * 5.) + k * 7.), rock = smoothstep(.50, .62, streak + (.5 - lit) * .12 + smoothstep(.05, .45, below) * .10 - .03);
    vec3 snow = mix(vec3(.10, .26, .48), vec3(1.05, 1.35, 1.35), lit * lit), stone = mix(vec3(.020, .055, .12), vec3(.17, .25, .32), lit);
    vec3 m = mix(snow, stone, rock * (.45 + .10 * k)) * (.9 - k * .10);
    m += vec3(.04, .42, .26) * exp(-below * 13.) * .5;
    m = mix(m, mist, clamp(.62 - k * .15 + exp(-s.y * (12. + k * 3.)) * .62, 0., 1.));
    c = mix(c, m, cover);
  }
  // Pines along the shore, dark against the mist.
  for (int i = 0; i < 2; i++) {
    float many = i == 0 ? 96. : 61., id = floor(q.x * many), f = abs(fract(q.x * many) - .5 + (hash(vec2(id, 2.)) - .5) * .3) * 2.;
    float tall = (i == 0 ? .030 : .052) * (.25 + 1.1 * hash(vec2(id, many))) * (.55 + .8 * noise(vec2(q.x * 5., many))) * smoothstep(.10, .7, abs(q.x) + (i == 0 ? .12 : 0.)), y = s.y / max(tall, .001);
    float tier = .80 * (1. - y) * (.70 + .40 * fract(-y * 6.));
    c = mix(c, mix(vec3(.004, .030, .045), mist, i == 0 ? .30 : .08), smoothstep(.16, -.16, f - tier) * smoothstep(1., .96, y));
  }
  c += vec3(1.1, .75, .40) * exp(-length(s - vec2(0, .12)) * 3.4) * .7;
  if (up < 0.) {
    c = mix(c * vec3(.60, .80, .86), vec3(.004, .035, .075), smoothstep(.05, 1., under) * .72);
    c = mix(c, mist, exp(-under * 30.) * .55);
  }
  return c;
}

/** A violet storm over a road of obelisks standing in water. */
vec3 storm(vec2 q, float now) {
  const float H = -.18;
  float up = q.y - H, under = max(-up, 0.), z = .16 / (.03 + under);
  float beat = now * .20, which = floor(beat), flash = smoothstep(0., .02, fract(beat)) * exp(-fract(beat) * 6.) * step(.3, hash(vec2(which, 7.)));
  float wave = up < 0. ? fbm(vec2(q.x * z * 5., z * 13. + now * .9)) - .47 : 0.;
  vec2 s = vec2(q.x + wave * (.015 + under * .07), abs(up + wave * (.02 + under * .22)));
  vec2 sky = vec2(s.x, 1.) / (.30 + s.y);
  vec2 k1 = cloud(sky * 1.15 + vec2(0, now * .09), vec2(-s.x * 1.6, 1.1), now);
  vec3 haze = vec3(1.55, .42, .78);
  vec3 c = mix(vec3(.075, .014, .20), vec3(.42, .09, .74), smoothstep(.30, .70, k1.x));
  c = mix(c, vec3(1.75, .55, 1.15), k1.y * k1.y * smoothstep(.35, .7, k1.x) * .72);
  c = mix(c, haze, exp(-s.y * 4.6) * .88);
  c += vec3(1.5, .7, .4) * exp(-length(s - vec2(0, .14)) * 3.) * .8;
  // Lightning is within the cloud first, and then one thread of it.
  float bx = (hash(vec2(which, 3.)) - .5) * 1.6; bx += bx < 0. ? -.35 : .35;
  c += vec3(1.5, 1.1, 2.3) * flash * exp(-pow(length((s - vec2(bx, .85)) * vec2(1., 1.3)), 2.) * 2.6) * (.4 + 1.6 * k1.x);
  float path = bx + (fbm(vec2(s.y * 3.2, which)) - .47) * .55 + (fbm(vec2(s.y * 17., which + 5.)) - .47) * .07, bolt = abs(s.x - path);
  c += vec3(2.6, 2.1, 3.) * (exp(-bolt * 300.) * 1.5 + exp(-bolt * 22.) * .28) * flash * smoothstep(1.2, .8, s.y);
  for (int i = 6; i >= 0; i--) {
    float depth = float(i) + 1. - fract(now * .12), near = 1. / (depth * .80), far = smoothstep(.8, 6.6, depth);
    float x = abs(s.x) - .40 * near, y = s.y, tall = .62 * near, wide = .047 * near * (1. - .34 * y / tall);
    float peak = tall * 1.075, shape = y < tall ? abs(x) - wide : abs(x) - wide * (peak - y) / (peak - tall);
    float cover = in_(max(shape, y - peak), .0012) * smoothstep(.15, .75, depth) * smoothstep(6.9, 5.6, depth);
    if (cover <= 0.) continue;
    float face = smoothstep(-.30, -.36, x / wide), grain = fbm(vec2(x * 40., y * 26.) / near);
    vec3 stone = mix(vec3(.055, .010, .12), vec3(1.05, .34, .62), face * .85) * (.72 + .56 * grain);
    float cut = textureLod(uSigns, vec2(x / wide * .5 + .42, 1. - y / tall), max(log2(gPixel * 1024. / tall), 0.)).r;
    stone += vec3(1.5, .62, .75) * smoothstep(.15, .7, cut) * .30;
    stone = mix(stone, vec3(3.2, 1.8, .60) * (.35 + .65 * face), smoothstep(tall * .995, tall * 1.005, y));
    c = mix(c, mix(stone, haze, clamp(far * .85 + exp(-y / near * 9.) * .45, 0., 1.)), cover);
  }
  if (up < 0.) {
    c = mix(c * vec3(.74, .62, .88), vec3(.035, .006, .11), smoothstep(.05, 1., under) * .70);
    c += vec3(2.6, 1.3, 1.) * smoothstep(.06, .24, wave) * exp(-pow(q.x / (.10 + under * .40), 2.)) * .8;
    c = mix(c, haze, exp(-under * 24.) * .6);
  }
  float rain = smoothstep(.80, 1., noise(vec2(q.x * 70. + q.y * 8., q.y * 1.6 + now * 3.6))) * .6 + smoothstep(.82, 1., noise(vec2(q.x * 130. + q.y * 15., q.y * 2.6 + now * 4.4))) * .4;
  return c + vec3(1., .7, 1.3) * rain * (.12 + flash * .25) * smoothstep(.0, .5, length(q));
}

/** A ringed world, before the place where stars are made. */
vec3 cosmos(vec2 q, float now) {
  vec2 w = q * .95 + vec2(now * .008, 0);
  vec2 bend = vec2(fbm(w * 1.2 + 3.), fbm(w * 1.2 + 11.)), curl = vec2(fbm(w * 2.4 + bend * 2.4), fbm(w * 2.4 - bend * 2. + 7.));
  float gas = fbm(w * 1.5 + curl * 2.1), thin = fbm(w * 3.4 + curl * 3.1 + 4.), dust = fbm(w * 2.2 + curl * 1.7 + 19.);
  vec3 c = vec3(.008, .008, .035);
  c += vec3(.05, .26, .85) * pow(smoothstep(.28, .78, gas), 1.5) * 1.25;
  c += vec3(1.35, .20, .58) * pow(smoothstep(.34, .78, thin * .55 + gas * .45), 2.) * 1.35;
  c += vec3(2.4, 1.15, .42) * pow(smoothstep(.46, .82, thin * .5 + curl.x * .5), 2.4) * 1.9;
  c *= 1. - .82 * smoothstep(.46, .70, dust) * smoothstep(.1, .6, length(q));
  c *= .5 + .9 * exp(-dot(q, q) * .7);
  c += vec3(1.3, 1.3, 1.6) * (stars(q + 3., 24.) + stars(q + 8., 47.) * .8);
  for (int i = 0; i < 3; i++) {
    float t = fract(now * .035 + float(i) / 3.);
    c += vec3(1.7, 1.6, 1.9) * stars(q * mix(1.9, .8, t) + float(i) * 7., 13.) * sin(t * 3.14159);
  }
  const float R = .33;
  vec2 p = q - vec2(.74, .22), l = mat2(.94, .34, -.34, .94) * p;
  float d = length(p), ring = length(l * vec2(1., 4.1)) / R;
  vec3 sun = normalize(vec3(-.86, -.16, .34));
  float grooves = .55 + .45 * noise(vec2(ring * 11., 2.)) * (.65 + .5 * noise(vec2(ring * 64., 6.)) * fine(200.));
  float gap = 1. - .9 * exp(-pow((ring - 1.92) * 34., 2.));
  // The world's shadow lies across them.
  vec2 from = normalize(sun.xy);
  float shade = 1. - .94 * smoothstep(.02, -.10, dot(p, from)) * smoothstep(R * 1.04, R * .90, abs(p.x * from.y - p.y * from.x));
  vec4 band = vec4(mix(vec3(1.7, .98, .58), vec3(.85, .78, 1.15), smoothstep(1.3, 2.3, ring)) * grooves * shade, smoothstep(1.28, 1.36, ring) * smoothstep(2.34, 2.22, ring) * gap * (.30 + .55 * grooves));
  if (l.y > 0.) c = mix(c, band.rgb, band.a);
  float globe = in_(d - R, .0015);
  if (globe > 0.) {
    vec3 n = vec3(p, sqrt(max(R * R - d * d, 0.))) / R;
    float day = smoothstep(-.12, .95, dot(n, sun));
    vec2 on = vec2(atan(n.x, n.z) + now * .025, asin(clamp(l.y / R, -1., 1.)));
    float roll = fbm(on * vec2(3., 7.) + fbm(on * vec2(5., 12.)) * 1.5) - .47;
    float belt = fbm(vec2(on.x * .7 + roll, on.y * 5.5 + roll * 1.3) + 5.), fine_ = fbm(vec2(on.x * 2.4 + roll * 3., on.y * 24.));
    vec3 world = mix(mix(vec3(.16, .46, .62), vec3(1.5, .82, .60), smoothstep(.30, .62, belt)), vec3(1.7, 1.35, 1.1), smoothstep(.52, .8, fine_) * .55);
    world *= day * 1.45 * (.35 + .65 * pow(max(n.z, 0.), .45));
    world *= 1. - .55 * exp(-pow((l.y / R - .10) * 13., 2.));
    world += vec3(.30, .62, 1.25) * pow(1. - n.z, 2.6) * (day * 1.3 + .05);
    c = mix(c, world, globe);
  }
  c += vec3(.25, .55, 1.15) * exp(-max(d - R, 0.) * 22.) * (1. - globe) * smoothstep(.35, -.6, p.x / R) * .6;
  if (l.y <= 0.) c = mix(c, band.rgb, band.a);
  // Its moon, far to the other side.
  vec2 m = q - vec2(-.86, .46);
  float md = length(m) / .062;
  if (md < 1.1) {
    vec3 n = vec3(m / .062, sqrt(max(1. - md * md, 0.)));
    c = mix(c, vec3(1.35, .80, .55) * (.45 + 1.0 * fbm(q * 30.)) * smoothstep(-.05, .9, dot(n, normalize(vec3(.8, -.45, .35)))), in_((md - 1.) * .062, .001));
  }
  return c;
}

vec3 realm(float which, vec2 q, float now) {
  int k = int(mod(which, DOORS));
${PAINTERS.map((name, i) => `  ${i ? 'else ' : ''}if (k == ${i}) return ${name}(q, now);`).join('\n')}
  return vec3(0);
}
/** The light a realm throws. */
vec3 thrown(float which) {
  int k = int(mod(which, DOORS));
  return k == 0 ? vec3(1.5, .50, .14) : k == 1 ? vec3(.30, .95, 1.10) : k == 2 ? vec3(1.5, .30, .60) : k == 3 ? vec3(.14, 1.15, .80) : k == 4 ? vec3(1.0, .28, 1.4) : vec3(.40, .55, 1.5);
}

/** How wide a door is that has its edge at a point: the loop's round, drawn down to a point. */
float door(vec2 v) {
  const vec2 n = vec2(${Math.sqrt(1 - down * down).toFixed(4)}, ${(-down).toFixed(4)});
  v.x = abs(v.x);
  return v.x * n.y - v.y * n.x > 0. ? dot(v, n) : length(v);
}

/** What's behind the ankh at a point from the middle of its loop. */
vec3 beyond(vec2 v) {
  float size = max(door(v), .004), deep = log(size / .03) / NEST;
  vec2 way = v / size;
  // Its edge moves as flame does, as much for its size when it's wide as when it's small.
  float lick = fbm(way * 3.4 + vec2(uTime * .16, deep * 4. - uTime * .22));
  float at = uDoors - deep + (noise(way * 1.7 + vec2(deep, uTime * .2)) - .5) * .07 + (lick - .47) * .075;
  float which = floor(at), past = at - which;
  // How wide its own door is by now; a realm comes nearer more slowly than its door opens.
  float wide = .03 * exp(NEST * (uDoors - which));
  vec2 q = v / pow(wide, .62) * 1.05;
  gPixel = 1. / uFrame.z / pow(wide, .62) * 1.05;
  // Glass at the edge bends what's in it.
  q *= 1. - .20 * exp(-past * 10.);
  vec3 c = realm(which, q, uTime);
  // Fire at the edge, thin and bright, and the light of what's coming on what's here.
  float rim = exp(-past * 90.), ember = exp(-past * 16.) * lick * lick * 2.2, lip = exp(-(1. - past) * 40.), spill = exp(-(1. - past) * 9.);
  c *= 1. - .35 * spill;
  c += vec3(6.5, 3.1, .85) * rim * (.45 + lick) + vec3(1.9, .62, .12) * ember * .55;
  c += (thrown(which + 1.) * .7 + vec3(1.1, .5, .12)) * (lip * 1.1 + spill * .28);
  return c;
}

void main() {
  vec3 c = beyond((gl_FragCoord.xy - uFrame.xy) / uFrame.z);
  outColor = vec4(store(c) + (hash(gl_FragCoord.xy + fract(uTime) * 37.) - .5) / 255., 1.);
}`;
