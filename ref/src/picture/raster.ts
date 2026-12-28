// Fills SVG paths without a canvas, so the reader sees signs the same way in a
// browser, a worker and Node. Only the absolute commands signs.json has.

export type Contour = [number, number][];

export function contours(d: string): Contour[] {
  const out: Contour[] = [];
  let points: Contour = [];
  let x = 0;
  let y = 0;
  const go = (nx: number, ny: number) => {
    points.push([nx, ny]);
    x = nx;
    y = ny;
  };
  for (const [, command, rest] of d.matchAll(/([MLHVCZ])([^MLHVCZ]*)/g)) {
    const n = (rest!.match(/-?[\d.]+/g) ?? []).map(Number);
    if (command === 'M') out.push((points = []));
    if (command === 'M' || command === 'L') for (let i = 0; i < n.length; i += 2) go(n[i]!, n[i + 1]!);
    if (command === 'H') for (const v of n) go(v, y);
    if (command === 'V') for (const v of n) go(x, v);
    if (command === 'C') {
      for (let i = 0; i < n.length; i += 6) {
        const [x0, y0] = [x, y];
        const [x1, y1, x2, y2, x3, y3] = n.slice(i, i + 6) as [number, number, number, number, number, number];
        for (let s = 1; s <= 8; s++) {
          const t = s / 8;
          const u = 1 - t;
          const [a, b, c, e] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
          go(a * x0 + b * x1 + c * x2 + e * x3, a * y0 + b * y1 + c * y2 + e * y3);
        }
      }
    }
  }
  return out;
}

/** How much of each pixel the contours cover (even-odd), 0 to 1, after `x * scale + dx`. */
export function coverage(shape: Contour[], w: number, h: number, scale: number, dx: number, dy: number): Float32Array {
  const SUB = 4;
  const out = new Float32Array(w * h);
  for (let row = 0; row < h * SUB; row++) {
    const y = (row + 0.5) / SUB;
    const xs: number[] = [];
    for (const c of shape) {
      for (let i = 0; i < c.length; i++) {
        const [ax, ay] = c[i]!;
        const [bx, by] = c[(i + 1) % c.length]!;
        const y0 = ay * scale + dy;
        const y1 = by * scale + dy;
        if (y0 <= y === y1 <= y) continue;
        xs.push((ax + ((bx - ax) * (y - y0)) / (y1 - y0)) * scale + dx);
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.max(0, xs[i]!);
      const to = Math.min(w, xs[i + 1]!);
      for (let px = Math.floor(from); px < to; px++) {
        const part = Math.min(to, px + 1) - Math.max(from, px);
        if (part > 0) out[Math.floor(row / SUB) * w + px]! += part / SUB;
      }
    }
  }
  return out;
}
