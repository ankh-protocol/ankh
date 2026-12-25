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
import { OPENING, program } from './inlay';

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

const LATTICE = 512;
/**
 * Every noise here is between random numbers on a lattice, and a realm asks for
 * hundreds of them in each pixel. So they're worked out once, into a texture: a
 * number, and a direction.
 */
export function lattice(gl: WebGL2RenderingContext): WebGLTexture | undefined {
  const made = program(gl, `${OPENING}
void main() {
  vec2 i = floor(gl_FragCoord.xy); i -= step(${LATTICE / 2}., i) * ${LATTICE}.;
  float h = hash(i), a = 6.28318 * h;
  outColor = vec4(h, .5 + .5 * cos(a), .5 + .5 * sin(a), 1.);
}`);
  if (!made) return undefined;
  const [texture, target] = [gl.createTexture()!, gl.createFramebuffer()];
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, LATTICE, LATTICE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.viewport(0, 0, LATTICE, LATTICE);
  gl.useProgram(made);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(target);
  gl.deleteProgram(made);
  return texture;
}

export const REALMS = `${OPENING}
uniform sampler2D uLattice;
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  return textureLod(uLattice, (i + f * f * (3. - 2. * f) + .5) / ${LATTICE}., 0.).r;
}
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return s; }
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
vec2 way(ivec2 i) { return texelFetch(uLattice, i & 511, 0).gb * 2. - 1.; }
/** Noise without a grain to it, about 0. */
float smooth_(vec2 p) {
  vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6. - 15.) + 10.);
  ivec2 k = ivec2(i);
  vec2 a = way(k), b = way(k + ivec2(1, 0)), c = way(k + ivec2(0, 1)), e = way(k + 1);
  vec4 d = vec4(dot(a, f), dot(b, f - vec2(1, 0)), dot(c, f - vec2(0, 1)), dot(e, f - 1.));
  return mix(mix(d.x, d.y, u.x), mix(d.z, d.w, u.x), u.y);
}
const mat2 TURN = mat2(.8, .6, -.6, .8);
float grain(vec2 p) { float s = 0., a = .6; for (int i = 0; i < 4; i++) { s += a * smooth_(p); p = TURN * p * 2.07 + 5.; a *= .5; } return s; }
/** Weathered stone: ridges that have smaller ridges on their flanks. */
float worn(vec2 p) {
  float s = 0., a = .55, w = 1.;
  for (int i = 0; i < 5; i++) {
    float n = 1. - abs(smooth_(p)) * 2.1; n *= n;
    s += n * a * w; w = clamp(n * 1.5, 0., 1.); p = TURN * p * 2.1 + 3.7; a *= .5;
  }
  return s;
}
/** Glowing gas, drawn out and folded, in three lights. */
vec3 gas(vec2 q, float now, vec3 low, vec3 mid, vec3 high) {
  vec2 w = q * .95 + vec2(now * .008, 0);
  vec2 bend = vec2(fbm(w * 1.2 + 3.), fbm(w * 1.2 + 11.)), curl = vec2(fbm(w * 2.4 + bend * 2.4), fbm(w * 2.4 - bend * 2. + 7.));
  float wide = fbm(w * 1.5 + curl * 2.1), thin = fbm(w * 3.4 + curl * 3.1 + 4.), dust = fbm(w * 2.2 + curl * 1.7 + 19.);
  vec3 c = low * pow(smoothstep(.28, .78, wide), 1.5) * 1.25;
  c += mid * pow(smoothstep(.34, .78, thin * .55 + wide * .45), 2.) * 1.35;
  c += high * pow(smoothstep(.46, .82, thin * .5 + curl.x * .5), 2.4) * 1.9;
  return c * (1. - .82 * smoothstep(.46, .70, dust));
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
/** Birds, far off, gliding: wings that taper from the shoulder and bend at the wrist, and now and then a slow beat. */
float birds(vec2 q, float now, vec2 at) {
  float all = 0.;
  for (int i = 0; i < 7; i++) {
    float k = float(i), own = hash(vec2(k, 4.)), other = hash(vec2(k, 17.)), size = .009 + .009 * own;
    vec2 b = q - at - vec2(mod(now * .006 + k * .043 + other * .10, 1.6) - .8, (own - .5) * .12);
    if (dot(b, b) > size * size * 2.) continue;
    float lean = (other - .5) * .7, cs = cos(lean), sn = sin(lean);
    b = mat2(cs, -sn, sn, cs) * b / size;
    float beat = sin(now * 1.5 + k * 2.4) * .16 * smoothstep(.2, .9, sin(now * .21 + k * 1.7)), x = abs(b.x);
    float wing = (.40 + beat) * x - (.44 + beat * .6) * smoothstep(.30, 1., x) * x, thick = .10 * pow(max(1. - x, 0.), .8) + .010;
    float d = min(max(abs(b.y - wing + thick * .5) - thick, x - 1.), length(b * vec2(1., .55) + vec2(0, .03)) - .09);
    all = max(all, smoothstep(1., -1., d * size / gPixel));
  }
  return all;
}
/** A solid with four sides that lean in to its top, and a point on that: where a ray meets it, facing which way, and how far it's then in it. */
float solid(vec3 from, vec3 way, float wide, float top, float tall, float cap, out vec3 n, out float within) {
  float a = -1e5, b = way.y < 0. ? -from.y / way.y : 1e5;
  n = vec3(0, 1, 0);
  for (int i = 0; i < 8; i++) {
    float sgn = (i & 1) == 0 ? 1. : -1., lean = i > 3 ? top / cap : (wide - top) / tall, reach = i > 3 ? top + lean * tall : wide;
    vec3 m = (i & 2) == 0 ? vec3(sgn, lean, 0) : vec3(0, lean, sgn);
    float away = dot(m, way), t = (reach - dot(m, from)) / (abs(away) < 1e-6 ? 1e-6 : away);
    if (away < 0.) { if (t > a) { a = t; n = m; } } else b = min(b, t);
  }
  n = normalize(n); within = b - a;
  return a;
}

/** Pyramids before a great red sun, in the last of the light, and dunes with it along their crests. */
vec3 desert(vec2 q, float now) {
  const float H = -.15;
  float up = q.y - H, d = length(q - vec2(0, .14));
  vec3 haze = vec3(1.05, .27, .10);
  const float DUNES = 17.;
  // From the front, so that nothing's painted that is hidden.
  vec3 sand = vec3(0); float open = 1.;
  for (float i = DUNES - 1.; i >= 0.; i--) {
    // Each is its own: a peak, and two long sides that sink into the ones before it.
    float k = i / DUNES * 5.6, near = (k + 1.) / 6.6, own = hash(vec2(i, 5.)), other = hash(vec2(i, 11.));
    float at = (fract(i * .618 + .13) * 2. - 1.) * 1.55, tall = (.040 + .044 * k) * (.7 + .6 * own), base = H - .018 - .050 * k - .026 * k * k;
    if (q.y > base + tall * 1.15 + .05) continue;
    float x = q.x - at, to = at < 0. ? 1. : -1., wide = tall * (x * to > 0. ? 4.6 + other * 2. : 2.6 + own);
    float u = sqrt(x * x / (wide * wide) + .0016), top = base + tall * (1.75 * exp(-u * 1.05) - .72) + .10 * tall * grain(vec2(q.x * 3. / (.4 + k * .4), i));
    float below = top - q.y;
    // Sand smokes off the crests.
    if (below < 0.) sand += open * vec3(1.5, .50, .13) * exp(below * (80. - k * 7.) - u * 1.6) * max(grain(vec2(q.x * 7. - now * .35, q.y * 30.)) + .18, 0.) * .5;
    float cover = in_(-below, .0012);
    if (cover <= 0.) continue;
    // Down from the peak winds an edge, with the light on one side of it and night on the other.
    float b = max(below, 0.) / tall, wind = (.34 * sin(b * 2.1 + own * 6.) * sqrt(b) - .30 * b * to + .12 * smooth_(vec2(b * 1.7, i * 7.)) * b);
    float past = (x / tall - wind) * to, lit = smoothstep(-.03 - .10 * b, .03 + .22 * b, past);
    float roll = grain(vec2(x / tall * .55, b * .9 + i * 4.)), seen = fine(260. / (1. + k * .8));
    float ripple = sin(b * 34. + x / tall * 7. + roll * 7. + 2. * smooth_(vec2(x / tall * 5., b * 7.))) * seen * near * smoothstep(.05, .5, b);
    vec3 s = mix(vec3(.040, .008, .058), vec3(1.65, .40, .07), lit * exp(-max(past, 0.) * .13) * (.72 + roll * .7) * mix(1., .55, smoothstep(.4, 2.2, b)));
    s += vec3(.16, .022, .12) * (1. - lit) * (.35 + roll) * exp(-b * .5);
    s *= 1. + ripple * (.05 + .07 * lit) + smooth_(q * 210.) * .22 * fine(210.) * near;
    s += vec3(2.8, 1.15, .28) * exp(-below * (190. - k * 15.) - u * .7) * (.25 + .75 * lit) + vec3(2.0, .70, .14) * exp(-abs(past) * 16.) * exp(-b * 1.7) * .28;
    s += vec3(3., 1.9, .8) * stars(q + i, 60.) * lit * near * .5;
    s *= .45 + .85 * exp(-abs(q.x) * 1.1);
    sand += open * cover * mix(haze, s, clamp(.34 + .85 * near, 0., 1.));
    open *= 1. - cover;
    if (open < .004) return sand;
  }
  vec3 c = mix(vec3(.62, .11, .07), vec3(.085, .014, .10), smoothstep(0., .62, up));
  c = mix(c, vec3(.010, .006, .040), smoothstep(.4, 1.25, up));
  c += vec3(1.3, 1.15, 1.2) * (stars(q + 2., 23.) + stars(q + 6., 45.) * .8) * smoothstep(.25, .75, up);
  vec3 air = gas(vec2(q.x * .75, q.y * 1.7) + 6., now, vec3(.30, .05, .55), vec3(1.5, .17, .24), vec3(2.8, 1.0, .22));
  c += air * (.35 + .9 * exp(-d * .9)) * smoothstep(-.05, .3, up);
  // The sun: fire that turns over slowly, darker to its edge, behind bars of dust.
  float disc = in_(d - .40, .003);
  if (disc > 0.) {
    vec2 g = (q - vec2(0, .14)) * 5.; g *= 1. + .5 * dot(g, g) / 16.;
    float boil = worn(g + vec2(grain(g * .7 + now * .05), grain(g * .7 - now * .04)) * 1.3), edge = sqrt(max(1. - d * d / .16, 0.));
    vec3 fire = mix(vec3(.80, .07, .02), vec3(2.9, .80, .10), clamp(boil * .85 + edge * .35 - .1, 0., 1.)) * (.55 + .6 * edge);
    float bars = smoothstep(.02, .22, grain(vec2(q.x * 1.6 + now * .015, q.y * 11.)) + .10 - up * .28);
    c = mix(c, mix(fire, vec3(.42, .05, .06), bars * .62), disc);
  }
  c += vec3(1.5, .38, .08) * exp(-max(d - .40, 0.) * 7.) * (1. - disc) * .75 + vec3(2.2, 1.1, .3) * exp(-d * 5.) * .5;
  // They stand on one ground, squared to each other, and are seen from one place.
  const float EYE = .07, LENS = 2.6; const mat2 YAW = mat2(.777, .629, -.629, .777);
  c = mix(c, haze * 1.05, smoothstep(.05, -.005, up) * .9);
  for (int i = 0; i < 5; i++) {
    // From the back: how far to the side, how far away, and how high.
    vec3 at = i == 0 ? vec3(5.7, 5.0, 1.16) : i == 1 ? vec3(-4.5, 3.7, .60) : i == 2 ? vec3(2.25, 3.35, 1.22) : i == 3 ? vec3(-1.22, 2.25, 1.28) : vec3(-2.36, 1.95, .36);
    vec3 from = vec3(-at.x, EYE, -at.y * LENS), way = vec3(q.x, up, LENS), n; float within, half_ = at.z * .787;
    from.xz = YAW * from.xz; way.xz = YAW * way.xz;
    float t = solid(from, way, half_, half_ * .075, at.z * .925, at.z * .075, n, within);
    if (within <= 0. || t <= 0.) continue;
    float cover = clamp(within / (gPixel * t * 2.2), 0., 1.);
    vec3 p = from + way * t, sun = normalize(vec3(-at.x / at.y * 1.6, .30, -.22)); sun.xz = YAW * sun.xz;
    float h = p.y / at.z, along = abs(n.x) > abs(n.z) ? p.z : p.x, faces = dot(n, sun), lit = smoothstep(-.10, .95, faces);
    // Courses of blocks, the size that blocks are, worn as the wind has worn them.
    float course = p.y / .030, row = floor(course), run = along / .052 + hash(vec2(row, at.z)) * 9.; vec2 f = vec2(fract(run), fract(course));
    float seen = fine(t / .030) , block = hash(vec2(floor(run), row + at.x * 50.)), old = worn(vec2(along * 1.7 + n.x * 9., p.y * 2.2) + at.x), streak = grain(vec2(along * 11. + n.z * 5., p.y * 1.5));
    float ledge = smoothstep(0., .16, f.y) * smoothstep(0., .07, min(f.x, 1. - f.x)), lip = smoothstep(.70, .95, f.y);
    float stone = mix(.88, (.80 + .30 * block) * (.50 + .50 * ledge) + lip * .22 * lit, seen) * (.62 + .50 * old + .45 * streak);
    vec3 m = mix(vec3(.030, .009, .060), vec3(1.9, .52, .10), lit * lit) * mix(1., .55 + .75 * h, lit) + vec3(.22, .035, .05) * (1. - lit) * exp(-h * 3.);
    m *= stone;
    // The casing is still on its head, and that is gold.
    m = mix(m, mix(vec3(.55, .16, .03), vec3(3.6, 2.0, .62), lit) * (.8 + streak * .5), smoothstep(.922, .927, h));
    m += vec3(2.6, 1.0, .22) * exp(-within / t * 26.) * lit * .6;
    float air = clamp(1. - exp(-(t - 1.6) * .20) + exp(-max(up, 0.) * 15.) * .85, 0., .97);
    m = mix(m, haze * (1. + .7 * grain(vec2(q.x * 3. - now * .04, up * 9.))), air);
    c = mix(c, m, cover);
  }
  return sand + open * mix(c, vec3(.03, .005, .03), birds(q, now, vec2(.15, .52)) * .9);
}

float box(vec2 p, vec2 half_) { p = abs(p) - half_; return length(max(p, 0.)) + min(max(p.x, p.y), 0.); }
float join_(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
/** How far a point is from a cliff: a great stack, an arch from it out to the side, and the land that comes down to that. */
float cliff(vec2 p, float seed) {
  float lean = p.y * .16;
  float d = box(p - vec2(-.02, .22 + p.x * .10), vec2(.165 - lean * .45, .34)) - .045;
  vec2 a = vec2(p.x + .47, max(p.y - .24, 0.));
  float thick = .085 + .035 * smoothstep(.2, .5, p.y) + .05 * exp(-max(p.y, 0.) * 13.);
  d = join_(d, abs(length(a) - .285) - thick, .10);
  d = join_(d, box(p - vec2(-1.32, .22), vec2(.50 - lean, .42)) - .05, .10);
  if (d > .15) return d;
  return d + (grain(p * vec2(2.6, 2.4) + seed * 9.) * .13 + smooth_(p * 11. + seed) * .020) + (worn(p * vec2(8., 5.) + seed * 5.) - .5) * .022;
}
/** How far its face stands out: buttresses, the cracks between them, and the beds it was laid down in. */
float face(vec2 p, float seed) {
  return worn(vec2(p.x * 7. + .4 * smooth_(p * 6.), p.y * 2.3) + seed * 7.) * .055 + worn(p * 15. + seed) * .012 + grain(vec2(p.x * 2., p.y * 19. + p.x * 3.) + seed) * .014;
}
/** Stone arches in a still sea at nightfall, with falls that have their own light. */
vec3 sea(vec2 q, float now) {
  const float H = -.14;
  float up = q.y - H, under = max(-up, 0.);
  float z = .60 / (.07 + under);
  vec2 g = vec2(q.x * z, z * 1.7);
  vec2 chop = up < 0. ? vec2(grain(g * vec2(3., 5.) + vec2(now * .2, now * .5)), grain(g * vec2(2.4, 7.) + vec2(4., -now * .4))) : vec2(0);
  // The water has all of it again, broken and drawn out.
  vec2 s = vec2(q.x + chop.x * (.012 + under * .05), up < 0. ? under * 1.10 + chop.y * (.02 + under * .16) : up);
  s.y = abs(s.y);
  vec3 haze = vec3(.95, .34, .42);
  float mid = length(s - vec2(0, .12));
  vec3 c = mix(vec3(.80, .26, .32), vec3(.045, .10, .30), smoothstep(.0, .55, s.y));
  c = mix(c, vec3(.008, .018, .085), smoothstep(.35, 1.2, s.y));
  c += vec3(1.1, 1.25, 1.4) * (stars(s + 1., 23.) + stars(s + 7., 45.) * .8) * smoothstep(.22, .7, s.y);
  c += gas(vec2(s.x * .8, s.y * 1.25) + 13., now, vec3(.03, .42, .75), vec3(.95, .16, .62), vec3(2.6, .95, .42)) * smoothstep(.02, .30, s.y) * (.55 + .8 * exp(-mid * 1.2));
  vec2 m = s - vec2(-.60, .60); float moon = length(m);
  if (moon < .17) {
    vec3 n = vec3(m / .15, sqrt(max(1. - dot(m, m) / .0225, 0.)));
    float seas = smoothstep(-.12, .22, grain(m * 11. + 3.)), pits = worn(m * 26.);
    c = mix(c, vec3(1.75, 1.5, 1.35) * (.42 + .60 * seas) * (.72 + .40 * pits) * smoothstep(-.10, .85, dot(n, normalize(vec3(.75, -.45, .35)))) + vec3(.02, .03, .07), in_(moon - .15, .0015));
  }
  c += vec3(.55, .55, .75) * exp(-max(moon - .15, 0.) * 13.) * step(.15, moon) * .45;
  // Towers of cloud, dark in themselves, with the last light along their edges.
  vec2 tower = cloud(vec2(s.x * 1.5 + now * .010, s.y * 2.5 + 3.), vec2(-s.x, .15 - s.y), now);
  float much = smoothstep(.44, .62, tower.x + .20 * smoothstep(.42, .05, s.y)) * smoothstep(.0, .10, s.y) * smoothstep(.75, .25, s.y);
  c = mix(c, mix(vec3(.075, .035, .17), vec3(2.3, .82, .46), pow(tower.y, 2.4)), much * .90);
  c += vec3(2.0, .85, .32) * exp(-mid * 4.6) * .7;
  if (up < 0.) {
    c = mix(c * vec3(.62, .80, .92), vec3(.004, .045, .105), smoothstep(.02, .85, under) * .72);
    // Swells, each with the light in its top, and what lives in it glowing.
    float swell = worn(g * vec2(.8, 2.2) + vec2(now * .05, now * .22));
    c += vec3(.02, .34, .42) * pow(swell, 3.) * smoothstep(.02, .5, under) * .9;
    c += vec3(.25, 1.5, 1.35) * stars(vec2(q.x * z * .30, z * .30) + 3. + now * .004, 34.) * smoothstep(.06, .4, under) * .9;
    float glade = exp(-pow(q.x / (.07 + under * .30), 2.));
    c += vec3(3.4, 1.5, .55) * smoothstep(.02, .30, chop.y + chop.x * .4) * glade * exp(-under * .9) * 1.3;
    float pale = exp(-pow((q.x + .60) / (.04 + under * .14), 2.));
    c += vec3(.9, 1.0, 1.25) * smoothstep(.05, .30, chop.y) * pale;
    c = mix(c, haze * 1.2, exp(-under * 38.) * .6);
  }
  for (int i = 0; i < 4; i++) {
    // From the back: where its stack is, its size, how far below the horizon it meets the sea, and how much haze is before it.
    float k = float(i);
    vec4 o = i == 0 ? vec4(-.27, .23, .014, .60) : i == 1 ? vec4(.37, .40, .030, .36) : i == 2 ? vec4(-.80, .98, .085, .04) : vec4(.86, 1.12, .105, .0);
    float shore = up + o.z, deep = max(-shore, 0.), wet = step(shore, 0.), size = o.y, side = sign(o.x);
    vec2 v = vec2(q.x, shore);
    if (shore < 0.) v = vec2(q.x + chop.x * (.004 + deep * .045), abs(-shore + chop.y * (.008 + deep * .13)));
    vec2 p = vec2((o.x - v.x) * side, v.y) / size;
    float px = gPixel / size, d = cliff(p, k), cover = smoothstep(max(px, .0015), -max(px, .0015), d);
    // Its falls come over a notch in its brow, the great one and a thread beside it.
    float brow = (i == 2 ? .580 : i == 3 ? .585 : .555) + p.x * .10, fell = max(brow - p.y, 0.), quick = sqrt(fell);
    vec3 stone = vec3(0);
    if (cover > 0.) {
      const vec2 e = vec2(.005, 0);
      float out_ = face(p, k), round_ = smoothstep(0., -.13, d);
      vec2 slope = vec2(cliff(p + e, k) - d, cliff(p + e.yx, k) - d) / e.x * (1. - round_) * 1.1 - vec2(face(p + e, k) - out_, face(p + e.yx, k) - out_) / e.x * 1.05;
      vec3 n = normalize(vec3(slope, .62 + round_ * .5));
      // The light is in the middle of the page, so towards the middle is its bright side.
      float sun = pow(max(dot(n, normalize(vec3(.95, .26, .30))), 0.), 1.4), cleft = smoothstep(.012, .050, out_);
      stone = vec3(.026, .018, .070) + vec3(2.1, .68, .28) * sun * (.35 + .65 * smoothstep(-.9, .2, p.x));
      stone += vec3(.035, .15, .34) * max(n.y, 0.) * .8 + vec3(.0, .20, .25) * max(-n.y, 0.) * exp(-p.y * 7.);
      stone *= .20 + .95 * cleft;
      stone *= .80 + .5 * grain(p * vec2(9., 60.) + k);
      // Things grow where they can hold on, and hang from the top.
      float leaf = grain(p * vec2(46., 26.) + k), high = smoothstep(.085, .0, -d) * smoothstep(.30, .46, p.y) * smoothstep(-.2, .5, slope.y);
      float green = smoothstep(.10, .34, high * .55 + n.y * .30 + leaf * .55 - .10);
      stone = mix(stone, mix(vec3(.004, .026, .026), vec3(.46, .56, .13), clamp(sun * 1.1 + leaf * .7, 0., 1.)), green * .88);
      stone += vec3(2.3, .85, .36) * exp(d * 75.) * smoothstep(-.1, .7, dot(normalize(slope + 1e-4), vec2(.96, .28))) * .6;
      // It's dark and shining where it's wet.
      stone *= 1. - .6 * exp(-pow((p.x + .02) * 9., 2.)) * smoothstep(-.02, .1, fell) - .5 * exp(-p.y * 40.);
      for (int j = 0; j < 2; j++) {
        float w = (p.x - (j == 0 ? (i == 3 ? .035 : -.03) : (i == 3 ? -.075 : .070)) + .010 * smooth_(vec2(fell * 5., k + 3.))) / ((j == 0 ? .034 : .010) * (1. + quick * .9));
        if (abs(w) > 1.8) continue;
        // It's drawn out as it goes faster, and comes apart.
        float hung = quick * (j == 0 ? 7. : 9.) - now * .85, strands = noise(vec2(w * 7. + k, hung * .7)) * .55 + noise(vec2(w * 19., hung * 1.6)) * .45, lace = noise(vec2(w * 44., hung * 4.2));
        float sheet = smoothstep(1.25, .55, abs(w) + (strands - .5) * (.5 + quick)) * smoothstep(-.004, .030, brow - p.y - .022 * w * w + (strands - .5) * .05);
        float body = clamp(smoothstep(.30, .74, strands + .24 - quick * .22) * .9 + (lace - .4) * .4, 0., 1.);
        vec3 water = mix(vec3(.02, .20, .36), vec3(.62, 1.15, 1.30), body * (.5 + .5 * lace)) * (1.1 - .35 * abs(w)) + vec3(1.7, .85, .5) * pow(body, 3.) * smoothstep(-.6, 1.1, w) * .5;
        stone = mix(stone, water, sheet * clamp(body * 1.3 + .05, 0., .96));
      }
    }
    vec3 air = haze * (1. + .4 * grain(vec2(q.x * 4. + now * .02, v.y * 14.)));
    stone = mix(stone, air, clamp(o.w + exp(-p.y * 22.) * .16, 0., 1.));
    // What the sea has of it is darker, and its color.
    stone = mix(stone, stone * vec3(.50, .66, .78) + vec3(.002, .020, .045), wet);
    c = mix(c, stone, cover * (1. - wet * smoothstep(.0, .9, deep) * .45));
    // Spray where it lands, and foam that goes out from there and along the foot of the rock.
    vec2 land = vec2(p.x + .01, shore / size); float puff = .55 + 1.1 * (fbm(land * vec2(9., 11.) + vec2(k, -now * .22)) - .3);
    c += mix(vec3(.60, 1.15, 1.30), haze, o.w) * exp(-pow(land.x * 7., 2.) - pow(max(land.y, 0.) * 7.5, 2.) - max(-land.y, 0.) * 30.) * puff * (1. - o.w * .6);
    float foot = smoothstep(.03, -.02, cliff(vec2(p.x, .012), k)), lap = exp(-pow((shore / size + .006 + .006 * smooth_(vec2(p.x * 24., now * .5))) * 95., 2.));
    c += vec3(.75, 1.0, 1.05) * foot * lap * (.4 + .6 * noise(vec2(p.x * 90., now * .8))) * (1. - o.w) * .8;
    if (shore < 0.) c += vec3(.55, 1.05, 1.15) * exp(-pow(land.x * 4.2, 2.) - deep / size * 15.) * smoothstep(.40, .75, noise(vec2(land.x * 34., deep / size * 95. - now * .7))) * (1. - o.w) * .7;
  }
  return mix(c, vec3(.02, .012, .05), birds(q, now, vec2(-.05, .46)) * .85);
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

/** Ranges of snow under an aurora, that have its light on them, and the lake that has it all twice. */
vec3 north(vec2 q, float now) {
  const float H = -.18;
  float up = q.y - H, under = max(-up, 0.), z = .60 / (.08 + under);
  float wave = up < 0. ? grain(vec2(q.x * z * 2.4, z * 10. + now * .25)) : 0.;
  vec2 s = vec2(q.x + wave * (.010 + under * .05), abs(up + wave * (.010 + under * .09)));
  vec3 mist = vec3(.035, .25, .30);
  // The mountains first, from the nearest, so that nothing's painted that is hidden.
  vec3 land = vec3(0), c = vec3(0); float open = 1.;
  for (int i = 9; i >= 0; i--) {
    // Where its summit is, how high, and how steep.
    vec3 of = i == 0 ? vec3(-.62, .46, .95) : i == 1 ? vec3(.50, .40, .90) : i == 2 ? vec3(.10, .20, .62) : i == 3 ? vec3(1.02, .72, 1.12) : i == 4 ? vec3(-1.16, .66, 1.05)
      : i == 5 ? vec3(-.40, .25, .72) : i == 6 ? vec3(.66, .32, .80) : i == 7 ? vec3(-.86, .37, .80) : i == 8 ? vec3(1.36, .44, .74) : vec3(-1.48, .40, .66);
    float k = float(i), near = k / 9., x = s.x - of.x;
    if (abs(x) * of.z > of.y * 1.35) continue;
    float a = abs(x), jag = grain(vec2(s.x * 6.5, k * 7.)) * .16 * smoothstep(0., .22, a) + grain(vec2(s.x * 25., k * 3.)) * .035;
    float top = of.y - (a - .06 * (1. - exp(-a * 9.))) * of.z + jag * (.35 + of.y), below = top - s.y;
    float cover = in_(-below * .75, .0012);
    if (cover <= 0.) continue;
    // Its great ridge comes down from the summit towards us, with a bright side and a dark one.
    float fall = max(of.y - s.y, 0.), to = of.x > 0. ? -1. : 1.;
    float ridge = x - (grain(vec2(s.y * 5., k * 5.)) * .55 + .10 * to) * fall - grain(vec2(s.y * 26., k)) * .025, side = ridge * to;
    float bright = smoothstep(-.006 - fall * .03, .006 + fall * .03, side), out_ = sign(ridge);
    // Down each side go couloirs, steeply and away from the ridge.
    vec2 g = vec2(x * .86 + s.y * .50 * out_, -s.y * .86 + x * .50 * out_) + k * 3.1;
    g += vec2(smooth_(g * 7.), smooth_(g * 7. + 9.)) * .05 + vec2(smooth_(g * 23.), 0) * .012;
    vec2 m2 = vec2(g.x * 9., g.y * 5.); const float e = .06;
    float h0 = worn(m2), across = (worn(m2 + vec2(to * e, e * .5)) - h0) / e, chips = grain(g * vec2(75., 48.));
    float lit = clamp(mix(.10, .66, bright) - across * .085 + chips * .22, 0., 1.);
    // Snow lies in the hollows and on the heights; the ribs between are bare, and more of them lower down.
    float bare = smoothstep(-.05, .13, (h0 - .52) * .42 + grain(g * vec2(17., 9.)) * .50 + chips * .22 + below * .42 - .09);
    vec3 snow = mix(vec3(.016, .055, .17), vec3(.80, 1.12, 1.12), lit * lit) + vec3(.01, .20, .12) * lit;
    vec3 rock = mix(vec3(.003, .008, .024), vec3(.17, .17, .20), lit * lit) * (.8 + chips);
    vec3 m = mix(snow, rock, bare * .96);
    m += vec3(1.7, .85, .38) * exp(-length(s - vec2(0, .14)) * 3.2) * lit * .8;
    float air = clamp(.52 * (1. - near) + exp(-s.y * (11. + k * 1.2)) * .62, 0., .97);
    m = mix(m, mist * (.95 + .9 * grain(vec2(s.x * 3. + now * .03, s.y * 13. + k))), air);
    land += open * cover * m;
    open *= 1. - cover;
    if (open < .004) break;
  }
  if (open >= .004) {
    c = mix(vec3(.035, .20, .26), vec3(.008, .030, .115), smoothstep(0., .7, s.y));
    c = mix(c, vec3(.004, .006, .035), smoothstep(.5, 1.5, s.y));
    c += gas(s * .9 + 31., now, vec3(.03, .10, .42), vec3(.32, .06, .50), vec3(.25, .55, .65)) * smoothstep(.1, .6, s.y) * .8;
    c += vec3(1.1, 1.25, 1.5) * (stars(s, 23.) + stars(s + 5., 45.) * .8) * smoothstep(.15, .6, s.y) * 1.2;
    for (int i = 0; i < 3; i++) {
      float k = float(i), flow = noise(vec2(s.x * .9 + k * 3. - now * .02, now * .03 + k));
      float low = .40 + k * .17 + (flow - .5) * .62 + .05 * sin(s.x * 5. + now * .15 + k * 2.), over = s.y - low;
      float thread = fbm(vec2(s.x * 13. + flow * 9. + over * 1.2, now * .10 + k * 4.)), fine2 = noise(vec2(s.x * 70. + flow * 40., now * .3 + over * 2.)), broad = noise(vec2(s.x * 2.6 - now * .05, k + 6.));
      float curtain = smoothstep(-.05, .03, over) * exp(-max(over, 0.) * (3.0 - k * .4)) * (.12 + 1.9 * thread * thread * 1.6 + .35 * fine2 * thread) * (.25 + broad);
      c += mix(mix(vec3(.10, 1.75, .70), vec3(.06, .75, 1.2), smoothstep(.0, .35, over)), vec3(1.0, .14, 1.15), smoothstep(.18, .75, over)) * curtain * (.86 - k * .16);
    }
  }
  c = land + open * c;
  // Forest down to the water: rows of it, with mist lying between them.
  for (int i = 0; i < 4; i++) {
    float k = float(i), near = k / 3., size = i == 0 ? .030 : i == 1 ? .046 : i == 2 ? .070 : .104, aside = abs(s.x), step_ = size * .21;
    if (s.y > size * 1.5) continue;
    float bank = size * .12 * noise(vec2(s.x * 7., k)), tree = in_(s.y - bank * smoothstep(.1, .5, aside), .0015), glow = 0.;
    for (int j = -2; j < 3; j++) {
      float id = floor(s.x / step_) + float(j), own = hash(vec2(id, k * 7. + 2.)), other = hash(vec2(id, k * 7. + 31.)), x0 = (id + .5 + (own - .5) * 1.1) * step_;
      // Where it stands thick it's tall, and it dwindles to its edges.
      float stand = smoothstep(.34, .85, noise(vec2(x0 * 3.1 + k * 5.3, k + 2.)) * .75 + (abs(x0) - .42 - k * .16) * .75 + .22), tall = size * stand * (.50 + .75 * other * other + .25 * own);
      if (tall < size * .12) continue;
      vec2 p = vec2(s.x - x0, s.y) / tall; p.x += (own - .5) * .05 * p.y; float a = abs(p.x), left = 1. - p.y;
      if (left < 0. || a > .30) continue;
      // Boughs hang, and no two of them are as long; needles break up their edges.
      float hang = p.y + a * (.75 - .5 * p.y), sd = p.x > 0. ? 9. : 0.;
      float bough = noise(vec2(hang * (15. + 7. * own), id * 3.7 + sd + k)), sprig = noise(vec2(hang * 44. + id, a * 22. + sd)), needle = noise(vec2(p.x * 95. + id, hang * 120.));
      float reach = (.19 + .05 * other) * pow(left, .88) * (.42 + .62 * bough + .30 * (sprig - .5)) * smoothstep(-.05, .10, p.y) + .004;
      float in2 = smoothstep(1., -1., (a - reach + (needle - .5) * .022 * left) * tall / max(gPixel, .0005));
      if (in2 < .01) continue;
      tree = max(tree, in2);
      float turned = .5 + .5 * clamp(-p.x * sign(s.x) / max(reach, .01), -1., 1.);
      glow = max(glow * (1. - in2), in2 * smoothstep(.40, .85, bough * .55 + sprig * .45) * (.25 + .75 * turned) * (.45 + .55 * p.y));
    }
    vec3 pine = mix(vec3(.002, .011, .016), vec3(.075, .235, .235), glow) + vec3(.9, .5, .2) * glow * exp(-aside * 4.) * .3;
    c = mix(c, mix(mist * .8, pine, .40 + .56 * near), tree);
    c = mix(c, mist * 1.15, exp(-s.y / size * 4.5) * .34 * (1. - near * .7) * (.6 + .8 * noise(vec2(s.x * 6. + now * .03, k))));
  }
  c += vec3(1.3, .85, .42) * exp(-length(s - vec2(0, .14)) * 4.2) * .8;
  if (up < 0.) {
    c = mix(c * vec3(.62, .82, .90), vec3(.002, .014, .036), smoothstep(.05, 1., under) * .62);
    c += vec3(1.8, 1.1, .5) * smoothstep(.05, .32, wave) * exp(-pow(q.x / (.05 + under * .25), 2.)) * .8;
    c = mix(c, mist * 1.3, exp(-under * 34.) * .5);
  }
  return c;
}

/** Two rows of obelisks along a road, before what's already there, on a ray that has come \`gone\` already. */
vec3 road(vec3 c, vec3 from, vec3 way, float gone, vec3 haze, float spark, float now) {
  float hand = sign(way.x + 1e-5);
  from.x *= hand; way.x *= hand;
  for (int i = 6; i >= 0; i--) {
    float moved = now * .10, depth = float(i) + 1. - fract(moved), id = float(i) + floor(moved) + hand * 40., far = smoothstep(1., 6.6, depth);
    vec3 o = from - vec3(.42, 0, depth * .86), n, n2; float within, within2;
    const float WIDE = .056, TOP = .036, TALL = .60, CAP = .058;
    float t = solid(o, way, WIDE, TOP, TALL, CAP, n, within), t2 = solid(o, way, .078, .072, .026, .010, n2, within2);
    bool foot = within2 > 0. && t2 > 0. && (within <= 0. || t2 < t);
    if (foot) { t = t2; n = n2; within = within2; }
    if (within <= 0. || t <= 0.) continue;
    float span = t + gone, cover = clamp(within / (gPixel * span * 2.2), 0., 1.) * smoothstep(.22, .42, span) * smoothstep(6.9, 5.6, depth);
    vec3 p = o + way * t;
    bool inner = abs(n.x) > abs(n.z), cap = !foot && p.y > TALL;
    float wide = foot ? .078 : cap ? max(TOP * (1. - (p.y - TALL) / CAP), 1e-4) : mix(WIDE, TOP, clamp(p.y / TALL, 0., 1.)), u = (inner ? p.z : p.x) / wide;
    // Black stone, polished: the storm is in it, and the light at the end of the road along its near side.
    float vein = pow(worn(vec2(u * .5 + id, p.y * 7.) + (inner ? 5. : 0.)), 4.), pits = grain(vec2(u * 3., p.y * 55.) + id), r = max(1. - abs(u), 0.);
    vec3 m = inner ? vec3(.34, .085, .24) * (.45 + .75 * exp(-abs(p.y - .16) * 3.)) : vec3(.014, .006, .036);
    m += (inner ? vec3(.70, .20, .42) : vec3(.10, .02, .22)) * vein * .40;
    m += vec3(.42, .10, .62) * smoothstep(.42, .72, fbm(vec2(u * .5 + way.x * 3., p.y * 6. + way.y * 3. + now * .04) + id)) * (inner ? .30 : .20);
    m *= .82 + pits * .6;
    m += vec3(.8, .55, 1.5) * max(spark * hand * (inner ? -1. : .4), abs(spark) * .25) * .4;
    if (!foot && !cap) {
      // The signs in it are gold, and lit from within, one after another.
      float lod = max(log2(gPixel * span * 1024. / TALL), 0.); vec2 to = vec2(clamp(u * .5 * (inner ? -1. : hand) + .5, 0., 1.), 1. - p.y / TALL);
      float cut = textureLod(uSigns, to, lod).r, glow = textureLod(uSigns, to, lod + 3.).r, alive = .45 + .85 * smoothstep(.35, .8, noise(vec2(p.y * 9. - now * .5, id)));
      m = mix(m, m * .4, smoothstep(.02, .3, glow) * .5);
      m += (vec3(3.2, 1.5, .36) * smoothstep(.15, .7, cut) + vec3(1.5, .50, .11) * glow * .7) * alive * (inner ? .8 : 1.);
    }
    if (cap) m = (inner ? vec3(3.3, 1.75, .52) : vec3(.95, .36, .06)) * (.85 + pits * .5);
    // Its arrises are worn a little, and hold the light.
    m += (inner ? vec3(1.9, .75, .70) : vec3(1.3, .45, .75)) * exp(-r * wide / max(.0016, gPixel * span * .7)) * (foot ? .25 : .5);
    float air = clamp(far * .80 + exp(-max(p.y, 0.) * 26.) * .28, 0., 1.);
    c = mix(c, mix(m, haze, air), cover);
    c += vec3(2.2, 1.0, .30) * exp(-length(p - vec3(0, TALL + CAP * .5, 0)) * 26.) * .22 * (1. - far) * cover;
  }
  return c;
}
/** The eye of a violet storm, over a road of black obelisks standing in water. */
vec3 storm(vec2 q, float now) {
  const float H = -.18;
  float up = q.y - H, under = max(-up, 0.), z = .60 / (.08 + under);
  float beat = now * .20, which = floor(beat), flash = smoothstep(0., .02, fract(beat)) * exp(-fract(beat) * 6.) * step(.3, hash(vec2(which, 7.)));
  float wave = up < 0. ? grain(vec2(q.x * z * 2.2, z * 9. + now * .6)) : 0.;
  vec2 s = vec2(q.x + wave * (.006 + under * .03), abs(up + wave * (.012 + under * .13)));
  // It all goes round the light.
  vec2 v = (s - vec2(0, .18)) * vec2(1., 1.45); float d = length(v), turn = .95 * log(d + .10) - now * .018, cs = cos(turn), sn = sin(turn);
  vec2 g = mat2(cs, -sn, sn, cs) * v;
  vec2 k1 = cloud(g * 1.9 + 3., -g * 1.3, now);
  vec3 haze = vec3(.44, .07, .42);
  vec3 c = mix(vec3(.010, .004, .045), vec3(.13, .022, .34), smoothstep(.30, .72, k1.x));
  c += gas(g * 1.15 + 23., now * 2., vec3(.20, .06, .95), vec3(1.25, .12, .95), vec3(2.6, .85, .75)) * (.50 + .95 * exp(-d * 1.5));
  c = mix(c, vec3(1.45, .40, 1.25), pow(k1.y, 3.) * smoothstep(.36, .7, k1.x) * .62 * (.35 + exp(-d * 1.2)));
  c *= mix(.20, 1., smoothstep(.62, .40, fbm(g * 2.6 + 41.)));
  c = mix(c, haze, exp(-s.y * 8.) * .72);
  c += vec3(2.0, .95, .50) * exp(-d * 4.2) * .9;
  // Lightning is within the cloud first, and then one thread of it.
  float bx = (hash(vec2(which, 3.)) - .5) * 1.6; bx += bx < 0. ? -.35 : .35;
  c += vec3(1.3, .9, 2.4) * flash * exp(-pow(length((s - vec2(bx, .75)) * vec2(1., 1.3)), 2.) * 3.) * (.2 + 2. * k1.x * k1.x + k1.y);
  float path = bx + grain(vec2(s.y * 2.6, which * 3.)) * .50 + grain(vec2(s.y * 15., which + 5.)) * .06, bolt = abs(s.x - path);
  float path2 = path + (.55 - s.y) * (.35 + grain(vec2(s.y * 9., which + 9.)) * .5), fork = abs(s.x - path2) + step(.55, s.y) * 9.;
  c += vec3(2.6, 2.1, 3.) * (exp(-bolt * 420.) * 2. + exp(-bolt * 26.) * .28 + exp(-fork * 620.) * 1.1 + exp(-fork * 40.) * .12) * flash * smoothstep(1.2, .8, s.y);
  // The water has them as it has the sky, and then they stand in it themselves.
  const float EYE = .085;
  vec3 eye = vec3(0, EYE, 0), look = vec3(q.x, up, 1);
  float spark = flash * sign(bx);
  if (up < 0.) {
    float reach = EYE / max(under, 1e-4);
    c = road(c, vec3(q.x * reach, 0, reach), vec3(s.x, s.y, 1), reach, haze, spark, now);
    c = mix(c * vec3(.70, .60, .86), vec3(.008, .003, .035), smoothstep(.05, 1., under) * .62);
    c += vec3(2.8, 1.2, .75) * smoothstep(.05, .32, wave) * exp(-pow(q.x / (.06 + under * .30), 2.)) * .9;
    c += vec3(.30, .06, .55) * pow(worn(vec2(q.x * z * .8, z * 2.4 + now * .15)), 3.) * smoothstep(.02, .4, under) * .55;
    c = mix(c, haze * 1.2, exp(-under * 30.) * .55);
  }
  c = road(c, eye, look, 0., haze, spark, now);
  float rain = smoothstep(.80, 1., noise(vec2(q.x * 70. + q.y * 8., q.y * 1.6 + now * 3.6))) * .6 + smoothstep(.82, 1., noise(vec2(q.x * 130. + q.y * 15., q.y * 2.6 + now * 4.4))) * .4;
  return c + vec3(.8, .55, 1.3) * rain * (.07 + flash * .25) * smoothstep(.0, .5, length(q));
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
