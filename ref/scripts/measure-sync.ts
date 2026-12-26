// Measures what it costs a relay to find which records another has that it
// lacks (docs/todo.md, "Syncing relays"), between two stores.
//
//   node scripts/measure-sync.ts [records held by both, 10000 by default]

import { b64u, timestamp } from '../src/codec.ts';
import { createRecord, type AnkhRecord } from '../src/record.ts';
import { Store } from '../src/store.ts';
import { K, makeIdentity, T0, teach, DEFINITIONS } from '../test/helpers.ts';
import { byBuckets, byFeed, byRanges, entriesOf, Wire, type Scope } from './sync.ts';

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
// Nothing here checks signatures, and signing this many takes minutes.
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
  // A query finds only records whose keys it can tell the algorithm of (06 §7).
  const key = s.publish(who.issue(0));
  if (!key.ok) throw new Error(key.message);
  for (const e of [...records].sort((a, b) => (a.published < b.published ? -1 : 1))) {
    now = Date.parse(e.published);
    const put = s.put(e);
    if (!put.ok) throw new Error(put.message);
  }
  return s;
}

const scope: Scope = { where: { kind: K.statement }, versions: 'current' };

function measure(name: string, theirs: AnkhRecord[], ours: AnkhRecord[], held = shared) {
  const source = storeOf([...shared, ...theirs]);
  const local = entriesOf(storeOf([...held, ...ours]), scope);
  const seq = held.length === 0 ? 0 : (T0 + lastPull) * 1_000;
  const lacks = held.length === 0 ? shared.length + theirs.length : theirs.length;
  const row = (way: string, pull: (wire: Wire) => string[]) => {
    const wire = new Wire();
    const found = pull(wire);
    return { case: name, way, found: `${found.length} of ${lacks}`, 'ids listed': wire.ids, requests: wire.requests, rounds: wire.rounds, KB: Number((wire.bytes / 1000).toFixed(1)) };
  };
  return [
    row('feed', (w) => byFeed(source, local, scope, seq, w)),
    row('buckets', (w) => byBuckets(source, local, scope, w)),
    row('ranges', (w) => byRanges(source, local, scope, w)),
  ];
}

console.log(`${SHARED} records in both, ${RECENT} of them since the last pull. Each store also has as many of its own as the other lacks.`);
console.table([
  ...measure('nothing missed', [], []),
  ...measure('1 missed since', many(1, recent), many(1, recent)),
  ...measure('10 missed since', many(10, recent), many(10, recent)),
  ...measure('100 missed since', many(100, recent), many(100, recent)),
  ...measure('1 missed before', many(1, older), many(1, older)),
  ...measure('10 missed before', many(10, older), many(10, older)),
  ...measure('100 missed before', many(100, older), many(100, older)),
  ...measure('a new relay', [], [], []),
]);
