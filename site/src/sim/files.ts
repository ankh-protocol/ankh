// What a file server does (spec/15-files.md): it keeps a photo by its hash, and
// gives it to whoever asks by that. The hash is the photo's in the story of a site
// (site.ts). scripts/sim/files.ts tells it.

import { rawCid, utf8 } from '../../../ref/src/codec.ts';
import { BOAT } from './site';
import { app, face, FIND, phone, print, relay, right, story } from './story';

const HASH = print(rawCid(utf8('a boat')));
const photo = (name: string, when = '', more = '') => `<div class="files-photo ${name} story-paper story-rider"${when}>${BOAT}${more}</div>`;

export const filesSim = () =>
  story({
    name: 'files',
    seen: 'Heidi’s phone uploads a photo to a file server, which keeps it by its hash, a pattern of its own. Then Ivy’s phone asks the server for what has that hash, and gets the photo. Its hash is the right one, so it’s ticked.',
    forms: [
      ['send', 'A photo goes to a file server'],
      ['read', 'Another phone gets it by its hash'],
    ],
    says: [
      { when: 'named', words: 'A file’s name is its hash.' },
      { when: 'checked', words: 'So whoever gets it can check it.' },
    ],
    stage: `
    ${phone(app('<div class="files-place"></div><p class="story-button" data-for="send" data-when="write">Upload</p>', `<b data-for="send">${face('Heidi')}</b><b data-for="read">${face('Ivy')}</b>`), { at: 'files-phone' })}
    ${relay(`<div class="files-place"></div><div class="files-name" data-when="named has ask found checked">${HASH}</div>`, { name: 'File server', at: 'files-server', when: 'send named has ask found checked' })}
    ${photo('files-kept')}
    ${photo('files-copy', ' data-for="read" data-when="found checked"', right('checked'))}
    <div class="files-ask story-rider" data-for="read" data-when="has ask">${FIND}${HASH}</div>`,
  });
