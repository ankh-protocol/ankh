// Tells what a record is (sim/records.ts): its parts come one by one, and then a
// signed one is changed.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=records]', (sim, signal) =>
  tellStory(sim, signal, () => ({
    begin() {},
    async tell({ scene, wait }) {
      if (sim.dataset.form === 'made') {
        scene('write');
        await wait(1700);
        for (const part of ['who', 'kind', 'time']) {
          scene(part);
          await wait(1100);
        }
        scene('sign');
        await wait(4000);
        return;
      }
      scene('whole');
      await wait(1700);
      scene('changed');
      await wait(1500);
      scene('broken');
      await wait(3800);
    },
    still: () => (sim.dataset.form === 'made' ? 'sign' : 'broken'),
  })),
);
