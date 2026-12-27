// What a space is (spec/12-spaces.md): a room at a relay, with a list of members.
// A member who asks gets what's in it, and anyone else is told that there's
// nothing. Then they're put on the list. scripts/sim/spaces.ts tells it.

import { app, face, phone, relay, story, who } from './story';

const POST = `${who('Heidi')}Chapter 3 tonight?`;
const AFTER = 'ivy read judy nothing added both';
const reader = (name: 'Ivy' | 'Judy', at: string, when: string, more = '') =>
  phone(app(`<div class="story-place">${more}</div><p class="story-button">Book Club</p>`, face(name)), { at, when });

export const spacesSim = () =>
  story({
    name: 'spaces',
    seen: 'A relay has a space called Book Club, with two members, Heidi and Ivy, and a post in it. Ivy’s phone asks for it, and gets the post. Judy’s phone asks, and finds nothing. The owner adds Judy to the members, and Judy’s phone gets the post too.',
    forms: [['members', 'A space, and who can read it']],
    says: [
      { when: 'room ivy', words: 'A space holds what isn’t public.' },
      { when: 'read', words: 'Its members can read it.' },
      { when: 'nothing', words: 'To anyone else, it isn’t there.' },
      { when: 'added both', words: 'Its owner says who’s a member.' },
    ],
    stage: `
    ${relay(`<div class="spaces-room"><p class="spaces-name">Book Club</p><p class="spaces-members">${face('Heidi')}${face('Ivy')}<span data-when="added both">${face('Judy')}</span></p><div class="story-place"><div class="story-paper">${POST}</div></div></div>`, { at: 'story-mid' })}
    ${reader('Ivy', 'story-left', AFTER)}
    ${reader('Judy', 'story-right', 'judy nothing added both', '<p class="spaces-nothing" data-when="nothing added">Nothing here</p>')}
    <div class="spaces-ivy story-small story-paper story-rider" data-when="read judy nothing added both">${POST}</div>
    <div class="spaces-judy story-small story-paper story-rider" data-when="both">${POST}</div>`,
  });
