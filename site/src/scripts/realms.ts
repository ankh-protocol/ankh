// The realms behind the homepage's ankh: places flown through, each marched in
// three dimensions and lit by a low sun, which is always behind the ankh's loop.
// They come out of that light one after another, and dissolve into each other.
// scripts/ankh.ts draws them on a smaller picture of their own, then the ankh
// over it. Lengths are in no unit; y is up, and the camera goes towards z.

/** How many there are. */
export const COUNT = 6;

/** The light in a pixel is stored as its root, so what's dark keeps its shades. */
export const LIGHT = `
const float BRIGHTEST = 9.;
vec3 store(vec3 c) { return sqrt(clamp(c / BRIGHTEST, 0., 1.)); }
vec3 light(vec3 c) { return c * c * BRIGHTEST; }`;

export const REALMS = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uNoise;
uniform vec2 uSize;     // the picture, in pixels
uniform vec3 uFrame;    // where the middle of the loop is on it, and the pixels in a unit
uniform vec2 uPointer;
uniform float uTime, uDoors;
out vec4 outColor;
${LIGHT}

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float at(ivec2 i) { return texelFetch(uNoise, i & 255, 0).r; }
/** Noise, and how it slopes. */
vec3 noised(vec2 p) {
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.), du = 30. * f * f * (f * (f - 2.) + 1.);
  ivec2 n = ivec2(i);
  float a = at(n), b = at(n + ivec2(1, 0)), c = at(n + ivec2(0, 1)), d = at(n + ivec2(1, 1));
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y, du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
}
float noise(vec2 p) { return noised(p).x; }
float noise(vec3 p) {
  vec3 i = floor(p), f = p - i; f = f * f * (3. - 2. * f);
  vec2 two = textureLod(uNoise, (i.xy + vec2(37, 17) * i.z + f.xy + .5) / 256., 0.).yx;
  return mix(two.x, two.y, f.z);
}
const mat2 TURN = mat2(.8, -.6, .6, .8);
float fbm(vec2 p, int many) { float s = 0., a = .5; for (int i = 0; i < many; i++) { s += a * noise(p); p = TURN * p * 2.03; a *= .5; } return s; }

const float FOCAL = 1.65, PITCH = .30;
/** Towards the sun: through the middle of the loop. */
const vec3 SUN = normalize(vec3(0, PITCH, FOCAL));

/* The ground */

/** Mountains, worn: where it's steep already, what's finer adds less. */
float peaks(vec2 p, int many) {
  float s = 0., a = 1.; vec2 d = vec2(0);
  for (int i = 0; i < many; i++) { vec3 n = noised(p); d += n.yz; s += a * n.x / (1. + dot(d, d)); a *= .5; p = TURN * p * 2.; }
  return s;
}
float ground(vec2 p, int k, int many) {
  if (k == 0) {
    // Dunes: long, with a sharp crest and a slip on one side.
    vec2 w = p * .030 + vec2(noise(p * .012) * 2.2, 0);
    float n = noise(w * vec2(.8, 1.35)), crest = 1. - abs(2. * n - 1.);
    float h = crest * crest * 5.2 + noise(p * .11) * .9;
    if (many > 6) h += (fbm(p * .7, 3) - .4) * .10;
    // Pyramids, far to either side of the way.
    vec2 c = vec2(p.x, mod(p.y, 420.) - 250.);
    for (int i = 0; i < 3; i++) {
      vec3 b = i == 0 ? vec3(-74, 0, 47) : i == 1 ? vec3(88, 62, 40) : vec3(-150, 90, 33);
      vec2 e = abs(TURN * (c - b.xy));
      float side = max(e.x, e.y);
      if (side > b.z * 1.1) continue;
      float up = b.z - side * 1.12;
      if (many > 6) up += (fbm(p * .55, 4) - .47) * 1.5 + (fract(up * .8) - .5) * .35;
      h = max(h, up);
    }
    return h;
  }
  if (k == 1) {
    // Rocks standing out of the sea.
    float land = noise(p * .011 + 3.7) - .56 + smoothstep(10., 70., abs(p.x)) * .12;
    if (land < -.03) return -4.;
    return land * 95. * (.35 + peaks(p * .035, many) * .75) - 2.;
  }
  // A valley with a lake in it.
  float side = smoothstep(4., 95., abs(p.x + 14. * sin(p.y * .012)));
  return side * peaks(p * .0135 + 11., many) * 62. - 3.4 + side * 5.;
}

/** How far along a ray the ground is, or -1. */
float march(vec3 from, vec3 way, int k, float most, int steps, float roof) {
  float t = .5, before = .5;
  for (int i = 0; i < steps; i++) {
    vec3 p = from + way * t;
    if (t > most || (way.y > 0. && p.y > roof)) break;
    float h = p.y - ground(p.xz, k, 5);
    if (h < .0008 * t) {
      // Between the last step and this one, as near as makes no difference.
      for (int j = 0; j < 6; j++) {
        float mid = .5 * (before + t); vec3 m = from + way * mid;
        if (m.y - ground(m.xz, k, 5) < .0008 * mid) t = mid; else before = mid;
      }
      return t;
    }
    before = t;
    t += max(h * .42, .006 * t);
  }
  return -1.;
}
vec3 slope(vec2 p, float t, int k) {
  float e = max(.0022 * t, .03);
  return normalize(vec3(ground(p - vec2(e, 0), k, 9) - ground(p + vec2(e, 0), k, 9), 2. * e, ground(p - vec2(0, e), k, 9) - ground(p + vec2(0, e), k, 9)));
}

/* The air */

struct Air { vec3 sun, low, high, haze; float thick, cloud; };
Air air(int k) {
  if (k == 0) return Air(vec3(8.5, 4.6, 1.9), vec3(1.75, .92, .42), vec3(.20, .27, .46), vec3(1.25, .66, .30), .0048, .42);
  if (k == 1) return Air(vec3(8., 4.4, 2.1), vec3(1.55, .85, .52), vec3(.07, .19, .40), vec3(.95, .62, .46), .0040, .60);
  if (k == 2) return Air(vec3(8.5, 5.2, 2.7), vec3(1.65, 1.0, .58), vec3(.12, .24, .55), vec3(1.1, .70, .50), .0045, .22);
  if (k == 3) return Air(vec3(3.6, 2.5, 1.8), vec3(.40, .36, .40), vec3(.012, .035, .11), vec3(.22, .25, .34), .0042, .22);
  return Air(vec3(5., 2.7, 1.9), vec3(1.05, .52, .55), vec3(.085, .055, .16), vec3(.52, .28, .38), .0072, .95);
}
vec3 sky(vec3 way, int k, Air a) {
  float up = max(way.y, 0.), s = max(dot(way, SUN), 0.);
  vec3 c = mix(a.low, a.high, 1. - exp(-up * 4.2));
  c += a.sun * (.20 * pow(s, 7.) + .30 * pow(s, 60.) + 1.2 * pow(s, 900.));
  if (k == 3) {
    // Stars, and an aurora: thin curtains, gone through one after another.
    vec2 g = way.xy / way.z * 190.; vec2 id = floor(g);
    c += vec3(.9, 1., 1.2) * smoothstep(.985, 1., hash(id)) * smoothstep(.42, .0, length(fract(g) - .5)) * smoothstep(.12, .4, up) * 1.3;
    vec3 glow = vec3(0);
    for (int i = 0; i < 22; i++) {
      float f = float(i), t = (.85 + f * .055 + hash(gl_FragCoord.xy + f) * .05) / (up + .12);
      vec2 p = way.xz * t;
      float w = noise(p * .75 + vec2(uTime * .035, 0) + 2.2 * vec2(noise(p * .5 - uTime * .02), noise(p * .5 + 9.)));
      float band = smoothstep(.10, .0, abs(w - .5)) * (.35 + .65 * noise(p * 5. + uTime * .1));
      glow += band * mix(vec3(.05, .95, .45), vec3(.45, .18, .85), f / 22.) * exp(-f * .10);
    }
    c += glow * .30 * smoothstep(.04, .30, up);
  }
  if (way.y > .01) {
    vec2 p = way.xz / (way.y + .06) * (k == 4 ? .85 : .55) + vec2(0, uTime * .012);
    vec2 bend = vec2(noise(p * .9), noise(p * .9 + 7.)) * .9;
    float d = fbm(p + bend, 6), lit = fbm(p + bend + SUN.xz * .16, 4);
    float cover = smoothstep(.72 - a.cloud * .42, .98 - a.cloud * .36, d);
    float edge = clamp((d - lit) * 3. + .45, 0., 1.);
    vec3 dark = mix(a.high * .8, a.low, .30), bright = a.low * .75 + a.sun * (.10 + .55 * pow(s, 5.));
    vec3 cloud = mix(dark, bright, edge * mix(1., .55, cover));
    c = mix(c, cloud, cover * smoothstep(.01, .16, way.y) * .92);
    if (k == 4) {
      // Lightning, inside the cloud and slow to fade.
      float beat = uTime * .21, n = floor(beat);
      vec2 where = vec2(hash(vec2(n, 1.)) * 3.4 - 1.7, 2.2 + hash(vec2(n, 2.)) * 2.);
      float flash = smoothstep(0., .03, fract(beat)) * exp(-fract(beat) * 7.);
      c += vec3(1.7, 1.35, 2.6) * flash * exp(-dot(p - where, p - where) * 1.1) * (.3 + 1.6 * d * d) * 2.;
    }
  }
  return c;
}
/** What the air between adds, more towards the sun. */
vec3 through(vec3 c, float t, vec3 way, Air a, float height) {
  float much = 1. - exp(-t * a.thick * mix(1.25, .55, smoothstep(0., 45., height)));
  float s = max(dot(way, SUN), 0.);
  return mix(c, a.haze * .72 + a.sun * (.09 * pow(s, 5.) + .20 * pow(s, 40.)), much);
}

/* The places */

vec3 rock(vec3 p, vec3 way, float t, int k, Air a, bool shadows) {
  vec3 n = slope(p.xz, t, k);
  // Seen against the sun, so it's lit at its edges, and by the sky.
  float day = max(dot(n, SUN), 0.);
  if (shadows && day > .0) day *= march(p + n * .3, SUN, k, 90., 26, 60.) > 0. ? .0 : 1.;
  vec3 skyward = mix(a.low, a.high, .55) * (.45 + .55 * n.y) + a.low * .35 * max(dot(n, -SUN * vec3(1, 0, 1)), 0.);
  float grit = fbm(p.xz * 1.9, 5), rough = fbm(p.xy * vec2(.35, 1.6) + p.z * .2, 5);
  vec3 c;
  if (k == 0) {
    float stone = smoothstep(.93, .80, n.y) * smoothstep(5.5, 7., p.y);
    // Ripples of the wind, that go with distance.
    float ripple = sin((p.x * .35 + p.z + noise(p.xz * .35) * 3.4) * 7.5);
    n = normalize(n + vec3(.02, 0, .10) * ripple * exp(-t * .045) * (1. - stone));
    if (stone < .5) day *= .4 + .6 * max(dot(n, SUN), 0.) / max(day, .05) * step(.001, day);
    c = mix(vec3(.62, .36, .17), vec3(.40, .25, .15) * (.55 + .9 * rough), stone) * (.86 + .28 * grit);
    c = c * (skyward * .80 + a.sun * day * .62);
    // Sand lets a little through at its crests.
    c += a.sun * vec3(.10, .045, .012) * pow(max(dot(way, SUN), 0.), 5.) * smoothstep(1., 5., p.y) * (1. - stone);
  } else if (k == 1) {
    c = mix(vec3(.17, .125, .10), vec3(.33, .24, .18), rough) * (.6 + .8 * grit);
    c = mix(c, vec3(.09, .12, .035), smoothstep(.62, .82, n.y + (grit - .5) * .3) * smoothstep(1., 6., p.y));
    c *= mix(.35, 1., smoothstep(.0, 1.6, p.y));
    c = c * (skyward + a.sun * day * .6);
  } else {
    c = mix(vec3(.075, .070, .075), vec3(.20, .18, .17), rough) * (.6 + .8 * grit);
    float snow = smoothstep(.50, .74, n.y + (grit - .5) * .32 + smoothstep(8., 42., p.y) * .22) * smoothstep(1.5, 10., p.y + grit * 5.);
    c = mix(c, vec3(.80, .86, .95) * (.92 + .1 * grit), snow);
    c = c * (skyward * 1.1 + vec3(.02, .12, .09) * n.y + a.sun * day * .55);
  }
  return c;
}
vec3 land(vec3 from, vec3 way, int k) {
  Air a = air(k);
  bool wet = k != 0;
  float sea = wet && way.y < 0. ? -from.y / way.y : 1e5;
  float t = k == 4 ? -1. : march(from, way, k, min(sea, 520.), 150, 62.);
  if (t > 0.) { vec3 p = from + way * t; return through(rock(p, way, t, k, a, t < 160.), t, way, a, p.y); }
  if (sea > 4e4) return sky(way, k, a);
  // Water: long waves and short, less of either seen with distance.
  vec3 p = from + way * sea;
  float swell = k == 3 ? .13 : k == 4 ? 1.25 : .75, calm = 1. / (1. + sea * .018);
  vec2 lean = vec2(0), q = p.xz * .20; float h = 1.;
  for (int i = 0; i < 6; i++) { vec3 w = noised(q + vec2(.25, -.8) * uTime * (.35 + .16 * float(i))); lean += w.yz * h * TURN; q = TURN * q * 1.93; h *= .66; }
  vec3 n = normalize(vec3(-lean.x * swell * .19 * calm, 1., -lean.y * swell * .19 * calm));
  vec3 r = reflect(way, n); r.y = abs(r.y) + .004; r = normalize(r);
  vec3 back = sky(r, k, a);
  if (k == 3 || k == 1) { float m = march(p, r, k, 300., 44, 60.); if (m > 0.) { vec3 s = p + r * m; back = through(rock(s, r, m * 2., k, a, false), m, r, a, s.y); } }
  float fresnel = .03 + .97 * pow(1. - max(dot(n, -way), 0.), 5.);
  vec3 deep = k == 1 ? vec3(.012, .085, .105) : k == 3 ? vec3(.006, .030, .042) : vec3(.022, .016, .045);
  vec3 c = mix(deep * (.6 + a.low), back, clamp(fresnel, 0., 1.));
  c += a.sun * pow(max(dot(r, SUN), 0.), 260.) * 1.6;
  if (k == 4) { float foam = smoothstep(.62, .80, fbm(p.xz * .5 + lean * .25 - uTime * .1, 5) + lean.y * .05); c = mix(c, a.low * .55, foam * .35 * calm); }
  return through(c, min(sea, 900.), way, a, 0.);
}

/** Above the clouds, at sunrise. */
float vapor(vec3 p, int many) {
  vec3 q = p * .13 - vec3(0, uTime * .02, uTime * .012);
  float f = .5 * noise(q); q *= 2.02;
  f += .25 * noise(q); q *= 2.03;
  if (many > 2) { f += .125 * noise(q); q *= 2.01; f += .0625 * noise(q); q *= 2.02; }
  if (many > 4) f += .03 * noise(q);
  float tower = pow(noise(p.xz * .040 + 4.), 2.) * 13. * smoothstep(4., 24., abs(p.x));
  return clamp((-2.6 + tower - p.y) * .50 + (f - .46) * 7.5, 0., 1.);
}
vec3 heaven(vec3 from, vec3 way) {
  Air a = air(2);
  vec3 back = sky(way, 2, a);
  vec4 sum = vec4(0);
  float t = .4 + 1.2 * hash(gl_FragCoord.xy + fract(uTime) * 91.);
  for (int i = 0; i < 76; i++) {
    vec3 p = from + way * t;
    if (sum.a > .985 || t > 190. || (way.y > 0. && p.y > 13.)) break;
    int many = t < 45. ? 5 : 3;
    float d = vapor(p, many);
    if (d > .01) {
      float lit = clamp((d - vapor(p + SUN * 1.5, 3)) * 1.1 + .28, 0., 1.);
      vec3 c = mix(vec3(.38, .30, .42), vec3(1.05, .92, .82), 1. - d) * (a.high * .75 + a.low * .42);
      c += a.sun * lit * (.13 + .42 * pow(max(dot(way, SUN), 0.), 6.)) * (1.15 - d * .7);
      c = through(c, t, way, a, 8.);
      float cover = d * (1. - exp(-.55 * max(.35, .03 * t)));
      sum += vec4(c * cover, cover) * (1. - sum.a);
    }
    t += max(.35, .035 * t) * (d > .01 ? 1. : 1.5);
  }
  return sum.rgb + back * (1. - sum.a);
}

/** Over the edge of a world, as its day begins. */
vec3 orbit(vec3 way, float now) {
  const float R = 100.;
  vec3 from = vec3(0, R + 1.9, 0);
  float b = dot(from, way), c2 = dot(from, from) - R * R, h = b * b - c2;
  float low = b < 0. ? length(from - way * b) - R : 1.9 + b * .6, s = max(dot(way, SUN), 0.);
  vec3 c = vec3(.004, .005, .012);
  // Clouds of dust between the stars.
  vec2 p = way.xy / way.z * 1.5 + 3.;
  vec2 w = vec2(fbm(p * 1.3, 5), fbm(p * 1.3 + 5.2, 5));
  float gas = fbm(p * 1.9 + w * 2.4, 7), dust = fbm(p * 2.6 - w * 1.7 + 8., 7);
  float way_ = exp(-pow((p.y - 3.45 - (p.x - 3.) * .45 + (w.x - .5) * .8) * 1.5, 2.));
  c += (vec3(.50, .27, .30) * pow(gas, 2.2) * 1.8 + vec3(.10, .20, .48) * pow(dust, 2.) * 1.2) * way_;
  c *= 1. - .75 * smoothstep(.46, .66, dust) * way_;
  for (int i = 0; i < 3; i++) {
    vec2 g = way.xy / way.z * (90. + 95. * float(i)) + float(i) * 13., id = floor(g);
    float k = hash(id), much = smoothstep(.93 - .07 * way_, 1., k);
    c += mix(vec3(1.2, .8, .55), vec3(.65, .85, 1.3), hash(id + 7.)) * much * much * exp(-dot(fract(g) - .5, fract(g) - .5) * 26.) * (2.2 - .5 * float(i));
  }
  vec3 blue = vec3(.16, .42, 1.0), gold = vec3(2.6, 1.25, .45);
  float toward = pow(max(dot(normalize(way.xz), vec2(0, 1)), 0.), 22.);
  if (h > 0. && way.y < 0.) {
    float t = -b - sqrt(h);
    vec3 q = from + way * t, n = q / R;
    vec2 m = vec2(q.x, q.z + now * .45) * .16;
    vec2 u = vec2(fbm(m * 1.1, 4), fbm(m * 1.1 + 6., 4));
    float cloud = smoothstep(.44, .72, fbm(m * 2.1 + u * 1.9, 8)), shade = fbm(m * 2.1 + u * 1.9 + vec2(0, .10), 6);
    float soil = smoothstep(.50, .56, fbm(m * .55 + 21., 7));
    float dawn = smoothstep(2., 20., t);
    vec3 g = mix(vec3(.008, .028, .065), vec3(.075, .060, .040), soil);
    g += vec3(2.2, 1.2, .5) * pow(max(dot(reflect(way, n), SUN), 0.), 30.) * (1. - soil) * .35;
    g = mix(g, mix(vec3(.17, .21, .32), vec3(1.35, .85, .55), dawn * .75) * (.55 + .9 * (1. - shade)), cloud * .85) * (.20 + .95 * dawn);
    // Towns, still in the night.
    g += vec3(1.8, .95, .32) * soil * (1. - cloud) * (1. - dawn) * smoothstep(.54, .80, fbm(m * 9., 4)) * smoothstep(.50, .78, noise(m * 95.) * .6 + noise(m * 210.) * .4) * 1.6;
    float edge = exp(-(-dot(way, n)) * 7.);
    c = g + (blue * .55 + gold * toward * .9) * edge;
  } else {
    low = max(low, 0.);
    c = c * smoothstep(0., 1.5, low) + (blue * .85 * exp(-low * 1.5) + mix(blue, gold, .75) * exp(-low * 4.) * (.35 + 1.8 * toward)) * step(-.2, low);
  }
  return c + vec3(7., 5.2, 3.4) * (.10 * pow(s, 26.) + .22 * pow(s, 260.) + 1.6 * pow(s, 2600.));
}

vec3 realm(int k, vec2 v) {
  vec3 way = normalize(vec3(v.x + uPointer.x * .04, v.y + PITCH + uPointer.y * .02, FOCAL));
  float go = uTime;
  if (k == 5) return orbit(way, go);
  if (k == 2) return heaven(vec3(0, 4.6, go * 2.6), way);
  float ahead = go * (k == 0 ? 5. : k == 3 ? 5.5 : 6.);
  return land(vec3(k == 3 ? -14. * sin(ahead * .012) : 0., k == 0 ? 10.5 : k == 1 ? 5.5 : 4.2, ahead), way, k);
}

void main() {
  vec2 v = (gl_FragCoord.xy - uFrame.xy) / uFrame.z;
  // It opens from the loop as light spreads, with no edge to be seen.
  float wide = length(v * vec2(1., .86)), soft = noise(v * 1.4 + uTime * .06) * .34;
  float open = fract(uDoors) * 2.7 - log(max(wide, .02) / .02) * .36 - soft;
  float much = smoothstep(0., .42, open);
  int k = int(mod(floor(uDoors), ${COUNT}.)), next = (k + 1) % ${COUNT};
  vec3 c = vec3(0);
  if (much < 1.) c += realm(k, v) * (1. - much);
  if (much > 0.) c += realm(next, v) * much;
  c += vec3(2., 1.15, .45) * much * (1. - much) * .7;
  outColor = vec4(store(c) + (hash(gl_FragCoord.xy + fract(uTime) * 37.) - .5) / 255., 1.);
}`;
