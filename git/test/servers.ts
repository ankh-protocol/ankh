// Relays, file servers and signers for tests, as people have them: over https, and on a socket.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer as createHttp, request } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import { AnkhSigner, SocketSigner } from '../../ref/src/index.ts';
import type { makeIdentity } from '../../ref/test/helpers.ts';
import { createFileServer, type Config as FilesConfig } from '../../files/src/server.ts';
import { createRelay, type Relay } from '../../relay/src/index.ts';

export class Servers {
  /** Has `cert.pem`, which clients are to trust, and the signers' sockets. */
  readonly dir: string;
  readonly closing: (() => unknown)[] = [];

  constructor(dir: string) {
    this.dir = dir;
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
  }

  async close(): Promise<void> {
    for (const close of this.closing.reverse()) await close();
  }

  /** Everything on Ankh is over https, so a proxy with a certificate of its own is in front of each server. */
  private async https(to: () => number): Promise<string> {
    const s = createHttps({ key: readFileSync(join(this.dir, 'key.pem')), cert: readFileSync(join(this.dir, 'cert.pem')) }, (req, res) => {
      const up = request({ host: '127.0.0.1', port: to(), path: req.url, method: req.method, headers: req.headers }, (answer) => {
        res.writeHead(answer.statusCode!, answer.headers);
        answer.pipe(res);
      });
      up.on('error', () => res.destroy());
      req.pipe(up);
    });
    await new Promise<void>((done) => s.listen(0, '127.0.0.1', done));
    this.closing.push(() => { s.closeAllConnections(); s.close(); });
    return `https://localhost:${(s.address() as AddressInfo).port}`;
  }

  /** A relay, whose URL leads to the port that `to` says. */
  async relay(to: () => number): Promise<{ url: string; relay: Relay }> {
    const url = await this.https(to);
    const relay = createRelay({ url, port: 0, host: '127.0.0.1', database: ':memory:' });
    // As in relay.test.ts: a test signs for longer than idle connections are kept.
    relay.server.keepAliveTimeout = 0;
    await relay.listen();
    this.closing.push(() => relay.close());
    return { url, relay };
  }

  /** A file server, in the same way. */
  async files(to: () => number, config: Partial<FilesConfig>): Promise<{ url: string; port: number }> {
    const url = await this.https(to);
    // The proxy's own port isn't the server's, so it's made with one that's free.
    const free = createHttp((_, res) => res.end());
    await new Promise<void>((done) => free.listen(0, '127.0.0.1', done));
    const { port } = free.address() as AddressInfo;
    await new Promise((done) => free.close(done));
    const server = createFileServer({ url, port, host: '127.0.0.1', ...config });
    await server.listen();
    this.closing.push(() => server.close());
    return { url, port };
  }

  /** A signer for the identity given, whose user allows everything, on `<who>.sock`. */
  async signer(who: string, identity: ReturnType<typeof makeIdentity>): Promise<void> {
    const held = { identity: identity.identity, signer: identity.signing(0), keyRecords: [identity.issue(0)] };
    const host = new SocketSigner(new AnkhSigner([held], { connect: async ({ permissions }) => ({ identity: identity.identity, permissions }), allow: async () => true }), 'Test');
    const s = createServer((c) => c.on('data', host.accept(who, (line) => c.write(line), () => c.destroy())).on('error', () => {}));
    await new Promise<void>((done) => s.listen(join(this.dir, `${who}.sock`), done));
    this.closing.push(() => s.close());
  }
}
