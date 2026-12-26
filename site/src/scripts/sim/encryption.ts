// Tells what encryption does (sim/encryption.ts): an envelope goes from one phone
// to the other by way of a relay, and is opened there.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=encryption]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const envelope = ride($('.encryption-envelope'), () => ['left', 'mid', 'right'].map((at) => $(`.story-${at} .story-place`)));
    const key = ride($('.encryption-key'), () => [$('.story-right .story-top'), $('.story-right .story-place')]);
    return {
      begin() {
        envelope.put(0);
        key.put(0);
      },
      async tell({ scene, wait, press }) {
        scene('write');
        await wait(1900);
        await press($('.story-left .story-button'));
        scene('locked');
        await wait(2800);
        scene('sent');
        await wait(900);
        envelope.go(1);
        await wait(1000);
        scene('relay');
        await wait(2900);
        scene('ivy');
        await wait(900);
        envelope.go(2);
        await wait(1300);
        scene('key');
        await wait(600);
        key.go(1);
        await wait(1200);
        scene('open');
        await wait(3400);
      },
      still() {
        envelope.put(1);
        return 'relay';
      },
    };
  }),
);
