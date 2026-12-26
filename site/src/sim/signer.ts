// What a signer does (spec/12-signers.md), as a moving picture in place of its
// diagram where there are scripts. A post goes from an app to a signer, is signed
// there, and comes back: with the signer in the browser, on a phone, and beside
// the app on one phone. The app is the same blue card in all of them, and the
// signer the same gold one, so that it's seen and needn't be said. Each starts
// with the app's device alone. scripts/signer.ts moves it.

/** Where a signer may be: its name in the styles, and the words under it. */
const FORMS = [
  ['extension', 'A signer can be a browser extension.'],
  ['devices', 'It can be an app on your phone.'],
  ['phone', 'It can be another app on the same phone.'],
] as const;

const BUBBLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-6 5v-5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/></svg>';
const KEY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" d="M20 4 10.6 13.4M15 9l3.5 3.5"/><circle cx="7.5" cy="16.5" r="4.4" fill="none" stroke="currentColor" stroke-width="3"/></svg>';
const SIGNATURE = '<svg class="signature" viewBox="0 0 120 34" aria-hidden="true"><path pathLength="1" d="M8 6c-1 8-2 15-4 22M22 4c-1 8-3 16-4 23M5 17c5-2 10-3 15-3M27 21c6 0 9-8 4-7-5 1-6 11 1 11 5 0 8-5 10-9 0 4-2 9 1 9 4 0 5-9 8-9 2 0-2 8 1 9 6 1 11-19 12-21-2 7-6 20-3 21 4 1 6-9 8-9 1 0-1 8 2 8 3 1 5-3 6-6 6-2 14-1 34-4"/></svg>';

const APP = `<div class="signing-app">
  <p class="signing-top">${BUBBLE}App</p>
  <div class="signing-place"></div>
  <p class="signing-button"><span class="before">Post</span><span class="after">Posted</span></p>
</div>`;
const SIGNER = `<div class="signing-signer">
  <p class="signing-top">${KEY}Signer</p>
  <div class="signing-place"></div>
  <p class="signing-button">Approve</p>
</div>`;

export const signerSim = () => `<div class="signing" data-sim="signer" data-form="extension" data-scene="write">
  <div class="signing-stage" role="img" aria-label="A post is written in an app, approved and signed in a signer, and goes back to the app. The signer is first an extension of the browser that the app is in, then on a phone beside the computer, then another app on the same phone.">
    <div class="signing-laptop">
      <div class="signing-screen">
        <div class="signing-bar"><i></i><i></i><i></i><b></b><span>${KEY}</span></div>
        ${APP}${SIGNER}
      </div>
      <div class="signing-base"></div>
    </div>
    <div class="signing-phone"><div class="signing-screen">${APP}${SIGNER}</div></div>
    <div class="signing-paper">Good morning!${SIGNATURE}</div>
    <div class="signing-finger"></div>
  </div>
  <div class="signing-says">${FORMS.map(([form, says]) => `<p data-says="${form}">${says}</p>`).join('')}</div>
  <div class="signing-foot">
    ${FORMS.map(([form, says]) => `<button type="button" class="signing-dot" data-show="${form}" aria-label="${says}"></button>`).join('')}
    <button type="button" class="signing-pause">Pause</button>
  </div>
</div>`;
