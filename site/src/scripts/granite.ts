// The stone that the Rosetta Stone (src/stone.ts) is cut in, drawn with WebGL: a slab
// of dark granite with a pink vein, broken where the real one is. What's written on
// the page over it is cut into it, so the words are the page's own, and wrap as
// they do. The slab itself is drawn once for each size; after that, only the light
// on it is. The pictures for where there's no WebGL, art/stone/, are of this,
// with nothing carved.

import { CASTING, close, fill, open, programs } from './cast';

/** How far the canvas goes past the stone on each side, for its shade. styles/style.css has it too. */
const AROUND = 48;
/** The parts a post has, after 0 for what's in none, and then the scripts' names, which are never lit or dimmed. */
const PARTS = 7;
const NAMES = PARTS - 1;

/** The stone's outline, clockwise from its left: how far across, how far down, and whether that's from its top, its middle or its foot. All in widths of it, so that a break looks the same on a tall one. */
const OUTLINE: [x: number, y: number, from: 0 | 0.5 | 1][] = [
  [0, 0.15, 0], [0.024, 0.122, 0], [0.04, 0.082, 0], [0.095, 0.064, 0], [0.13, 0.024, 0], [0.21, 0.013, 0], [0.3, 0, 0], [0.47, 0.005, 0],
  [0.6, 0.011, 0], [0.69, 0.034, 0], [0.765, 0.041, 0], [0.83, 0.08, 0], [0.9, 0.097, 0], [0.945, 0.15, 0], [0.985, 0.178, 0], [1, 0.25, 0],
  [0.995, 0, 0.5], [1, -0.15, 1], [0.965, -0.112, 1], [0.945, -0.066, 1], [0.885, -0.045, 1], [0.85, -0.008, 1], [0.7, 0, 1], [0.4, -0.004, 1],
  [0.1, 0, 1], [0.022, -0.01, 1], [0, -0.045, 1], [0.004, 0, 0.5],
];

const SLAB = `${CASTING}
uniform vec2 uStone;    // its width and height, in the page's pixels
uniform vec2 uSize;     // the canvas
uniform float uRatio;   // the canvas's pixels in one of the page's
uniform vec2 uOutline[${OUTLINE.length}];
uniform bool uColors;   // whether its colors are drawn, or its shape
/** How far a point is from its outline: less than nothing inside. */
float outline(vec2 p) {
  float d = 1e9, s = 1.;
  for (int i = 0, j = ${OUTLINE.length - 1}; i < ${OUTLINE.length}; j = i, i++) {
    vec2 a = uOutline[i], e = uOutline[j] - a, w = p - a, b = w - e * clamp(dot(w, e) / dot(e, e), 0., 1.);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= a.y, p.y < uOutline[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || !any(c)) s = -s;
  }
  return s * sqrt(d);
}
float edge(vec2 p) { return outline(p) + (fbm(p / 34.) - .47) * 13. + (fbm(p / 7. + 40.) - .47) * 5.; }
/** How much of it has broken away there, from 0 on its face to 1 at its edge. */
float broken(vec2 p, float d) {
  float wide = 9. + 30. * smoothstep(.3, .75, noise(p / 85. + 7.)) + 9. * noise(p / 16.);
  return pow(clamp(1. + d / wide, 0., 1.), 1.5);
}
/** Stone breaks in shells and steps. */
float shells(vec2 p) {
  vec2 q = p / 24. + fbm(p / 40.) * 2.4;
  return abs(fract(q.x * .8 + q.y * .6 + noise(q) * 1.6) - .5) * 1.4 + fbm(p / 11.) * .9;
}
float height(vec2 p, float d) {
  float gone = broken(p, d);
  return fbm(p / 150.) * 7. + fbm(p / 26. + 5.) * 1.5 + noise(p / 1.9) * .10
    - smoothstep(.70, .82, fbm(p / 13. + 70.)) * 1.8
    - gone * 27. - shells(p) * 7. * smoothstep(0., .35, gone);
}
/** The nearest of the crystals it's made of: how far, and which. */
vec2 crystal(vec2 p) {
  vec2 i = floor(p), f = fract(p), near = vec2(9., 0.);
  for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
    vec2 g = vec2(x, y);
    float h = hash(i + g);
    float d = length(g + vec2(h, hash(i + g + 31.)) - f);
    if (d < near.x) near = vec2(d, h);
  }
  return near;
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) / uRatio - ${AROUND}.;
  float d = edge(p), there = smoothstep(.6, -.6, d) - .01, gone = broken(p, d);
  if (!uColors) {
    float h = height(p, d), e = .8;
    vec2 slope = vec2(height(p + vec2(e, 0), edge(p + vec2(e, 0))) - h, height(p + vec2(0, e), edge(p + vec2(0, e))) - h) / e;
    vec3 n = normalize(vec3(-slope, 1.));
    outColor = vec4(n.xy * .5 + .5, 1. - .5 * gone * (1.3 - shells(p) * .6), there);
    return;
  }
  if (there <= 0.) {
    // Its shade, on the page.
    float under = max(outline(p - vec2(0, 14)), 0.), touch = max(outline(p - vec2(0, 3)), 0.);
    outColor = vec4(0, 0, 0, .32 * exp(-under * under / 330.) + .3 * exp(-touch * touch / 30.));
    return;
  }
  vec2 a = crystal(p / 2.3), b = crystal(p / 5.1 + 90.);
  vec3 c = vec3(.032, .034, .041) * (.72 + .62 * fbm(p / 60.));
  c *= .72 + .6 * a.y;
  c += vec3(.052, .055, .062) * smoothstep(.84, .98, a.y) * smoothstep(.55, .2, a.x);
  c += vec3(.048, .038, .036) * smoothstep(.86, .95, b.y) * smoothstep(.5, .2, b.x);
  c *= 1. - .6 * smoothstep(.12, .04, b.y) * smoothstep(.5, .3, b.x);
  // The vein, across its top as on the real one.
  vec2 q = p / uStone.x;
  float vein = abs(q.y - .335 + q.x * .92 + (fbm(p / 70.) - .47) * .06), wide = .008 + .012 * noise(p / 46.);
  float pink = smoothstep(wide, wide * .25, vein) * (.45 + .55 * smoothstep(.3, .6, fbm(p / 6.)));
  pink = max(pink, .5 * smoothstep(.003, .0005, abs(vein - .031 - .01 * noise(p / 30.))) * noise(p / 21.));
  c = mix(c, vec3(.27, .125, .100) * (.65 + .7 * a.y), pink * .8);
  // Where it broke it was never polished.
  c = mix(c, vec3(.078, .077, .081) * (.6 + .7 * a.y), smoothstep(.02, .3, gone) * .75);
  outColor = vec4(sqrt(c), (.35 + .65 * a.y) * (1. - .8 * gone));
}`;

const READ = `
uniform sampler2D uInk, uPart;
uniform vec2 uSize;
uniform float uLit[${PARTS}];
/** Which part is there, and how brightly it's lit. */
int part(vec2 uv) { return int(texture(uPart, uv).r * 255. / 40. + .5); }
float lit(vec2 uv) { return uLit[part(uv)]; }
`;

/** The parts that are lit, small, so that their light can be spread. */
const GLOW = `${CASTING}${READ}
void main() {
  vec2 uv = gl_FragCoord.xy / uSize; uv.y = 1. - uv.y;
  outColor = vec4(vec3(textureLod(uInk, uv, 2.).r * lit(uv)), 1);
}`;

const LIT = `${CASTING}${READ}
uniform sampler2D uShape, uColor, uGlow;
uniform float uRatio, uSharp; // the canvas's pixels, and the ink's, in one of the page's
uniform vec3 uLamp;     // where the light is, in the page's pixels, and how bright
uniform float uAny;     // whether any part is lit
uniform float uWide;
float ink(vec2 p, float lod) { return textureLod(uInk, p * uRatio / uSize, lod).r; }
/** How deep it's cut: a groove, with sides that slope. */
float cut(vec2 p) { return ink(p, 0.) * .4 + ink(p, log2(uSharp * 1.6)) * .6; }
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 shape = texelFetch(uShape, at, 0), color = texelFetch(uColor, at, 0);
  if (shape.a <= 0.) { outColor = vec4(0, 0, 0, color.a); return; }
  vec2 p = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) / uRatio, uv = p * uRatio / uSize;
  float e = .55, here = pow(ink(p, 0.), 1.35), on = lit(uv);
  vec2 slope = vec2(cut(p + vec2(e, 0)) - cut(p - vec2(e, 0)), cut(p + vec2(0, e)) - cut(p - vec2(0, e))) / (2. * e);
  vec2 flat_ = shape.xy * 2. - 1.;
  vec3 stone = vec3(flat_, sqrt(max(1. - dot(flat_, flat_), .02)));
  vec3 n = normalize(stone + vec3(slope * mix(.9, .3, here), 0));

  vec3 to = vec3(uLamp.xy - p, uWide * .27);
  float far = length(to) / uWide;
  vec3 l = to / length(to), h = normalize(l + vec3(0, 0, 1));
  float lamp = uLamp.z * 3.6 / (1. + far * far * 3.6);
  // A side of the groove keeps the light from its floor.
  float shade = 1. - .45 * here * (1. - ink(p + normalize(l.xy + 1e-4) * 1.5, 0.));
  float fall = max(dot(n, l), 0.) * shade;
  vec3 warm = vec3(1., .85, .66) * lamp;
  // And some daylight, from above.
  float sky = (.55 + .45 * dot(n, normalize(vec3(-.35, -.75, .55)))) * shape.b;
  // The letters take all of the lamp, and the stone around them less the nearer it
  // is: it's where the reader points, so what's there has to be the easiest to read.
  float taken = mix(1. / (1. + lamp * .45), 1., here);
  vec3 all = warm * taken * fall * mix(.6, 1., shape.b) + vec3(.68, .77, 1.) * sky * .74;

  // What's cut is pale, as the dust left in the real one is.
  vec3 base = color.rgb * color.rgb;
  float quiet = part(uv) == ${NAMES} ? 1. : 1. - .5 * uAny * (1. - on);
  vec3 c = mix(base, vec3(.80, .77, .70) * quiet, here * .94) * all;
  float gloss = pow(max(dot(n, h), 0.), 46.) * .05 + pow(max(dot(n, h), 0.), 9.) * .008;
  c += warm * taken * gloss * color.a * (1. - here);

  // Gold, poured in the grooves and still hot.
  if (on > 0.) {
    vec3 m = normalize(vec3(stone.xy * .8 - slope * .9, 1.));
    float shine = pow(max(dot(m, h), 0.), 22.) * 1.6 + max(dot(m, l), 0.) * .55;
    vec3 gold = vec3(1., .42, .07) * (shine * lamp * .24 + .36) + vec3(.95, .24, .008) * .8;
    c = mix(c, gold, smoothstep(.05, .7, here) * on);
  }
  // Its light, on the stone around it.
  float near = soft(uGlow, vec2(uv.x, 1. - uv.y), 1).r, round_ = soft(uGlow, vec2(uv.x, 1. - uv.y), 3).r, wide = soft(uGlow, vec2(uv.x, 1. - uv.y), 5).r;
  vec3 glow = vec3(1., .50, .13);
  c += (base * 5. + .006) * glow * (near * .35 + round_ * .8 + wide * 1.1) * (1. - here * on);

  c = film(c * 1.15);
  c += (hash(gl_FragCoord.xy) - .5) * .012;
  outColor = mix(vec4(0, 0, 0, .7), vec4(c, 1), shape.a);
}`;

/** What the stone has cut in it: everything written in an element, and each line in it, where the page has them. */
function inscribe(face: HTMLElement, frame: DOMRect, scale: number, parts: readonly string[]) {
  const make = () => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [Math.round(frame.width * scale), Math.round(frame.height * scale)];
    const pen = canvas.getContext('2d')!;
    pen.scale(scale, scale);
    pen.translate(-frame.left, -frame.top);
    return { canvas, pen };
  };
  const ink = make();
  const part = make();
  const { pen } = ink;
  pen.fillStyle = pen.strokeStyle = '#fff';
  pen.lineJoin = 'round';
  const range = document.createRange();
  const words = document.createTreeWalker(face, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    const text = words.currentNode as Text;
    if (!text.data.trim()) continue;
    const style = getComputedStyle(text.parentElement!);
    const size = parseFloat(style.fontSize);
    const signs = style.fontFamily.startsWith('Hieroglyphs');
    pen.font = `${style.fontWeight} ${size}px ${style.fontFamily}`;
    pen.lineWidth = size * (signs ? 0.02 : 0.002);
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText('x');
    // A line at a time, as the page has broken them.
    let line: { text: string; box: DOMRect } | undefined;
    const lay = () => {
      if (!line) return;
      const y = line.box.top + (line.box.height - up - down) / 2 + up;
      pen.fillText(line.text, line.box.left, y);
      pen.strokeText(line.text, line.box.left, y);
    };
    let at = 0;
    for (const sign of text.data) {
      range.setStart(text, at);
      range.setEnd(text, (at += sign.length));
      const box = range.getClientRects()[0];
      if (!box) continue;
      if (line && Math.abs(box.top - line.box.top) < 2) line.text += sign;
      else {
        lay();
        line = { text: sign, box };
      }
    }
    lay();
  }
  for (const ring of face.querySelectorAll<HTMLElement>('.cartouche')) {
    const box = ring.getBoundingClientRect();
    const wide = parseFloat(getComputedStyle(ring).borderTopWidth);
    pen.lineWidth = wide;
    pen.beginPath();
    pen.roundRect(box.left + wide / 2, box.top + wide / 2, box.width - wide, box.height - wide, box.height / 2);
    pen.stroke();
    pen.fillRect(box.right + wide * 0.4, box.top + box.height * 0.06, wide * 1.4, box.height * 0.88);
  }
  for (const band of face.querySelectorAll('.stone-script + .stone-script')) {
    const box = band.getBoundingClientRect();
    pen.fillRect(box.left, box.top, box.width, 1.6);
  }
  for (const e of face.querySelectorAll<HTMLElement>('[data-part], .stone-script > p')) {
    const which = (e.dataset.part ? parts.indexOf(e.dataset.part) + 1 : NAMES) * 40;
    part.pen.fillStyle = `rgb(${which} ${which} ${which})`;
    for (const box of e.getClientRects()) {
      // Nothing between, as a color between two parts' would be another's.
      const [x, y] = [Math.round((box.left - frame.left) * scale), Math.round((box.top - frame.top) * scale)];
      part.pen.setTransform(1, 0, 0, 1, 0, 0);
      // A ring goes past its name, and some signs hang below their line.
      const wide = e.querySelector('.cartouche') ? Math.round(8 * scale) : 0;
      const high = e.closest('.signs') && e.dataset.part ? Math.round(8 * scale) : 0;
      part.pen.fillRect(x - wide, y - high, Math.round(box.width * scale) + 2 * wide, Math.round(box.height * scale) + 2 * high);
    }
  }
  return { ink: ink.canvas, part: part.canvas };
}

export interface Granite {
  /** Draws the slab again, and what's on it, for the size it has now. */
  size(): void;
  /** Lights it: from where, in widths of the stone from its top left, how brightly, and how much each part glows. */
  light(lamp: { x: number; y: number; bright: number }, lit: readonly number[]): void;
}

/** Cuts what's written in `face` into a stone behind it, or gives nothing where that can't be done. */
export async function cutStone(canvas: HTMLCanvasElement, face: HTMLElement, parts: readonly string[], signal: AbortSignal): Promise<Granite | undefined> {
  const gl = open(canvas);
  const made = gl && (await programs(gl, { fragment: SLAB }, { fragment: GLOW }, { fragment: LIT }));
  if (!made || signal.aborted) return void (gl && close(gl));
  signal.addEventListener('abort', () => close(gl));
  const [slab, glow, lit] = made as [WebGLProgram, WebGLProgram, WebGLProgram];
  const at = (program: WebGLProgram, name: string) => gl.getUniformLocation(program, name);

  /** A unit for each picture: its shape and colors, the ink, its parts, and the glow. */
  const [SHAPE, COLOR, INK, PART, LIGHT] = [0, 1, 2, 3, 4] as const;
  const textures = [SHAPE, COLOR, INK, PART, LIGHT].map((unit) => {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    const smooth = unit === INK || unit === LIGHT;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smooth ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, smooth ? gl.LINEAR : gl.NEAREST);
    return texture;
  });
  for (const program of [glow, lit]) {
    gl.useProgram(program);
    for (const [name, unit] of [['uShape', SHAPE], ['uColor', COLOR], ['uInk', INK], ['uPart', PART], ['uGlow', LIGHT]] as const) gl.uniform1i(at(program, name), unit);
  }
  const target = gl.createFramebuffer();
  const [glowSize, glowLit] = [at(glow, 'uSize'), at(glow, 'uLit')];
  const [litLit, litLamp, litAny] = [at(lit, 'uLit'), at(lit, 'uLamp'), at(lit, 'uAny')];
  const stone = { w: 0, h: 0 };
  const small = { w: 0, h: 0 };
  let glowing = '';

  /** Draws on a picture, and not on the page. */
  const onto = (unit: number, w: number, h: number) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[unit]!, 0);
    gl.viewport(0, 0, w, h);
  };

  return {
    size() {
      const frame = canvas.getBoundingClientRect();
      const most = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, 4096);
      const ratio = Math.min(devicePixelRatio, 2, most / frame.width, most / frame.height);
      const [w, h] = [(canvas.width = Math.round(frame.width * ratio)), (canvas.height = Math.round(frame.height * ratio))];
      [stone.w, stone.h] = [frame.width - 2 * AROUND, frame.height - 2 * AROUND];
      for (const unit of [SHAPE, COLOR]) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      gl.useProgram(slab);
      gl.uniform2f(at(slab, 'uStone'), stone.w, stone.h);
      gl.uniform2f(at(slab, 'uSize'), w, h);
      gl.uniform1f(at(slab, 'uRatio'), ratio);
      gl.uniform2fv(at(slab, 'uOutline'), OUTLINE.flatMap(([x, y, from]) => [x * stone.w, y * stone.w + from * stone.h]));
      for (const unit of [SHAPE, COLOR]) {
        onto(unit, w, h);
        gl.uniform1i(at(slab, 'uColors'), unit);
        fill(gl);
      }

      const sharp = Math.min(ratio * 1.6, most / frame.width, most / frame.height);
      const { ink, part } = inscribe(face, frame, sharp, parts);
      gl.activeTexture(gl.TEXTURE0 + INK);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, ink);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.activeTexture(gl.TEXTURE0 + PART);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, part);

      [small.w, small.h] = [Math.ceil(frame.width / 2), Math.ceil(frame.height / 2)];
      gl.activeTexture(gl.TEXTURE0 + LIGHT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, small.w, small.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      glowing = '';

      gl.useProgram(lit);
      gl.uniform2f(at(lit, 'uSize'), w, h);
      gl.uniform1f(at(lit, 'uRatio'), ratio);
      gl.uniform1f(at(lit, 'uSharp'), sharp);
      gl.uniform1f(at(lit, 'uWide'), Math.max(stone.w, 520));
    },
    light(lamp, parts) {
      const each = new Float32Array(PARTS);
      each.set(parts, 1);
      if (glowing !== each.join()) {
        glowing = each.join();
        onto(LIGHT, small.w, small.h);
        gl.useProgram(glow);
        gl.uniform2f(glowSize, small.w, small.h);
        gl.uniform1fv(glowLit, each);
        fill(gl);
        gl.activeTexture(gl.TEXTURE0 + LIGHT);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(lit);
      gl.uniform1fv(litLit, each);
      gl.uniform1f(litAny, Math.max(...each));
      gl.uniform3f(litLamp, AROUND + lamp.x * stone.w, AROUND + lamp.y * stone.w, lamp.bright);
      fill(gl);
    },
  };
}
