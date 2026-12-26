// How someone signs in to a website (spec/07-authentication.md): with a pass that
// they sign, for that website and ten minutes, and no password. If the website
// passes it on to another, that one refuses it. scripts/sim/auth.ts tells it.

import { CLOCK, laptop, relay, right, SIGNATURE, story, who, wrong } from './story';

const site = (name: string, at: string, when: string) => relay('<div class="story-place"></div>', { name, at, when });

export const authSim = () =>
  story({
    name: 'auth',
    seen: 'Heidi opens cafe.example on a laptop, and presses Sign in. A pass with her name, the website’s, ten minutes and her signature goes to the website, which lets her in. Then cafe.example sends that pass on to bank.example, which refuses it.',
    forms: [
      ['in', 'Signing in to a website'],
      ['stolen', 'A pass for one website doesn’t work at another'],
    ],
    says: [
      { when: 'pass checked', words: 'No password: you sign a pass, good for ten minutes.' },
      { when: 'refused', words: 'It names one website, and no other takes it.' },
    ],
    stage: `
    ${laptop(`<div class="auth-page"><h3>Café</h3><p class="story-button auth-out" data-when="visit">Sign in</p><p class="auth-hello" data-when="in">${who('Heidi')}Welcome back!</p><div class="auth-hand"></div></div>`, { at: 'auth-laptop', when: 'visit pass checked in' })}
    ${site('cafe.example', 'auth-cafe', 'pass checked in has other refused')}
    ${site('bank.example', 'auth-bank', 'other refused')}
    <div class="auth-pass story-paper story-rider" data-when="pass checked in has other refused">${who('Heidi')}<span class="auth-site">cafe.example</span><span class="auth-time">${CLOCK}10 min</span>${SIGNATURE}${right('checked in')}${wrong('refused')}</div>`,
  });
