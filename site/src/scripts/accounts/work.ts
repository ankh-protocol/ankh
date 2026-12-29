// Proof of work (02 §7) on as many threads as the device runs at once.

import { type Bits, mine, type Proof, type Proofs, withProof, workOf } from '../../../../ref/src/work.ts';

/** Work of fewer bits is done here, as starting threads takes about as long as they save. So is work by an algorithm that isn't in this. */
const WORTH_THREADS: Bits = { hashwx: 18 };
const MOST_THREADS = 8;

/** A record with at least this much work by each algorithm named. */
export async function withWork<T extends { id: string; work?: Proofs }>(record: T, bits: Bits): Promise<T> {
  for (const [alg, n] of Object.entries(bits)) if (workOf(record, alg) < n) record = withProof(record, alg, await proofFor(alg, record.id, n));
  return record;
}

/** A proof by an algorithm that gives the record with this id at least `bits` of work. */
async function proofFor(alg: string, id: string, bits: number): Promise<Proof> {
  const among = Math.min(navigator.hardwareConcurrency || 1, MOST_THREADS);
  if (bits < (WORTH_THREADS[alg] ?? Infinity) || among < 2) return mine(alg, id, bits).proof;
  const threads: Worker[] = [];
  try {
    return await new Promise<Proof>((resolve, reject) => {
      for (let of = 0; of < among; of++) {
        const thread = new Worker(new URL('./work.worker.ts', import.meta.url), { type: 'module' });
        threads.push(thread);
        thread.addEventListener('message', ({ data }: MessageEvent<Proof>) => resolve(data));
        thread.addEventListener('error', (e) => reject(new Error(e.message || 'A thread didn’t start.')));
        thread.postMessage({ alg, id, bits, share: { of, among } });
      }
    });
  } catch {
    // A browser that gives a worker no workers of its own.
    return mine(alg, id, bits).proof;
  } finally {
    for (const thread of threads) thread.terminate();
  }
}
