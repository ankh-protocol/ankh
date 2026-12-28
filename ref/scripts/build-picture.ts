// What others need to draw a secret ankh, and to read one (docs/secret-ankh.md), made from
// src/picture/: a template, where everything is, and charts of the cells and of the signs.

import { seed } from '../test/helpers.ts';
import { drawSecret, drawTemplate, file, fit, GOLD, RED, RIM, SIGNS } from '../src/picture/draw.ts';
import { BOX, CELLS, HEIGHT, SUN, SUNS, WIDTH } from '../src/picture/shape.ts';
import { K } from '../src/picture/code.ts';

const round = (n: number, places = 2) => +n.toFixed(places);

/** Every cell's number, over the template. */
function cellChart(): string {
  const cells = CELLS.map(({ at, size }, i) => {
    const [x, y] = at.map((v) => round(v));
    return `<circle cx="${x}" cy="${y}" r="${round(size * 34)}" fill="${i < K ? '#f6c94f' : '#f3ead6'}"/><text x="${x}" y="${round(y! + size * 12)}" font-family="system-ui, sans-serif" font-size="${round(size * 34)}" font-weight="700" text-anchor="middle" fill="#1a0e07">${i + 1}</text>`;
  });
  return drawTemplate().replace('without its signs', 'with its cells numbered').replace('</svg>', `${cells.join('')}\n</svg>`);
}

/** Each sign, with the character that it stands for. */
function signChart(): string {
  const [across, w, h] = [8, 120, 150];
  const cells = SIGNS.map((s, i) => {
    const [x, y] = [(i % across) * w, Math.floor(i / across) * h];
    const k = fit(s);
    return `<g transform="translate(${x} ${y})"><rect x="4" y="4" width="${w - 8}" height="${h - 8}" rx="8" fill="#17337f"/><g transform="translate(${w / 2} 57) scale(${k.toFixed(4)}) translate(${-s.width / 2} ${-s.height / 2})"><path d="${s.body}" fill-rule="evenodd" fill="#f3c14c"/><path d="${s.lines}" fill="#6e3f0a"/></g><text x="${w / 2}" y="${h - 16}" font-family="ui-monospace, monospace" font-size="26" font-weight="700" text-anchor="middle" fill="#fff">${s.character}</text></g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${across * w}" height="${8 * h}" viewBox="0 0 ${across * w} ${8 * h}" role="img"><title>The 64 signs, and the character each stands for</title>\n${cells.join('\n')}\n</svg>\n`;
}

export const EXAMPLE = seed('secret/example', 24);

export const buildPicture = (): Record<string, string> => ({
  'template.svg': drawTemplate(),
  'example.svg': drawSecret(EXAMPLE),
  'cells.svg': cellChart(),
  'signs.svg': signChart(),
  'cells.json': `${JSON.stringify(
    {
      about: 'Where everything on a secret ankh is: docs/secret-ankh.md. A sign goes in the middle of its cell, turned clockwise by so many degrees, as large as fits a box of `sign` times the cell\'s size. Suns: first the four at its ends, clockwise from the top, then the one in the middle.',
      width: WIDTH,
      height: HEIGHT,
      sign: { width: BOX.w, height: BOX.h, rim: RIM },
      sun: { ...SUN, red: RED, gold: GOLD },
      suns: SUNS.map(([x, y]) => ({ x: round(x), y: round(y) })),
      cells: CELLS.map(({ at: [x, y], turn, size }) => ({ x: round(x), y: round(y), turn: round(turn), size: round(size, 4) })),
    },
    null,
    1,
  )}\n`,
});
