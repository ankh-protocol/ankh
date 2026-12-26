// Passing pushes on to Apple's push service (APNs) and Google's (FCM), with
// the app developer's credentials.

import { createPrivateKey, createSign, sign, type KeyObject } from 'node:crypto';
import { connect, type ClientHttp2Session } from 'node:http2';

/** What came of a push: taken; its device token gone for good; or trouble that may pass, and how long to wait, in seconds. */
export type Outcome = { ok: true } | { ok: false; gone: true } | { ok: false; gone: false; busy: boolean; retryAfter?: string; reason: string };

/** Somewhere pushes are passed on to. */
export interface Platform {
  /** `body` is the push's, encrypted, in base64url; `ttl`, how long to keep it, in seconds. */
  send(token: string, body: string, ttl: number): Promise<Outcome>;
  close?(): void;
}

const b64u = (x: string | Buffer) => Buffer.from(x).toString('base64url');
const part = (x: unknown) => b64u(JSON.stringify(x));
const trouble = (reason: string, busy = false, retryAfter?: string): Outcome => ({ ok: false, gone: false, busy, reason, ...(retryAfter ? { retryAfter } : {}) });

export interface ApnsConfig {
  /** The PEM of an APNs signing key (.p8), its id, and the team it's of. */
  key: string;
  keyId: string;
  teamId: string;
  /** The app's bundle id. */
  topic: string;
  /** What iOS shows if the app's extension can't open the push in time. */
  title?: string;
  /** Apple's server: `https://api.push.apple.com`, or `https://api.sandbox.push.apple.com` for apps run from Xcode. */
  server?: string;
}

/** APNs, over one HTTP/2 connection, signed in with a token made anew every 40 minutes: Apple refuses ones over an hour old, and too many new ones. */
export function apns(c: ApnsConfig, now: () => number = Date.now): Platform {
  const key = createPrivateKey(c.key);
  let token = { jwt: '', made: -Infinity };
  let session: ClientHttp2Session | undefined;
  const jwt = () => {
    if (now() - token.made > 40 * 60_000) {
      const signed = `${part({ alg: 'ES256', kid: c.keyId })}.${part({ iss: c.teamId, iat: Math.floor(now() / 1000) })}`;
      token = { jwt: `${signed}.${b64u(sign('sha256', Buffer.from(signed), { key, dsaEncoding: 'ieee-p1363' }))}`, made: now() };
    }
    return token.jwt;
  };
  const open = (): ClientHttp2Session => {
    if (session && !session.closed && !session.destroyed) return session;
    const s = connect(c.server ?? 'https://api.push.apple.com');
    const forget = () => {
      if (session === s) session = undefined;
    };
    // Requests on it fail by themselves, and the next opens another.
    s.on('error', forget);
    s.on('close', forget);
    s.on('goaway', forget);
    s.unref();
    return (session = s);
  };
  return {
    send(device, body, ttl) {
      return new Promise((resolve) => {
        const req = open().request({
          ':method': 'POST',
          ':path': `/3/device/${device}`,
          authorization: `bearer ${jwt()}`,
          'apns-topic': c.topic,
          'apns-push-type': 'alert',
          'apns-priority': '10',
          'apns-expiration': String(Math.floor(now() / 1000) + ttl),
        });
        let status = 0;
        let answer = '';
        req.setTimeout(10_000, () => req.destroy(new Error('no answer')));
        req.on('response', (h) => (status = Number(h[':status'])));
        req.setEncoding('utf8');
        req.on('data', (s: string) => (answer += s));
        req.on('error', (err) => resolve(trouble(`APNs: ${err.message}`)));
        req.on('end', () => {
          if (status === 200) return resolve({ ok: true });
          let reason = '';
          try {
            reason = String((JSON.parse(answer) as { reason?: unknown }).reason);
          } catch {
            // Without a reason, the status says it.
          }
          // Only what is wrong with the device's token: with the gateway's own, relays would drop everyone.
          if (status === 410 || ['BadDeviceToken', 'DeviceTokenNotForTopic'].includes(reason)) return resolve({ ok: false, gone: true });
          resolve(trouble(`APNs: ${status} ${reason}`, status === 429));
        });
        // A notification service extension opens it, and says what it is (README.md).
        req.end(JSON.stringify({ aps: { alert: { title: c.title ?? 'New notification' }, sound: 'default', 'mutable-content': 1 }, push: body }));
      });
    },
    close: () => session?.destroy(),
  };
}

export interface FcmConfig {
  /** A service account's key, as Google gives it in JSON. */
  account: { project_id: string; client_email: string; private_key: string; token_uri: string };
  /** Google's server: `https://fcm.googleapis.com`. */
  server?: string;
}

/** FCM's HTTP v1 API, signed in as a service account. */
export function fcm(c: FcmConfig, now: () => number = Date.now): Platform {
  const key: KeyObject = createPrivateKey(c.account.private_key);
  let access: { token: string; until: number } | undefined;
  let asking: Promise<string> | undefined;
  const signIn = async (): Promise<string> => {
    const iat = Math.floor(now() / 1000);
    const signed = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: c.account.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: c.account.token_uri, iat, exp: iat + 3600 })}`;
    const assertion = `${signed}.${createSign('RSA-SHA256').update(signed).sign(key, 'base64url')}`;
    const res = await fetch(c.account.token_uri, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }), signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`signing in: ${res.status}`);
    const r = (await res.json()) as { access_token: string; expires_in: number };
    access = { token: r.access_token, until: now() + (r.expires_in - 60) * 1000 };
    return access.token;
  };
  const token = () => (access && access.until > now() ? Promise.resolve(access.token) : (asking ??= signIn().finally(() => (asking = undefined))));
  return {
    async send(device, body, ttl) {
      try {
        const res = await fetch(`${c.server ?? 'https://fcm.googleapis.com'}/v1/projects/${c.account.project_id}/messages:send`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
          // Only data, so that the app itself is woken, and says what it is.
          body: JSON.stringify({ message: { token: device, data: { push: body }, android: { priority: 'HIGH', ttl: `${ttl}s` } } }),
          signal: AbortSignal.timeout(10_000),
        });
        if (res.ok) {
          await res.body?.cancel();
          return { ok: true };
        }
        const { error } = (await res.json().catch(() => ({}))) as { error?: { status?: string; details?: { errorCode?: string }[] } };
        const code = error?.details?.find((d) => d.errorCode)?.errorCode ?? error?.status ?? '';
        // As with Apple's: the device's token, not the gateway's. All else in the message is always well formed.
        if (['UNREGISTERED', 'SENDER_ID_MISMATCH', 'INVALID_ARGUMENT'].includes(code)) return { ok: false, gone: true };
        if (res.status === 401) access = undefined;
        return trouble(`FCM: ${res.status} ${code}`, res.status === 429, res.headers.get('retry-after') ?? undefined);
      } catch (err) {
        return trouble(`FCM: ${(err as Error).message}`);
      }
    },
  };
}
