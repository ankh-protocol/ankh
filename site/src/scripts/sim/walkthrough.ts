// Tells the life of a post (sim/walkthrough.ts): it goes from Heidi to a relay, and
// on to Ivy, as do its next version and what deletes it. The answer goes back.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=walkthrough]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const along = (name: string, from: string, to: string, place = '.story-place') =>
      ride($(`.walkthrough-${name}`), () => [$(`.story-${from} ${place}`), $(`.story-${to} ${place}`)]);
    const kept = along('kept', 'left', 'mid');
    const read = along('read', 'mid', 'right');
    const replied = along('replied', 'right', 'mid', '.walkthrough-under');
    const told = along('told', 'mid', 'left', '.walkthrough-under');
    const edited = along('edited', 'left', 'mid');
    const renewed = along('renewed', 'mid', 'right');
    const first = along('first', 'left', 'mid');
    const second = along('second', 'mid', 'right');
    return {
      begin() {
        const { form } = sim.dataset;
        for (const r of [kept, read]) r.put(form === 'post' ? 0 : 1);
        for (const r of [replied, told]) r.put(form === 'edit' ? 1 : 0);
        for (const r of [edited, renewed, first, second]) r.put(0);
      },
      async tell({ scene, wait, press }) {
        if (sim.dataset.form === 'post') {
          scene('write');
          await wait(2400);
          await press($('.story-left .story-button.there'));
          scene('sent');
          await wait(1500);
          kept.go(1);
          await wait(1200);
          scene('kept');
          await wait(2600);
          scene('ask');
          await wait(1100);
          scene('read');
          read.go(1);
          await wait(3600);
          return;
        }
        if (sim.dataset.form === 'answer') {
          scene('have');
          await wait(1600);
          scene('reply');
          await wait(2400);
          await press($('.story-right .story-button.there'));
          scene('replied');
          replied.go(1);
          await wait(1700);
          scene('told');
          told.go(1);
          await wait(3800);
          return;
        }
        scene('both');
        await wait(1600);
        scene('changed');
        await wait(2200);
        await press($('.story-left .story-button.there'));
        scene('edited');
        edited.go(1);
        await wait(1500);
        scene('renewed');
        renewed.go(1);
        await wait(3000);
        await press($('.story-left .story-button.there'));
        scene('delete');
        first.go(1);
        await wait(1500);
        scene('taken');
        second.go(1);
        await wait(1200);
        scene('over');
        await wait(3400);
      },
      still() {
        for (const r of [kept, read, replied, told, edited, renewed]) r.put(1);
        return { post: 'read', answer: 'told', edit: 'renewed' }[sim.dataset.form!]!;
      },
    };
  }),
);
