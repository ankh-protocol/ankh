// Tells what a live channel does (sim/live.ts): a move goes from one phone to the
// other by way of a relay, and then one goes back.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=live]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const move = ride($('.live-move'), () => [$('.story-left .live-field'), $('.story-mid .story-place'), $('.story-right .live-field')]);
    return {
      begin() {
        move.put(0);
      },
      async tell({ scene, wait, press }) {
        scene('play');
        await wait(2200);
        await press($('.story-left .story-button'));
        scene('sent');
        move.go(1);
        await wait(1000);
        scene('relay');
        move.go(2);
        await wait(1000);
        scene('seen');
        await wait(1900);
        await press($('.story-right .story-button'));
        scene('answer');
        move.go(1);
        await wait(1000);
        scene('back');
        move.go(0);
        await wait(1000);
        scene('done');
        await wait(3400);
      },
      still() {
        move.put(1);
        return 'relay';
      },
    };
  }),
);
