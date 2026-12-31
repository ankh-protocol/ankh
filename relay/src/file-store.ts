// The files a relay has, each in a file of its own named by its CID, and in
// SQLite who keeps which.

import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { timestamp, type KeptFile } from '../../ref/src/index.ts';

const SCHEMA_VERSION = 5;
const SCHEMA = `
CREATE TABLE files (cid TEXT PRIMARY KEY, size INTEGER NOT NULL, type TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE keeps (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  identity TEXT NOT NULL,
  cid TEXT NOT NULL,
  uploaded INTEGER NOT NULL,
  UNIQUE (identity, cid)
);
CREATE INDEX keeps_cid ON keeps (cid);
CREATE TABLE bin (identity TEXT NOT NULL, cid TEXT NOT NULL, binned INTEGER NOT NULL, PRIMARY KEY (identity, cid)) WITHOUT ROWID;
CREATE INDEX bin_cid ON bin (cid);
CREATE INDEX bin_binned ON bin (binned);
CREATE TABLE blocked (cid TEXT PRIMARY KEY) WITHOUT ROWID;
`;

/** A file the relay has, whoever keeps it, and the type that its bytes show (14 §2). */
export interface Stored {
  size: number;
  type: string;
}

export class FileStore {
  private readonly dir: string;
  private readonly db: DatabaseSync;
  private readonly statements = new Map<string, StatementSync>();

  /** `dir` is made if it isn't there. */
  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(join(dir, 'new'), { recursive: true });
    this.db = new DatabaseSync(join(dir, 'files.db'));
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
    const { user_version: version } = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (version === 0) this.db.exec(`BEGIN; ${SCHEMA} PRAGMA user_version = ${SCHEMA_VERSION}; COMMIT;`);
    else if (version !== SCHEMA_VERSION) throw new Error(`${dir} is of version ${version}, not ${SCHEMA_VERSION}`);
  }

  private sql(text: string): StatementSync {
    let s = this.statements.get(text);
    if (!s) this.statements.set(text, (s = this.db.prepare(text)));
    return s;
  }

  /** Where the bytes of a file are. A CID has nothing in it that a path could take for something else. */
  path(cid: string): string {
    return join(this.dir, cid.slice(-2), cid);
  }

  /** Where to write one that isn't checked yet. */
  temporary(): string {
    return join(this.dir, 'new', randomUUID());
  }

  /** Drop what was being written when the relay last stopped. */
  clean(): void {
    for (const f of readdirSync(join(this.dir, 'new'))) rmSync(join(this.dir, 'new', f), { force: true });
  }

  /** A file that someone keeps, or that this identity did until lately (14 §6). */
  get(cid: string, identity?: string): Stored | undefined {
    const file = this.sql('SELECT size, type FROM files WHERE cid = ?').get(cid) as Stored | undefined;
    return file && (this.sql('SELECT 1 FROM keeps WHERE cid = ? LIMIT 1').get(cid) || (identity !== undefined && this.isBinned(identity, cid))) ? file : undefined;
  }

  /** Did this identity delete the file, less than 30 days ago (14 §6)? */
  isBinned(identity: string, cid: string): boolean {
    return this.sql('SELECT 1 FROM bin WHERE identity = ? AND cid = ?').get(identity, cid) !== undefined;
  }

  /** Have a file, whose bytes at `from` were checked. */
  add(cid: string, file: Stored, from: string): void {
    mkdirSync(join(this.dir, cid.slice(-2)), { recursive: true });
    renameSync(from, this.path(cid));
    this.sql('INSERT INTO files (cid, size, type) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(cid, file.size, file.type);
  }

  kept(identity: string, cid: string): KeptFile | undefined {
    const row = this.sql('SELECT f.cid, f.size, f.type, k.uploaded FROM keeps k JOIN files f ON f.cid = k.cid WHERE k.identity = ? AND k.cid = ?').get(identity, cid);
    return row && shown(row as unknown as Row);
  }

  /** Keep a file it has for an identity. False if it was already. */
  keep(identity: string, cid: string, now: number): boolean {
    this.sql('DELETE FROM bin WHERE identity = ? AND cid = ?').run(identity, cid);
    return this.sql('INSERT INTO keeps (identity, cid, uploaded) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(identity, cid, now).changes > 0;
  }

  /** Keep a file no longer for an identity, but for `emptyBin` to drop (14 §6). False if it wasn't kept. */
  release(identity: string, cid: string, now: number): boolean {
    if (this.sql('DELETE FROM keeps WHERE identity = ? AND cid = ?').run(identity, cid).changes === 0) return false;
    this.sql('INSERT OR REPLACE INTO bin (identity, cid, binned) VALUES (?, ?, ?)').run(identity, cid, now);
    return true;
  }

  /** Drop what was deleted before a time, in milliseconds, but for what someone else keeps or deleted later. */
  emptyBin(before: number): void {
    this.forget(this.sql('SELECT identity, cid FROM bin WHERE binned < ? ORDER BY binned LIMIT 10000').all(before) as unknown as InBin[]);
  }

  /** Drop at once what an identity had deleted, as an erasure asks (14 §6). */
  empty(identity: string): void {
    this.forget(this.sql('SELECT identity, cid FROM bin WHERE identity = ?').all(identity) as unknown as InBin[]);
  }

  private forget(gone: InBin[]): void {
    for (const { identity, cid } of gone) {
      this.sql('DELETE FROM bin WHERE identity = ? AND cid = ?').run(identity, cid);
      if (!this.sql('SELECT 1 FROM keeps WHERE cid = ? UNION ALL SELECT 1 FROM bin WHERE cid = ? LIMIT 1').get(cid, cid)) this.drop(cid);
    }
  }

  private drop(cid: string): void {
    this.sql('DELETE FROM files WHERE cid = ?').run(cid);
    rmSync(this.path(cid), { force: true });
  }

  /** Whether anything is kept for an identity, or was until lately. */
  has(identity: string): boolean {
    return this.sql('SELECT 1 FROM keeps WHERE identity = ? UNION ALL SELECT 1 FROM bin WHERE identity = ? LIMIT 1').get(identity, identity) !== undefined;
  }

  /** Bytes of all that's kept for an identity, and of what it deleted that isn't dropped yet: or who uploads and deletes over and over would have no limit. */
  used(identity: string): number {
    const all = 'SELECT cid FROM keeps WHERE identity = ? UNION ALL SELECT cid FROM bin WHERE identity = ?';
    return (this.sql(`SELECT coalesce(sum(f.size), 0) AS used FROM (${all}) k JOIN files f ON f.cid = k.cid`).get(identity, identity) as { used: number }).used;
  }

  /** A page of what's kept for an identity, the latest first, and where the next starts (14 §5). */
  list(identity: string, limit: number, after = Number.MAX_SAFE_INTEGER): { files: KeptFile[]; next?: string } {
    const rows = this.sql('SELECT k.seq, f.cid, f.size, f.type, k.uploaded FROM keeps k JOIN files f ON f.cid = k.cid WHERE k.identity = ? AND k.seq < ? ORDER BY k.seq DESC LIMIT ?').all(identity, after, limit + 1) as unknown as (Row & { seq: number })[];
    const page = rows.slice(0, limit);
    return { files: page.map(shown), ...(rows.length > limit ? { next: String(page.at(-1)!.seq) } : {}) };
  }

  /** Drop a file, whoever keeps it, and take it from nobody again (14 §6). */
  block(cid: string): void {
    this.sql('INSERT INTO blocked (cid) VALUES (?) ON CONFLICT DO NOTHING').run(cid);
    this.sql('DELETE FROM keeps WHERE cid = ?').run(cid);
    this.sql('DELETE FROM bin WHERE cid = ?').run(cid);
    this.drop(cid);
  }

  isBlocked(cid: string): boolean {
    return this.sql('SELECT 1 FROM blocked WHERE cid = ?').get(cid) !== undefined;
  }

  close(): void {
    this.db.close();
  }
}

interface InBin {
  identity: string;
  cid: string;
}

interface Row extends Stored {
  cid: string;
  uploaded: number;
}

const shown = ({ cid, size, type, uploaded }: Row): KeptFile => ({ cid, size, type, uploaded: timestamp(uploaded) });
