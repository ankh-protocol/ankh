// Tells what a push does (sim/push.ts): the app's bell goes to the relay, and when
// a post comes there, an envelope goes to the device.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=push]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const device = (what: string) => $(`.story-${sim.dataset.form} ${what}`);
    const bell = ride($('.push-bell'), () => [device('.push-bell-place'), $('.push-slot')]);
    const envelope = ride($('.push-envelope'), () => [$('.story-relay .story-place'), $(`.push-cloud[data-for=${sim.dataset.form}]`), device('.push-alert')]);
    return {
      begin() {
        bell.put(0);
        envelope.put(0);
      },
      async tell({ scene, wait, press }) {
        scene('ask');
        await wait(1900);
        await press(device('.story-button'));
        scene('watch');
        await wait(1000);
        bell.go(1);
        await wait(1700);
        scene('closed');
        await wait(2600);
        scene('post');
        await wait(2000);
        scene('sealed');
        await wait(1300);
        envelope.go(1);
        await wait(2600);
        envelope.go(2);
        await wait(1000);
        scene('alert');
        await wait(2000);
        await press(device('.push-alert'));
        scene('read');
        await wait(3000);
      },
      still() {
        bell.put(1);
        envelope.put(1);
        return 'sealed';
      },
    };
  }),
);
