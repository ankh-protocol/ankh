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
import { OPENING, fill } from './cast';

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
export const LATTICE_OF = `${OPENING}
void main() {
  vec2 i = floor(gl_FragCoord.xy); i -= step(${LATTICE / 2}., i) * ${LATTICE}.;
  float h = hash(i), a = 6.28318 * h;
  outColor = vec4(h, .5 + .5 * cos(a), .5 + .5 * sin(a), 1.);
}`;
export function lattice(gl: WebGL2RenderingContext, made: WebGLProgram) {
  const [texture, target] = [gl.createTexture()!, gl.createFramebuffer()];
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, LATTICE, LATTICE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.viewport(0, 0, LATTICE, LATTICE);
  gl.useProgram(made);
  fill(gl);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(target);
  gl.deleteProgram(made);
}

/** The shape of the doors, in GLSL. */
export const DOOR = `/** How wide a door is that has its edge at a point: the loop's round, drawn down to a point. */
float door(vec2 v) {
  const vec2 n = vec2(${Math.sqrt(1 - down * down).toFixed(4)}, ${(-down).toFixed(4)});
  v.x = abs(v.x);
  return v.x * n.y - v.y * n.x > 0. ? dot(v, n) : length(v);
}`;

/** How many realms there are. */
export const COUNT = PAINTERS.length;
/** How much wider a door is than the next one in it, as a logarithm. */
const NEST = 1.9;
/** How far from the middle of the loop a realm is, however ragged its edge: so many have come, and it's this one. */
export const reach = (doors: number, which: number) => 0.03 * Math.exp(NEST * (doors - which + 0.12));
/** Paints one of the realms, where that is. In a program each, they're ready in a third of the time that all in one takes. */
export const realmOf = (k: number) => `${OPENING}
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
const float NEST = ${NEST};
float gNarrow;          // 1 on a page as narrow as a phone's, where what's to the side has to come in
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

/** Mist, drawn out as it drifts. */
vec3 drift(vec2 q, float now, vec3 low, vec3 high) {
  vec2 w = vec2(fbm(q * 1.3 + vec2(now * .02, 3.)), fbm(q * 1.3 + 9.));
  float a = fbm(q * vec2(1.4, 2.4) + w * 1.6 + 4.), b = fbm(q * vec2(3., 5.) + w * 2.4);
  return mix(low, high, smoothstep(.25, .80, a * .75 + b * .25));
}
/** Falling water, by how far across it is and how far it has fallen. It's drawn out as it goes faster. */
float water(float u, float fell, float seed, float now) {
  float quick = sqrt(max(fell, 0.) + .01);
  float sway = u + .05 * smooth_(vec2(u * 3. + seed, quick * 5. - now * .4));
  float a = fbm(vec2(sway * 5. + seed, quick * 4.5 - now * .5)), b = noise(vec2(sway * 23. + seed, quick * 6. - now * .7)), c = noise(vec2(sway * 70. + seed, quick * 11. - now)), d = noise(vec2(sway * 170., quick * 16. - now * 1.3 + seed));
  return smoothstep(.22, .80, a * .62 + b * .24 + c * .16 + d * .10);
}
/** Dark rock, lit along its buttresses from one side. */
vec3 rock(vec2 p, float to, float light_) {
  vec2 g = vec2(p.x * 4.2 + .5 * smooth_(p * 2.), p.y * 1.25); const float e = .03;
  float h0 = worn(g) + .35 * grain(vec2(p.x * 9., p.y * 26.)), h1 = worn(g + vec2(to * e, 0)) + .35 * grain(vec2((p.x + to * e / 4.2) * 9., p.y * 26.));
  float lit = smoothstep(.0, 3.2, (h0 - h1) / e);
  return vec3(.0035, .0045, .010) * (1. + h0) + vec3(.34, .37, .42) * lit * light_;
}
/** Still, dark water, with one light in it. */
vec3 pool(vec2 q, float shore, float now, vec3 sky, float at, float wide, vec3 glow) {
  float under = max(shore - q.y, 0.), z = .6 / (.07 + under), rip = grain(vec2(q.x * z * 1.4, z * 9. + now * .3));
  vec3 c = vec3(.004, .007, .015) + sky * (.20 * exp(-under * 3.) + .62 * exp(-under * 26.));
  c += glow * exp(-pow((q.x - at + rip * .08) / (wide + under * .35), 2.)) * (smoothstep(-.10, .34, rip) * .75 + .06) * exp(-under * 2.4);
  return c;
}
/** How far a point is from an arch that the sea has left: one thick leg, one thin, and a back that's worn down between them. */
float arch(vec2 p) {
  float rough = grain(p * vec2(3.4, 2.8) + 2.) * .10 + grain(p * vec2(11., 8.) + 7.) * .035;
  vec2 a = vec2(p.x * (1. + .22 * p.y), max(p.y - .17, 0.));
  float thick = .075 + .05 * smoothstep(.1, -.25, p.x) + .07 * exp(-max(p.y, 0.) * 9.);
  float d = abs(length(a * vec2(1., 1.12)) - .27) - thick;
  // The land it was part of goes down to the sea behind it.
  d = min(d, (p.y - .36 * exp(-max(-p.x - .26, 0.) * 2.4) + step(-.26, p.x) * 9.) * .6);
  return d + rough;
}
/** One great fall, out of the cloud and into the mist, down a wall that has no other light than its own. */
vec3 sea(vec2 q, float now) {
  const float SHORE = -.40;
  float heart = length(q - vec2(0, .0));
  vec3 c = drift(q, now, vec3(.010, .015, .032), vec3(.105, .135, .19)) * (1. - .55 * smoothstep(-.1, .6, q.y));
  c += vec3(1.25, .86, .52) * exp(-heart * 3.1) * .75 + vec3(.20, .24, .30) * exp(-pow((q.y + .30) * 5., 2.)) * .8;
  vec3 back = c;
  // An arch, far off, for how big it all is.
  vec2 p = (q - vec2(-.72, SHORE)) / .40; float d = arch(p);
  c = mix(c, mix(vec3(.008, .011, .024), back, .34 + .60 * exp(-max(p.y, 0.) * 4.5)), in_(d, .006) * step(q.x, .0));
  // The wall.
  float edge = .24 - .25 * gNarrow + .10 * q.y + .13 * grain(vec2(q.y * 2.1, 3.)) + .035 * grain(vec2(q.y * 11., 8.)) - .20 * smoothstep(-.15, -.42, q.y);
  float x0 = .62 - .25 * gNarrow + .02 * smooth_(vec2(q.y * 3., 1.)), fell = .62 - q.y, wide = .135 + .075 * smoothstep(0., 1.1, fell), u = (q.x - x0) / wide;
  float wall = in_(edge - q.x, .002);
  float spill = exp(-max(abs(u) - .9, 0.) * 1.5);
  vec3 r = rock(q, sign(x0 - q.x), spill * .55 + .05) + vec3(1.2, .72, .36) * exp(-max(q.x - edge, 0.) * 60.) * exp(-heart * 1.8) * .55;
  r += vec3(.05, .065, .09) * exp(-max(abs(u) - .8, 0.) * 2.2);
  float w = water(u, fell, 3., now), side = smoothstep(1.05, .55, abs(u) + (fbm(vec2(u * 3., fell * 2.4)) - .45) * .5);
  vec3 silver = mix(vec3(.05, .07, .11), vec3(1.02, 1.12, 1.22), w * w) * (.42 + .75 * smoothstep(.45, -.4, q.y)) + vec3(.55, .32, .14) * w * smoothstep(.4, -1., u) * .8;
  r = mix(r, silver, side * clamp(.35 + w, 0., 1.));
  c = mix(c, r, wall);
  // Cloud lies over the brink of it.
  float high = smoothstep(.10, .46, q.y + (fbm(q * vec2(2.6, 3.4) + vec2(now * .02, 1.)) - .45) * .55);
  c = mix(c, drift(q * 1.2 + 5., now, vec3(.012, .017, .034), vec3(.13, .155, .21)), high * .93);
  if (q.y < SHORE) c = pool(q, SHORE, now, back, .56 - .25 * gNarrow, .20, vec3(.62, .70, .80));
  // Spray hangs where it lands, and thins out over the water.
  float puff = fbm(vec2(q.x * 3.6, q.y * 4.6 - now * .05) + 2.2 * vec2(fbm(q * 3.), fbm(q * 3. + 7.)));
  float mist = exp(-pow((q.x - .58 + .25 * gNarrow) * 1.75, 2.)) * exp(-pow(max(q.y - SHORE, 0.) * 4.2, 1.6)) * exp(-max(SHORE - q.y, 0.) * 13.);
  mist = max(mist, .62 * exp(-pow((q.y - SHORE - .015) * 13., 2.)) * (.45 + .55 * smoothstep(-1.3, .3, q.x)));
  c = mix(c, vec3(.60, .68, .78) * mix(.45, 1., smoothstep(-.7, .5, q.x)) * (.45 + .9 * puff) + vec3(.5, .30, .12) * exp(-heart * 2.2), clamp(mist * (.35 + 1.5 * puff), 0., .95));
  return c;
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
    // Down its long sides the edge is much nearer across than it is outward, so it's as soft as a pixel there too.
    float steep = length(vec2(1, size * (.60 * b + 1.30 * b * b * b * abs(b) + .90 * sign(b) * exp(-abs(b) * 9.)) * N / 3.14159 / max(d, .001)));
    float t = d / edge, cover = in_((d - edge) / steep, .0015) * smoothstep(9.4, 7.6, k);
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
    petal += vec3(2.4, 1.7, 1.0) * smoothstep(max(.030, 2.5 * gPixel * steep / size), .0, (edge - d) / size) * .55 * (.4 + .6 * bowl);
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

/** One ribbon of aurora. */
vec3 ribbon(vec2 q, float now, float lift, float lean, float strong) {
  float s = q.x + .10 * smooth_(vec2(q.x * 1.6 + 3., now * .03)), low = lift + lean * q.x + .13 * sin(s * 2.6 + .8) + .035 * sin(s * 7. + now * .1), over = q.y - low;
  float fold = .30 + .70 * smoothstep(.15, .8, noise(vec2(s * 2.4 + 2., 4.))), ray = fbm(vec2(s * 15. + over * 1.5, now * .06)), fine_ = noise(vec2(s * 75., over * 2.));
  float body = smoothstep(-.03, .022, over) * exp(-max(over, 0.) * mix(8., 3.4, ray)) * (.35 + 1.5 * ray * ray + .25 * fine_ * ray) * fold;
  return (mix(vec3(.30, 1.25, .78), vec3(.10, .42, .62), smoothstep(.0, .28, over)) * body + vec3(.05, .22, .17) * exp(-abs(over) * 4.) * fold * .5) * strong;
}
/** A summit: light only down one side of its ridge. */
vec4 summit(vec2 q, vec2 top, float left, float right, float seed, float to, vec3 light_, vec3 shade) {
  vec2 p = q - top; float a = abs(p.x), steep = p.x < 0. ? left : right;
  float edge = -a * steep * (1. + .35 * exp(-a * 5.)) + (grain(vec2(q.x * 3.4, seed)) * .17 + grain(vec2(q.x * 13., seed + 4.)) * .045) * smoothstep(0., .16, a) + grain(vec2(q.x * 45., seed)) * .009;
  float below = edge - p.y, cover = in_(-below * .7, .0012);
  if (cover <= 0.) return vec4(0);
  float fall = max(-p.y, 0.), ridge = p.x - fall * (.16 * to + .42 * grain(vec2(q.y * 2.6, seed + 1.))) - .028 * grain(vec2(q.y * 15., seed + 2.)), side = ridge * to;
  float out_ = sign(ridge); vec2 g = vec2(p.x * .86 + p.y * .5 * out_, -p.y * .86 + p.x * .5 * out_);
  // Long, quiet snow, scored by a few couloirs, and rock where the wind has it bare.
  float score = grain(vec2(g.x * 13. + .5 * smooth_(g * 5.), g.y * 1.7 + seed)), score2 = grain(vec2(g.x * 13. + .5 * smooth_(g * 5.) + .22 * to, g.y * 1.7 + seed)), slope = (score - score2);
  float face_ = smoothstep(-.004, .010 + fall * .03, side), lit = face_ * exp(-max(side, 0.) * 2.6) * clamp(.62 + slope * 2.6, 0., 1.3);
  float bare = smoothstep(.06, .26, grain(vec2(g.x * 24., g.y * 6.) + seed) + grain(q * vec2(50., 34.)) * .45 + fall * .16 - .07);
  vec3 c = shade * (.55 + .5 * clamp(.5 + slope * 1.6, 0., 1.)) * mix(1., .38, bare) + light_ * lit * lit * mix(1., .10, bare);
  c += light_ * exp(-below * 170.) * smoothstep(-.2, .5, p.x * to + .12) * .75;
  return vec4(c, cover);
}
/** A lake's surface: what a point of it has in it, how it's stirred there, and how near it is. */
vec2 lake(vec2 q, float shore, float now, out vec2 seen) {
  float under = max(shore - q.y, 0.), z = .6 / (.08 + under), stir = under > 0. ? grain(vec2(q.x * z * 1.7, z * 9. + now * .2)) : 0.;
  seen = under > 0. ? vec2(q.x + stir * (.01 + under * .03), shore + under * 1.05 + stir * (.03 + under * .22)) : q;
  return vec2(stir, under);
}
/** One peak at night, that an aurora lights down one side, and a dark lake that has a little of it. */
vec3 north(vec2 q, float now) {
  vec2 s, w = lake(q, -.30, now, s); float heart = length(s - vec2(0, .0));
  vec3 c = mix(vec3(.020, .055, .075), vec3(.003, .006, .020), smoothstep(-.3, .5, s.y)) + vec3(.9, 1., 1.15) * (stars(s + 2., 27.) + stars(s + 7., 52.) * .6) * smoothstep(-.1, .3, s.y) * .7;
  c += ribbon(s, now, .10, -.22, 1.15) + vec3(1.3, .85, .5) * exp(-heart * 4.6) * .7;
  vec3 mist = vec3(.028, .070, .088);
  vec4 m = summit(s, vec2(.80, -.06), .42, .35, 31., -1., vec3(.10, .22, .22), vec3(.014, .030, .045)); c = mix(c, mix(m.rgb, mist, .55), m.a);
  m = summit(s, vec2(-.60 + .24 * gNarrow, .33), .98, .74, 12., 1., vec3(.80, 1.12, 1.02), vec3(.012, .026, .050)); c = mix(c, mix(m.rgb, mist, exp(-max(s.y + .30, 0.) * 9.) * .85), m.a);
  c = mix(c, vec3(.002, .004, .008), in_(s.y + .30 - .020 - .022 * noise(vec2(s.x * 6., 2.)) - .014 * noise(vec2(s.x * 90., 5.)) * noise(vec2(s.x * 9., 8.)), .002));
  if (w.y > 0.) { c = c * .34 * exp(-w.y * 1.5) + vec3(.002, .005, .012) + vec3(.10, .30, .25) * smoothstep(.08, .4, w.x) * exp(-w.y * 3.) * .45; c = mix(c, mist * 1.5, exp(-w.y * 40.) * .6); }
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

/** The light a realm throws. */
vec3 thrown(float which) {
  int k = int(mod(which, DOORS));
  return k == 0 ? vec3(1.5, .50, .14) : k == 1 ? vec3(.62, .74, .95) : k == 2 ? vec3(1.5, .30, .60) : k == 3 ? vec3(.16, .85, .62) : k == 4 ? vec3(1.0, .28, 1.4) : vec3(.40, .55, 1.5);
}

${DOOR}

/** What's behind the ankh at a point from the middle of its loop. */
vec3 beyond(vec2 v) {
  float size = max(door(v), .004), deep = log(size / .03) / NEST;
  vec2 way = v / size;
  // Its edge moves as flame does, as much for its size when it's wide as when it's small.
  float lick = fbm(way * 3.4 + vec2(uTime * .16, deep * 4. - uTime * .22));
  float at = uDoors - deep + (noise(way * 1.7 + vec2(deep, uTime * .2)) - .5) * .07 + (lick - .47) * .075;
  // The last has all of the middle, until the next one comes there.
  at = min(at, uDoors);
  float which = floor(at), past = at - which;
  if (int(mod(which, DOORS)) != ${k}) discard;
  // How wide its own door is by now; a realm comes nearer more slowly than its door opens.
  float wide = .03 * exp(NEST * (uDoors - which));
  vec2 q = v / pow(wide, .62) * 1.05;
  gNarrow = smoothstep(2., 1.1, uFrame.x / uFrame.z);
  gPixel = 1. / uFrame.z / pow(wide, .62) * 1.05;
  // Glass at the edge bends what's in it.
  q *= 1. - .20 * exp(-past * 10.);
  vec3 c = ${PAINTERS[k]}(q, uTime);
  // Fire at the edge, thin and bright, and the light of what's coming on what's here.
  float rim = exp(-past * 90.), ember = exp(-past * 24.) * lick * lick * 2.2, lip = exp(-(1. - past) * 40.), spill = exp(-(1. - past) * 15.);
  c *= 1. - .35 * spill;
  c += vec3(6.5, 3.1, .85) * rim * (.45 + lick) + vec3(1.9, .62, .12) * ember * .55;
  c += (thrown(which + 1.) * .7 + vec3(1.1, .5, .12)) * (lip * 1.1 + spill * .24);
  return c;
}

void main() {
  vec3 c = beyond((gl_FragCoord.xy - uFrame.xy) / uFrame.z);
  outColor = vec4(store(c) + (hash(gl_FragCoord.xy + fract(uTime) * 37.) - .5) / 255., 1.);
}`;
