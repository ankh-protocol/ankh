// Tells what a kind is (sim/kinds.ts): the form goes to the relay, and then one
// record that fits it, and one that doesn't.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=kinds]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const [blank, good, bad] = [...sim.querySelectorAll<HTMLElement>('.kinds-form')].map((el, i) =>
      ride(el, () => (i ? [$('.kinds-from'), $('.kinds-desk')] : [$('.kinds-start'), $('.kinds-pin')])),
    ) as [ReturnType<typeof ride>, ReturnType<typeof ride>, ReturnType<typeof ride>];
    return {
      begin() {
        for (const r of [blank, good, bad]) r.put(0);
      },
      async tell({ scene, wait }) {
        scene('blank');
        await wait(3200);
        scene('relay');
        await wait(500);
        blank.go(1);
        await wait(1600);
        scene('good');
        await wait(1100);
        good.go(1);
        await wait(1100);
        scene('fits');
        await wait(2400);
        scene('bad');
        await wait(1100);
        bad.go(1);
        await wait(1100);
        scene('refused');
        await wait(900);
        bad.go(0);
        await wait(2600);
      },
      still() {
        blank.put(1);
        good.put(1);
        return 'fits';
      },
    };
  }),
);
