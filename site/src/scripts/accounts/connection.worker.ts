// One of the threads that connection.ts makes records on.

import { type ConnectionRecordOf, createConnectionRecord } from '../../../../ref/src/connections.ts';

addEventListener('message', ({ data }: MessageEvent<ConnectionRecordOf>) => {
  postMessage(createConnectionRecord(data));
});
