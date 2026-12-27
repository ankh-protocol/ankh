// Tells what a query does (sim/queries.ts): what's asked for goes to the relay, and
// a copy of each post that it finds comes back.

import { onPage } from '../page';
import { type Rider, tellStory } from './tell';

onPage('[data-sim=queries]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const all = (s: string) => [...sim.querySelectorAll<HTMLElement>(s)];
    const query = ride($('.queries-query'), () => [$('.queries-ask'), $('.queries-slot')]);
    const cards = all('.queries-all .queries-card');
    const rows = all('.queries-list > div');
    const found = () => copies.filter(({ el }) => !el.hidden);
    const copies: { el: HTMLElement; ride: Rider }[] = all('.queries-copy').map((el) => ({
      el,
      // The new one is on top, and the others under it in their order.
      ride: ride(el, () => {
        const old = found().filter((c) => c.el.dataset.card !== '8');
        return [cards[Number(el.dataset.card)]!, rows[el.dataset.card === '8' ? 0 : Math.max(0, old.findIndex((c) => c.el === el)) + 1]!];
      }),
    }));
    return {
      begin() {
        query.put(0);
        for (const c of copies) c.ride.put(0);
      },
      async tell({ scene, wait }) {
        scene('app');
        await wait(1700);
        scene('ask');
        await wait(1000);
        query.go(1);
        await wait(1500);
        scene('match');
        await wait(1500);
        scene('answer');
        for (const c of found().slice(0, -1)) {
          c.ride.go(1);
          await wait(280);
        }
        await wait(2200);
        scene('live');
        await wait(1400);
        scene('more');
        found().at(-1)!.ride.go(1);
        await wait(3400);
      },
      still() {
        query.put(1);
        for (const c of copies) c.ride.put(1);
        return 'more';
      },
    };
  }),
);
