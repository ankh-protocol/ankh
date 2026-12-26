// What everything that's drawn with WebGL here begins with.
//
// Compiling a shader can take a phone seconds. So a program is only waited for,
// and never asked after before it's done, which would hold up the page.

/** What every shader here begins with. */
export const OPENING = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform float uTime;
out vec4 outColor;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`;

/** What those that cast the ankh have as well: noise, and light as film has it. */
export const CASTING = `${OPENING}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return s; }
vec3 film(vec3 c) { c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14); return pow(clamp(c, 0., 1.), vec3(1. / 2.2)); }
/** A picture much smaller than it is, for gold to reflect: along curves, as straight lines from one of its few pixels to the next look like facets. */
vec3 soft(sampler2D from, vec2 uv, int lod) {
  vec2 size = vec2(textureSize(from, lod)), p = uv * size - .5, i = floor(p), f = p - i, g = 1. - f;
  vec2 a = g * g * g / 6., d = f * f * f / 6., b = 2. / 3. - f * f * (1. - f * .5), c = 1. - a - b - d;
  vec2 lo = a + b, hi = c + d, s = (i - .5 + b / lo) / size, t = (i + 1.5 + d / hi) / size;
  float l = float(lod);
  return (textureLod(from, s, l).rgb * lo.x + textureLod(from, vec2(t.x, s.y), l).rgb * hi.x) * lo.y
    + (textureLod(from, vec2(s.x, t.y), l).rgb * lo.x + textureLod(from, t, l).rgb * hi.x) * hi.y;
}
/** How high the sand is heaped against the ankh's foot, so far from its middle. */
float heap(float x) { return .050 * exp(-pow((x + .07) / .13, 2.)) + .034 * exp(-pow((x - .13) / .09, 2.)) + (fbm(vec2(x * 16., 3.)) - .47) * .012; }
`;

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0, 1); }`;

const moment = () => new Promise((done) => setTimeout(done, 12));

/** WebGL on a canvas, or undefined where there's none, or where it would be drawn without a GPU, which is too slow to watch. */
export function open(canvas: HTMLCanvasElement): WebGL2RenderingContext | undefined {
  try {
    return canvas.getContext('webgl2', { alpha: true, antialias: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true }) ?? undefined;
  } catch {
    // Some browsers are set to refuse any canvas, and not all of them quietly.
    return undefined;
  }
}
/** Gives up a canvas: a browser allows only so many at once. */
export const close = (gl: WebGL2RenderingContext) => gl.getExtension('WEBGL_lose_context')?.loseContext();

/** Programs that fill what they're drawn on with a fragment shader, unless given a vertex shader as well, or undefined if the browser can't. */
export async function programs(gl: WebGL2RenderingContext, ...sources: { fragment: string; vertex?: string }[]): Promise<WebGLProgram[] | undefined> {
  const ready = gl.getExtension('KHR_parallel_shader_compile');
  const made = sources.map(({ fragment, vertex = VERTEX }) => {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    return program;
  });
  for (const program of made) {
    while (ready && !gl.isContextLost() && !gl.getProgramParameter(program, ready.COMPLETION_STATUS_KHR)) await moment();
    if (gl.isContextLost()) return undefined;
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) continue;
    console.error(gl.getProgramInfoLog(program), ...gl.getAttachedShaders(program)!.map((s) => gl.getShaderInfoLog(s)));
    return undefined;
  }
  return made;
}
/** Fills what's drawn on with the program in use. */
export const fill = (gl: WebGL2RenderingContext) => gl.drawArrays(gl.TRIANGLES, 0, 3);

/** Waits until what's been asked of the GPU is drawn: the first time can take it as long again. */
export async function drawn(gl: WebGL2RenderingContext) {
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  while (sync && !gl.isContextLost() && gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED) await moment();
}

/** Sizes a canvas to its place on the page, with so many pixels to each of the page's. */
export function fit(canvas: HTMLCanvasElement, ratio: number) {
  [canvas.width, canvas.height] = [Math.round(canvas.clientWidth * ratio), Math.round(canvas.clientHeight * ratio)];
}

/** A picture that's decoded, and made as wide as it's to be, away from the page's own work. */
export async function picture(src: string, options?: ImageBitmapOptions): Promise<ImageBitmap> {
  return createImageBitmap(await (await fetch(src)).blob(), options);
}
