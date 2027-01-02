// Casts the homepage's ankh as it comes apart into the account's three keys
// (scripts/story.ts). The gold is cast as the hero's is (scripts/ankh.ts), which it
// takes over from on the hill; the jewels are pictures, and dust runs down the page
// ahead of the reader.

import { FORM } from '../art/ankh';
import { LIMBS } from './ankh';
import { CASTING, close, fill, fit, open, picture, programs } from './cast';
import { type Cast, type Moment, ease, touched, wide } from './journey';
import { HEART, JEWELS, STEPS, type Shot, type Vec, paced } from './story';

const { loop, arms, stem, boss } = FORM;
const f = (x: number) => x.toFixed(4);

/** The boxes that the pieces are in. */
const BOXES: [Vec, Vec][] = [
  [[-0.43, -0.06, -0.12], [0.43, 1.12, 0.12]],
  [[-0.64, -0.08, -0.12], [0.64, 0.28, 0.12]],
  [[-0.18, -1.14, -0.12], [0.18, 0.16, 0.12]],
];
const [NEAR, FAR] = [0.05, 60];
/** How deep something is, by how far before the camera, for what's drawn after to be behind it. */
const DEPTH = `float depth(float z) { return (${f(FAR)} - ${f(NEAR * FAR)} / z) / ${f(FAR - NEAR)}; }`;

const vec3 = (v: Vec) => `vec3(${v.map(f).join(', ')})`;
const pick = (values: string[]) => `(n == 0 ? ${values[0]} : n == 1 ? ${values[1]} : ${values[2]})`;

const GOLD = `${CASTING}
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
uniform float uFoot;    // how high the ground is, that it's still in
uniform float uDawn;    // how far the gold has turned to light
uniform vec2 uSize;     // the canvas, in its own pixels
uniform sampler2D uPlace; // the city, small
uniform vec3 uPlaced;   // its left and top on the canvas, and how wide it is
uniform float uShape;   // how high it is for its width
uniform float uAway;    // how far the ankh is from the hill
${LIMBS}
${DEPTH}
/** One of the three pieces. */
float form(int n, vec3 p) {
  float y = p.y - ${f(arms.y)};
  if (n == 0) return bar(drop(p.xy), p.z, ${f(loop.wide)} * (.72 + .28 * smoothstep(.1, .7, p.y)));
  if (n == 1) return min(limb(abs(p.x), y, p.z, ${f(arms.from)}, ${f(arms.to)}, ${f(arms.long)}), bar(length(vec2(p.x, y)), p.z, ${f(boss)}) - .012);
  return limb(-y, p.x, p.z, ${f(stem.from)}, ${f(stem.to)}, ${f(stem.long)});
}
/**
 * What the gold has to reflect: soft lamps, and the city, as in the hero. Away from
 * there the city's only light and dark, in the color of what's behind the ankh: a
 * color alone would leave the gold dull.
 */
vec3 studio(vec3 r) {
  vec3 seen = r * uAxes;
  vec2 at = clamp(gl_FragCoord.xy / uSize + seen.xy * vec2(.30, .36), .03, .97) * uSize;
  vec3 k = soft(uPlace, vec2(at.x - uPlaced.x, uPlaced.y - at.y) / uPlaced.z / vec2(1, uShape), 2);
  k *= k;
  r = normalize(mix(seen, r, uAway));
  float a = atan(r.x, r.z), lamp = a - (-.85 + uPointer.x * .4);
  vec3 c = vec3(.02) + vec3(.40) * pow(smoothstep(-.2, 1., r.y), 2.);
  c += vec3(2.7, 2.5, 2.2) * smoothstep(.34, .16, abs(lamp)) * smoothstep(-.8, .1, r.y);
  c += vec3(2.1, 1.9, 1.6) * smoothstep(.52, .70, r.y + uPointer.y * .12) * smoothstep(1., .8, r.y);
  c += vec3(1.) * smoothstep(.12, .04, abs(a - 1.05)) * smoothstep(-.5, .3, r.y);
  return c * (.78 + .22 * uAway) + mix(k * 1.1, uTint * (.08 + 2.4 * dot(k, vec3(.3, .5, .2))), uAway);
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
  return vec4(mix(film(c * uLit[n] * (1. + 1.1 * exp(-uBurst * 1.6)) + vec3(3., 1.7, .6) * uDawn * uDawn), vec3(.992, .965, .878), smoothstep(.35, 1., uDawn)) * cover, cover);
}
/** How far a point of its plane is from the ankh. */
float off(vec2 p) {
  float y = p.y - ${f(arms.y)}, a = clamp(abs(p.x) / ${f(arms.long)}, 0., 1.), b = clamp(-y / ${f(stem.long)}, 0., 1.);
  float arm = length(max(vec2(abs(y) - mix(${f(arms.from)}, ${f(arms.to)}, a * a), abs(p.x) - ${f(arms.long)}), 0.));
  float leg = length(max(vec2(abs(p.x) - mix(${f(stem.from)}, ${f(stem.to)}, b * b), max(-y - ${f(stem.long)}, y)), 0.));
  return min(max(abs(drop(p)) - ${f(loop.wide)}, 0.), min(arm, leg));
}
/** A jewel along a ray: its picture, over gold that's cut to its shape. */
vec4 jewel(int n, vec3 from, vec3 way, out float at) {
  vec3 mid = ${pick(JEWELS.map((j) => vec3(j.at)))};
  vec2 size = ${pick(JEWELS.map((j) => `vec2(${j.size.map(f).join(', ')})`))};
  at = (mid.z - from.z) / way.z;
  vec4 all = vec4(0);
  if (uShown[n] < .01 || at < 0.) { at = 1e3; return all; }
  float lod = log2(max(at / uFocal / size.x * float(textureSize(uJewels, 0).x), 1.));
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
  c += (vec3(6., 4.4, 2.3) * exp(-far * far * 240.) + vec3(1.9, 1.05, .34) * exp(-far * 8.) * .6) * max(uGlory, .10 * smoothstep(.2, .6, uRise)) * (1. - uDawn);
  // The blast when the pieces meet: a wide soft wave of light, out of the loop.
  float start = smoothstep(0., .10, uBurst), left = (far - .10 - 4.4 * (1. - exp(-uBurst * .80))) / (.16 + .42 * uBurst);
  vec3 blast = (vec3(1.7, 1.12, .52) * exp(-left * left * 1.6) + vec3(1.7, .98, .38) * exp(-abs(left) * (left > 0. ? 1.3 : .55)) * .55) * start * exp(-uBurst * .95) * smoothstep(3.6, 1.2, uBurst);
  blast += vec3(3.4, 2.4, 1.2) * exp(-far * mix(3.2, 2., min(uBurst, 1.))) * start * exp(-uBurst * 1.5);
  if (uDawn > 0.) {
    // Light comes off all of it, and not only the loop.
    vec3 o = uAxes * vec3((gl_FragCoord.xy - uMiddle) / uFocal, -1.), on = uEye - o * uEye.z / o.z;
    float d = off(on.xy);
    c += (vec3(3.4, 1.8, .62) * exp(-d * 26.) + vec3(1.2, .55, .20) * exp(-d * 6.) * .6) * uDawn * uDawn;
  }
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
    if (n == 2) {
      vec2 up = vec2(gl_FragCoord.x - uHeart.x, gl_FragCoord.y - uFoot) / uHeart.z;
      float over = up.y - heap(up.x);
      found[n].rgb *= 1. - .6 * exp(-max(over, 0.) * 16.);
      found[n] *= smoothstep(-.006, .006, over);
    }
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

const DUST = `#version 300 es
precision highp float;
in vec4 aSeed;
uniform vec3 uPath[${STEPS + 1}];
uniform vec2 uSize, uMiddle;
uniform float uFocal, uTime, uAt, uBurst, uDust;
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
  vFade *= uDust;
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

/** Casts it, until the signal says the page is left, or gives nothing where that can't be done. */
export async function castKeys(place: HTMLElement, signal: AbortSignal): Promise<Cast | undefined> {
  const canvas = place.querySelector<HTMLCanvasElement>('.gold')!;
  const gl = open(canvas);
  const made = gl && (await programs(gl, { fragment: GOLD }, { fragment: MOTE, vertex: DUST }));
  if (!made || signal.aborted) return void (gl && close(gl));
  const [ankh, dust] = made as [WebGLProgram, WebGLProgram];
  const NAMES = ['uMiddle', 'uFocal', 'uEye', 'uAxes', 'uGap', 'uLit', 'uShown', 'uHeart', 'uTint', 'uPointer', 'uRise', 'uGlory', 'uBurst', 'uTime', 'uPath', 'uSize', 'uAt', 'uDawn', 'uFoot', 'uDust', 'uPlace', 'uPlaced', 'uShape', 'uAway'] as const;
  const places = (p: WebGLProgram) => Object.fromEntries(NAMES.map((n) => [n, gl.getUniformLocation(p, n)])) as Record<(typeof NAMES)[number], WebGLUniformLocation | null>;
  const [gold, motes] = [places(ankh), places(dust)];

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
  // The jewels' pictures are as wide as this, which is no more than a small screen can show.
  const across = innerWidth * devicePixelRatio > 1300 ? 2048 : 1024;
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(across) + 1, gl.RGBA8, across, across, 3);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.CLAMP_TO_EDGE);
  /** How much of the jewels is there. */
  let come = 0;
  const sources = [...place.querySelectorAll<HTMLImageElement>('.stage .jewel-of')].map((e) => (across > 1024 ? e.dataset.large! : e.src));
  void Promise.all(sources.map((src) => picture(src, { imageOrientation: 'flipY', premultiplyAlpha: 'premultiply', resizeWidth: across, resizeQuality: 'high' }))).then(async (all) => {
    for (const [n, image] of all.entries()) {
      await new Promise(requestAnimationFrame);
      if (signal.aborted) return;
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, n, image.width, image.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, image);
      image.close();
    }
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    come = 1;
  }).catch(() => close(gl)); // The pictures have them.

  const around = gl.createTexture();
  /** The city's picture that's there, or on its way. */
  let shape: 'wide' | 'tall' | undefined;
  const load = () => {
    const to = wide.matches ? 'wide' : 'tall';
    if (to === shape) return;
    shape = to;
    void picture(place.querySelector<HTMLElement>('.stage .city')!.dataset[to]!, { resizeWidth: 256, resizeQuality: 'high' }).then((image) => {
      if (signal.aborted || shape !== to) return;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, around);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      gl.activeTexture(gl.TEXTURE0);
      image.close();
    }, () => {});
  };

  let share = 1;
  let ratio = 1;
  const measure = (of = share) => {
    share = of;
    load();
    // More pixels than the screen has, if it has few, for a clean edge.
    ratio = Math.min(touched.matches ? 1.5 : 2, Math.max(1.5, devicePixelRatio)) * share;
    fit(canvas, ratio);
  };
  const draw = (m: Moment, shot: Shot | undefined) => {
    if (!shot) return;
    const time = m.now / 1000;
    const { eye, axes, eyeOf, axesOf, middle, heart, met } = shot;
    const mid = [middle.x * ratio, middle.y * ratio] as const;
    const focal = shot.focal * ratio;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(ankh);
    gl.uniform2f(gold.uMiddle, ...mid);
    gl.uniform1f(gold.uFocal, focal);
    gl.uniform3f(gold.uEye, ...eyeOf);
    gl.uniformMatrix3fv(gold.uAxes, false, axesOf.flat());
    gl.uniform1f(gold.uGap, shot.apart);
    gl.uniform3f(gold.uLit, ...shot.lit);
    gl.uniform3f(gold.uShown, ...(shot.shown.map((much) => much * come) as Vec));
    gl.uniform3f(gold.uHeart, heart.x * ratio, heart.y * ratio, heart.unit * ratio);
    gl.uniform3f(gold.uTint, ...shot.tint);
    gl.uniform2f(gold.uPointer, Math.sin(time * 0.3) * 0.5, 0.2);
    gl.uniform1f(gold.uFoot, (m.h - m.city.ground - 3 * ease(m.lift) * m.h) * ratio);
    gl.uniform1f(gold.uDawn, shot.dawn);
    const { placed } = m.city;
    gl.uniform2f(gold.uSize, canvas.width, canvas.height);
    gl.uniform1i(gold.uPlace, 1);
    gl.uniform3f(gold.uPlaced, placed.x * ratio, canvas.height - placed.y * ratio, placed.scale * (wide.matches ? 2000 : 1080) * ratio);
    gl.uniform1f(gold.uShape, wide.matches ? 1125 / 2000 : 1920 / 1080);
    gl.uniform1f(gold.uAway, ease(m.lift));
    gl.uniform1f(gold.uRise, shot.rise);
    gl.uniform1f(gold.uGlory, shot.glory);
    gl.uniform1f(gold.uBurst, shot.burst);
    gl.uniform1f(gold.uTime, time);
    gl.depthFunc(gl.ALWAYS);
    gl.depthMask(true);
    fill(gl);

    gl.useProgram(dust);
    gl.bindVertexArray(seeds);
    gl.uniform2f(motes.uSize, canvas.width, canvas.height);
    gl.uniform2f(motes.uMiddle, ...mid);
    gl.uniform1f(motes.uFocal, focal);
    gl.uniform3f(motes.uEye, ...eye);
    gl.uniformMatrix3fv(motes.uAxes, false, axes.flat());
    gl.uniform1f(motes.uTime, time);
    gl.uniform1f(motes.uAt, m.told);
    gl.uniform1f(motes.uBurst, -1);
    gl.uniform1f(motes.uDust, shot.dust);
    gl.depthFunc(gl.LESS);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.drawArrays(gl.POINTS, 0, RUNNING);
    if (met >= 0 && met < 7) {
      gl.uniform1f(motes.uBurst, met);
      gl.drawArrays(gl.POINTS, 0, THROWN);
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  };
  return { gl, canvas, measure, draw };
}
