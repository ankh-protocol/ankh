// 03 Witnesses and forks.

import { CONTEXT, keyDigest, verify, type Signer } from './algs.ts';
import { byteLength, digestOf, expectInt, expectMembers, fail, isDigest, isObject, AnkhError } from './codec.ts';
import { applyKeyEvent, checkKeyEvent, type KeyEvent, type State, type WitnessObject } from './kel.ts';

export const MAX_RECEIPT_BYTES = 8_192;
export const RECOVERY_WINDOW = 259_200_000; // 72 hours, in milliseconds

export interface Receipt {
  v: 1;
  type: 'receipt';
  identity: string;
  seq: number;
  event: string;
  witness: string;
  created_at: number;
  sig: string;
}

/** A key event with the receipts known for it: what relays store and serve (05 §3). */
export interface KelEntry {
  event: KeyEvent;
  receipts: Receipt[];
}

function identityOf(ev: KeyEvent): string {
  return ev.type === 'icp' ? ev.digest : ev.identity;
}

export function makeReceipt(witness: Signer, ev: KeyEvent, createdAt: number): Receipt {
  const body = {
    v: 1 as const,
    type: 'receipt' as const,
    identity: identityOf(ev),
    seq: ev.seq,
    event: ev.digest,
    witness: witness.id,
    created_at: createdAt,
  };
  return { ...body, sig: witness.sign(digestOf(body), CONTEXT.receipt) };
}

export function checkReceipt(x: unknown): Receipt {
  if (!isObject(x)) fail('invalid', 'receipt must be an object');
  expectMembers(x, ['v', 'type', 'identity', 'seq', 'event', 'witness', 'created_at', 'sig'], [], 'receipt');
  if (x.v !== 1 || x.type !== 'receipt') fail('invalid', 'receipt: wrong v or type');
  if (!isDigest(x.identity) || !isDigest(x.event) || !isDigest(x.witness)) fail('invalid', 'receipt: bad digest');
  expectInt(x.seq, 0, Number.MAX_SAFE_INTEGER, 'receipt.seq');
  expectInt(x.created_at, 0, Number.MAX_SAFE_INTEGER, 'receipt.created_at');
  if (typeof x.sig !== 'string') fail('invalid', 'receipt.sig: must be a string');
  if (byteLength(x) > MAX_RECEIPT_BYTES) fail('invalid', 'receipt too large');
  return x as unknown as Receipt;
}

/** 03 §2: whose receipts count for an event. `prev` is the state before it (null for icp). */
export function witnessSet(ev: KeyEvent, prev: State | null): { witnesses: WitnessObject[]; threshold: number } {
  if (ev.type === 'icp' || ev.type === 'rot') return { witnesses: ev.witnesses, threshold: ev.witness_threshold };
  if (!prev) fail('invalid', 'no previous state');
  return { witnesses: prev.witnesses, threshold: prev.witnessThreshold };
}

/** Distinct witness ids with a valid receipt for `ev`. */
export function receiptedBy(ev: KeyEvent, prev: State | null, receipts: unknown[]): Set<string> {
  const { witnesses } = witnessSet(ev, prev);
  const keys = new Map(witnesses.map((w) => [keyDigest(w.key), w.key]));
  const ok = new Set<string>();
  for (const x of receipts) {
    let r: Receipt;
    try {
      r = checkReceipt(x);
    } catch {
      continue;
    }
    const key = keys.get(r.witness);
    if (!key || r.identity !== identityOf(ev) || r.seq !== ev.seq || r.event !== ev.digest) continue;
    if (verify(key, r.sig, digestOf(r as unknown as Record<string, unknown>, 'sig'), CONTEXT.receipt)) ok.add(r.witness);
  }
  return ok;
}

export function isWitnessed(ev: KeyEvent, prev: State | null, receipts: unknown[]): boolean {
  return receiptedBy(ev, prev, receipts).size >= witnessSet(ev, prev).threshold;
}

// ---------------------------------------------------------------------------
// Fork choice (03 §5)

export interface ResolvedKel {
  identity: string;
  /** Accepted states, by seq. */
  states: State[];
  /** Accepted events, by seq. */
  events: KeyEvent[];
  /** Set when the identity is disputed: the first seq where branches conflict. */
  disputedAt?: number;
  /** Valid events past the head that aren't accepted yet. */
  pending: KeyEvent[];
}

interface Node {
  event: KeyEvent;
  state: State;
  receipts: Receipt[];
  accepted: boolean;
  children: Node[];
}

function hasRot(n: Node): boolean {
  return n.event.type === 'rot' || n.children.filter((c) => c.accepted).some(hasRot);
}

/**
 * Choose an identity's KEL from everything gathered from relays and witnesses.
 * Entries may come in any order, contain duplicates and conflicting branches.
 */
export function resolveKel(identity: string, entries: Array<{ event: unknown; receipts?: unknown[] }>): ResolvedKel {
  // Merge receipts of identical events, dropping malformed ones.
  const byDigest = new Map<string, { event: KeyEvent; receipts: Receipt[] }>();
  for (const e of entries) {
    let ev: KeyEvent;
    try {
      ev = checkKeyEvent(e.event);
    } catch {
      continue;
    }
    if (identityOf(ev) !== identity) continue;
    const have = byDigest.get(ev.digest) ?? { event: ev, receipts: [] };
    for (const r of e.receipts ?? []) {
      try {
        have.receipts.push(checkReceipt(r));
      } catch {
        // ignore
      }
    }
    byDigest.set(ev.digest, have);
  }

  const result: ResolvedKel = { identity, states: [], events: [], pending: [] };
  const root = byDigest.get(identity);
  if (!root) return result;

  const byPrev = new Map<string, Array<{ event: KeyEvent; receipts: Receipt[] }>>();
  for (const e of byDigest.values()) {
    if (e.event.type === 'icp') continue;
    const list = byPrev.get(e.event.prev) ?? [];
    list.push(e);
    byPrev.set(e.event.prev, list);
  }

  const build = (event: KeyEvent, receipts: Receipt[], prev: State | null, prevAccepted: boolean): Node | null => {
    let state: State;
    try {
      state = applyKeyEvent(prev, event);
    } catch {
      return null;
    }
    const accepted = prevAccepted && isWitnessed(event, prev, receipts);
    const node: Node = { event, state, receipts, accepted, children: [] };
    for (const c of byPrev.get(event.digest) ?? []) {
      const child = build(c.event, c.receipts, state, accepted);
      if (child) node.children.push(child);
    }
    return node;
  };

  const first = build(root.event, root.receipts, null, true);
  if (!first) return result;
  if (!first.accepted) {
    result.pending.push(first.event);
    return result;
  }

  let node: Node = first;
  for (;;) {
    result.states.push(node.state);
    result.events.push(node.event);
    const accepted: Node[] = node.children.filter((c) => c.accepted);
    if (accepted.length === 0) {
      // Follow the longest chain of valid but unwitnessed events, for display.
      let pending = node.children[0];
      while (pending) {
        result.pending.push(pending.event);
        pending = pending.children[0];
      }
      return result;
    }
    if (accepted.length === 1) {
      node = accepted[0]!;
      continue;
    }
    const rots = accepted.filter((c) => c.event.type === 'rot');
    const others = accepted.filter((c) => c.event.type !== 'rot');
    if (rots.length === 1 && !others.some(hasRot)) {
      node = rots[0]!;
      continue;
    }
    result.disputedAt = node.state.seq + 1;
    return result;
  }
}

// ---------------------------------------------------------------------------
// A witness (03 §3, §4)

interface Witnessed {
  event: KeyEvent;
  state: State;
  /** When this witness accepted the event, by its clock. */
  at: number;
}

/** An in-memory witness. Real ones persist everything they hold. */
export class Witness {
  readonly signer: Signer;
  readonly clock: () => number;
  readonly chains = new Map<string, Witnessed[]>();
  /** Conflicting and superseded events, kept to show duplicity. */
  readonly conflicts = new Map<string, KeyEvent[]>();
  readonly receipts = new Map<string, Receipt>();

  constructor(signer: Signer, clock: () => number = () => Date.now()) {
    this.signer = signer;
    this.clock = clock;
  }

  private inSet(ev: KeyEvent, prev: State | null): boolean {
    return witnessSet(ev, prev).witnesses.some((w) => w.key === this.signer.key);
  }

  private receipt(ev: KeyEvent, now: number): Receipt {
    const r = this.receipts.get(ev.digest) ?? makeReceipt(this.signer, ev, now);
    this.receipts.set(ev.digest, r);
    return r;
  }

  private keepConflict(identity: string, ev: KeyEvent): void {
    const list = this.conflicts.get(identity) ?? [];
    if (!list.some((e) => e.digest === ev.digest)) list.push(ev);
    this.conflicts.set(identity, list);
  }

  /** Learn an accepted event this witness didn't receipt itself (for example, from before it was a witness). */
  ingest(input: unknown, receipts: unknown[]): void {
    const ev = checkKeyEvent(input);
    const identity = identityOf(ev);
    const chain = this.chains.get(identity) ?? [];
    if (ev.seq !== chain.length) fail('invalid', 'does not extend this witness’s chain');
    const prev = chain.at(-1)?.state ?? null;
    const state = applyKeyEvent(prev, ev);
    if (!isWitnessed(ev, prev, receipts)) fail('invalid', 'not witnessed');
    chain.push({ event: ev, state, at: this.clock() });
    this.chains.set(identity, chain);
  }

  /** Receipt a key event, or throw `not-witness`, `duplicity`, `kel-missing` or `invalid`. */
  witness(input: unknown): Receipt {
    const ev = checkKeyEvent(input);
    const identity = identityOf(ev);
    const chain = this.chains.get(identity) ?? [];
    const now = this.clock();
    const n = ev.seq;

    if (n > chain.length) fail('kel-missing', `have seq ${chain.length - 1}`);
    const prev = n === 0 ? null : chain[n - 1]!.state;

    const existing = chain[n];
    if (existing?.event.digest === ev.digest) return this.receipt(ev, now);

    const state = applyKeyEvent(prev, ev); // throws if invalid against our chain
    if (!this.inSet(ev, prev)) fail('not-witness', 'this witness is not in the event’s witness set');

    if (existing) {
      const tail = chain.slice(n);
      const recovery =
        ev.type === 'rot' && tail.every((w) => w.event.type !== 'rot') && now - existing.at <= RECOVERY_WINDOW;
      if (!recovery) {
        this.keepConflict(identity, ev);
        throw new AnkhError('duplicity', `already receipted ${existing.event.digest} at seq ${n}`);
      }
      for (const w of tail) this.keepConflict(identity, w.event);
      chain.length = n;
    }

    chain.push({ event: ev, state, at: now });
    this.chains.set(identity, chain);
    return this.receipt(ev, now);
  }

  /** What this witness serves for a KEL request: its chain plus kept conflicts. */
  entries(identity: string): KelEntry[] {
    const out: KelEntry[] = (this.chains.get(identity) ?? []).map((w) => ({
      event: w.event,
      receipts: this.receipts.has(w.event.digest) ? [this.receipts.get(w.event.digest)!] : [],
    }));
    for (const ev of this.conflicts.get(identity) ?? []) {
      out.push({ event: ev, receipts: this.receipts.has(ev.digest) ? [this.receipts.get(ev.digest)!] : [] });
    }
    return out.sort((a, b) => a.event.seq - b.event.seq);
  }
}
