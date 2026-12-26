// Tells what a hash is of (sim/encoding.ts): one thing and its hash, and then
// another beside it.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=encoding]', (sim, signal) =>
  tellStory(sim, signal, () => ({
    begin() {},
    async tell({ scene, wait }) {
      scene('one');
      await wait(1500);
      scene('hashed');
      await wait(1800);
      scene('two');
      await wait(1800);
      scene('both');
      await wait(4200);
    },
    still: () => 'both',
  })),
);
