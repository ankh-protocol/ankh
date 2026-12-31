// What a relay does with files (spec/14-files.md): it keeps a photo by its hash, and
// gives it to whoever asks by that. scripts/sim/files.ts tells it.

import { rawCid, utf8 } from '../../../ref/src/codec.ts';
import { app, face, FIND, phone, print, relay, right, story } from './story';

/** A photo of a boat. */
const BOAT = '<svg class="files-drawing" viewBox="0 0 48 40" aria-hidden="true"><path fill="#bfe0f2" d="M2 2h44v36H2z"/><circle cx="37" cy="10" r="4" fill="#fff"/><path fill="#2f6f95" d="M2 28h44v10H2z"/><path fill="#fff" d="M23 6v17H11z"/><path fill="#f4d9d2" d="M25 9v14h9z"/><path fill="#6b4a33" d="M9 25h29l-5 6H14z"/></svg>';

const HASH = print(rawCid(utf8('a boat')));
const photo = (name: string, when = '', more = '') => `<div class="files-photo ${name} story-paper story-rider"${when}>${BOAT}${more}</div>`;

export const filesSim = () =>
  story({
    name: 'files',
    seen: 'Heidi’s phone uploads a photo to a relay, which keeps it by its hash, a pattern of its own. Then Ivy’s phone asks the relay for what has that hash, and gets the photo. Its hash is the right one, so it’s ticked.',
    forms: [
      ['send', 'A photo goes to a relay'],
      ['read', 'Another phone gets it by its hash'],
    ],
    says: [
      { when: 'named', words: 'A file’s name is its hash.' },
      { when: 'checked', words: 'So whoever gets it can check it.' },
    ],
    stage: `
    ${phone(app('<div class="files-place"></div><p class="story-button" data-for="send" data-when="write">Upload</p>', `<b data-for="send">${face('Heidi')}</b><b data-for="read">${face('Ivy')}</b>`), { at: 'files-phone' })}
    ${relay(`<div class="files-place"></div><div class="files-name" data-when="named has ask found checked">${HASH}</div>`, { at: 'files-relay', when: 'send named has ask found checked' })}
    ${photo('files-kept')}
    ${photo('files-copy', ' data-for="read" data-when="found checked"', right('checked'))}
    <div class="files-ask story-rider" data-for="read" data-when="has ask">${FIND}${HASH}</div>`,
  });
