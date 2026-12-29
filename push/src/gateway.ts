// A gateway (13 §5): a push service, as relays see it, that passes pushes on
// to Apple and Google. It keeps nothing: the URL it gives a device has its
// token in it, encrypted so that only the gateway can read it, with the key
// that pushes to it must be signed with.

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { b64u, checkVapid, isObject, PUSH_BODY_BYTES, PUSH_TTL } from '../../ref/src/index.ts';
import type { Platform } from './platforms.ts';

export interface GatewayConfig {
  /** Its base URL, `https`, without a trailing slash. */
  url: string;
  /** What the URLs it gives are encrypted with, at least 32 characters. With another, all of them are gone. */
  secret: string;
  platforms: Record<string, Platform>;
  now?: () => number;
  log?: (message: string) => void;
}

/** What a device's URL has in it. */
interface Subscription {
  platform: string;
  token: string;
  /** The public key pushes are signed with, in base64url. */
  key: string;
}

/** A request's body, or undefined if it's longer than `max` bytes. */
async function read(req: IncomingMessage, max: number): Promise<Buffer | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const x of req) {
    size += (x as Buffer).length;
    if (size > max) return undefined;
    chunks.push(x as Buffer);
  }
  return Buffer.concat(chunks);
}

/** Is this an uncompressed P-256 point, as far as its form goes? One that isn't on the curve signs nothing. */
function isKey(x: unknown): x is string {
  try {
    const b = b64u.decode(x);
    return b.length === 65 && b[0] === 4;
  } catch {
    return false;
  }
}

export function createGateway(c: GatewayConfig): Server {
  if (c.secret.length < 32) throw new Error('the secret has at least 32 characters');
  const now = c.now ?? Date.now;
  const log = c.log ?? console.error;
  const { origin } = new URL(c.url);
  const base = new URL(c.url).pathname.replace(/\/$/, '');
  const key = Buffer.from(hkdfSync('sha256', c.secret, '', 'ankh push gateway', 32));

  const seal = (s: Subscription): string => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    return Buffer.concat([iv, cipher.update(JSON.stringify([s.platform, s.token, s.key])), cipher.final(), cipher.getAuthTag()]).toString('base64url');
  };
  const unseal = (x: string): Subscription | undefined => {
    try {
      const b = Buffer.from(x, 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 });
      decipher.setAuthTag(b.subarray(-16));
      const [platform, token, k] = JSON.parse(Buffer.concat([decipher.update(b.subarray(12, -16)), decipher.final()]).toString()) as [string, string, string];
      return { platform, token, key: k };
    } catch {
      return undefined;
    }
  };

  const answer = (res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'Cache-Control': 'no-store', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const refuse = (res: ServerResponse, status: number, message: string, headers?: Record<string, string>) => answer(res, status, { error: message }, headers);

  /** `POST /subscriptions`, from the app: the URL that reaches its device. */
  async function subscribe(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await read(req, 8_192);
    let x: unknown;
    try {
      x = JSON.parse(body?.toString('utf8') ?? '');
    } catch {
      return refuse(res, 400, 'the body is JSON, of at most 8,192 bytes');
    }
    if (!isObject(x) || typeof x.platform !== 'string' || !Object.hasOwn(c.platforms, x.platform)) return refuse(res, 400, `platform is one of ${Object.keys(c.platforms).join(', ')}`);
    // What Apple's and Google's tokens are made of: nothing that could change the path it goes in.
    if (typeof x.token !== 'string' || !/^[A-Za-z0-9_:-]{1,1000}$/.test(x.token)) return refuse(res, 400, "token isn't a device's");
    if (!isKey(x.key)) return refuse(res, 400, 'key is a P-256 public key, uncompressed, in base64url');
    const url = `${c.url}/push/${seal({ platform: x.platform, token: x.token, key: x.key })}`;
    if (url.length > 2_048) return refuse(res, 400, 'the token is too long');
    answer(res, 201, { url });
  }

  /** `POST /push/…`, from a relay (13 §3.2). */
  async function push(req: IncomingMessage, res: ServerResponse, sealed: string): Promise<void> {
    const s = unseal(sealed);
    const platform = s && c.platforms[s.platform];
    if (!s || !platform) return refuse(res, 404, 'no such subscription');
    if (checkVapid(req.headers.authorization, origin, now()) !== s.key) return refuse(res, 403, 'not signed with the key the subscription was made with');
    if (req.headers['content-encoding'] !== 'aes128gcm') return refuse(res, 415, 'the body is encrypted as aes128gcm');
    if (!/^\d+$/.test(req.headers.ttl as string)) return refuse(res, 400, 'TTL is a number of seconds');
    const body = await read(req, PUSH_BODY_BYTES);
    if (body === undefined) return refuse(res, 413, `the body is at most ${PUSH_BODY_BYTES} bytes`);
    const r = await platform.send(s.token, body.toString('base64url'), Math.min(Number(req.headers.ttl), PUSH_TTL));
    if (r.ok) return answer(res, 201);
    if (r.gone) return refuse(res, 410, "the device's token no longer works");
    log(r.reason);
    refuse(res, r.busy ? 429 : 503, 'the push could not be passed on', { 'Retry-After': r.retryAfter ?? '60' });
  }

  const server = createServer((req, res) => {
    const path = (req.url ?? '/').startsWith(base) ? (req.url ?? '/').slice(base.length) : '';
    const sealed = /^\/push\/([A-Za-z0-9_-]+)$/.exec(path)?.[1];
    if (path !== '/subscriptions' && sealed === undefined) return refuse(res, 404, 'no such endpoint');
    if (req.method !== 'POST') return refuse(res, 405, 'only POST', { Allow: 'POST' });
    (sealed === undefined ? subscribe(req, res) : push(req, res, sealed)).catch((err: Error) => {
      log(err.stack ?? err.message);
      if (!res.headersSent) refuse(res, 500, 'the gateway failed');
      else res.destroy();
    });
  });
  server.on('close', () => Object.values(c.platforms).forEach((p) => p.close?.()));
  return server;
}
