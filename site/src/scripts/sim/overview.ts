// Tells what Ankh is (sim/overview.ts): the key signs a post, which goes to a relay
// and on to someone's app, and then the key goes to another app.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=overview]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const at = (device: string) => $(`${device} .story-place`);
    const own = ride($('.overview-own'), () => [at('.story-left')]);
    const kept = ride($('.overview-kept'), () => [at('.story-left'), at('.story-mid')]);
    const copy = ride($('.overview-copy'), () => [at('.story-mid'), at('.story-right')]);
    const back = ride($('.overview-back'), () => [at('.story-mid'), at('.overview-laptop')]);
    const key = ride($('.overview-key'), () => [$('.overview-rest'), $('.overview-sign')]);
    return {
      begin() {
        for (const r of [own, copy, back, key]) r.put(0);
        kept.put(sim.dataset.form === 'move' ? 1 : 0);
      },
      async tell({ scene, wait, press }) {
        if (sim.dataset.form === 'post') {
          scene('key');
          await wait(3200);
          scene('write');
          await wait(2000);
          await press($('.story-left .story-button'));
          scene('sign');
          key.go(1);
          await wait(1000);
          scene('signed');
          await wait(1700);
          key.go(0);
          await wait(1100);
          scene('sent');
          await wait(1000);
          kept.go(1);
          await wait(1200);
          scene('kept');
          await wait(2600);
          scene('ask');
          await wait(1100);
          scene('read');
          copy.go(1);
          await wait(3800);
          return;
        }
        scene('have');
        await wait(2000);
        scene('left');
        await wait(3000);
        scene('other');
        await wait(1900);
        scene('back');
        back.go(1);
        await wait(4200);
      },
      still() {
        for (const r of [kept, copy, back]) r.put(1);
        return sim.dataset.form === 'move' ? 'back' : 'read';
      },
    };
  }),
);
