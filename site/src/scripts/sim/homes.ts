// Tells what homes are (sim/homes.ts): a post goes to both, and is read from the
// one that answers.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=homes]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const [phone, one, two] = ['phone', 'one', 'two'].map((n) => () => $(`.homes-${n} .story-place`)) as [() => HTMLElement, () => HTMLElement, () => HTMLElement];
    const first = ride($('.homes-first'), () => [phone(), one()]);
    const second = ride($('.homes-second'), () => [phone(), two()]);
    const copy = ride($('.homes-copy'), () => [two(), phone()]);
    const query = ride($('.homes-query'), () => [$('.homes-ask'), one(), two()]);
    return {
      begin() {
        const there = sim.dataset.form === 'read' ? 1 : 0;
        first.put(there);
        second.put(there);
        copy.put(0);
        query.put(0);
      },
      async tell({ scene, wait, press }) {
        if (sim.dataset.form === 'post') {
          scene('write');
          await wait(1700);
          await press($('.homes-phone .story-button'));
          scene('send');
          await wait(1100);
          first.go(1);
          await wait(250);
          second.go(1);
          await wait(1100);
          scene('kept');
          await wait(4000);
          return;
        }
        scene('has');
        await wait(1700);
        scene('ask');
        await wait(900);
        query.go(1);
        await wait(1100);
        scene('down');
        await wait(1500);
        query.go(2);
        await wait(1000);
        scene('other');
        await wait(900);
        scene('read');
        copy.go(1);
        await wait(3800);
      },
      still() {
        for (const r of [first, second, copy]) r.put(1);
        return sim.dataset.form === 'post' ? 'kept' : 'read';
      },
    };
  }),
);
