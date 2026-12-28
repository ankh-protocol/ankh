// What a site is (kinds/site.md): files, a manifest that lists them by their
// hashes, and a record that names the manifest by its own. So one signature covers
// them all, and a changed file no longer fits. Then a browser gets the record from
// a relay, and the rest from a server. The hashes are the ones that these files and
// this manifest have. scripts/sim/site.ts tells it.

import { cidOf, rawCid, utf8 } from '../../../ref/src/codec.ts';
import { face, laptop, print, relay, right, SIGNATURE, story, swap, who, wrong } from './story';

const drawing = (inside: string) => `<svg class="site-drawing" viewBox="0 0 48 40" aria-hidden="true">${inside}</svg>`;
const page = (line: string) =>
  drawing(`<path fill="#fff" stroke="#8b92a1" stroke-width="2" d="M3 3h42v34H3z"/><path fill="#1a1f38" d="M8 8h20v5H8z"/><path fill="${line}" d="M8 18h32v3.500H8zm0 6.500h32V28H8zm0 6.500h18v3H8z"/>`);
/** A photo of a boat. */
export const BOAT = drawing('<path fill="#bfe0f2" d="M2 2h44v36H2z"/><circle cx="37" cy="10" r="4" fill="#fff"/><path fill="#2f6f95" d="M2 28h44v10H2z"/><path fill="#fff" d="M23 6v17H11z"/><path fill="#f4d9d2" d="M25 9v14h9z"/><path fill="#6b4a33" d="M9 25h29l-5 6H14z"/>');
const CODE = drawing('<path fill="#2b2350" d="M2 2h44v36H2z"/><path fill="none" stroke="#d9c8f5" stroke-width="3.400" stroke-linecap="round" stroke-linejoin="round" d="m15 13-7 7 7 7m18-14 7 7-7 7m-6-17-6 20"/>');

const FILES = [
  { name: 'index.html', type: 'text/html', bytes: '<h1>Out at sea</h1>', drawn: page('#c3c8d3') },
  { name: 'boat.webp', type: 'image/webp', bytes: 'a boat', drawn: BOAT },
  { name: 'app.js', type: 'text/javascript', bytes: 'sail();', drawn: CODE },
].map((f) => ({ ...f, cid: rawCid(utf8(f.bytes)) }));
const CHANGED = rawCid(utf8('<h1>Lost at sea</h1>'));
const MANIFEST = cidOf({ files: Object.fromEntries(FILES.map((f) => [`/${f.name}`, { cid: f.cid, size: f.bytes.length, type: f.type }])) });

const BEFORE = 'files list listed hashed record named signed whole';
const CHANGE = 'changed broken';
const LISTED = `list listed hashed record named signed whole ${CHANGE}`;

const file = ({ name, drawn, cid }: (typeof FILES)[number], i: number) => `
    <div class="site-file site-file-${i} story-paper story-at" data-for="made changed">
      <div class="site-what">${i ? drawn : swap([BEFORE, drawn], [CHANGE, page('#e0705f')])}</div><b>${name}</b>
      <div class="site-print">${i ? print(cid) : swap([BEFORE, print(cid)], [CHANGE, print(CHANGED)])}</div>${i ? '' : wrong('broken')}
    </div>`;

export const siteSim = () =>
  story({
    name: 'site',
    seen: 'A website is three files: a page, a photo and some code, each with a pattern that is its hash. A manifest lists the three by their hashes, and has a hash of its own. A record by Heidi has that hash, and is signed. Then the page is changed. Its hash is another, which isn’t the one that the manifest has, so it’s crossed out. Last, a browser gets the record from a relay, then the manifest and the files from a server, and shows the website.',
    forms: [
      ['made', 'One signature covers a whole site'],
      ['changed', 'A changed file no longer fits'],
      ['read', 'A browser gets a site, and checks it'],
    ],
    says: [
      { when: 'files', words: 'A website is files. Each has a hash.' },
      { when: 'list listed', words: 'A manifest lists them all.' },
      { when: 'hashed', words: 'It has a hash of its own.' },
      { when: 'record named signed', words: 'One signature covers the whole site.' },
      { when: 'broken', words: 'Change a file, and its hash no longer fits.' },
      { when: 'record-there', words: 'A relay has the record.' },
      { when: 'fetch', words: 'Any server can have the rest.' },
      { when: 'shown', words: 'It’s all checked, and then shown.' },
    ],
    stage: `
    ${FILES.map(file).join('')}
    <div class="site-list story-paper story-at" data-for="made changed" data-when="${LISTED}">
      <p class="site-title">Manifest</p>
      ${FILES.map(({ name }) => `<p class="site-row"><span class="site-slot"></span>${name}</p>`).join('')}
      <div class="site-sum" data-when="hashed record named signed whole ${CHANGE}">${print(MANIFEST)}</div>
    </div>
    <div class="site-record story-paper story-at" data-for="made changed" data-when="record named signed whole ${CHANGE}">
      ${who('Heidi')}<b>Out at sea</b>
      <p class="site-row"><span class="site-slot"></span>Manifest</p>${SIGNATURE}
    </div>
    ${FILES.map(({ cid }) => `<div class="site-hash story-rider" data-for="made changed" data-when="${LISTED}">${print(cid)}</div>`).join('')}
    <div class="site-hash story-rider" data-for="made changed" data-when="named signed whole ${CHANGE}">${print(MANIFEST)}</div>

    ${relay('<div class="site-from"></div>', { at: 'site-relay', when: 'record-there fetch shown' })}
    ${relay('<div class="site-stock"><i></i><i></i><i></i><i></i></div>', { name: 'Server', at: 'site-server', when: 'fetch shown' })}
    ${laptop(
      `<div class="site-window"><div class="site-got"><i></i><i></i><i></i><i></i><i></i></div>
        <div class="site-page" data-when="shown"><b>Out at sea</b>${BOAT}<p></p><p></p><p></p></div></div>`,
      { at: 'site-laptop' },
    )}
    ${['kept', 'copy'].map((n) => `<div class="site-${n} site-item story-rider" data-for="read" data-when="record-there fetch${n === 'kept' ? ' shown' : ''}">${face('Heidi')}${SIGNATURE}</div>`).join('')}
    ${['kept', 'copy'].map((n) => ['<b>Manifest</b><s></s><s></s><s></s>', ...FILES.map((f) => f.drawn)].map((what) => `<div class="site-${n} site-item story-rider" data-for="read" data-when="fetch${n === 'kept' ? ' shown' : ''}">${what}</div>`).join('')).join('')}
    <div class="site-right story-at" data-for="read">${right('shown')}</div>`,
  });
