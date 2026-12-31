// What a signer does (spec/14-signers.md), as a moving picture in place of its
// diagram where there are scripts. A post goes from an app to a signer, is signed
// there, and comes back: with the signer in the browser, on a phone, and beside
// the app on one phone. The app is the same blue card in all of them, and the
// signer the same gold one. scripts/sim/signer.ts tells it.

import { BUBBLE, KEY, laptop, phone, SIGNATURE, story, top } from './story';

/** Where a signer may be: its name in the styles, and the words under it. */
const FORMS = [
  ['extension', 'A signer can be a browser extension.'],
  ['devices', 'It can be an app on your phone.'],
  ['phone', 'It can be another app on the same phone.'],
] as const;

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
    name: 'signer',
    seen: 'A post is written in an app, approved and signed in a signer, and goes back to the app. The signer is first an extension of the browser that the app is in, then on a phone beside the computer, then another app on the same phone.',
    forms: [...FORMS],
    says: FORMS.map(([form, words]) => ({ when: 'ask sign back posted', form, words })),
    stage: `${laptop(BOTH, { button: `<span>${KEY}</span>` })}${phone(BOTH)}
    <div class="story-paper story-rider">Good morning!${SIGNATURE}</div>`,
  });
