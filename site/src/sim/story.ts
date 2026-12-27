// What the moving pictures are made of, of which each chapter of the specification
// has one: devices, what's on them, and what goes between them. Each picture tells
// one short story, in a form or a few one after another, and shows it rather than
// saying it. It has only what its story needs, each thing looks the same wherever
// it is, and none comes before it's needed. scripts/sim/tell.ts moves them.

const icon = (inside: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${inside}</svg>`;

export const BUBBLE = icon('<path fill="currentColor" d="M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-6 5v-5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/>');
export const KEY = icon('<path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" d="M20 4 10.6 13.4M15 9l3.5 3.5"/><circle cx="7.5" cy="16.5" r="4.4" fill="none" stroke="currentColor" stroke-width="3"/>');
export const BELL = icon('<path fill="currentColor" d="M12 2a2 2 0 0 0-2 2v.3A6.5 6.5 0 0 0 5.5 10.500V15L3.5 17.500V19h17v-1.500L18.5 15v-4.500A6.5 6.5 0 0 0 14 4.300V4a2 2 0 0 0-2-2zM9.5 20a2.5 2.5 0 0 0 5 0z"/>');
export const SERVER = icon('<path fill="currentColor" fill-rule="evenodd" d="M4 3h16a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm0 10h16a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1zM6 6v2h2V6zm0 10v2h2v-2z"/>');
export const LOCK = icon('<path fill="none" stroke="currentColor" stroke-width="2.6" d="M7.5 11V7.500a4.5 4.5 0 0 1 9 0V11"/><rect x="4.5" y="10.5" width="15" height="11" rx="2" fill="currentColor"/>');
export const FIND = icon('<circle cx="10" cy="10" r="6.500" fill="none" stroke="currentColor" stroke-width="3"/><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" d="m15 15 6 6"/>');
export const CLOCK = icon('<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.4"/><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M12 7v5l3.500 2"/>');
export const TRASH = icon('<path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M4 6.500h16M9 6V3.500h6V6M6 7l1 13.500h10L18 7M10 11v5.500m4-5.500v5.500"/>');
const TICK = icon('<path fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" d="m5 12.500 4.800 4.800L19 7.500"/>');
const CROSS = icon('<path fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" d="m6.500 6.500 11 11m0-11-11 11"/>');
/** Heidi's. */
export const SIGNATURE = '<svg class="signature" viewBox="0 0 120 34" aria-hidden="true"><path pathLength="1" d="M8 6c-1 8-2 15-4 22M22 4c-1 8-3 16-4 23M5 17c5-2 10-3 15-3M27 21c6 0 9-8 4-7-5 1-6 11 1 11 5 0 8-5 10-9 0 4-2 9 1 9 4 0 5-9 8-9 2 0-2 8 1 9 6 1 11-19 12-21-2 7-6 20-3 21 4 1 6-9 8-9 1 0-1 8 2 8 3 1 5-3 6-6 6-2 14-1 34-4"/></svg>';
/** Ivy's. */
export const IVYS = '<svg class="signature" viewBox="0 0 120 34" aria-hidden="true"><path pathLength="1" d="M14 5c-1 8-3 15-5 22M24 14c1 5 2 9 4 13 4-4 7-8 9-13M45 14c-1 6 0 10 4 10 4 0 7-5 9-10-2 8-4 14-8 17-4 2-7-1-3-4 7-5 15-7 25-8 12-1 22-1 38-4"/></svg>';

type Person = 'Heidi' | 'Ivy' | 'Judy';
export const face = (name: Person) => `<i class="story-face" data-name="${name}">${name[0]}</i>`;
export const who = (name: Person) => `<span class="story-who">${face(name)}${name}</span>`;

/** A hash, as a pattern that its CID's characters make. */
export function print(cid: string): string {
  // The first 7 are the same in all, and 25 of the rest are a square's.
  const cells = [...cid.slice(7, 32)].map((c) => `<i style="opacity: ${('abcdefghijklmnopqrstuvwxyz234567'.indexOf(c) / 31).toFixed(2)}"></i>`);
  return `<div class="story-print">${cells.join('')}</div>`;
}

/** `data-when`: the scenes that something is in. It's gone from the others. */
const during = (scenes?: string) => (scenes ? ` data-when="${scenes}"` : '');

/** At the corner of something, that it's right, or that it isn't. */
export const right = (scenes: string) => `<b class="story-mark"${during(scenes)}>${TICK}</b>`;
export const wrong = (scenes: string) => `<b class="story-mark no"${during(scenes)}>${CROSS}</b>`;

/** Words in one place, each in its own scenes. */
export const swap = (...all: [scenes: string, words: string][]) => `<span class="story-swap">${all.map(([scenes, words]) => `<span${during(scenes)}>${words}</span>`).join('')}</span>`;

/** What's at the top of a program, which says what it is. */
export const top = (mark: string, name: string) => `<p class="story-top">${mark}${name}</p>`;

/** The app, with a face or so in its corner if it matters whose it is. */
export const app = (inside: string, whose = '') => `<div class="story-app">${top(BUBBLE, `App${whose && `<span>${whose}</span>`}`)}${inside}</div>`;

/** Where something is, by a class of the picture's own, and the scenes it's in. */
export interface At {
  at?: string;
  when?: string;
}
const placed = (what: string, { at, when }: At) => `class="${what}${at ? ` story-at ${at}` : ''}"${during(when)}`;

export const laptop = (screen: string, { button = '', ...at }: At & { button?: string } = {}) => `
    <div ${placed('story-laptop', at)}>
      <div class="story-screen">
        <div class="story-bar"><i></i><i></i><i></i><b></b>${button}</div>
        ${screen}
      </div>
      <div class="story-base"></div>
    </div>`;

export const phone = (screen: string, at: At = {}) => `
    <div ${placed('story-phone', at)}><div class="story-screen">${screen}</div></div>`;

/** A relay, or another server by its `name`. */
export const relay = (inside: string, { name = 'Relay', ...at }: At & { name?: string } = {}) => `
    <div ${placed('story-relay', at)}>
      ${top(SERVER, name)}
      ${inside}
      <div class="story-vents"><i></i><i></i></div>
    </div>`;

export interface Story {
  /** What scripts and styles know it by. */
  name: string;
  /** What's seen, for those who can't see it. */
  seen: string;
  /** Its forms: the name each has in the styles, and what its dot is called. */
  forms: (readonly [name: string, says: string])[];
  /** What's said under it, in which scenes, and in which form if not in all. */
  says: { when: string; form?: string; words: string }[];
  stage: string;
}

export const story = ({ name, seen, forms, says, stage }: Story) => `<div class="story" data-sim="${name}" data-form="${forms[0]![0]}" data-scene="gone">
  <div class="story-stage" role="img" aria-label="${seen}">${stage}
    <div class="story-finger"></div>
  </div>
  <div class="story-says">${says.map(({ when, form, words }) => `<p${during(when)}${form ? ` data-for="${form}"` : ''}>${words}</p>`).join('')}</div>
  <div class="story-foot">
    ${forms.map(([form, words]) => `<button type="button" class="story-dot"${forms.length > 1 ? '' : ' hidden'} data-show="${form}" aria-label="${words}"></button>`).join('')}
    <button type="button" class="story-pause">Pause</button>
  </div>
</div>`;
