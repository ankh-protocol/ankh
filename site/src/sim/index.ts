// The moving pictures, by the name a block gives after `diagram`.

import { recordsSim } from './records';
import { kindsSim } from './kinds';
import { keysSim } from './keys';
import { versionsSim } from './versions';
import { relaysSim } from './relays';
import { queriesSim } from './queries';
import { authSim } from './auth';
import { policySim } from './policy';
import { homesSim } from './homes';
import { spacesSim } from './spaces';
import { encryptionSim } from './encryption';
import { signerSim } from './signer';
import { encodingSim } from './encoding';
import { pushSim } from './push';

export const SIMS: Record<string, () => string> = {
  records: recordsSim,
  kinds: kindsSim,
  keys: keysSim,
  versions: versionsSim,
  relays: relaysSim,
  queries: queriesSim,
  auth: authSim,
  policy: policySim,
  homes: homesSim,
  spaces: spacesSim,
  encryption: encryptionSim,
  signer: signerSim,
  encoding: encodingSim,
  push: pushSim,
};
