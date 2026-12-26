// What a signer does (spec/12-signers.md), as a moving picture in place of its
// diagram where there are scripts. A post goes from an app to a signer, is signed
// there, and comes back: with the signer in the browser, on a phone, and beside
// the app on one phone. The app is the same blue card in all of them, and the
// signer the same gold one. scripts/signer.ts tells it.

import { BUBBLE, KEY, laptop, phone, story, top } from './story';

/** Where a signer may be: its name in the styles, and the words under it. */
const FORMS = [
  ['extension', 'A signer can be a browser extension.'],
  ['devices', 'It can be an app on your phone.'],
  ['phone', 'It can be another app on the same phone.'],
] as const;

const SIGNATURE = '<svg class="signature" viewBox="0 0 120 34" aria-hidden="true"><path pathLength="1" d="M8 6c-1 8-2 15-4 22M22 4c-1 8-3 16-4 23M5 17c5-2 10-3 15-3M27 21c6 0 9-8 4-7-5 1-6 11 1 11 5 0 8-5 10-9 0 4-2 9 1 9 4 0 5-9 8-9 2 0-2 8 1 9 6 1 11-19 12-21-2 7-6 20-3 21 4 1 6-9 8-9 1 0-1 8 2 8 3 1 5-3 6-6 6-2 14-1 34-4"/></svg>';

const BOTH = `<div class="story-app">
  ${top(BUBBLE, 'App')}
  <div class="story-place"></div>
  <p class="story-button"><span class="before">Post</span><span class="after">Posted</span></p>
</div>
<div class="signing-signer">
  ${top(KEY, 'Signer')}
  <div class="story-place"></div>
  <p class="story-button">Approve</p>
</div>`;

export const signerSim = () =>
  story({
    name: 'signing',
    seen: 'A post is written in an app, approved and signed in a signer, and goes back to the app. The signer is first an extension of the browser that the app is in, then on a phone beside the computer, then another app on the same phone.',
    forms: [...FORMS],
    says: [...FORMS],
    scene: 'write',
    stage: `${laptop(BOTH, `<span>${KEY}</span>`)}${phone(BOTH)}
    <div class="story-paper story-rider">Good morning!${SIGNATURE}</div>`,
  });
