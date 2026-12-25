// The Eye of Ra on the homepage: it looks at the pointer, and what it looks at
// is lit, so the wall's inscriptions are read by its light. A click makes it
// flare. With no pointer it looks about by itself; and it looks at what has the
// keyboard's focus. Without WebGL the page keeps its SVG, whose iris this moves.

import { eye, IRIS, LIDS } from '../art/eye';
import { INSCRIPTIONS } from '../glyphs';
import { fit, stage } from './inlay';

const FRAGMENT = `
uniform sampler2D uWall;
uniform vec2 uSize;     // the canvas, in CSS pixels
uniform vec3 uFrame;    // where the eye's frame is on it, and the art's units in a CSS pixel
uniform float uRatio;
uniform vec2 uGaze;     // where it looks: at most 1 long
uniform float uOpen, uFlare;

const vec2 REST = vec2(${IRIS.x}., ${IRIS.y}.), REACH = vec2(${IRIS.reachX}., ${IRIS.reachY}.);
const float R = ${IRIS.r}.;

/** The upper and lower lids at x. */
vec2 lids(float x) {
  float s = clamp((x - ${LIDS.x0}.) / ${LIDS.x1 - LIDS.x0}., 0., 1.);
  float b = mix(${LIDS.y0}., ${LIDS.y1}., s), a = pow(max(sin(3.14159 * pow(s, ${LIDS.lean})), 0.), .9);
  return vec2(b - ${LIDS.up}. * a, b + ${LIDS.down}. * a);
}
/** An ankh, 2 high: how far a point is from its lines. */
float ankh(vec2 q) {
  vec2 l = q - vec2(0, -.42);
  float loop = abs(length(l * vec2(1.35, 1.)) - .36);
  float stem = length(vec2(q.x, q.y - clamp(q.y, 0., .95)));
  float arms = length(vec2(q.x - clamp(q.x, -.5, .5), q.y - .02));
  return min(loop, min(stem, arms));
}
/** The sun: threads of fire round a pupil, in a ring of obsidian. */
vec3 sun(vec2 q, float d) {
  vec2 a = q / max(length(q), .001);
  float fire = fbm(a * 5. + vec2(0, uTime * .12) + d * 1.6 - uTime * .25);
  float thread = noise(a * 26. + d * 2.);
  float pupil = .38 - .13 * uFlare + .012 * sin(uTime * 1.3);
  float heat = 1. - smoothstep(pupil, 1.02, d + (fire - .5) * .5 + (thread - .5) * .22);
  vec3 c = mix(vec3(.42, .02, .004), vec3(1.5, .27, .015), smoothstep(0., .45, heat));
  c = mix(c, vec3(3.1, 1.35, .2), smoothstep(.35, 1., heat));
  c *= 1. + uFlare * 1.6;
  c += vec3(3., 1.5, .4) * exp(-abs(d - pupil) * 26.) * .8;
  // The pupil, with the key of life in it.
  float dark = smoothstep(pupil, pupil - .035, d);
  float key = ankh(q / (R * pupil) * 1.45);
  vec3 inner = vec3(.004, .005, .012) + vec3(1.6, .75, .16) * (smoothstep(.085, .05, key) * .55 + exp(-key * 7.) * .012) * (.65 + .35 * sin(uTime * .9) + uFlare);
  c = mix(c, inner, dark);
  return mix(c, vec3(.006, .006, .012), smoothstep(.9, .925, d));
}

void main() {
  vec2 css = vec2(gl_FragCoord.x, uSize.y * uRatio - gl_FragCoord.y) / uRatio;
  vec2 p = (css - uFrame.xy) * uFrame.z;
  vec2 at = REST + uGaze * REACH;
  float open = uOpen;
  vec3 from = vec3(at, 90.), glow = vec3(1., .5, .16) * (.6 + 1.8 * uFlare) * open;

  // The wall: blue plaster, carved in columns, dark but for what falls on it.
  vec2 v = p - at;
  float far = length(v), look = length(uGaze);
  vec2 way = uGaze / max(look, .001);
  float along = max(dot(v / max(far, 1.), way), 0.);
  float rays = .72 + .5 * noise(vec2(atan(v.y, v.x) * 16., uTime * .22));
  float beam = pow(along, mix(6., 34., look)) * smoothstep(60., 420., far) * exp(-far / 1500.) * smoothstep(.12, .6, look) * rays;
  vec2 to = p - uLight.xy;
  float pool = exp(-dot(to, to) / 62000.);
  float halo = exp(-far / 330.) * rays;
  float light = (beam * .8 + pool * 1.1) * (1. + uFlare) + halo * (.16 + 1.5 * uFlare);
  light *= mix(.25, 1., open);

  vec2 uv = css / uSize, e = vec2(1.1, 0) / uSize.x;
  float mark = texture(uWall, uv).r;
  vec2 cut = vec2(texture(uWall, uv + e.xy).r - texture(uWall, uv - e.xy).r, texture(uWall, uv + e.yx * vec2(1, uSize.x / uSize.y)).r - texture(uWall, uv - e.yx * vec2(1, uSize.x / uSize.y)).r);
  vec2 toward = normalize(uLight.xy - p + .01);
  float relief = dot(cut, toward) * 1.4;
  float worn = fbm(css * .011), grain = noise(css * .8);
  vec3 plaster = mix(vec3(.006, .013, .075), vec3(.012, .034, .17), worn) * (.86 + .28 * grain);
  plaster = mix(plaster, vec3(.05, .055, .085), smoothstep(.63, .72, fbm(css * .019 + 7.)) * .55);
  vec3 paint = vec3(1., .52, .09) * mix(.65, 1.1, noise(css * .13));
  float kept = mark * smoothstep(.8, .56, fbm(css * .03 + 31.));
  vec3 c = plaster * (.2 + light * 4.) + vec3(.5, .34, .16) * light * .045;
  c = mix(c, paint * (.007 + light * 1.1), kept);
  c *= 1. + relief * min(light * 2. + .12, .85);
  // The eye's shadow, thrown away from the light.
  float shade = smoothstep(-26., 14., distances(p + toward * 20.).x);
  c *= 1. - .72 * shade;

  vec4 e4 = inlay(p, from, glow);
  vec2 lid = lids(p.x);
  float within = min(p.y - lid.x, lid.y - p.y);
  vec3 piece = e4.rgb;
  if (within > 0. && p.x > ${LIDS.x0}. && p.x < ${LIDS.x1}.) {
    float inside = smoothstep(4., 6., within);
    vec2 q = p - at;
    // A ball turns, so a disc on it narrows the way it's turned.
    q += way * dot(q, way) * (1. / sqrt(1. - .32 * look * look) - 1.);
    float d = length(q) / R;
    vec3 ball = piece * (.62 + .38 * smoothstep(-20., 60., lid.y - p.y));
    ball += vec3(1.3, .45, .1) * exp(-max(d - 1., 0.) * 3.6) * (.34 + uFlare) * step(1., d);
    ball = mix(ball, sun(q, d), smoothstep(1., .985, d));
    // The shadow of the upper lid, and the wet of the eye.
    ball *= mix(.22, 1., smoothstep(0., 74., p.y - lid.x));
    vec2 h = q - vec2(-.36, -.34) * R;
    ball += vec3(1.1, 1.15, 1.3) * smoothstep(1., .7, length(h * vec2(1., 1.35) + vec2(h.y * .2, 0)) / (R * .17)) * .85 * smoothstep(0., 40., p.y - lid.x);
    // The lid comes down over it, beaten gold with lines across.
    float edge = mix(lid.y + 6., lid.x, open);
    float down = smoothstep(1.5, -1.5, p.y - edge);
    if (down > 0.) {
      float t = (p.y - lid.x) / max(lid.y - lid.x, 1.);
      float groove = sin(t * 44.);
      vec3 n = normalize(vec3((noise(p * .05) - .5) * .2, (t - .38) * 1.5 + groove * .22, 1.));
      vec3 cover = metal(n, vec3(p, 20.), from, vec3(0)) * (.75 + .25 * groove);
      cover *= mix(1., .45, smoothstep(9., 0., edge - p.y));
      ball = mix(ball, cover, down);
    }
    piece = mix(piece, ball, inside);
  }
  c = mix(c, piece, e4.a);
  // What's so bright that it spills.
  c += vec3(1., .4, .08) * (exp(-far / 150.) * .16 * smoothstep(R * .95, R * 1.25, far) + exp(-far / 420.) * .02) * (1. + 4. * uFlare) * open;
  // Down to the page's own blue where the words are.
  c *= smoothstep(0., .5, 1.14 - uv.y);
  outColor = vec4(film(c), 1.);
}`;

/** The wall's inscriptions, in columns with a line between, from the right as they were read. */
function drawWall(w: number, h: number, scale: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = ctx.strokeStyle = '#fff';
  ctx.lineJoin = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const wide = w < 700 ? 44 : 62;
  const columns = Math.ceil(w / wide);
  // The font is drawn in thin lines, and a chisel isn't.
  ctx.lineWidth = wide / 90;
  for (let col = 0; col < columns; col++) {
    const x = w - (col + 0.5) * wide;
    ctx.globalAlpha = 0.6;
    ctx.fillRect(x - wide / 2, 0, 1.5, h);
    ctx.globalAlpha = 1;
    let y = 24 - ((col * 97) % 60);
    for (let i = (col * 5) % INSCRIPTIONS.length; y < h + wide; i++) {
      for (const group of INSCRIPTIONS[i % INSCRIPTIONS.length]!.split(' ')) {
        const signs = [...group];
        const size = signs.length === 1 ? wide * 0.6 : wide * 0.42;
        ctx.font = `${size}px Hieroglyphs`;
        const widths = signs.map((s) => ctx.measureText(s).width);
        const total = widths.reduce((a, b) => a + b, 0);
        const fitTo = Math.min(1, (wide * 0.8) / total);
        ctx.font = `${size * fitTo}px Hieroglyphs`;
        let at = x - (total * fitTo) / 2;
        signs.forEach((s, k) => {
          ctx.fillText(s, at + (widths[k]! * fitTo) / 2, y);
          ctx.strokeText(s, at + (widths[k]! * fitTo) / 2, y);
          at += widths[k]! * fitTo;
        });
        y += Math.max(size * fitTo, wide * 0.3) * 1.28;
      }
      y += wide * 0.16;
    }
  }
  return canvas;
}

const still = matchMedia('(prefers-reduced-motion: reduce)');

/** Opens it, until the signal says the page is left. */
export async function openEye(hero: HTMLElement, signal: AbortSignal) {
  const canvas = hero.querySelector('canvas')!;
  const frame = hero.querySelector<HTMLElement>('.eye')!;
  const iris = frame.querySelector<SVGGElement>('.iris');

  // Where it's looking, in the page, and where it will be.
  let target: { x: number; y: number } | undefined;
  let moved = -1e9;
  const gaze = { x: 0, y: 0 };
  const light = { x: 0, y: 0 };
  let [open, flare, blink] = [still.matches ? 1 : 0, 0, 1.2];
  let visible = true;
  let wander = 0;
  const opened = performance.now();

  const look = (x: number, y: number) => {
    target = { x, y };
    moved = performance.now();
    wake();
  };
  await document.fonts.load('40px Hieroglyphs', INSCRIPTIONS.join('')).catch(() => {});
  if (signal.aborted) return;
  const drawn = stage(canvas, eye, FRAGMENT);
  const u = drawn && Object.fromEntries(['uSize', 'uFrame', 'uRatio', 'uGaze', 'uOpen', 'uFlare', 'uLight', 'uTime', 'uPixel', 'uWall'].map((n) => [n, drawn.uniform(n)]));
  let most = 1.5;
  let box = { x: 0, y: 0, unit: 1 };

  const measure = () => {
    const [h, f] = [hero.getBoundingClientRect(), frame.getBoundingClientRect()];
    box = { x: f.left - h.left, y: f.top - h.top, unit: eye.width / f.width };
    if (!drawn) return;
    fit(canvas, most);
    const { gl } = drawn;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u!.uSize!, canvas.clientWidth, canvas.clientHeight);
    gl.uniform3f(u!.uFrame!, box.x, box.y, box.unit);
    gl.uniform1f(u!.uRatio!, canvas.width / canvas.clientWidth);
    gl.uniform1f(u!.uPixel!, (box.unit * canvas.clientWidth) / canvas.width);
  };
  let wall: WebGLTexture | null = null;
  const inscribe = () => {
    if (!drawn) return;
    const { gl } = drawn;
    gl.activeTexture(gl.TEXTURE2);
    gl.deleteTexture(wall);
    wall = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, wall);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, drawWall(canvas.clientWidth, canvas.clientHeight, Math.min(1.5, 2800 / Math.max(canvas.clientWidth, canvas.clientHeight))));
    gl.uniform1i(u!.uWall!, 2);
  };
  let [last, frameId, slow] = [0, 0, 0];
  const step = (now: number) => {
    frameId = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    // A machine that can't keep up gets fewer pixels, not fewer frames.
    if (now - last > 30 && now - last < 200) slow++;
    else slow = Math.max(0, slow - 0.5);
    if (slow > 24 && most > 0.6) {
      most *= 0.75;
      slow = 0;
      measure();
    }
    last = now;

    const h = hero.getBoundingClientRect();
    if (!still.matches && now - moved > 3500 && now > wander) {
      wander = now + 900 + Math.random() * 2600;
      const a = Math.random() * Math.PI * 2;
      target = { x: h.left + h.width * (0.5 + 0.42 * Math.cos(a)), y: h.top + h.height * (0.45 + 0.4 * Math.sin(a)) };
    }
    // From the page to the eye's own units.
    const t = target
      ? { x: (target.x - h.left - box.x) * box.unit, y: (target.y - h.top - box.y) * box.unit }
      : { x: IRIS.x, y: IRIS.y + 420 };
    const [dx, dy] = [t.x - IRIS.x, t.y - IRIS.y];
    const l = Math.hypot(dx, dy);
    const goal = { x: dx / (l + 260), y: dy / (l + 260) };
    // Eyes jump, and light follows.
    const [quick, slowly] = [1 - Math.exp(-dt * 13), 1 - Math.exp(-dt * 8)];
    gaze.x += (goal.x - gaze.x) * quick;
    gaze.y += (goal.y - gaze.y) * quick;
    light.x += (t.x - light.x) * slowly;
    light.y += (t.y - light.y) * slowly;
    flare *= Math.exp(-dt * 2.2);
    if (!still.matches) {
      blink -= dt;
      if (blink < -0.13) blink = 2.5 + Math.random() * 5;
      open += ((blink < 0 ? 0 : 1) - open) * (1 - Math.exp(-dt * (blink < 0 ? 38 : now < opened + 2500 ? 3 : 15)));
    }

    if (drawn) {
      const { gl } = drawn;
      gl.uniform2f(u!.uGaze!, gaze.x, gaze.y);
      gl.uniform1f(u!.uOpen!, open);
      gl.uniform1f(u!.uFlare!, flare);
      gl.uniform3f(u!.uLight!, light.x, light.y, 190);
      gl.uniform1f(u!.uTime!, still.matches ? 4 : now / 1000);
      drawn.draw();
      hero.dataset.lit = '';
    } else iris?.setAttribute('transform', `translate(${gaze.x * IRIS.reachX} ${gaze.y * IRIS.reachY})`);

    const settled = Math.hypot(goal.x - gaze.x, goal.y - gaze.y) < 0.002 && Math.hypot(t.x - light.x, t.y - light.y) < 1;
    if (visible && !document.hidden && !(still.matches && settled)) wake();
  };
  function wake() {
    if (visible) frameId ||= requestAnimationFrame(step);
  }

  measure();
  inscribe();
  addEventListener('pointermove', (e) => look(e.clientX, e.clientY), { passive: true, signal });
  addEventListener('pointerdown', (e) => {
    look(e.clientX, e.clientY);
    if (hero.contains(e.target as Node) && !still.matches) flare = 1;
  }, { passive: true, signal });
  document.addEventListener('focusin', (e) => {
    if (!(e.target instanceof Element) || !e.target.matches(':focus-visible')) return;
    const r = e.target.getBoundingClientRect();
    look(r.left + r.width / 2, r.top + r.height / 2);
  }, { signal });

  let [width, height] = [canvas.clientWidth, canvas.clientHeight];
  const resized = new ResizeObserver(() => {
    measure();
    if (canvas.clientWidth !== width || Math.abs(canvas.clientHeight - height) > 2) {
      [width, height] = [canvas.clientWidth, canvas.clientHeight];
      inscribe();
    }
    wake();
  });
  const seen = new IntersectionObserver(([e]) => {
    visible = e!.isIntersecting;
    wake();
  });
  resized.observe(hero);
  seen.observe(hero);
  document.addEventListener('visibilitychange', wake, { signal });
  canvas.addEventListener('webglcontextlost', () => {
    visible = false;
    delete hero.dataset.lit;
  });
  signal.addEventListener('abort', () => {
    visible = false;
    cancelAnimationFrame(frameId);
    resized.disconnect();
    seen.disconnect();
    drawn?.close();
  });
  wake();
}

