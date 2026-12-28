// Proof of work (02 §7) on as many threads as the device runs at once.

import { mine } from '../../../../ref/src/work.ts';

/** Work of fewer bits is done here, as starting threads takes about as long as they save. */
const WORTH_THREADS = 18;
const MOST_THREADS = 8;

/** A `nonce` that gives a record at least `bits` of work. */
export async function nonceFor(fields: Record<string, unknown>, bits: number): Promise<number> {
  const among = Math.min(navigator.hardwareConcurrency || 1, MOST_THREADS);
  if (bits < WORTH_THREADS || among < 2) return mine(fields, bits).nonce;
  const threads: Worker[] = [];
  try {
    return await new Promise<number>((resolve, reject) => {
      for (let of = 0; of < among; of++) {
        const thread = new Worker(new URL('./work.worker.ts', import.meta.url), { type: 'module' });
        threads.push(thread);
        thread.addEventListener('message', ({ data }: MessageEvent<number>) => resolve(data));
        thread.addEventListener('error', (e) => reject(new Error(e.message || 'A thread didn’t start.')));
        thread.postMessage({ fields, bits, share: { of, among } });
      }
    });
  } catch {
    // A browser that gives a worker no workers of its own.
    return mine(fields, bits).nonce;
  } finally {
    for (const thread of threads) thread.terminate();
  }
}
