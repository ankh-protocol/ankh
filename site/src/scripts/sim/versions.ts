// Tells how a record is edited and deleted (sim/versions.ts): what comes to the
// relay goes on top of what's there, or behind it, or is turned away.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=versions]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const $ = (s: string) => sim.querySelector<HTMLElement>(s)!;
    const paper = (name: string, ...places: string[]) => ride($(`.versions-${name}`), () => places.map($));
    const first = paper('first', '.versions-slot', '.versions-less', '.versions-old');
    const late = paper('late', '.story-from', '.versions-less');
    const edit = paper('edit', '.story-from', '.versions-slot');
    const post = paper('post', '.versions-slot');
    const deletion = paper('deletion', '.story-from', '.versions-slot');
    const again = paper('again', '.story-from', '.versions-slot');
    return {
      begin() {
        for (const r of [first, late, edit, post, deletion, again]) r.put(0);
      },
      async tell({ scene, wait }) {
        scene('first');
        await wait(1900);
        if (sim.dataset.form === 'edit') {
          scene('edit');
          await wait(1100);
          edit.go(1);
          await wait(600);
          first.go(1);
          scene('edited');
          await wait(2900);
          scene('late');
          await wait(1300);
          late.go(1);
          await wait(500);
          first.go(2);
          scene('behind');
          await wait(3800);
          return;
        }
        scene('deletion');
        await wait(1300);
        deletion.go(1);
        await wait(1000);
        scene('deleted');
        await wait(2800);
        scene('again');
        await wait(1500);
        again.go(0.62);
        await wait(1000);
        scene('refused');
        await wait(700);
        again.go(0);
        await wait(2800);
      },
      still() {
        first.put(2);
        for (const r of [late, edit, deletion]) r.put(1);
        again.put(0);
        return sim.dataset.form === 'edit' ? 'behind' : 'refused';
      },
    };
  }),
);
