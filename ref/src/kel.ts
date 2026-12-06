// 02 Identity and key event logs.

import { CONTEXT, keyDigest, parseKey, verify, type Signer } from './algs.ts';
import {
  b64u,
  byteLength,
  digestOf,
  expectArray,
  expectDistinct,
  expectInt,
  expectMembers,
  fail,
  isDigest,
  isObject,
  type Json,
} from './codec.ts';

export const MAX_KEY_EVENT_BYTES = 262_144;

export interface DeviceObject {
  key: string;
  label?: string;
}

export interface WitnessObject {
  key: string;
  url: string;
}

export type RemovalReason = 'retired' | 'compromised';

export interface Removal {
  device: string;
  reason: RemovalReason;
}

export interface CheckpointAnchor {
  type: 'checkpoint';
  blob: string;
  count: number;
}

export interface NostrAnchor {
  type: 'nostr';
  claim: { [key: string]: Json };
  ots: string;
}

export type Anchor = CheckpointAnchor | NostrAnchor | { type: string; [key: string]: Json };

export interface Sig {
  i: number;
  sig: string;
}

interface Base {
  v: 1;
  seq: number;
  created_at: number;
  digest: string;
  sigs: Sig[];
}

interface Chained extends Base {
  identity: string;
  prev: string;
}

interface Controllers {
  keys: string[];
  threshold: number;
  next: string[];
  next_threshold: number;
  witnesses: WitnessObject[];
  witness_threshold: number;
}

export interface Icp extends Base, Controllers {
  type: 'icp';
  devices: DeviceObject[];
}

export interface Rot extends Chained, Controllers {
  type: 'rot';
}

export interface Dev extends Chained {
  type: 'dev';
  add: DeviceObject[];
  remove: Removal[];
}

export interface Ixn extends Chained {
  type: 'ixn';
  anchors: Anchor[];
}

export type KeyEvent = Icp | Rot | Dev | Ixn;

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type UnsignedKeyEvent = DistributiveOmit<KeyEvent, 'digest' | 'sigs'>;

export interface State {
  identity: string;
  seq: number;
  digest: string;
  type: KeyEvent['type'];
  createdAt: number;
  keys: string[];
  threshold: number;
  next: string[];
  nextThreshold: number;
  witnesses: WitnessObject[];
  witnessThreshold: number;
  /** Active devices by device id. */
  devices: ReadonlyMap<string, DeviceObject>;
  /** Removed devices by device id. */
  removed: ReadonlyMap<string, { reason: RemovalReason; seq: number }>;
  checkpoints: ReadonlyArray<CheckpointAnchor & { seq: number }>;
  anchors: ReadonlyArray<{ anchor: Anchor; seq: number }>;
  abandoned: boolean;
}

// ---------------------------------------------------------------------------
// Structure

const COMMON = ['v', 'type', 'seq', 'created_at', 'digest', 'sigs'];
const CONTROLLERS = ['keys', 'threshold', 'next', 'next_threshold', 'witnesses', 'witness_threshold'];
const MEMBERS: Record<KeyEvent['type'], string[]> = {
  icp: [...COMMON, ...CONTROLLERS, 'devices'],
  rot: [...COMMON, 'identity', 'prev', ...CONTROLLERS],
  dev: [...COMMON, 'identity', 'prev', 'add', 'remove'],
  ixn: [...COMMON, 'identity', 'prev', 'anchors'],
};

function checkDevice(x: unknown, what: string): DeviceObject {
  if (!isObject(x)) fail('invalid', `${what}: must be an object`);
  expectMembers(x, ['key'], ['label'], what);
  parseKey(x.key, 'device');
  if ('label' in x && (typeof x.label !== 'string' || [...x.label].length > 64)) {
    fail('invalid', `${what}.label: must be a string of at most 64 characters`);
  }
  return x as unknown as DeviceObject;
}

function checkWitness(x: unknown, what: string): WitnessObject {
  if (!isObject(x)) fail('invalid', `${what}: must be an object`);
  expectMembers(x, ['key', 'url'], [], what);
  parseKey(x.key, 'witness');
  if (typeof x.url !== 'string' || !x.url.startsWith('wss://')) fail('invalid', `${what}.url: must be a wss:// URL`);
  return x as unknown as WitnessObject;
}

function checkAnchor(x: unknown, what: string): Anchor {
  if (!isObject(x) || typeof x.type !== 'string') fail('invalid', `${what}: must be an object with a type`);
  if (x.type === 'checkpoint') {
    expectMembers(x, ['type', 'blob', 'count'], [], what);
    if (!isDigest(x.blob)) fail('invalid', `${what}.blob: must be a digest`);
    expectInt(x.count, 1, Number.MAX_SAFE_INTEGER, `${what}.count`);
  } else if (x.type === 'nostr') {
    expectMembers(x, ['type', 'claim', 'ots'], [], what);
    if (!isObject(x.claim)) fail('invalid', `${what}.claim: must be an object`);
    b64u.decode(x.ots, `${what}.ots`);
  }
  return x as Anchor;
}

function checkControllers(x: Record<string, unknown>, minNext: number): void {
  const keys = expectArray(x.keys, 1, 8, 'keys');
  keys.forEach((k) => parseKey(k, 'controller'));
  expectDistinct(keys as string[], 'keys');
  expectInt(x.threshold, 1, keys.length, 'threshold');

  const next = expectArray(x.next, minNext, 8, 'next');
  if (!next.every(isDigest)) fail('invalid', 'next: must be digests');
  expectDistinct(next as string[], 'next');
  if (next.length === 0) expectInt(x.next_threshold, 0, 0, 'next_threshold');
  else expectInt(x.next_threshold, 1, next.length, 'next_threshold');

  const witnesses = expectArray(x.witnesses, 0, 16, 'witnesses').map((w, i) => checkWitness(w, `witnesses[${i}]`));
  expectDistinct(witnesses.map((w) => w.key), 'witnesses');
  expectInt(x.witness_threshold, 0, witnesses.length, 'witness_threshold');
}

/** Check a key event's structure and digest (02 §2, §3; 01). Does not check signatures. */
export function checkKeyEvent(x: unknown): KeyEvent {
  if (!isObject(x)) fail('invalid', 'key event must be an object');
  if (x.v !== 1) fail('invalid', 'v must be 1');
  const type = x.type as KeyEvent['type'];
  if (!(typeof type === 'string' && type in MEMBERS)) fail('invalid', 'unknown key event type');
  expectMembers(x, MEMBERS[type], [], type);
  if (byteLength(x) > MAX_KEY_EVENT_BYTES) fail('invalid', 'key event too large');

  expectInt(x.created_at, 0, Number.MAX_SAFE_INTEGER, 'created_at');
  if (type === 'icp') {
    expectInt(x.seq, 0, 0, 'seq');
  } else {
    expectInt(x.seq, 1, Number.MAX_SAFE_INTEGER, 'seq');
    if (!isDigest(x.identity)) fail('invalid', 'identity: must be a digest');
    if (!isDigest(x.prev)) fail('invalid', 'prev: must be a digest');
  }

  if (type === 'icp' || type === 'rot') checkControllers(x, type === 'icp' ? 1 : 0);
  if (type === 'icp') {
    const devices = expectArray(x.devices, 0, 64, 'devices').map((d, i) => checkDevice(d, `devices[${i}]`));
    expectDistinct(devices.map((d) => keyDigest(d.key)), 'devices');
  }
  if (type === 'dev') {
    const add = expectArray(x.add, 0, 64, 'add').map((d, i) => checkDevice(d, `add[${i}]`));
    expectDistinct(add.map((d) => keyDigest(d.key)), 'add');
    const remove = expectArray(x.remove, 0, 64, 'remove');
    remove.forEach((r, i) => {
      if (!isObject(r)) fail('invalid', `remove[${i}]: must be an object`);
      expectMembers(r, ['device', 'reason'], [], `remove[${i}]`);
      if (!isDigest(r.device)) fail('invalid', `remove[${i}].device: must be a digest`);
      if (r.reason !== 'retired' && r.reason !== 'compromised') fail('invalid', `remove[${i}].reason: unknown`);
    });
    expectDistinct(remove.map((r) => (r as Removal).device), 'remove');
    if (add.length + remove.length === 0) fail('invalid', 'dev: add or remove something');
  }
  if (type === 'ixn') {
    expectArray(x.anchors, 1, 64, 'anchors').forEach((a, i) => checkAnchor(a, `anchors[${i}]`));
  }

  const sigs = expectArray(x.sigs, 1, 8, 'sigs');
  let last = -1;
  for (const [n, s] of sigs.entries()) {
    if (!isObject(s)) fail('invalid', `sigs[${n}]: must be an object`);
    expectMembers(s, ['i', 'sig'], [], `sigs[${n}]`);
    const i = expectInt(s.i, 0, 7, `sigs[${n}].i`);
    if (i <= last) fail('invalid', 'sigs: must be sorted by i with no repeats');
    last = i;
    if (typeof s.sig !== 'string') fail('invalid', `sigs[${n}].sig: must be a string`);
  }

  if (!isDigest(x.digest) || x.digest !== digestOf(x, 'digest', 'sigs')) fail('invalid', 'wrong digest');
  return x as unknown as KeyEvent;
}

// ---------------------------------------------------------------------------
// Applying events

function verifySigs(ev: KeyEvent, signingKeys: string[]): string[] {
  return ev.sigs.map(({ i, sig }) => {
    const key = signingKeys[i];
    if (key === undefined) fail('invalid', `sigs: index ${i} has no key`);
    if (!verify(key, sig, ev.digest, CONTEXT.keyEvent)) fail('invalid', `sigs: bad signature from key ${i}`);
    return key;
  });
}

function controllerFields(ev: Icp | Rot) {
  return {
    keys: ev.keys,
    threshold: ev.threshold,
    next: ev.next,
    nextThreshold: ev.next_threshold,
    witnesses: ev.witnesses,
    witnessThreshold: ev.witness_threshold,
  };
}

/** The state after `ev`, given the state before it (null for `icp`). 02 §5, steps 2–7. */
export function applyKeyEvent(prev: State | null, input: unknown): State {
  const ev = checkKeyEvent(input);

  if (prev === null) {
    if (ev.type !== 'icp') fail('invalid', 'the first key event must be icp');
    const signed = verifySigs(ev, ev.keys);
    if (signed.length < ev.threshold) fail('invalid', 'icp: not enough signatures');
    return {
      identity: ev.digest,
      seq: 0,
      digest: ev.digest,
      type: 'icp',
      createdAt: ev.created_at,
      ...controllerFields(ev),
      devices: new Map(ev.devices.map((d) => [keyDigest(d.key), d])),
      removed: new Map(),
      checkpoints: [],
      anchors: [],
      abandoned: false,
    };
  }

  if (ev.type === 'icp') fail('invalid', 'icp can only come first');
  if (ev.identity !== prev.identity) fail('invalid', 'wrong identity');
  if (ev.seq !== prev.seq + 1) fail('invalid', 'wrong seq');
  if (ev.prev !== prev.digest) fail('invalid', 'prev does not match');
  if (ev.created_at < prev.createdAt) fail('invalid', 'created_at went backwards');
  if (prev.abandoned) fail('invalid', 'identity is abandoned');

  const base = { identity: prev.identity, seq: ev.seq, digest: ev.digest, type: ev.type, createdAt: ev.created_at };

  if (ev.type === 'rot') {
    const signed = verifySigs(ev, ev.keys);
    const revealed = new Set(signed.map(keyDigest).filter((d) => prev.next.includes(d)));
    if (revealed.size < prev.nextThreshold) fail('invalid', 'rot: not enough committed next keys signed');
    if (signed.length < ev.threshold) fail('invalid', 'rot: not enough signatures for the new threshold');
    return { ...prev, ...base, ...controllerFields(ev), abandoned: ev.next.length === 0 };
  }

  const signed = verifySigs(ev, prev.keys);
  if (signed.length < prev.threshold) fail('invalid', `${ev.type}: not enough signatures`);

  if (ev.type === 'dev') {
    const devices = new Map(prev.devices);
    const removed = new Map(prev.removed);
    for (const d of ev.add) {
      const id = keyDigest(d.key);
      if (devices.has(id) || removed.has(id)) fail('invalid', `dev: device ${id} was already added`);
      devices.set(id, d);
    }
    for (const r of ev.remove) {
      const before = removed.get(r.device);
      if (devices.has(r.device)) {
        devices.delete(r.device);
      } else if (!(before?.reason === 'retired' && r.reason === 'compromised')) {
        fail('invalid', `dev: device ${r.device} is not active`);
      }
      removed.set(r.device, { reason: r.reason, seq: ev.seq });
    }
    return { ...prev, ...base, devices, removed };
  }

  const checkpoints = [...prev.checkpoints];
  const anchors = [...prev.anchors];
  for (const anchor of ev.anchors) {
    anchors.push({ anchor, seq: ev.seq });
    if (anchor.type === 'checkpoint') checkpoints.push({ ...(anchor as CheckpointAnchor), seq: ev.seq });
  }
  return { ...prev, ...base, checkpoints, anchors };
}

/** Validate a chain of key events, returning the state at each seq. Witnessing is checked in witness.ts. */
export function validateKel(events: unknown[]): State[] {
  const states: State[] = [];
  for (const ev of events) states.push(applyKeyEvent(states.at(-1) ?? null, ev));
  return states;
}

// ---------------------------------------------------------------------------
// Building events

export function signKeyEvent<T extends UnsignedKeyEvent>(body: T, signers: Array<[number, Signer]>): T & { digest: string; sigs: Sig[] } {
  const digest = digestOf(body as unknown as Record<string, unknown>);
  const sigs = [...signers]
    .sort(([a], [b]) => a - b)
    .map(([i, s]) => ({ i, sig: s.sign(digest, CONTEXT.keyEvent) }));
  return { ...body, digest, sigs };
}

export interface ControllerOptions {
  keys: string[];
  threshold: number;
  next: string[];
  nextThreshold: number;
  witnesses?: WitnessObject[];
  witnessThreshold?: number;
}

function controllers(o: ControllerOptions) {
  return {
    keys: o.keys,
    threshold: o.threshold,
    next: o.next,
    next_threshold: o.nextThreshold,
    witnesses: o.witnesses ?? [],
    witness_threshold: o.witnessThreshold ?? 0,
  };
}

export function inception(o: ControllerOptions & { devices?: DeviceObject[]; createdAt: number }): Omit<Icp, 'digest' | 'sigs'> {
  return { v: 1, type: 'icp', seq: 0, created_at: o.createdAt, ...controllers(o), devices: o.devices ?? [] };
}

function chained(prev: State, createdAt: number) {
  return { v: 1 as const, identity: prev.identity, seq: prev.seq + 1, prev: prev.digest, created_at: createdAt };
}

export function rotation(prev: State, o: ControllerOptions & { createdAt: number }): Omit<Rot, 'digest' | 'sigs'> {
  return { ...chained(prev, o.createdAt), type: 'rot', ...controllers(o) };
}

export function deviceChange(
  prev: State,
  o: { add?: DeviceObject[]; remove?: Removal[]; createdAt: number },
): Omit<Dev, 'digest' | 'sigs'> {
  return { ...chained(prev, o.createdAt), type: 'dev', add: o.add ?? [], remove: o.remove ?? [] };
}

export function interaction(prev: State, o: { anchors: Anchor[]; createdAt: number }): Omit<Ixn, 'digest' | 'sigs'> {
  return { ...chained(prev, o.createdAt), type: 'ixn', anchors: o.anchors };
}
