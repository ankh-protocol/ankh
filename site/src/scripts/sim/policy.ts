// Tells what a relay may choose (sim/policy.ts): what fits its rules goes in, what
// doesn't is turned away, and what must do some work does it first.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=policy]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const paper = (name: string) => ride($(`.policy-${name}`), () => [$('.story-from'), $('.policy-relay .story-place')]);
    const [small, large, post] = [paper('small'), paper('large'), paper('post')];
    return {
      begin() {
        for (const r of [small, large, post]) r.put(0);
      },
      async tell({ scene, wait }) {
        scene('relay');
        await wait(1900);
        if (sim.dataset.form === 'rules') {
          scene('small');
          await wait(1000);
          small.go(1);
          await wait(1100);
          scene('taken');
          await wait(2100);
          scene('large');
          await wait(1200);
          large.go(0.4);
          await wait(1100);
          scene('refused');
          await wait(800);
          large.go(0);
          await wait(2800);
          return;
        }
        scene('send');
        await wait(1500);
        for (let i = 0; i < 9; i++) {
          scene(`try${(i % 3) + 1}`);
          await wait(300);
        }
        scene('found');
        await wait(1400);
        post.go(1);
        await wait(1100);
        scene('take');
        await wait(3800);
      },
      still() {
        small.put(1);
        large.put(0);
        post.put(1);
        return sim.dataset.form === 'rules' ? 'refused' : 'take';
      },
    };
  }),
);
