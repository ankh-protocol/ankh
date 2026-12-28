// The user's signer, over its Unix socket (13 §5.3). It holds the keys, and asks
// the user. What's kept here is only the secret that it knows this program by.

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  AUTH_KIND, authHeader, mine, FILE_OPERATIONS, ISSUE_KIND, ISSUE_STATUS_KIND, KEY_KIND, PULL_REQUEST_KIND, REPOSITORY_KIND, REPOSITORY_STATE_KIND, SignerError, socketClient, standardKinds, timestamp, validateRecord,
  type AnkhRecord, type Body,
} from '../../ref/src/index.ts';

export const data = join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'ankh');

/** What a record is made of, before it's signed (13 §3.3). */
export interface Template {
  kind: string;
  slot?: string;
  published: string;
  updated?: string;
  expires?: string;
  body: Body;
}

/** The bits of work to do on a record, given all of it but `nonce`, `id` and `sig` (02 §7). */
export type Work = (fields: Omit<AnkhRecord, 'id' | 'sig'>) => number | Promise<number>;

/** What signs, as one identity. */
export interface Signs {
  readonly identity: string;
  keyRecord(): Promise<AnkhRecord>;
  sign(template: Template, work?: Work): Promise<AnkhRecord>;
  /** An `Authorization` header for some operations at a server, and no others (09 §8). */
  token(url: string, operations: string[]): Promise<string>;
}

interface Saved {
  secret?: string;
  /** The identities it was connected to, the last one last, each with its key's record. */
  keys?: Record<string, AnkhRecord>;
}

/** The program that asks for signatures. */
export interface Program {
  /** What the signer calls it to the user. */
  name: string;
  /** Where what it's known by is kept, in the user's data. */
  file: string;
  /** The kinds that it signs. */
  kinds: readonly string[];
}

export const GIT: Program = { name: 'Git', file: 'git.json', kinds: [REPOSITORY_KIND, REPOSITORY_STATE_KIND, ISSUE_KIND, PULL_REQUEST_KIND, ISSUE_STATUS_KIND] };

function saved(program: Program): Saved {
  try {
    return JSON.parse(readFileSync(join(data, program.file), 'utf8')) as Saved;
  } catch {
    return {};
  }
}
function save(program: Program, x: Saved): void {
  const file = join(data, program.file);
  mkdirSync(dirname(file), { recursive: true });
  // It's as good as a password for what the user has allowed.
  writeFileSync(file, JSON.stringify(x), { mode: 0o600 });
  chmodSync(file, 0o600);
}

export class SocketIdentity implements Signs {
  readonly identity: string;
  private readonly wire: Wire;
  constructor(wire: Wire, identity: string) {
    this.wire = wire;
    this.identity = identity;
  }

  async keyRecord(): Promise<AnkhRecord> {
    return saved(this.wire.program).keys?.[this.identity] ?? this.wire.connect(this.identity);
  }

  async sign(template: Template, work: Work = () => 0): Promise<AnkhRecord> {
    const ask = async () => {
      const fields = { ...template, author: this.identity, key: (await this.keyRecord()).slot! };
      const bits = await work(fields);
      const record = bits === 0 ? template : { ...fields, nonce: mine(fields, bits).nonce };
      return this.wire.call('sign', { identity: this.identity, record, definitions: [standardKinds(record.kind)!] });
    };
    let signed: AnkhRecord;
    try {
      signed = (await ask()) as AnkhRecord;
    } catch (e) {
      // The signer doesn't know this program, or not any more; or it signs with another key than the work was done for.
      if (!(e instanceof SignerError) || (e.code !== 'not-found' && e.code !== 'key-changed')) throw e;
      await this.wire.connect(this.identity);
      signed = (await ask()) as AnkhRecord;
    }
    // The key may be another than when it connected.
    if (signed.key !== (await this.keyRecord()).slot) await this.wire.connect(this.identity);
    const valid = validateRecord(signed, [await this.keyRecord()]);
    if (!valid.valid || signed.author !== this.identity) throw new Error(`the signer gave a record that isn't valid${valid.valid ? '' : `: ${valid.reason}`}`);
    return signed;
  }

  async token(url: string, operations: string[]): Promise<string> {
    const now = Date.now();
    return authHeader(await this.sign({ kind: AUTH_KIND, published: timestamp(now), expires: timestamp(now + 9 * 60_000), body: { url, kinds: operations } }));
  }
}

/** The connection to the signer. */
export class Wire {
  private client?: ReturnType<typeof socketClient>;
  private socket?: Socket;
  /** The file servers it's to ask to upload to without the user being asked each time. */
  private readonly servers: string[];
  readonly program: Program;

  constructor(program: Program, servers: string[] = []) {
    this.program = program;
    this.servers = servers;
  }

  private async open(): Promise<ReturnType<typeof socketClient>> {
    if (this.client) return this.client;
    const path = process.env.ANKH_SIGNER_SOCKET || join(data, 'signer.sock');
    const s = connect(path);
    await new Promise<void>((resolve, reject) => {
      s.once('connect', resolve);
      s.once('error', (e) => reject(new Error(`there's no signer at ${path} (${(e as NodeJS.ErrnoException).code}): start yours, or set ANKH_SIGNER_SOCKET`)));
    });
    const client = socketClient((line) => s.write(line), saved(this.program).secret);
    s.on('data', client.data).on('error', () => {}).on('close', client.closed);
    this.socket = s;
    return (this.client = client);
  }

  async call(method: string, params: object): Promise<unknown> {
    return (await this.open()).signer({ method, params });
  }

  /** Asks the user for an identity, which has to be `wanted` if that's given. Gives its key's record. */
  async connect(wanted?: string): Promise<AnkhRecord> {
    const client = await this.open();
    const answer = (await client.signer({
      method: 'connect',
      params: {
        client: { name: this.program.name },
        permissions: [...this.program.kinds.map((kind) => ({ method: 'sign', kind })), ...this.servers.map((url) => ({ method: 'sign', kind: AUTH_KIND, body: { url, kinds: [FILE_OPERATIONS.upload] } }))],
        definitions: [...this.program.kinds, ...(this.servers.length ? [AUTH_KIND] : [])].map((k) => standardKinds(k)!),
      },
    })) as { identity: string; keyRecord: AnkhRecord };
    const { identity, keyRecord } = answer;
    if (keyRecord.author !== identity || keyRecord.kind !== KEY_KIND) throw new Error('the signer gave a key that isn\'t the identity\'s');
    const { [identity]: _, ...others } = saved(this.program).keys ?? {};
    save(this.program, { secret: client.secret, keys: { ...others, [identity]: keyRecord } });
    if (wanted !== undefined && identity !== wanted) throw new Error(`this takes the identity ${wanted}, and the signer gave another, ${identity}`);
    return keyRecord;
  }

  /** The identity that's used for what is the user's own: the one connected last, or one they pick now. */
  async own(): Promise<SocketIdentity> {
    const last = Object.keys(saved(this.program).keys ?? {}).at(-1);
    return new SocketIdentity(this, last ?? (await this.connect()).author);
  }

  close(): void {
    this.socket?.destroy();
    this.client = undefined;
  }
}
