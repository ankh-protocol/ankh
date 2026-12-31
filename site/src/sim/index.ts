// The moving pictures, by the name a block gives after `diagram`.

import { overviewSim } from './overview';
import { keysSim } from './keys';
import { recordsSim } from './records';
import { kindsSim } from './kinds';
import { versionsSim } from './versions';
import { encodingSim } from './encoding';
import { encryptionSim } from './encryption';
import { relaysSim } from './relays';
import { queriesSim } from './queries';
import { authSim } from './auth';
import { policySim } from './policy';
import { homesSim } from './homes';
import { signerSim } from './signer';
import { pushSim } from './push';
import { filesSim } from './files';
import { liveSim } from './live';
import { walkthroughSim } from './walkthrough';
import { siteSim } from './site';

export const SIMS: Record<string, () => string> = {
  overview: overviewSim,
  keys: keysSim,
  records: recordsSim,
  kinds: kindsSim,
  versions: versionsSim,
  encoding: encodingSim,
  encryption: encryptionSim,
  relays: relaysSim,
  queries: queriesSim,
  auth: authSim,
  policy: policySim,
  homes: homesSim,
  signer: signerSim,
  push: pushSim,
  files: filesSim,
  live: liveSim,
  walkthrough: walkthroughSim,
  site: siteSim,
};
