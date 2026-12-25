// The jewellery further down the homepage: each `.jewel[data-art]` has its SVG,
// and gets a canvas over it, lit from the pointer, drawn only while it's seen.

import type { Art } from '../art/geometry';
import { ra } from '../art/ra';
import { scarab } from '../art/scarab';
import { sphinx } from '../art/sphinx';
import { fit, stage } from './inlay';
import { onPage } from './page';

const PIECES: Record<string, Art> = { ra, scarab, sphinx };

const FRAGMENT = `
uniform float uHeight;
void main() {
  vec2 p = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y) * uPixel;
  vec4 c = inlay(p, vec3(uArt.x * .5, -400., 200.), vec3(0));
  outColor = vec4(film(c.rgb) * c.a, c.a);
}`;

const still = matchMedia('(prefers-reduced-motion: reduce)');
let pointer: { x: number; y: number } | undefined;
addEventListener('pointermove', (e) => (pointer = { x: e.clientX, y: e.clientY }), { passive: true });

function light(place: HTMLElement, art: Art, signal: AbortSignal) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  place.append(canvas);
  const drawn = stage(canvas, art, FRAGMENT);
  if (!drawn) return canvas.remove();
  const { gl } = drawn;
  const [uLight, uPixel, uHeight] = ['uLight', 'uPixel', 'uHeight'].map(drawn.uniform);
  const at = { x: art.width * 0.3, y: art.height * 0.2 };
  let [seen, id] = [false, 0];

  const draw = (now: number) => {
    id = 0;
    fit(canvas, 1.5);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const box = canvas.getBoundingClientRect();
    const unit = art.width / box.width;
    // The pointer's light if it's near, and otherwise one that sways.
    const sway = still.matches ? 0.6 : now / 2600;
    let goal = { x: art.width * (0.5 + 0.55 * Math.sin(sway)), y: art.height * (0.3 + 0.2 * Math.cos(sway * 0.7)) };
    if (pointer) {
      const p = { x: (pointer.x - box.left) * unit, y: (pointer.y - box.top) * unit };
      if (Math.abs(p.x - art.width / 2) < art.width * 0.9 && Math.abs(p.y - art.height / 2) < art.height * 0.8) goal = p;
    }
    at.x += (goal.x - at.x) * 0.12;
    at.y += (goal.y - at.y) * 0.12;
    gl.uniform3f(uLight!, at.x, at.y, 230);
    gl.uniform1f(uPixel!, art.width / canvas.width);
    gl.uniform1f(uHeight!, canvas.height);
    drawn.draw();
    place.dataset.lit = '';
    if (seen && !document.hidden) wake();
  };
  const wake = () => void (id ||= requestAnimationFrame(draw));
  const watch = new IntersectionObserver(([e]) => {
    seen = e!.isIntersecting;
    if (seen) wake();
  });
  watch.observe(place);
  document.addEventListener('visibilitychange', () => seen && wake(), { signal });
  signal.addEventListener('abort', () => {
    seen = false;
    cancelAnimationFrame(id);
    watch.disconnect();
    drawn.close();
  });
}

// Measuring a piece takes a moment, so each waits until it's nearly in view.
onPage('.home main', (main, signal) => {
  const soon = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        soon.unobserve(e.target);
        const place = e.target as HTMLElement;
        light(place, PIECES[place.dataset.art!]!, signal);
      }
    },
    { rootMargin: '500px' },
  );
  for (const place of main.querySelectorAll('.jewel[data-art]')) soon.observe(place);
  signal.addEventListener('abort', () => soon.disconnect());
});
