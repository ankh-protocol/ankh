// Measures what it costs a relay to find which records another has that it
// lacks (07 §6), between two stores: by following it, and by comparing.
//
//   node scripts/measure-sync.ts [records held by both, 10000 by default]

import { zstdCompressSync } from 'node:zlib';
import { b64u, canonical, timestamp, utf8 } from '../src/codec.ts';
import type { Query } from '../src/query.ts';
import { createRecord, type AnkhRecord } from '../src/record.ts';
import { Store } from '../src/store.ts';
import { findMissing, type Entry, type Scope } from '../src/sync.ts';
import { K, makeIdentity, T0, teach, DEFINITIONS } from '../test/helpers.ts';

const SHARED = Number(process.argv[2] ?? 10_000);
/** How many of those both stored since the last pull. */
const RECENT = Math.min(1_000, SHARED);
const MINUTE = 60_000;

/** A deterministic generator, so every run measures the same records. */
function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}
const r = rng(7);

const who = makeIdentity('measure/sync');
// Nothing here checks signatures, so they are blank.
const signer = { ...who.signing(0), sign: () => b64u.encode(new Uint8Array(666)) };
let made = 0;
function post(at: number): AnkhRecord {
  return createRecord({ author: who.identity, signer, kind: K.statement, published: timestamp(T0 + Math.floor(at)), body: { content: `${made++}` } });
}

const span = SHARED * MINUTE;
const lastPull = span - RECENT * MINUTE;
const shared = Array.from({ length: SHARED }, (_, i) => post((i + r()) * MINUTE));
const recent = () => post(lastPull + r() * RECENT * MINUTE);
const older = () => post(r() * lastPull);
const many = (n: number, make: () => AnkhRecord) => Array.from({ length: n }, make);

/** A store that got these records as they were published. */
function storeOf(records: AnkhRecord[]): Store {
  let now = T0;
  const s = new Store(() => now);
  teach(s, DEFINITIONS.statement);
  // A query finds only records whose keys it can tell the algorithm of (08 §7).
  const key = s.publish(who.issue(0));
  if (!key.ok) throw new Error(key.message);
  for (const e of [...records].sort((a, b) => (a.published < b.published ? -1 : 1))) {
    now = Date.parse(e.published);
    const put = s.put(e);
    if (!put.ok) throw new Error(put.message);
  }
  return s;
}

const scope: Scope = { where: { kind: K.statement } };

/** What a pull asked and got: queries, and answers as relays compress them, those over 1 KB (07 §1.3). No headers. */
class Wire {
  ids = 0;
  requests = 0;
  bytes = 0;
  exchange<T extends object>(query: object, answer: T): T {
    const json = utf8(JSON.stringify(answer));
    this.requests++;
    this.bytes += utf8(canonical(query)).length + (json.length > 1024 ? zstdCompressSync(json).length : json.length);
    return answer;
  }
  page(source: Store, q: Query, after?: string) {
    const page = this.exchange({ ...q, ...(after === undefined ? {} : { after }) }, source.page(q, { after }));
    this.ids += page.records.length;
    return page;
  }
}

/** What the source stored since the `meta.seq` last read (07 §6.1). */
function byFeed(source: Store, held: readonly Entry[], seq: number, wire: Wire): string[] {
  const have = new Set(held.map((e) => e.id));
  const found: string[] = [];
  let after: string | undefined;
  do {
    const page = wire.page(source, { where: { ...scope.where, 'meta.seq': { $gt: seq } }, fields: { id: 1, 'meta.seq': 1 }, sort: { 'meta.seq': 1 }, limit: 100 }, after);
    found.push(...page.records.map((r) => r.id).filter((id) => !have.has(id)));
    after = page.next;
  } while (after !== undefined);
  return found;
}

async function measure(name: string, theirs: AnkhRecord[], ours: AnkhRecord[], held = shared) {
  const source = storeOf([...shared, ...theirs]);
  const local = [...held, ...ours].map((e) => ({ id: e.id, updated: e.published }));
  const seq = held.length === 0 ? 0 : (T0 + lastPull) * 1_000;
  const lacks = held.length === 0 ? shared.length + theirs.length : theirs.length;
  const row = async (way: string, pull: (wire: Wire) => string[] | Promise<string[]>) => {
    const wire = new Wire();
    const found = await pull(wire);
    return { case: name, way, found: `${found.length} of ${lacks}`, 'ids listed': wire.ids, requests: wire.requests, KB: Number((wire.bytes / 1000).toFixed(1)) };
  };
  return [
    await row('feed', (w) => byFeed(source, local, seq, w)),
    await row('ranges', (w) => findMissing({ split: (q) => w.exchange(q, source.split(q)), page: (q, after) => w.page(source, q, after) }, local, scope)),
  ];
}

console.log(`${SHARED} records in both, ${RECENT} of them since the last pull. Each store also has as many of its own as the other lacks.`);
console.table([
  ...(await measure('nothing missed', [], [])),
  ...(await measure('1 missed since', many(1, recent), many(1, recent))),
  ...(await measure('10 missed since', many(10, recent), many(10, recent))),
  ...(await measure('100 missed since', many(100, recent), many(100, recent))),
  ...(await measure('1 missed before', many(1, older), many(1, older))),
  ...(await measure('10 missed before', many(10, older), many(10, older))),
  ...(await measure('100 missed before', many(100, older), many(100, older))),
  ...(await measure('a new relay', [], [], [])),
]);
