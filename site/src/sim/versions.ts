// How a record is edited and deleted (spec/04-versions.md): versions of one post
// come to the one place that it has at a relay, and the newest is on top, in
// whatever order they come. Then a deletion takes a post's place, and the post
// can't come back. scripts/sim/versions.ts tells it.

import { relay, SIGNATURE, story, TRASH, who, wrong } from './story';

const post = (time: string, text: string) => `<span class="versions-time">${time}</span>${who('Heidi')}${text}`;

export const versionsSim = () =>
  story({
    name: 'versions',
    seen: 'A relay has a post by Heidi from 9:00, with a mistake in it. An edit from 9:05 comes, and covers it. A version from 9:02 comes later, and goes behind that. Then Heidi’s deletion comes to a relay that has the post. The post is gone, and the deletion stays. When the post is sent to the relay again, it’s refused.',
    forms: [
      ['edit', 'An edit replaces what was there'],
      ['delete', 'A deletion is remembered'],
    ],
    says: [
      { when: 'edited', words: 'An edit takes the same place.' },
      { when: 'late behind', words: 'The newest is on top, whatever comes when.' },
      { when: 'deleted', words: 'A deletion takes a post’s place.' },
      { when: 'again refused', words: 'It’s remembered, so the post can’t come back.' },
    ],
    stage: `
    <div class="story-from story-at"></div>
    ${relay('<div class="versions-stack"><div class="versions-old"></div><div class="versions-less"></div><div class="versions-slot"></div></div>', { at: 'versions-relay' })}
    <div class="versions-first story-paper story-rider" data-for="edit">${post('9:00', 'Good mornign!')}</div>
    <div class="versions-late story-paper story-rider" data-for="edit" data-when="late behind">${post('9:02', 'Good mornin!')}</div>
    <div class="versions-edit story-paper story-rider" data-for="edit" data-when="edit edited late behind">${post('9:05', 'Good morning!')}</div>
    <div class="versions-post story-paper story-rider" data-for="delete" data-when="first deletion">${post('9:05', 'Good morning!')}</div>
    <div class="versions-deletion story-paper story-rider" data-for="delete" data-when="deletion deleted again refused"><span class="versions-time">9:10</span>${who('Heidi')}<b>${TRASH}Delete it</b>${SIGNATURE}</div>
    <div class="versions-again story-paper story-rider" data-for="delete" data-when="again refused">${post('9:05', 'Good morning!')}${wrong('refused')}</div>`,
  });
