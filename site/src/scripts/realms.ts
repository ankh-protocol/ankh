// The realms behind the homepage's ankh, as GLSL. Its loop is a door: each realm
// begins as small as a point in it, in the loop's own shape, and grows until it's
// all there is, by when the next is coming through. So there's always one in
// another, without end. Each is painted by a function of a point (0 in the middle
// of the door, about 1.5 at the edge of the page, y upwards) and the time.

import { FORM } from '../art/ankh';

const { h, r, tip } = FORM.loop;
const down = (r - tip) / h;

const PAINTERS = ['desert', 'sea', 'bloom', 'north', 'storm', 'cosmos'];

export const REALMS = `
const float DOORS = ${PAINTERS.length}.;
/** How much wider a door is than the next one in it, as a logarithm. */
const float NEST = 1.9;

/** How much of a pattern so many times a unit can still be seen. */
float fine(float many) { return clamp(1.6 - many * gPixel * 2.4, 0., 1.); }
/** Birds, far off. */
float birds(vec2 q, float now, vec2 at) {
  float all = 0.;
  for (int i = 0; i < 7; i++) {
    float k = float(i);
    vec2 b = q - at - vec2(mod(now * .035 + k * .055 * (mod(k, 2.) * 2. - 1.), 1.6) - .8, k * .021 + .02 * sin(now * .4 + k));
    float s = .020 + .008 * hash(vec2(k, 4.)), x = abs(b.x) / s;
    float wing = b.y / s - (x - x * x * .55) * (.75 + .5 * sin(now * 5. + k * 2.));
    all = max(all, smoothstep(.17, .07, abs(wing) + x * .05) * step(x, 1.));
  }
  return all;
}
/** A round body's craters: how its light changes. */
float craters(vec2 q) {
  float c = 0.;
  for (int i = 0; i < 3; i++) {
    float many = i == 0 ? 9. : i == 1 ? 19. : 41.;
    vec2 g = q * many, id = floor(g), f = fract(g) - .5 - (vec2(hash(id + 2.), hash(id + 8.)) - .5) * .4;
    float r = .12 + .22 * hash(id + 5.), d = length(f) / r;
    c += (smoothstep(1.25, 1., d) * dot(f / r, vec2(.6, -.6)) * smoothstep(.3, .9, d) - .25 * smoothstep(.9, .5, d)) * (i == 0 ? .6 : .4) * fine(many * 3.);
  }
  return c;
}

float line(float x, float seed) { return noise(vec2(x, seed)) * .6 + noise(vec2(x * 2.7, seed + 5.)) * .27 + noise(vec2(x * 7.1, seed + 9.)) * .13; }
float stars(vec2 q, float many) {
  vec2 g = q * many, i = floor(g), f = fract(g) - .5;
  float k = hash(i + 3.);
  vec2 o = (vec2(hash(i + 11.), hash(i + 27.)) - .5) * .7;
  return smoothstep(.09, .0, length(f - o)) * smoothstep(.72, 1., k) * (.7 + .3 * sin(uTime * 2. + k * 90.));
}

/** Pyramids before a sun that fills the sky, and dunes running under it. */
vec3 desert(vec2 q, float now) {
  const float H = -.16;
  float up = q.y - H;
  vec3 c = mix(vec3(1.7, .62, .10), vec3(1.05, .10, .30), smoothstep(0., .55, up));
  c = mix(c, vec3(.16, .02, .32), smoothstep(.4, 1.35, up));
  float d = length(q - vec2(0, .16));
  c += vec3(1.3, .42, .08) * exp(-d * 2.6) * .8;
  c = mix(c, mix(vec3(2.4, .85, .12), vec3(3., 2.1, .8), smoothstep(-.3, .5, q.y)), smoothstep(.403, .397, d));
  float bars = noise(vec2(q.x * 1.3 - now * .05, q.y * 13.));
  c = mix(c, vec3(1.25, .24, .22), smoothstep(.6, .75, bars) * smoothstep(.75, .1, up) * .75);
  for (int i = 0; i < 3; i++) {
    vec3 at = i == 0 ? vec3(.62, .40, .85) : i == 1 ? vec3(-.95, .30, .9) : vec3(-.44, .60, .8);
    float x = q.x - at.x, worn = (noise(vec2(up * 70., at.x)) - .5) * .012 * fine(70.);
    float top = at.y - abs(x) * at.z + worn;
    if (up < top + .004) {
      vec3 behind = c;
      float side = x * sign(-at.x) - at.y * .12 - (top - up) * .1, sun = smoothstep(-.002, .002, side);
      // Courses of blocks, each cut and weathered in its own way.
      float high = 58. / at.z, course = floor(up * high), size = 34. + 14. * hash(vec2(course, at.x));
      float along = x * size + hash(vec2(course, 3.)) * 9.;
      vec2 in_ = vec2(fract(along), fract(up * high));
      float block = hash(vec2(floor(along), course + at.x * 50.));
      float joint = smoothstep(.0, .10, in_.x) * smoothstep(.0, .16, in_.y);
      float ledge = smoothstep(.62, .95, in_.y);
      float seen = fine(high * 1.6);
      float grit = fbm(q * 95.) * fine(110.) + .5 * (1. - fine(110.));
      vec3 warm = vec3(1.28, .42, .085) * (1. + seen * ((block - .5) * .55 + ledge * .45)) * mix(1., joint * .75 + .25, seen) * (.62 + .76 * grit);
      vec3 cool = vec3(.15, .022, .19) * (1. + seen * ((block - .5) * .7 + ledge * .6)) * (.55 + .9 * grit);
      c = mix(cool, warm, sun);
      // What's left of its smooth casing, and the gold at its top.
      float peak = (at.y - up) / at.y, casing = smoothstep(.27, .22, peak + (line(x * 24., at.x) - .5) * .16);
      c = mix(c, mix(vec3(.30, .06, .26), vec3(1.9, .95, .42), sun) * (.85 + .3 * grit), casing);
      c = mix(c, mix(vec3(.75, .28, .05), vec3(3.4, 2.1, .7), sun), smoothstep(.088, .082, peak));
      c = mix(c, vec3(1.4, .45, .14), exp(-up * 14.) * .6);
      c = mix(behind, c, smoothstep(-.004, .002, top - up));
    }
  }
  if (up < 0.) {
    float z = .16 / (.02 - up);
    vec2 g = vec2(q.x * z, z + now * .35);
    float dune = noise(g * vec2(1.1, 1.7)), e = noise(g * vec2(1.1, 1.7) + vec2(.09, .05));
    float ripple = sin((g.y + dune * .8) * 26. + noise(g * 3.) * 3.) * smoothstep(3., .4, z);
    c = mix(vec3(.30, .03, .20), vec3(1.55, .52, .10), smoothstep(-.10, .13, dune - e + ripple * .018));
    float fret = sin((g.y * 1.0 + g.x * .15 + dune * 1.4) * 95. + noise(g * 9.) * 5.) * fine(95. * z * .5);
    c *= 1. + fret * .13 * smoothstep(2.5, .3, z);
    c *= .86 + .28 * hash(floor(g * 420.)) * fine(160.) + .14 * (1. - fine(160.));
    c += vec3(2.6, 1.6, .6) * step(.9965, hash(floor(g * 300.) + 4.)) * fine(150.);
    c = mix(c, vec3(1.7, .62, .16), smoothstep(.7, 5., z));
  }
  c = mix(c, vec3(.10, .01, .10), birds(q, now, vec2(.1, .50)) * .9);
  return c;
}

/** Stone arches in a warm sea, under clouds of coral. */
vec3 sea(vec2 q, float now) {
  const float H = -.12;
  float up = q.y - H, side = up < 0. ? -1. : 1.;
  float z = .14 / (.015 + abs(min(up, 0.)));
  float chop = up < 0. ? noise(vec2(q.x * z * 9., z * 13. + now * 2.2)) - .5 : 0.;
  // The water has all of it again, upside down and broken.
  vec2 s = vec2(q.x + chop * .10, abs(up) * (up < 0. ? 1.25 : 1.) + abs(chop) * .05);
  vec3 c = mix(vec3(1.5, .85, .62), vec3(.12, .72, .85), smoothstep(0., .5, s.y));
  c = mix(c, vec3(.02, .16, .55), smoothstep(.4, 1.3, s.y));
  float cloud = fbm(vec2(s.x * 1.5 + now * .06, s.y * 3.2) + 4.), lit = fbm(vec2(s.x * 1.5 + now * .06 + .1, s.y * 3.2 - .22) + 4.);
  c = mix(c, mix(vec3(.75, .20, .55), vec3(2., .95, .75), smoothstep(-.12, .12, cloud - lit)), smoothstep(.46, .66, cloud) * smoothstep(.04, .3, s.y));
  float moon = length(s - vec2(-.62, .62));
  c = mix(c, vec3(1.7, 1.6, 1.5) * (.62 + .45 * fbm(s * 9. + 3.) + craters(s + 4.)), smoothstep(.172, .167, moon));
  c += vec3(.9, .8, .8) * exp(-moon * 7.) * .35;
  for (int i = 0; i < 3; i++) {
    float k = float(i), x = s.x - (i == 0 ? .82 : i == 1 ? -.98 : .28), wide = i == 2 ? .14 : .33, tall = i == 2 ? .15 : .46;
    float rough = (line(s.y * 8. + k * 9., k) - .5) * .11;
    float rock = (pow(pow(abs(x) / wide, 3.) + pow(s.y / tall, 3.), 1. / 3.) - 1.) * wide - rough * 1.3 - (line(s.x * 14. + s.y * 9., k + 2.) - .5) * .07;
    rock = max(rock, .115 - length(vec2(x * 1.15, max(s.y - tall * .42, 0.))) * (i == 2 ? 2.4 : 1.));
    float warp = fbm(s * 7. + k) * .14;
    float strata = noise(vec2(s.x * 3., (s.y + warp) * 34. + k * 7.)) * .55 + noise(vec2(s.x * 9., (s.y + warp) * 120.)) * .45 * fine(60.);
    float grain = fbm(s * 48. + k * 3.), carve = fbm(s * 48. + k * 3. + vec2(.35, .35));
    float crack = smoothstep(.035, .0, abs(noise(vec2(s.x * 26. + warp * 40., s.y * 7.) + k * 5.) - .5)) * fine(50.);
    vec3 stone = mix(vec3(.10, .06, .26), vec3(1.15, .36, .30), smoothstep(-.2, .28, -x + rough * 2.)) * (.55 + .75 * strata) * (1. + (grain - carve) * 2.6 * fine(60.)) * (1. - .55 * crack);
    stone = mix(stone, mix(vec3(.02, .16, .12), vec3(.30, .95, .22), smoothstep(.35, .7, noise(s * 70.) * .6 + noise(s * 150.) * .4)), smoothstep(-.055, -.015, rock) * smoothstep(tall * .55, tall * .8, s.y) * .85);
    // Water falls from it, and breaks at its foot.
    float fall = smoothstep(.030, .018, abs(x + wide * .62 + (noise(vec2(s.y * 5., k)) - .5) * .03)) * step(s.y, tall * .80);
    float threads = noise(vec2(x * 170., s.y * 5. + now * 1.6)) * .7 + .4;
    stone = mix(stone, vec3(1.2, 1.7, 1.8) * threads, fall * .85);
    stone += vec3(1.1, 1.3, 1.3) * smoothstep(.035, .0, s.y + (noise(vec2(s.x * 40., now)) - .5) * .03) * .8;
    c = mix(c, stone, smoothstep(.004, -.003, rock));
  }
  c = mix(c, vec3(.10, .06, .30), birds(s, now, vec2(-.1, .42)) * .9);
  if (up < 0.) {
    c = mix(c * vec3(.55, .9, .95), vec3(.01, .30, .42), smoothstep(.05, .9, -up) * .75);
    c += vec3(1.6, 1.5, 1.3) * smoothstep(.36, .5, chop) * smoothstep(.75, 0., abs(q.x + .62)) * 1.2;
    c += vec3(.5, 1., .9) * smoothstep(.40, .5, chop) * .35;
  }
  return c;
}

/** The lotus that the sun came out of, opening for ever. */
vec3 bloom(vec2 q, float now) {
  float d = length(q), a = atan(q.x, q.y);
  vec3 c = mix(vec3(.02, .35, .42), vec3(.01, .05, .22), smoothstep(.2, 1.8, d));
  float grow = now * .16;
  for (int i = 8; i >= 0; i--) {
    float k = float(i) - fract(grow), ring = floor(grow) + float(i);
    float size = .15 * exp(k * .36);
    float turn = a + ring * 1.7 + now * .025;
    const float N = 12.;
    float slot = turn * N / 6.28318, f = (fract(slot) - .5) * 2.;
    float edge = size * (1. - .42 * pow(abs(f), 1.7) - .10 * abs(f));
    float in_ = smoothstep(.006, -.006, d - edge);
    if (in_ <= 0.) continue;
    float t = d / edge;
    float pick = mod(ring, 4.);
    vec3 root = pick < 1. ? vec3(1.7, .75, .10) : pick < 2. ? vec3(.95, .05, .50) : pick < 3. ? vec3(1.5, .32, .16) : vec3(.35, .07, .85);
    vec3 end = pick < 1. ? vec3(1.7, .18, .42) : pick < 2. ? vec3(1.6, .75, 1.15) : pick < 3. ? vec3(1.8, 1.15, .35) : vec3(.20, .85, 1.25);
    vec3 petal = mix(root, end, smoothstep(.45, 1., t));
    petal *= .82 + .18 * sin(f * 26. + sin(t * 5.)) * smoothstep(1., .6, t);
    petal *= 1. - .55 * abs(f) * (1. - t * .5);
    petal += vec3(1.4, 1., .7) * smoothstep(.975, .995, t) * .3;
    // Veins from its middle to its edge, a wire of gold round it, and dew.
    float vein = abs(fract(abs(f) * 7. - t * 2.2) - .5);
    petal *= 1. - .34 * smoothstep(.16, .02, vein) * smoothstep(.15, .5, t) * fine(26. / size);
    petal += end * smoothstep(.05, .0, abs(f)) * .5 * smoothstep(1., .7, t);
    float hem = (edge - d) / size;
    petal = mix(petal, vec3(2.6, 1.45, .32) * (.55 + .45 * sin(f * 150. / (1. + abs(f)))), smoothstep(.030, .022, hem));
    petal = mix(petal, petal * .4, smoothstep(.022, .0, abs(hem - .040)) * .7);
    vec2 dg = vec2(f * 6., t * 13.), di = floor(dg), df = fract(dg) - .5;
    float drop_ = length(df * vec2(1., .8)) / .26;
    float has = step(.86, hash(di + ring * 3.)) * step(.5, t) * step(abs(f), .7) * fine(20. / size);
    petal = mix(petal, petal * .55 + end * .9 * smoothstep(-.5, 1., -df.y / .26 + drop_ * .2), has * smoothstep(1., .88, drop_));
    petal += vec3(3.) * has * smoothstep(.34, .2, length(df / .26 - vec2(-.35, .4)));
    petal *= .86 + .28 * fbm(vec2(f * 9., t * 16.) + ring);
    // The shadow of the ring over it.
    petal *= mix(.25, 1., smoothstep(.62, .95, t));
    c = mix(c, petal, in_ * smoothstep(8.4, 7., k));
  }
  c += vec3(2.2, 1.3, .35) * exp(-d * 9.);
  float dust = stars(q * exp(-fract(now * .1)) + 9., 9.) * sin(fract(now * .1) * 3.14159);
  return c + vec3(2., 1.5, .7) * dust;
}

/** Peaks of ice under an aurora, and the lake that has them twice. */
vec3 north(vec2 q, float now) {
  const float H = -.2;
  float up = q.y - H;
  float z = .1 / (.02 + abs(min(up, 0.)));
  float wave = up < 0. ? (noise(vec2(q.x * z * 5., z * 16. + now * .7)) - .5) * .05 : 0.;
  vec2 s = vec2(q.x + wave, abs(up) + abs(wave) * .4);
  vec3 c = mix(vec3(.05, .34, .42), vec3(.012, .02, .16), smoothstep(0., .8, s.y));
  c += vec3(1.2, 1.3, 1.5) * (stars(s, 17.) + stars(s + 5., 31.) * .6);
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float bend = .42 + k * .20 + .22 * sin(s.x * (1.7 + k * .6) + now * .16 + k * 2.) + .12 * noise(vec2(s.x * 3. - now * .2, k));
    float h = s.y - bend;
    float folds = .35 + .9 * noise(vec2(s.x * 16. + h * 3. + now * .5, k * 7.)) * noise(vec2(s.x * 5. - now * .3, k + 3.)) * 1.6;
    float curtain = smoothstep(-.025, .03, h) * exp(-max(h, 0.) * 3.6) * folds;
    c += mix(vec3(.08, 1.5, .62), vec3(.95, .12, 1.25), smoothstep(.05, .55, h)) * curtain * (.95 - k * .2);
  }
  for (int i = 0; i < 4; i++) {
    float k = float(i), x = q.x * (.85 + k * .22) + k * 7.3;
    float tall = (.66 - k * .15) * (.25 + abs(q.x) * .30 + .55);
    float peak = tall * (1. - abs(fract(x * (1.1 + k * .35)) * 2. - 1.) * (.62 + .2 * line(x * 3., k)) - .2 * line(x * 6., k + 4.));
    if (s.y < peak + .004) {
      vec3 behind = c;
      float face = line(x * 9. + s.y * 9., k) - line(x * 9. + .5 + s.y * 9., k);
      face = (face * .5 + (fbm(vec2(x * 13. + s.y * 6., s.y * 17.) + k) - fbm(vec2(x * 13. + s.y * 6. + .4, s.y * 17. - .3) + k)) * 1.5);
      float snow = smoothstep(.04, .14, s.y - tall * .30 + (line(x * 14., k + 8.) - .5) * .2);
      vec3 rock = mix(vec3(.04, .12, .26), vec3(.012, .03, .09), k / 3.);
      vec3 white = mix(vec3(.16, .36, .62), vec3(.75, 1.2, 1.15), smoothstep(-.12, .14, face));
      rock *= .5 + 1.5 * smoothstep(-.12, .14, face);
      float crag = smoothstep(.52, .60, fbm(vec2(x * 22., s.y * 9.) + k * 3.)) * smoothstep(tall, tall * .5, s.y);
      white = mix(white, rock * 1.6, crag * .8);
      c = mix(rock, white, snow * (1. - k * .2));
      c += vec3(.05, .5, .4) * exp(-s.y * 9.) * (.5 - k * .1);
      c = mix(behind, c, smoothstep(-.004, .002, peak - s.y));
    }
  }
  // Pines along the shore.
  for (int i = 0; i < 2; i++) {
    float many = i == 0 ? 34. : 19., id = floor(q.x * many), f = abs(fract(q.x * many) - .5) * 2.;
    float tall = (i == 0 ? .055 : .10) * (.5 + .8 * hash(vec2(id, many))) * smoothstep(.12, .5, abs(q.x) + (i == 0 ? .2 : 0.)), y = s.y / max(tall, .001);
    float tier = .92 * (1. - y) * (.62 + .55 * fract(-y * 7.));
    c = mix(c, vec3(.004, .035, .05) * (1. + 2. * noise(q * 160.)), smoothstep(.1, -.1, f - tier) * step(y, 1.));
  }
  if (up < 0.) c = c * vec3(.55, .8, .85) + vec3(.0, .05, .08);
  return c;
}

/** A violet storm over a road of obelisks, and its rain. */
vec3 storm(vec2 q, float now) {
  const float H = -.18;
  float up = q.y - H;
  float beat = now * .33, which = floor(beat);
  float flash = exp(-fract(beat) * 5.) * step(.25, hash(vec2(which, 7.)));
  float wet = up < 0. ? (noise(vec2(q.x * 30., up * 80. + now * 5.)) - .5) * .05 : 0.;
  vec2 s = vec2(q.x + wet, abs(up));
  vec2 sky = vec2(s.x / (.35 + s.y), 1. / (.35 + s.y));
  float cloud = fbm(sky * 1.5 + vec2(now * .05, now * .22)), under = fbm(sky * 1.5 + vec2(now * .05 + .12, now * .22 + .16));
  vec3 c = mix(vec3(.10, .012, .28), vec3(.62, .10, 1.05), smoothstep(.3, .75, cloud));
  c += vec3(1.1, .25, .85) * smoothstep(0., .2, cloud - under) * .8;
  c = mix(c, vec3(1.7, .35, .75), exp(-s.y * 5.5) * .85);
  c *= 1. + flash * 1.1;
  float bx = (hash(vec2(which, 3.)) - .5) * 1.7;
  bx = bx < 0. ? bx - .25 : bx + .25;
  float path = bx + (line(s.y * 5., which) - .5) * .42 + (noise(vec2(s.y * 40., which)) - .5) * .035;
  float bolt = abs(s.x - path);
  float fork = abs(s.x - path - (s.y - .55) * -.6 - (line(s.y * 8., which + 4.) - .5) * .12) + step(.55, s.y);
  c += vec3(2.2, 1.7, 2.6) * (exp(-bolt * 130.) * 1.6 + exp(-bolt * 13.) * .3 + exp(-fork * 190.)) * flash;
  // The road goes by.
  for (int i = 5; i >= 0; i--) {
    float depth = float(i) + 1. - fract(now * .22), near = 1. / (depth * .85);
    float x = abs(s.x) - .36 * near * 1.25, y = s.y;
    float tall = .62 * near, wide = .05 * near * (1. - .32 * y / tall);
    float stone = max(abs(x) - wide, y - tall);
    stone = min(stone, max(abs(x) + (y - tall) * .62 - wide, tall - y));
    float in_ = smoothstep(.004, -.004, stone) * smoothstep(0., .5, depth) * smoothstep(5.9, 4.4, depth);
    vec3 dark = mix(vec3(.045, .006, .11), vec3(.75, .13, .75), smoothstep(1., 6., depth));
    dark += vec3(.95, .30, 1.1) * smoothstep(-.35, -1., x / wide) * .45;
    // The same signs are cut in them as in the ankh.
    float cut = work(vec2(x / wide * .052, y / tall * .62 - .84), max(log2(gPixel * .62 / tall * 1100.), 0.)).a;
    dark += vec3(1.9, .75, 1.5) * smoothstep(.40, .15, cut) * .55 * smoothstep(1.02, .9, y / tall);
    dark *= .75 + .5 * fbm(vec2(x * 60., y * 40.) / near);
    dark = mix(dark, vec3(2.4, 1.3, .35), smoothstep(tall * .985, tall * 1.02, y));
    c = mix(c, dark, in_);
  }
  if (up < 0.) c = c * vec3(.62, .5, .8) * (1. - smoothstep(.2, 1.2, -up) * .5);
  if (up < 0.) {
    // Where drops land.
    float z = .16 / (.03 - up);
    vec2 g = vec2(q.x * z, z * 1.6) * 7., id = floor(g);
    float t = fract(now * 1.1 + hash(id)), d = length((fract(g) - .5) * vec2(1., 1.)) * 2.;
    c += vec3(1.3, .7, 1.6) * smoothstep(.09, .0, abs(d - t)) * (1. - t) * .55 * fine(7. * z);
  }
  vec2 r1 = vec2(q.x * 46. + q.y * 7., q.y * 2.6 + now * 5.), r2 = vec2(q.x * 85. + q.y * 12., q.y * 4.2 + now * 6.5);
  float rain = smoothstep(.86, 1., noise(r1)) + smoothstep(.88, 1., noise(r2)) * .6;
  return c + vec3(1., .65, 1.4) * rain * (.30 + flash * .5);
}

/** A ringed world, and where the stars are made. */
vec3 cosmos(vec2 q, float now) {
  vec2 w = q * 1.1 + vec2(now * .02, 0);
  vec2 bend = vec2(fbm(w + 3.), fbm(w + 11.));
  float gas = fbm(w * 1.6 + bend * 2.6), thin = fbm(w * 3.2 - bend * 3.);
  vec3 c = vec3(.012, .008, .05);
  c += vec3(.10, .30, 1.25) * smoothstep(.35, .8, gas) * 1.1;
  c += vec3(1.5, .16, .60) * pow(smoothstep(.38, .82, thin), 1.4) * 1.1;
  c += vec3(1.8, .80, .22) * pow(smoothstep(.55, .85, gas * .6 + thin * .5), 2.) * 1.6;
  c *= .35 + .9 * smoothstep(.25, .6, bend.x);
  // Stars, going by.
  for (int i = 0; i < 3; i++) {
    float t = fract(now * .06 + float(i) / 3.);
    c += vec3(1.6, 1.6, 1.9) * stars(q * mix(2.2, .5, t) + float(i) * 7., 8.) * sin(t * 3.14159);
  }
  vec2 p = q - vec2(.66, .20);
  float R = .34, d = length(p);
  vec2 l = p; l = mat2(.94, .34, -.34, .94) * l;
  float ring = length(l * vec2(1., 3.7));
  float grooves = (.45 + .55 * noise(vec2(ring * 42., 2.))) * (.6 + .6 * mix(.6, noise(vec2(ring * 260., 6.)), fine(140.)));
  grooves *= 1. - .85 * smoothstep(.010, .004, abs(ring - .655));
  vec4 band = vec4(mix(vec3(1.5, .72, .35), vec3(.55, .75, 1.5), smoothstep(.45, .74, ring)) * grooves, smoothstep(.44, .455, ring) * smoothstep(.76, .745, ring) * (.55 + .4 * grooves));
  if (d < R + .01) {
    vec3 n = vec3(p, sqrt(max(R * R - d * d, 0.))) / R;
    float day = max(dot(n, normalize(vec3(-.75, .45, .45))), 0.);
    vec2 ball = vec2(atan(n.x, n.z) + now * .05, l.y / R);
    float curl = fbm(ball * vec2(4., 9.) + fbm(ball * vec2(7., 15.) + now * .04) * 1.7);
    float belt = noise(vec2(l.y * 26. + curl * 2.6, 5.)) * .75 + (fbm(vec2(ball.x * 9. + curl * 5., l.y * 90.)) - .3) * .5;
    vec2 eye = (ball - vec2(.05 + now * .05, -.30)) * vec2(1., 2.1);
    float swirl = length(eye) / .26;
    belt = mix(belt, .5 + .5 * sin(atan(eye.y, eye.x) + swirl * 9. - now * .4), smoothstep(1., .8, swirl));
    vec3 globe = mix(vec3(.10, .75, .85), vec3(1.5, .45, .75), belt) * (day * 1.35 + .02);
    globe += vec3(.3, .7, 1.4) * pow(1. - n.z, 3.) * (day + .1);
    globe *= 1. - .6 * smoothstep(.05, 0., abs(l.y - .055)) * day;
    c = mix(c, globe, smoothstep(R, R - .006, d));
  } else c += vec3(.2, .5, 1.1) * exp(-(d - R) * 16.) * .35;
  c = mix(c, band.rgb, band.a * (l.y < 0. || d > R ? 1. : 0.));
  float m = length(q - vec2(-.82, .42));
  c = mix(c, vec3(1.3, .55, .30) * (.45 + .5 * fbm(q * 24.) + craters(q * 1.6 + 7.)) * smoothstep(-.09, .07, -(q.x + .82) + (q.y - .42)), smoothstep(.092, .087, m));
  return c;
}

vec3 realm(float which, vec2 q, float now) {
  int k = int(mod(which, DOORS));
${PAINTERS.map((name, i) => `  ${i ? 'else ' : ''}if (k == ${i}) return ${name}(q, now);`).join('\n')}
  return vec3(0);
}
/** The light a realm throws on gold. */
vec3 thrown(float which) {
  int k = int(mod(which, DOORS));
  return k == 0 ? vec3(1.5, .42, .12) : k == 1 ? vec3(.15, .95, 1.05) : k == 2 ? vec3(1.4, .22, .62) : k == 3 ? vec3(.12, 1.2, .72) : k == 4 ? vec3(.85, .20, 1.4) : vec3(.35, .45, 1.5);
}

/** How wide a door is that has its edge at a point: the loop's round, drawn down to a point. */
float door(vec2 v) {
  const vec2 n = vec2(${Math.sqrt(1 - down * down).toFixed(4)}, ${(-down).toFixed(4)});
  v.x = abs(v.x);
  return v.x * n.y - v.y * n.x > 0. ? dot(v, n) : length(v);
}

/** What's behind the ankh at a point from the middle of its loop. \`doors\` counts them as they open. */
vec3 beyond(vec2 v, float doors, vec2 lean, float px) {
  // Its edge is as rough for its size when it's wide as when it's small.
  float size = max(door(v), .004), deep = log(size / .03) / NEST;
  vec2 way = v / size;
  float stir = (noise(way * 2.3 + vec2(deep * 2., uTime * .3)) - .5) * .11 + (fbm(way * 6. + vec2(uTime * .25, deep * 5.)) - .47) * .07;
  float in_ = doors - deep + stir;
  float which = floor(in_), past = in_ - which;
  // How wide its own door is by now; a realm comes nearer more slowly than its door opens.
  float wide = .03 * exp(NEST * (doors - which));
  vec2 q = v / pow(wide, .62) * 1.05 + lean * .05;
  gPixel = px / pow(wide, .62) * 1.05;
  // Glass at the edge bends what's in it.
  q *= 1. - .22 * exp(-past * 11.);
  vec3 c = realm(which, q, uTime);
  // The edge is fire: gold on the side that's coming, and its own light on the other.
  float rim = exp(-past * 55.), lip = exp(-(1. - past) * 32.);
  float sparks = .55 + .9 * noise(vec2(atan(v.x, v.y) * 14., uTime * 1.3));
  c *= 1. - .45 * exp(-(1. - past) * 7.);
  c += vec3(4.2, 1.9, .45) * rim * sparks + thrown(which + 1.) * lip * 1.3 * sparks;
  c += thrown(which) * exp(-past * 9.) * .25;
  return c;
}
`;
