// Makes an identity away from the page, as signing as its root takes seconds,
// and so does the work that a relay may ask for its key record.
// The root is gone once its one key record is signed: these are for a demo.

import { createSigningKey, signer } from '../../ref/src/algs.ts';
import { RelayClient, workFor } from '../../ref/src/client.ts';
import { timestamp } from '../../ref/src/codec.ts';
import { standardKinds } from '../../ref/src/kinds.ts';
import { createKeyRecord } from '../../ref/src/record.ts';
import { withWork } from '../../ref/src/work.ts';

onmessage = async (e: MessageEvent<string>) => {
  const root = signer('slh128s');
  const secret = createSigningKey();
  const keyRecord = createKeyRecord({ root, key: signer('falcon512', secret).key, updated: timestamp(Date.now()) });
  const bits = await workFor(keyRecord, [new RelayClient(e.data)], standardKinds);
  postMessage({ identity: root.identity, secret, keyRecord: withWork(keyRecord, bits) });
};
