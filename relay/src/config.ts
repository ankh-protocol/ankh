// What a relay is told: where it listens, where it keeps records and files, its limits (10 §1.2), which records it takes (10 §1.1) and what it challenges (10 §2).

import { readFileSync } from 'node:fs';
import { checkFollowsInfo, checkRules, DEFAULT_LIMITS, knowsWork, LIMIT_FLOORS, readInfo, WORK_ALGORITHMS, type Bits, type RelayLimits, type StoreAuth, type StoreRule } from '../../ref/src/index.ts';
import { relayUrl } from './addresses.ts';
import { FILES_DEFAULTS, type FilesConfig } from './files.ts';
import { FOLLOWS_DEFAULTS, followsInfo, type FollowsConfig } from './follows.ts';
import type { LiveConfig } from './live.ts';

/** What it asks of requests (10 §1): with `read`, reads need authentication. */
export interface Auth extends StoreAuth {
  read?: boolean;
}

export interface Config {
  /** The relay's URL (07 §1.1), which auth records name. */
  url: string;
  /** Where its endpoints are, after that (07 §1.2): empty, or like `/ankh`. */
  path: string;
  host: string;
  port: number;
  /** A SQLite file, or `:memory:`. */
  database: string;
  name: string;
  description: string;
  /** The rest of what it says of itself for people (10 §1), if anything. */
  icon?: string;
  operator?: string;
  contact?: string;
  terms?: string;
  /** Subscriptions are counted per identity when authenticated, per address otherwise. */
  limits: RelayLimits;
  auth: Auth;
  /** Which records it takes (10 §1.1). Its `authors` are who is let in, which it doesn't say. */
  publish: readonly StoreRule[];
  /** The most records read for one answer: for a page, and for a set (a subquery's, a count's). */
  maxRead: { page: number; set: number };
  /** What the relay asks beyond the `work` of `auth` and `publish` (10 §2, §3). */
  challenges: Challenges;
  push: Push;
  /** What files it takes (11), over `filesOf`'s defaults. `false`: it stores none, and has only definitions. */
  files: Partial<FilesConfig> | false;
  /** That it gets what those whom its users follow publish, from their homes (13 §4.1), over `followsOf`'s defaults. `false`: it doesn't. */
  follows: Partial<FollowsConfig> | false;
  /** Live channels (15), over `LIVE_DEFAULTS`. `false`: it has none. */
  live: Partial<LiveConfig> | false;
  /** That a Nostr relay is at the same host (07 §5.2), for its information document. This isn't one: a proxy sends it what's for Nostr. */
  nostr?: Record<string, unknown>;
  /** Seconds between purges of expired records, and between looks at what waits to be pushed again (12 §3). */
  purgeInterval: number;
  /** Seconds a subscription waits with nothing to send before a comment (08 §10). */
  heartbeat: number;
}

/** What it does about push notifications (12). */
export interface Push {
  /** Push to targets on this machine and private networks, over `http` too: for trying it out, never on a relay others can reach (12 §6). */
  loopback: boolean;
}

export interface Challenges {
  /** Bits asked, on top of its rule's `work`, of a key record of an identity the relay doesn't know (10 §3). */
  newIdentity: number;
  /** One more bit for each identity made from the same address in the last hour. */
  perAddress: boolean;
  /**
   * Offer a `url` challenge beside work: a page at /challenges/ that asks
   * only that a button be pressed, a stand-in for a captcha or a payment.
   */
  url: boolean;
  /** Seconds a `url` challenge stays open. */
  urlLifetime: number;
  /** Seconds passing one lets its identity through without work. */
  grant: number;
  /** Seconds an identity with nothing but key records here may go unused before they're dropped (10 §3); 0 for never. */
  idle: number;
  /**
   * Requests at once that make the relay busy: each minute that many were,
   * every `work` challenge asks a bit more, and each minute they weren't, a
   * bit less, up to `maxSurcharge` (10 §4). 0 for never.
   */
  busy: number;
  maxSurcharge: number;
}

/**
 * The least work asked of every record and auth record, unless told otherwise.
 * It's some 256 hashes, which cost nobody anything, but a client that can't do
 * work fails here at once, not on the day that a relay is flooded and asks for
 * more. With fewer bits, one that only sets a proof would often seem to work.
 */
const WORK: Bits = { hashwx: 8 };

export const DEFAULTS: Config = {
  url: 'http://127.0.0.1:8787/',
  path: '',
  host: '127.0.0.1',
  port: 8787,
  database: 'relay.db',
  name: 'Ankh relay',
  description: 'The Ankh reference relay.',
  limits: {
    ...LIMIT_FLOORS,
    ...DEFAULT_LIMITS,
    maxLimit: 500,
    maxSubscriptions: 50,
  },
  auth: { work: WORK },
  publish: [{ where: {}, work: WORK }],
  maxRead: { page: 5_000, set: 50_000 },
  challenges: { newIdentity: 0, perAddress: false, url: false, urlLifetime: 600, grant: 86_400, idle: 0, busy: 0, maxSurcharge: 8 },
  push: { loopback: false },
  files: {},
  follows: false,
  live: false,
  purgeInterval: 60,
  heartbeat: 30,
};

/**
 * What files a relay takes, or undefined if it stores none. They're beside its database, so one in memory has none unless told where. Unless
 * told who may upload, it's whoever may publish: if any of its rules has
 * `authors`, only those who are in one.
 */
export function filesOf(c: Pick<Config, 'files' | 'database' | 'publish'>): FilesConfig | undefined {
  if (c.files === false) return undefined;
  const dir = c.files.dir ?? (c.database === ':memory:' ? undefined : `${c.database}-files`);
  if (dir === undefined) return undefined;
  return { ...FILES_DEFAULTS, ...letIn(c), ...c.files, dir };
}

/** Those let in, if any of its rules has `authors`: whoever is in one. */
function letIn(c: Pick<Config, 'publish'>): { identities?: string[] } {
  const lists = c.publish.flatMap((r) => (r.authors ? [r.authors] : []));
  return lists.length > 0 ? { identities: [...new Set(lists.flat())] } : {};
}

/** Whose follows a relay follows, or undefined if nobody's: unless told whose, those of whoever may publish. */
export function followsOf(c: Pick<Config, 'follows' | 'publish'>): FollowsConfig | undefined {
  return c.follows === false ? undefined : { ...FOLLOWS_DEFAULTS, ...letIn(c), ...c.follows };
}

/**
 * The configuration: flags (`--port`, `--host`, `--url`, `--path`, `--database`), over
 * the environment (ANKH_RELAY_PORT and so on), over a JSON file (`--config`),
 * over the defaults.
 */
export function loadConfig(argv: string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): Config {
  const flag = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : env[`ANKH_RELAY_${name.toUpperCase()}`];
  };
  const file = flag('config');
  const fromFile = file ? (JSON.parse(readFileSync(file, 'utf8')) as Partial<Omit<Config, 'challenges'>> & { challenges?: Partial<Challenges> }) : {};
  const c: Config = {
    ...DEFAULTS,
    ...fromFile,
    limits: { ...DEFAULTS.limits, ...fromFile.limits },
    auth: { ...DEFAULTS.auth, ...fromFile.auth },
    maxRead: { ...DEFAULTS.maxRead, ...fromFile.maxRead },
    challenges: { ...DEFAULTS.challenges, ...fromFile.challenges },
    push: { ...DEFAULTS.push, ...fromFile.push },
  };
  const port = flag('port');
  if (port) c.port = Number(port);
  c.host = flag('host') ?? c.host;
  c.database = flag('database') ?? c.database;
  const url = flag('url');
  if (url) c.url = url;
  else if (!fromFile.url) c.url = `http://${c.host === '0.0.0.0' ? '127.0.0.1' : c.host}:${c.port}`;
  c.url = relayUrl(c.url);
  c.path = flag('path') ?? c.path;
  for (const r of [c.auth, ...c.publish]) if ('restricted' in r) throw new Error('restricted is what the relay says: list who is let in, as identities in auth, and authors in publish');
  for (const r of c.publish) if (r.authors !== undefined && !Array.isArray(r.authors)) throw new Error('publish: authors is an array of the identities let in');
  for (const [name, least] of Object.entries(LIMIT_FLOORS)) {
    const given = c.limits[name as keyof typeof LIMIT_FLOORS];
    if (!Number.isSafeInteger(given) || given < least) throw new Error(`limits: ${name} is at least ${least} (10 §1.2)`);
  }
  checkRules(c.publish.map(({ authors: _, ...r }) => r), true);
  const follows = followsOf(c);
  if (follows) checkFollowsInfo(followsInfo(follows), true);
  readInfo({ path: c.path, auth: c.auth, ...(follows ? { follows: followsInfo(follows) } : {}), ...(c.nostr === undefined ? {} : { nostr: c.nostr }) });
  for (const r of [c.auth, ...c.publish]) for (const alg of Object.keys(r.work ?? {})) if (!knowsWork(alg)) throw new Error(`work: this relay has no algorithm ${alg}: it has ${Object.keys(WORK_ALGORITHMS).join(', ')}`);
  return c;
}
