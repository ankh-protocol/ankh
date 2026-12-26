// What a signer does (spec/12-signers.md), as a moving picture in place of its
// diagram where there are scripts: a post goes from an app on a laptop to a phone,
// is signed there, and comes back. One thing happens at a time, with one line of
// words over it. scripts/signer.ts moves it.

const CAPTIONS = [
  'You write a post in an app.',
  'The app doesn’t have your key, so it asks your <strong>signer</strong>.',
  'You approve, and the signer signs it with your key.',
  'The app gets the signed post. Your key never left your phone.',
];

const KEY = '<svg viewBox="0 0 48 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/><path d="M20 12h24M36 12v7M43 12v6"/></svg>';
const SIGNATURE = '<svg class="signature" viewBox="0 0 120 34" aria-hidden="true"><path pathLength="1" d="M8 6c-1 8-2 15-4 22M22 4c-1 8-3 16-4 23M5 17c5-2 10-3 15-3M27 21c6 0 9-8 4-7-5 1-6 11 1 11 5 0 8-5 10-9 0 4-2 9 1 9 4 0 5-9 8-9 2 0-2 8 1 9 6 1 11-19 12-21-2 7-6 20-3 21 4 1 6-9 8-9 1 0-1 8 2 8 3 1 5-3 6-6 6-2 14-1 34-4"/></svg>';

export const signerSim = () => `<div class="signing" data-sim="signer" data-scene="write">
  <div class="signing-head">
    <div class="signing-says">${CAPTIONS.map((c, i) => `<p data-says="${i}">${c}</p>`).join('')}</div>
    <button type="button" class="signing-pause">Pause</button>
  </div>
  <div class="signing-stage" role="img" aria-label="A post is written in an app on a laptop. It goes to a signer on a phone, which holds the key. The user approves, it’s signed, and it goes back to the app, which posts it.">
    <div class="signing-laptop">
      <div class="signing-screen">
        <p class="signing-title">New post</p>
        <div class="signing-place" data-place="app"></div>
        <p class="signing-button" data-press="post"><span class="before">Post</span><span class="after">Posted</span></p>
      </div>
      <div class="signing-base"></div>
      <p class="signing-name">An app</p>
    </div>
    <div class="signing-phone">
      <div class="signing-screen">
        <p class="signing-title">Sign this?</p>
        <div class="signing-place" data-place="signer"></div>
        <p class="signing-button" data-press="sign">Approve</p>
        <p class="signing-key">${KEY}Your key</p>
      </div>
      <p class="signing-name">Your signer</p>
    </div>
    <div class="signing-paper">Good morning!${SIGNATURE}</div>
    <div class="signing-finger"></div>
  </div>
</div>`;
