// Tells how someone signs in to a website (sim/auth.ts): the pass goes from the
// laptop to the website, or from that to another.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=auth]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const pass = ride($('.auth-pass'), () => [$('.auth-hand'), $('.auth-cafe .story-place'), $('.auth-bank .story-place')]);
    return {
      begin: () => pass.put(sim.dataset.form === 'in' ? 0 : 1),
      async tell({ scene, wait, press }) {
        if (sim.dataset.form === 'in') {
          scene('visit');
          await wait(1700);
          await press($('.auth-page .story-button'));
          scene('pass');
          await wait(2200);
          pass.go(1);
          await wait(1200);
          scene('checked');
          await wait(1200);
          scene('in');
          await wait(3200);
          return;
        }
        scene('has');
        await wait(1500);
        scene('other');
        await wait(1200);
        pass.go(2);
        await wait(1200);
        scene('refused');
        await wait(3800);
      },
      still() {
        pass.put(sim.dataset.form === 'in' ? 1 : 2);
        return sim.dataset.form === 'in' ? 'checked' : 'refused';
      },
    };
  }),
);
