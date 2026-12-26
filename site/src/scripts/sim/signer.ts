// Tells what a signer does (sim/signer.ts): a post goes from the app to the signer
// and back, wherever each is.

import { onPage } from '../page';
import { tellStory } from './tell';

/** Which device the app is on, and which the signer, in each form. */
const DEVICES: Record<string, [app: string, signer: string]> = {
  extension: ['laptop', 'laptop'],
  devices: ['laptop', 'phone'],
  phone: ['phone', 'phone'],
};

onPage('[data-sim=signer]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const on = () => DEVICES[sim.dataset.form!]!;
    const app = (what: string) => sim.querySelector<HTMLElement>(`.story-${on()[0]} .story-app ${what}`)!;
    const signer = (what: string) => sim.querySelector<HTMLElement>(`.story-${on()[1]} .signing-signer ${what}`)!;
    const paper = ride(sim.querySelector('.story-paper')!, () => [app('.story-place'), signer('.story-place')]);
    return {
      begin: () => paper.put(0),
      async tell({ scene, wait, press }) {
        scene('write');
        await wait(1900);
        await press(app('.story-button'));
        scene('ask');
        await wait(1000);
        paper.go(1);
        await wait(2300);
        await press(signer('.story-button'));
        scene('sign');
        await wait(2000);
        scene('back');
        paper.go(0);
        await wait(1100);
        scene('posted');
        await wait(2600);
      },
      still() {
        paper.put(1);
        return 'sign';
      },
    };
  }),
);
