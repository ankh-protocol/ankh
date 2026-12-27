// Tells what keys an identity has (sim/keys.ts): they go from the safe to the
// devices, and later what cancels one.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=keys]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const from = (el: string, to: string) => ride($(el), () => [$('.keys-door .story-key'), $(to)]);
    const first = from('.keys-first', '.keys-phone .keys-place');
    const second = from('.keys-second', '.keys-laptop .keys-place');
    const cancel = from('.keys-cancel', '.keys-phone .keys-place');
    return {
      begin() {
        for (const r of [first, second, cancel]) r.put(0);
      },
      async tell({ scene, wait }) {
        scene('root');
        await wait(3000);
        scene('issue');
        await wait(1200);
        first.go(1);
        await wait(700);
        second.go(1);
        await wait(700);
        scene('each');
        await wait(2800);
        scene('stolen');
        await wait(1800);
        scene('cancel');
        await wait(300);
        cancel.go(1);
        await wait(3400);
        scene('on');
        await wait(3600);
      },
      still() {
        for (const r of [first, second, cancel]) r.put(1);
        return 'cancel';
      },
    };
  }),
);
