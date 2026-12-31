// What a push does (spec/12-push.md), as a moving picture in place of its diagram
// where there are scripts. An app asks a relay to watch for mentions, and is
// closed; one comes to the relay, which sends it on in a locked envelope, and the
// device shows it: a phone, then a browser. The bell is the app's request, and is
// at the relay from then on. The post stays there too, as what's sent is a copy.
// scripts/sim/push.ts tells it.

import { BELL, BUBBLE, LOCK, laptop, phone, relay, story, top, who } from './story';

const POST = `${who('Heidi')}@Ivy, let’s sail!`;

const SCREEN = `<div class="push-wall"><span>10:00</span></div>
<div class="story-app">
  ${top(BUBBLE, 'App')}
  <div class="push-ask"><div class="push-bell-place"></div><p class="story-button">Notify me</p></div>
  <div class="push-read"><div class="story-paper">${POST}</div></div>
</div>
<div class="push-alert"><span>${BUBBLE}</span><div><strong>Heidi</strong>@Ivy, let’s sail!</div></div>`;

const cloud = (form: string, name: string) => `<div class="push-cloud" data-for="${form}"><svg viewBox="0 0 120 72" aria-hidden="true"><path d="M30 68a22 22 0 0 1-4-43.600A30 30 0 0 1 82 17a25 25 0 0 1 10 51z"/></svg><span>${name}</span></div>`;

export const pushSim = () =>
  story({
    name: 'push',
    seen: 'An app asks a relay to watch for mentions, and is closed. When a post that mentions its user comes to the relay, the relay sends it in a locked envelope, by way of Apple or Google, or the browser’s push service. The device shows a notification, which opens the app. It’s shown on a phone, then in a browser.',
    forms: [
      ['phone', 'A phone app'],
      ['laptop', 'A web app'],
    ],
    says: [
      { when: 'closed post', words: 'The relay keeps watch for you.' },
      { when: 'sealed alert', words: 'Nobody on the way can read it.' },
    ],
    stage: `
    ${relay(`<div class="push-slot"></div>
      <div class="story-place"><div class="story-paper push-post">${POST}</div></div>`)}
    ${cloud('phone', 'Apple or Google')}${cloud('laptop', 'Push service')}${laptop(SCREEN)}${phone(SCREEN)}
    <div class="push-bell story-rider">${BELL}</div>
    <div class="push-envelope story-envelope story-rider">${LOCK}</div>`,
  });
