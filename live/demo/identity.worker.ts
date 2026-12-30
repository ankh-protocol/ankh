// Makes an identity away from the page, as signing as its root takes seconds.
// The root is gone once its one key record is signed: these are for a demo.

import { createSigningKey, signer } from '../../ref/src/algs.ts';
import { timestamp } from '../../ref/src/codec.ts';
import { createKeyRecord } from '../../ref/src/record.ts';

onmessage = () => {
  const root = signer('slh128s');
  const secret = createSigningKey();
  const keyRecord = createKeyRecord({ root, key: signer('falcon512', secret).key, updated: timestamp(Date.now()) });
  postMessage({ identity: root.identity, secret, keyRecord });
};
