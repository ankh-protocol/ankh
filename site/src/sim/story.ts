// What the moving pictures are made of (sim/signer.ts, sim/push.ts): devices,
// what's on them, and what goes between them. Each picture tells one short story,
// in a few forms one after another, and shows it rather than saying it. It has
// only what its story needs, each thing looks the same wherever it is, and none
// comes before it's needed. scripts/tell.ts moves them.

const icon = (inside: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${inside}</svg>`;

export const BUBBLE = icon('<path fill="currentColor" d="M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-6 5v-5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/>');
export const KEY = icon('<path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" d="M20 4 10.6 13.4M15 9l3.5 3.5"/><circle cx="7.5" cy="16.5" r="4.4" fill="none" stroke="currentColor" stroke-width="3"/>');
export const BELL = icon('<path fill="currentColor" d="M12 2a2 2 0 0 0-2 2v.3A6.5 6.5 0 0 0 5.5 10.500V15L3.5 17.500V19h17v-1.500L18.5 15v-4.500A6.5 6.5 0 0 0 14 4.300V4a2 2 0 0 0-2-2zM9.5 20a2.5 2.5 0 0 0 5 0z"/>');
export const SERVER = icon('<path fill="currentColor" fill-rule="evenodd" d="M4 3h16a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm0 10h16a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1zM6 6v2h2V6zm0 10v2h2v-2z"/>');

/** What's at the top of a program, which says what it is. */
export const top = (mark: string, name: string) => `<p class="story-top">${mark}${name}</p>`;

export const laptop = (screen: string, button = '') => `
    <div class="story-laptop">
      <div class="story-screen">
        <div class="story-bar"><i></i><i></i><i></i><b></b>${button}</div>
        ${screen}
      </div>
      <div class="story-base"></div>
    </div>`;

export const phone = (screen: string) => `
    <div class="story-phone"><div class="story-screen">${screen}</div></div>`;

export interface Story {
  /** Its class, and what scripts know it by. */
  name: string;
  /** What's seen, for those who can't see it. */
  seen: string;
  /** Its forms: the name each has in the styles, and what its dot is called. */
  forms: (readonly [name: string, says: string])[];
  /** What may be said under it, by a name that the styles show it by. */
  says: (readonly [name: string, says: string])[];
  scene: string;
  stage: string;
}

export const story = ({ name, seen, forms, says, scene, stage }: Story) => `<div class="story ${name}" data-sim="${name}" data-form="${forms[0]![0]}" data-scene="${scene}">
  <div class="story-stage" role="img" aria-label="${seen}">${stage}
    <div class="story-finger"></div>
  </div>
  <div class="story-says">${says.map(([when, words]) => `<p data-says="${when}">${words}</p>`).join('')}</div>
  <div class="story-foot">
    ${forms.map(([form, words]) => `<button type="button" class="story-dot" data-show="${form}" aria-label="${words}"></button>`).join('')}
    <button type="button" class="story-pause">Pause</button>
  </div>
</div>`;
