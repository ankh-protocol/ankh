// Tells what a site is (sim/site.ts): the hash of each file goes to the manifest,
// and the manifest's to the record. Then a file is changed, or all of it goes to
// someone's browser.

import { onPage } from '../page';
import { tellStory } from './tell';

onPage('[data-sim=site]', (sim, signal) =>
  tellStory(sim, signal, (ride) => {
    const all = (s: string) => [...sim.querySelectorAll<HTMLElement>(s)];
    const prints = [...all('.site-print'), ...all('.site-sum')];
    const slots = all('.site-slot');
    const hashes = all('.site-hash').map((el, i) => ride(el, () => [prints[i]!, slots[i]!]));
    // The record's from the relay, and the manifest and the files from the server.
    const from = all('.site-from, .site-stock i');
    const got = all('.site-got i');
    const kept = all('.site-kept').map((el, i) => ride(el, () => [from[i]!]));
    const copies = all('.site-copy').map((el, i) => ride(el, () => [from[i]!, got[i]!]));
    return {
      begin() {
        for (const r of hashes) r.put(sim.dataset.form === 'changed' ? 1 : 0);
        for (const r of [...kept, ...copies]) r.put(0);
      },
      async tell({ scene, wait }) {
        if (sim.dataset.form === 'made') {
          scene('files');
          await wait(3000);
          scene('list');
          await wait(1300);
          for (const r of hashes.slice(0, 3)) {
            r.go(1);
            await wait(450);
          }
          await wait(900);
          scene('listed');
          await wait(1100);
          scene('hashed');
          await wait(1300);
          scene('record');
          await wait(1200);
          scene('named');
          hashes[3]!.go(1);
          await wait(1300);
          scene('signed');
          await wait(4000);
          return;
        }
        if (sim.dataset.form === 'changed') {
          scene('whole');
          await wait(1800);
          scene('changed');
          await wait(1500);
          scene('broken');
          await wait(4000);
          return;
        }
        scene('open');
        await wait(1200);
        scene('record-there');
        await wait(1500);
        copies[0]!.go(1);
        await wait(2200);
        scene('fetch');
        await wait(1500);
        for (const r of copies.slice(1)) {
          r.go(1);
          await wait(550);
        }
        await wait(1400);
        scene('shown');
        await wait(4400);
      },
      still() {
        for (const r of [...hashes, ...copies]) r.put(1);
        return { made: 'signed', changed: 'broken', read: 'shown' }[sim.dataset.form!]!;
      },
    };
  }),
);
