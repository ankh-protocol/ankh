// The life of a post (docs/walkthrough.md): Heidi writes it, a relay keeps it, and
// Ivy reads it. Ivy answers, which comes to Heidi. Then Heidi edits the post, and
// deletes it. scripts/sim/walkthrough.ts tells it.

import { app, face, IVYS, phone, relay, right, SIGNATURE, story, swap, TRASH, who } from './story';

const FIRST = 'Falcon signatures are 666 bytes. Worth it.';
const EDITED = 'Falcon signatures are 666 bytes. <b class="walkthrough-new">So worth it!</b>';
const post = (words: string) => `${who('Heidi')}${words}${SIGNATURE}`;
const REPLY = `${who('Ivy')}And they verify in microseconds.${IVYS}`;

// The scenes, in order.
const POST = 'write sent kept ask read';
const ANSWER = 'have reply replied told';
const EDIT = 'both changed edited renewed delete taken over';
const TOLD = `told ${EDIT}`;

const paper = (name: string, when: string, inside: string) => `<div class="walkthrough-${name} story-small story-paper story-rider" data-when="${when}">${inside}</div>`;
const button = (when: string, name: string) => `<p class="story-button" data-when="${when}">${name}</p>`;

export const walkthroughSim = () =>
  story({
    name: 'walkthrough',
    seen: 'Heidi writes a post on a phone, and signs it. It goes to a relay, which checks it and keeps it, and a copy goes on to Ivy’s phone. Then Ivy writes an answer, which goes to the relay and on to Heidi’s phone. Then Heidi changes the post, and the new version takes the old one’s place at the relay and on Ivy’s phone. Last, Heidi deletes it, and it’s gone from all three. Ivy’s answer is still there.',
    forms: [
      ['post', 'Heidi posts, and Ivy reads it'],
      ['answer', 'Ivy answers'],
      ['edit', 'Heidi edits the post, and deletes it'],
    ],
    says: [
      { when: 'write sent', words: 'Heidi writes a post, and signs it.' },
      { when: 'kept', words: 'A relay checks it, and keeps it.' },
      { when: 'read', words: 'Ivy finds it there.' },
      { when: 'reply replied', words: 'Ivy answers, and signs that.' },
      { when: 'told', words: 'It comes to Heidi the same way.' },
      { when: 'changed edited renewed', words: 'An edit takes the post’s place.' },
      { when: 'delete taken over', words: 'Heidi can delete it, too.' },
    ],
    stage: `
    ${phone(
      app(
        `<div class="story-place"><div class="walkthrough-own story-paper" data-when="${POST} ${ANSWER} both changed edited renewed">${who('Heidi')}${swap([`${POST} ${ANSWER} both`, FIRST], ['changed edited renewed delete', EDITED])}${SIGNATURE}</div></div>
        <div class="story-place walkthrough-under"></div>${button('write', 'Post')}${button('changed', 'Save')}${button('renewed', 'Delete')}`,
        face('Heidi'),
      ),
      { at: 'story-left' },
    )}
    ${relay('<div class="story-place"></div><div class="story-place walkthrough-under" data-for="answer edit"></div>', { at: 'story-mid', when: `sent kept ask read ${ANSWER} ${EDIT}` })}
    ${phone(
      app(
        `<div class="story-place"></div>
        <div class="story-place walkthrough-under"><div class="story-paper" data-when="reply replied ${TOLD}">${REPLY}</div></div>${button('reply', 'Reply')}`,
        face('Ivy'),
      ),
      { at: 'story-right', when: `ask read ${ANSWER} ${EDIT}` },
    )}
    ${paper('kept', `sent kept ask read ${ANSWER} both changed edited`, `${post(FIRST)}${right('kept')}`)}
    ${paper('read', `read ${ANSWER} both changed edited renewed`, post(FIRST))}
    ${paper('replied', `replied ${TOLD}`, REPLY)}
    ${paper('told', TOLD, REPLY)}
    ${paper('edited', 'edited renewed delete', post(EDITED))}
    ${paper('renewed', 'renewed delete taken', post(EDITED))}
    <div class="walkthrough-first walkthrough-delete story-rider" data-when="delete taken over">${TRASH}</div>
    <div class="walkthrough-second walkthrough-delete story-rider" data-when="taken">${TRASH}</div>`,
  });
