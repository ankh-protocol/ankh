// One of the threads that work.ts does work on.

import { mine } from '../../../../ref/src/work.ts';

addEventListener('message', ({ data: { alg, id, bits, share } }: MessageEvent<{ alg: string; id: string; bits: number; share: { of: number; among: number } }>) => {
  postMessage(mine(alg, id, bits, { share }).proof);
});
