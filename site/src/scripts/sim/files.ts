// Tells what a relay does with files (sim/files.ts): a photo goes to it, and then a
// copy goes to whoever asks for it by its hash.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=files]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const [phone, relay] = [() => $('.files-phone .files-place'), () => $('.files-relay .files-place')];
    const kept = ride($('.files-kept'), () => [phone(), relay()]);
    const copy = ride($('.files-copy'), () => [relay(), phone()]);
    const ask = ride($('.files-ask'), () => [phone(), relay()]);
    return {
      begin() {
        kept.put(sim.dataset.form === 'read' ? 1 : 0);
        copy.put(0);
        ask.put(0);
      },
      async tell({ scene, wait, press }) {
        if (sim.dataset.form === 'send') {
          scene('write');
          await wait(1700);
          await press($('.files-phone .story-button'));
          scene('send');
          await wait(1100);
          kept.go(1);
          await wait(1300);
          scene('named');
          await wait(4000);
          return;
        }
        scene('has');
        await wait(1900);
        scene('ask');
        ask.go(1);
        await wait(1300);
        scene('found');
        await wait(500);
        copy.go(1);
        await wait(1400);
        scene('checked');
        await wait(4000);
      },
      still() {
        kept.put(1);
        copy.put(1);
        return sim.dataset.form === 'send' ? 'named' : 'checked';
      },
    };
  }),
);
