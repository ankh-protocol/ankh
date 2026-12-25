// Draws a piece of jewellery (src/art/) as gold and stone, in WebGL.
//
// The cells are drawn once on a canvas, and from that is measured how far each
// point is from the edge of the gold and of its cell. A shader makes those
// distances into a surface: gold rounded at its edges, and stones set in it. So
// the metal turns to the light wherever the light is, at any size.

import type { Art } from '../art/geometry';

/** Points across the longest side of what's measured. */
const DETAIL = 1100;

const INF = 1e20;

/** Squared distances to the nearest 0 in `f`, along one line (Felzenszwalb and Huttenlocher). */
function line(grid: Float32Array, offset: number, stride: number, length: number, f: Float32Array, v: Uint16Array, z: Float32Array) {
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  f[0] = grid[offset]!;
  for (let q = 1, k = 0, s = 0; q < length; q++) {
    f[q] = grid[offset + q * stride]!;
    const q2 = q * q;
    do {
      const r = v[k]!;
      s = (f[q]! - f[r]! + q2 - r * r) / (q - r) / 2;
    } while (s <= z[k]! && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  for (let q = 0, k = 0; q < length; q++) {
    while (z[k + 1]! < q) k++;
    const r = v[k]!;
    grid[offset + q * stride] = f[r]! + (q - r) * (q - r);
  }
}

/** How far each point is from the edge of what's drawn, inside it above 0, in pixels. */
function distances(ctx: CanvasRenderingContext2D, w: number, h: number): Float32Array {
  const { data } = ctx.getImageData(0, 0, w, h);
  const [outer, inner] = [new Float32Array(w * h), new Float32Array(w * h)];
  for (let i = 0; i < w * h; i++) {
    // The part of a pixel that's covered says where in it the edge is.
    const a = data[i * 4]! / 255;
    const d = 0.5 - a;
    outer[i] = a === 1 ? 0 : a === 0 ? INF : Math.max(0, d) ** 2;
    inner[i] = a === 1 ? INF : a === 0 ? 0 : Math.max(0, -d) ** 2;
  }
  const n = Math.max(w, h);
  const [f, v, z] = [new Float32Array(n), new Uint16Array(n), new Float32Array(n + 1)];
  for (const grid of [outer, inner]) {
    for (let x = 0; x < w; x++) line(grid, x, w, h, f, v, z);
    for (let y = 0; y < h; y++) line(grid, y * w, 1, w, f, v, z);
  }
  const d = outer.map((o, i) => Math.sqrt(inner[i]!) - Math.sqrt(o));
  // Smoothed a little, or the light catches on every step of the pixels' edge.
  for (const stride of [1, w, 1, w]) {
    let before = d[0]!;
    for (let i = stride; i < d.length - stride; i++) {
      if (stride === 1) {
        const here = d[i]!;
        d[i] = (before + 2 * here + d[i + 1]!) / 4;
        before = here;
      } else outer[i] = (d[i - w]! + 2 * d[i]! + d[i + w]!) / 4;
    }
    if (stride === w) d.set(outer.subarray(w, d.length - w), w);
  }
  return d;
}

function surface(w: number, h: number, art: Art, scale: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(scale, scale);
  ctx.translate(-(art.left ?? 0), 0);
  ctx.lineJoin = 'round';
  return ctx;
}

interface Measured {
  w: number;
  h: number;
  distances: Float32Array;
  colors: HTMLCanvasElement;
}
// Measuring takes a moment, so a piece is measured once, however often its page is opened.
const measured = new WeakMap<Art, Measured>();

/** A piece's distances (gold, cell), and the color of its stones. */
function measure(art: Art): Measured {
  const scale = DETAIL / Math.max(art.width, art.height);
  const [w, h] = [Math.round(art.width * scale), Math.round(art.height * scale)];
  const [gold, cells, colors] = [surface(w, h, art, scale), surface(w, h, art, scale), surface(w, h, art, scale)];
  for (const [ctx, fill] of [[gold, '#000'], [cells, '#000'], [colors, '#c98f2b']] as const) {
    ctx.fillStyle = fill;
    ctx.fillRect(art.left ?? 0, 0, art.width, art.height);
  }
  gold.fillStyle = gold.strokeStyle = cells.fillStyle = '#fff';
  gold.lineWidth = art.wire * 2.6;
  cells.strokeStyle = '#000';
  // A cell takes the gold round it from what it's set over.
  cells.lineWidth = art.wire;
  colors.lineWidth = art.wire * 0.9;
  for (const { d, c } of art.cells) {
    const path = new Path2D(d);
    gold.fill(path);
    gold.stroke(path);
    cells.fill(path);
    cells.stroke(path);
    colors.fillStyle = colors.strokeStyle = c;
    colors.stroke(path);
    colors.fill(path);
  }
  const [a, b] = [distances(gold, w, h), distances(cells, w, h)];
  const both = new Float32Array(w * h * 2);
  for (let i = 0; i < w * h; i++) {
    both[i * 2] = a[i]! / scale;
    both[i * 2 + 1] = b[i]! / scale;
  }
  return { w, h, distances: both, colors: colors.canvas };
}

/** The two textures of a piece. */
function textures(gl: WebGL2RenderingContext, art: Art) {
  let m = measured.get(art);
  if (!m) measured.set(art, (m = measure(art)));
  const texture = () => {
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  };
  gl.activeTexture(gl.TEXTURE0);
  texture();
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, m.w, m.h, 0, gl.RG, gl.FLOAT, m.distances);
  gl.activeTexture(gl.TEXTURE1);
  texture();
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, m.colors);
}

/** What every shader here begins with. */
export const OPENING = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform float uTime;
out vec4 outColor;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`;

/** What a shader for a piece has: noise, and its surface and light. Lengths are in the art's own units. */
export const INLAY = `${OPENING}uniform sampler2D uDistance, uColor;
uniform vec2 uArt;      // the size of the piece
uniform vec3 uLight;    // where the pointer's light is, over the piece
uniform float uPixel;   // the size of a pixel

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return s; }

vec2 distances(vec2 p) {
  vec2 q = clamp(p, vec2(1), uArt - 1.);
  return texture(uDistance, q / uArt).rg - length(p - q);
}
/** How high the surface is: rounded gold, with stones let into it a little lower and domed. */
float height(vec2 d) {
  float r = 1. - clamp(d.x / 9., 0., 1.);
  float h = 8. * (1. - r * r);
  float w = 1. - clamp(-d.y / 3.5, 0., 1.);
  float wire = 1.5 * (1. - w * w);
  float stone = -2. * smoothstep(-1., 3.5, d.y) + 2.2 * (1. - exp(-max(d.y, 0.) / 9.));
  return h + stone + wire;
}
vec3 normalAt(vec2 p) {
  vec2 e = vec2(2., 0);
  vec2 g = vec2(height(distances(p + e.xy)) - height(distances(p - e.xy)), height(distances(p + e.yx)) - height(distances(p - e.yx))) / (2. * e.x);
  // Beaten by hand, so nowhere quite flat.
  g += (vec2(noise(p * .06), noise(p * .06 + 40.)) - .5) * .34 + (vec2(noise(p * .35), noise(p * .35 + 9.)) - .5) * .12;
  return normalize(vec3(-g, 1.));
}
/** What the metal has to reflect: a dark room, a doorway of daylight above, and sand below. */
vec3 room(vec3 r) {
  vec3 c = mix(vec3(.16, .08, .03), vec3(.05, .07, .2), smoothstep(-.6, .5, -r.y));
  c += vec3(1., .82, .55) * smoothstep(.16, 0., abs(r.y + .52)) * 1.5;
  c += vec3(.9, .5, .2) * smoothstep(.3, 0., abs(r.y - .55)) * .55;
  c += vec3(.6, .7, 1.) * smoothstep(.1, 0., abs(r.x + .62)) * .7;
  return c;
}
const vec3 GOLD = vec3(1., .66, .24);
float shine(vec3 n, vec3 l, float hard) { return pow(max(dot(n, normalize(l + vec3(0, 0, 1))), 0.), hard); }

/** Gold, lit by the pointer and by \`glow\` from \`from\`. */
vec3 metal(vec3 n, vec3 at, vec3 from, vec3 glow) {
  vec3 toLight = uLight - at, toGlow = from - at;
  float near = 1. / (1. + dot(toLight, toLight) / 130000.), nearGlow = 1. / (1. + dot(toGlow, toGlow) / 60000.);
  vec3 l = normalize(toLight), g = normalize(toGlow);
  vec3 c = GOLD * (room(reflect(vec3(0, 0, -1), n)) * .85 + .07 + max(dot(n, l), 0.) * near * 1.05 + shine(n, l, 26.) * near * 1.7);
  return c + GOLD * glow * (max(dot(n, g), 0.) * nearGlow * .9 + shine(n, g, 20.) * nearGlow * 1.8);
}

/** The piece at a point, and how much of it covers what's behind. \`glow\` lights it from \`from\` as well. */
vec4 inlay(vec2 p, vec3 from, vec3 glow) {
  vec2 d = distances(p);
  float px = max(uPixel, .4);
  float cover = smoothstep(-px, px, d.x);
  if (cover <= 0.) return vec4(0);
  vec3 n = normalAt(p), at = vec3(p, height(d));
  vec3 toLight = uLight - at, toGlow = from - at;
  float near = 1. / (1. + dot(toLight, toLight) / 130000.), nearGlow = 1. / (1. + dot(toGlow, toGlow) / 60000.);
  vec3 l = normalize(toLight), g = normalize(toGlow), r = reflect(vec3(0, 0, -1), n);
  float lit = max(dot(n, l), 0.) * near, litGlow = max(dot(n, g), 0.) * nearGlow;

  vec3 gold = metal(n, at, from, glow) * (.55 + .45 * smoothstep(-1., 7., d.x));

  vec3 c = pow(texture(uColor, clamp(p / uArt, 0., 1.)).rgb, vec3(2.2));
  float vein = fbm(p * .035 + 3.);
  float blue = smoothstep(.05, .25, c.b - c.r);
  vec3 stone = c * mix(.72, 1.3, vein);
  // Lapis has flecks of pyrite.
  stone += GOLD * blue * smoothstep(.80, .86, noise(p * .42)) * smoothstep(.5, .62, vein) * .10;
  stone = stone * (.34 + lit * 1.9 + glow * litGlow * 1.5) + shine(n, l, 90.) * near * .9 + shine(n, g, 60.) * nearGlow * glow * .5;
  stone += room(r) * .07;
  stone *= .4 + .6 * smoothstep(0., 7., d.y);

  return vec4(mix(gold, stone, smoothstep(-px * .7, px * .7, d.y)), cover);
}
vec3 film(vec3 c) { c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14); return pow(clamp(c, 0., 1.), vec3(1. / 2.2)); }
`;

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0, 1); }`;

export interface Stage {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  uniform: (name: string) => WebGLUniformLocation | null;
  draw: () => void;
  /** Gives up the canvas: a browser allows only so many at once. */
  close: () => void;
}

/** A program that fills what it's drawn on with a fragment shader, unless given a vertex shader as well, or undefined if the browser can't. */
export function program(gl: WebGL2RenderingContext, fragment: string, vertex = VERTEX): WebGLProgram | undefined {
  const made = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(shader));
  }
  gl.linkProgram(made);
  return gl.getProgramParameter(made, gl.LINK_STATUS) ? made : undefined;
}

/** A canvas drawn on by a fragment shader, with a piece to draw or none, or undefined if the browser can't. */
export function stage(canvas: HTMLCanvasElement, art: Art | undefined, fragment: string): Stage | undefined {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) return undefined;
  const made = program(gl, INLAY + fragment);
  if (!made) return undefined;
  gl.useProgram(made);
  const uniform = (name: string) => gl.getUniformLocation(made, name);
  if (art) {
    textures(gl, art);
    gl.uniform1i(uniform('uDistance'), 0);
    gl.uniform1i(uniform('uColor'), 1);
    gl.uniform2f(uniform('uArt'), art.width, art.height);
  }
  return { gl, program: made, uniform, draw: () => gl.drawArrays(gl.TRIANGLES, 0, 3), close: () => gl.getExtension('WEBGL_lose_context')?.loseContext() };
}

/** Sizes a canvas to its place on the page, and says whether that changed it. */
export function fit(canvas: HTMLCanvasElement, most: number): boolean {
  const ratio = Math.min(devicePixelRatio || 1, most);
  const [w, h] = [Math.round(canvas.clientWidth * ratio), Math.round(canvas.clientHeight * ratio)];
  if (canvas.width === w && canvas.height === h) return false;
  canvas.width = w;
  canvas.height = h;
  return true;
}
