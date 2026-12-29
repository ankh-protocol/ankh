// The records of a channel's connection identity, each made on a thread of its
// own, as a root's signature takes seconds and there are two.

import { type ConnectionRecordOf, createConnectionRecord } from '../../../../ref/src/channels.ts';
import type { AnkhRecord } from '../../../../ref/src/record.ts';

export async function createRecord(of: ConnectionRecordOf): Promise<AnkhRecord> {
  let thread: Worker | undefined;
  try {
    return await new Promise<AnkhRecord>((resolve, reject) => {
      thread = new Worker(new URL('./connection.worker.ts', import.meta.url), { type: 'module' });
      thread.addEventListener('message', ({ data }: MessageEvent<AnkhRecord>) => resolve(data));
      thread.addEventListener('error', (e) => reject(new Error(e.message || 'A thread didn’t start.')));
      thread.postMessage(of);
    });
  } catch {
    // A browser that gives a worker no workers of its own.
    return createConnectionRecord(of);
  } finally {
    thread?.terminate();
  }
}
