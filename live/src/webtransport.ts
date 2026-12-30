// WebTransport for a relay's live channels. Node can't serve it, so this uses a
// library that brings Google's QUIC with it. The relay itself needs no package,
// so it's here.

import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { Http3Server } from '@fails-components/webtransport';
import { b64u } from '../../ref/src/codec.ts';
import { MAX_MESSAGE } from '../../ref/src/live/socket.ts';
import { overSession, type BothWays, type TransportSession } from '../../ref/src/live/streams.ts';
import type { Live } from '../../relay/src/live.ts';

const PATH = '/live/connect';
const DAY = 86_400_000;
/** Browsers take a certificate by its hash only if it's good for no more than 14 days. */
const CERTIFICATE_DAYS = 13;
/** How long someone has to open the stream that all begins with. */
const OPEN_MS = 5_000;

// A certificate, as DER: just what browsers ask of one they know by its hash.
const der = (tag: number, ...parts: Uint8Array[]): Buffer => {
  const body = Buffer.concat(parts);
  const n = body.length;
  return Buffer.concat([Buffer.from(n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255]), body]);
};
const sequence = (...parts: Uint8Array[]) => der(0x30, ...parts);
const ECDSA_SHA256 = sequence(Buffer.from('06082a8648ce3d040302', 'hex'));
const pem = (label: string, bytes: Buffer) => `-----BEGIN ${label}-----\n${bytes.toString('base64').replace(/.{64}(?=.)/g, '$&\n')}\n-----END ${label}-----\n`;

/** A certificate that nobody vouches for, its key, and the hash that browsers take it by. */
export function selfSigned(name: string, now = Date.now()): { cert: string; privKey: string; hash: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const time = (t: number) => der(0x17, Buffer.from(`${new Date(t).toISOString().slice(2, 19).replace(/[-:T]/g, '')}Z`));
  const names = sequence(der(0x31, sequence(Buffer.from('0603550403', 'hex'), der(0x0c, Buffer.from(name)))));
  const alternatives = sequence(Buffer.from('0603551d11', 'hex'), der(0x04, sequence(der(0x82, Buffer.from(name)))));
  const serial = randomBytes(16);
  serial[0] = (serial[0]! & 0x3f) | 0x40;
  const body = sequence(
    der(0xa0, der(0x02, Buffer.of(2))),
    der(0x02, serial),
    ECDSA_SHA256,
    names,
    sequence(time(now - 3_600_000), time(now + CERTIFICATE_DAYS * DAY)),
    names,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, sequence(alternatives)),
  );
  const whole = sequence(body, ECDSA_SHA256, der(0x03, Buffer.of(0), sign('sha256', body, privateKey)));
  return { cert: pem('CERTIFICATE', whole), privKey: privateKey.export({ type: 'sec1', format: 'pem' }) as string, hash: b64u.encode(createHash('sha256').update(whole).digest()) };
}

export interface TransportOptions {
  /** A UDP port, or 0 for any that's free. */
  port: number;
  host: string;
  /** Where people reach it: `https://<host>:<port>`, if not at `host` itself. */
  url?: string;
  /** A certificate that browsers trust, and its key, both PEM. Without one it makes its own, for some days. */
  certificate?: { cert: string; privKey: string };
}

/** Lets people into a relay's channels over WebTransport too. */
export async function serveTransport(live: Live, o: TransportOptions): Promise<{ url: string; close(): void }> {
  const made = o.certificate ? undefined : selfSigned(o.url ? new URL(o.url).hostname : 'localhost');
  const server = new Http3Server({
    port: o.port,
    host: o.host,
    secret: randomBytes(32).toString('hex'),
    cert: made?.cert ?? o.certificate!.cert,
    privKey: made?.privKey ?? o.certificate!.privKey,
    defaultDatagramsReadableMode: 'bytes',
  });
  // Its library matches whole paths, and the ticket is in the query.
  server.setRequestCallback(async ({ header }: { header: Record<string, string> }) => {
    const url = new URL(header[':path'] ?? '/', 'https://relay');
    const ok = url.pathname === PATH;
    return { ...(ok ? { path: PATH } : {}), status: ok ? 200 : 404, userData: { ticket: url.searchParams.get('ticket') ?? '' } };
  });
  const sessions = server.sessionStream(PATH);
  server.startServer();
  await server.ready;
  const url = o.url ?? `https://${o.host}:${server.address()!.port}`;
  live.offer('webtransport', (ticket) => ({ url: `${url}${PATH}?ticket=${ticket}`, ...(made ? { certificates: [made.hash] } : {}) }));

  type Session = TransportSession & { ready: Promise<void>; userData: { ticket: string }; incomingBidirectionalStreams: ReadableStream<BothWays> };
  async function greet(session: Session): Promise<void> {
    session.closed.catch(() => {});
    const late = setTimeout(() => session.close({ closeCode: 1, reason: 'nothing came' }), OPEN_MS);
    try {
      await session.ready;
      const { value: control } = await session.incomingBidirectionalStreams.getReader().read();
      if (!control) return;
      if (!live.enter(session.userData.ticket, () => overSession(session, control, { relay: true, maxMessage: MAX_MESSAGE }))) session.close({ closeCode: 1, reason: 'the ticket isn\'t good' });
    } catch {
      // It's gone already.
    } finally {
      clearTimeout(late);
    }
  }
  void (async () => {
    const reader = sessions.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      void greet(value as unknown as Session);
    }
  })().catch(() => {});

  return { url, close: () => server.stopServer() };
}
