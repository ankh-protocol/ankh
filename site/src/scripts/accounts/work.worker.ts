// One of the threads that work.ts does work on.

import { mine } from '../../../../ref/src/work.ts';

addEventListener('message', ({ data: { fields, bits, share } }: MessageEvent<{ fields: Record<string, unknown>; bits: number; share: { of: number; among: number } }>) => {
  postMessage(mine(fields, bits, { share }).nonce);
});
