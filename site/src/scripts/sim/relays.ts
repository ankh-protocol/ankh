// Tells what a relay does (sim/relays.ts): a post goes to it, and a copy on from
// it, or a forged one is sent back.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=relays]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const post = ride($('.relays-post'), () => [$('.story-left .story-place'), $('.story-mid .story-place')]);
    const copy = ride($('.relays-copy'), () => [$('.story-mid .story-place'), $('.story-right .story-place')]);
    return {
      begin() {
        post.put(0);
        copy.put(0);
      },
      async tell({ scene, wait, press }) {
        const forged = sim.dataset.form === 'forged';
        scene('write');
        await wait(1700);
        if (forged) {
          scene('changed');
          await wait(1700);
        }
        await press($('.story-left .story-button'));
        scene(forged ? 'forged' : 'sent');
        await wait(1000);
        post.go(1);
        await wait(1300);
        if (forged) {
          scene('refused');
          await wait(1100);
          post.go(0);
          await wait(2900);
          return;
        }
        scene('kept');
        await wait(2600);
        scene('ask');
        await wait(900);
        await press($('.story-right .story-button'));
        scene('read');
        copy.go(1);
        await wait(3400);
      },
      still() {
        post.put(1);
        copy.put(1);
        return sim.dataset.form === 'forged' ? 'refused' : 'read';
      },
    };
  }),
);
