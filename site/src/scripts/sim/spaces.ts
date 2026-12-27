// Tells what a space is (sim/spaces.ts): a copy of what's in it goes to a member,
// and to someone else only once they are one.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=spaces]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const ivy = ride($('.spaces-ivy'), () => [$('.story-mid .story-place'), $('.story-left .story-place')]);
    const judy = ride($('.spaces-judy'), () => [$('.story-mid .story-place'), $('.story-right .story-place')]);
    return {
      begin() {
        ivy.put(0);
        judy.put(0);
      },
      async tell({ scene, wait, press }) {
        scene('room');
        await wait(2600);
        scene('ivy');
        await wait(1200);
        await press($('.story-left .story-button'));
        scene('read');
        ivy.go(1);
        await wait(3000);
        scene('judy');
        await wait(1200);
        await press($('.story-right .story-button'));
        scene('nothing');
        await wait(3200);
        scene('added');
        await wait(1900);
        await press($('.story-right .story-button'));
        scene('both');
        judy.go(1);
        await wait(3400);
      },
      still() {
        ivy.put(1);
        judy.put(0);
        return 'nothing';
      },
    };
  }),
);
