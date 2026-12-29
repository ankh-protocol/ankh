// One of the threads that work.ts does work on.

import { mine } from '../../../../ref/src/work.ts';

addEventListener('message', ({ data: { id, bits, share } }: MessageEvent<{ id: string; bits: number; share: { of: number; among: number } }>) => {
  postMessage(mine(id, bits, { share }).nonce);
});
