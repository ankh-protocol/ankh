// What a relay is told: where it listens, where it keeps records, its limits (05 §5) and what it challenges (05 §4.1).

import { readFileSync } from 'node:fs';
import { DEFAULT_LIMITS, INDEX_MODES, type QueryLimits, type WorkRequirement } from '../../ref/src/index.ts';

export interface Limits extends QueryLimits {
  /** The largest record taken, in bytes of canonical form. */
  maxRecordBytes: number;
  defaultLimit: number;
  maxLimit: number;
  /** Open subscriptions per client: per identity when authenticated, per address otherwise. */
  maxSubscriptions: number;
  authRequired: boolean;
  /** Whether definitions given with `PUT /kinds/<kind>` must be authenticated, though other requests needn't be (05 §6). */
  definitionAuthRequired: boolean;
}

export interface Config {
  /** The relay's base URL (05 §1.1), which auth records name. */
  url: string;
  host: string;
  port: number;
  /** A SQLite file, or `:memory:`. */
  database: string;
  name: string;
  description: string;
  limits: Limits;
  /** The most records read for one answer: for a page, and for a set (a subquery's, a count's). */
  maxRead: { page: number; set: number };
  work?: WorkRequirement;
  /** What the relay asks beyond `work` (05 §4.1, §4.2). */
  challenges: Challenges;
  indexModes: readonly string[];
  /** Seconds between purges of expired records. */
  purgeInterval: number;
  /** Seconds a subscription waits with nothing to send before a comment (05 §2.5). */
  heartbeat: number;
}

export interface Challenges {
  /** Bits asked, on top of `work`, of a key record of an identity the relay doesn't know (05 §4.2). */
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
  /** Seconds an identity with nothing but key records here may go unused before they're dropped (05 §4.2); 0 for never. */
  idle: number;
  /**
   * Requests at once that make the relay busy: each minute that many were,
   * every `work` challenge asks a bit more, and each minute they weren't, a
   * bit less, up to `maxSurcharge` (05 §4.3). 0 for never.
   */
  busy: number;
  maxSurcharge: number;
}

export const DEFAULTS: Config = {
  url: 'http://127.0.0.1:8787',
  host: '127.0.0.1',
  port: 8787,
  database: 'relay.db',
  name: 'Ankh relay',
  description: 'The Ankh reference relay.',
  limits: {
    ...DEFAULT_LIMITS,
    maxRecordBytes: 65_536,
    defaultLimit: 100,
    maxLimit: 500,
    maxSubscriptions: 50,
    authRequired: false,
    definitionAuthRequired: false,
  },
  maxRead: { page: 5_000, set: 50_000 },
  challenges: { newIdentity: 0, perAddress: false, url: false, urlLifetime: 600, grant: 86_400, idle: 0, busy: 0, maxSurcharge: 8 },
  indexModes: INDEX_MODES,
  purgeInterval: 60,
  heartbeat: 30,
};

/** A base URL in its one form (05 §1.1): no trailing slash, query or fragment. */
export function baseUrl(s: string): string {
  const u = new URL(s);
  if (u.search || u.hash || u.username || u.password) throw new Error(`a relay URL has no query, fragment or user: ${s}`);
  return u.href.replace(/\/+$/, '');
}

/**
 * The configuration from a JSON file (`--config`), then flags (`--port`,
 * `--host`, `--url`, `--database`), then the environment (ANKH_RELAY_PORT
 * and so on), over the defaults.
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
    maxRead: { ...DEFAULTS.maxRead, ...fromFile.maxRead },
    challenges: { ...DEFAULTS.challenges, ...fromFile.challenges },
  };
  const port = flag('port');
  if (port) c.port = Number(port);
  c.host = flag('host') ?? c.host;
  c.database = flag('database') ?? c.database;
  const url = flag('url');
  if (url) c.url = url;
  else if (!fromFile.url) c.url = `http://${c.host === '0.0.0.0' ? '127.0.0.1' : c.host}:${c.port}`;
  c.url = baseUrl(c.url);
  return c;
}
