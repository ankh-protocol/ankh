import { kemKeyPair, signer, type SigAlg } from '../src/algs.ts';
import { concat, H, utf8 } from '../src/codec.ts';
import {
  applyKeyEvent,
  inception,
  signKeyEvent,
  type DeviceObject,
  type KeyEvent,
  type WitnessObject,
} from '../src/kel.ts';
import { makeReceipt, type KelEntry } from '../src/witness.ts';
import type { Signer } from '../src/algs.ts';

/** Deterministic bytes from a label. */
export function seed(label: string, length: number): Uint8Array {
  const parts: Uint8Array[] = [];
  for (let i = 0; parts.length * 32 < length; i++) parts.push(H(utf8(`${label}:${i}`)));
  return concat(...parts).slice(0, length);
}

const SEED_LENGTH: Record<SigAlg, number> = { slh128s: 48, mldsa44: 32, mldsa65: 32 };

const cache = new Map<string, Signer>();

/** A deterministic signer, cached because SLH-DSA key generation is slow. */
export function key(alg: SigAlg, label: string): Signer {
  const k = `${alg}/${label}`;
  if (!cache.has(k)) cache.set(k, signer(alg, seed(k, SEED_LENGTH[alg]), { deterministic: true }));
  return cache.get(k)!;
}

export function kem(label: string) {
  return kemKeyPair(seed(`mlkem768/${label}`, 64));
}

export const T0 = 1_765_065_600_000; // 2025-12-07T00:00:00Z, in milliseconds

export function device(label: string): DeviceObject {
  return { key: key('mldsa44', label).key, label };
}

export function witnessObj(s: Signer, n: number): WitnessObject {
  return { key: s.key, url: `wss://witness${n}.example.com` };
}

/** A one-controller identity with no witnesses, for tests that don't care about witnessing. */
export function simpleIdentity(name: string, devices: string[] = ['phone']) {
  const c0 = key('slh128s', `${name}/c0`);
  const c1 = key('slh128s', `${name}/c1`);
  const icp = signKeyEvent(
    inception({ keys: [c0.key], threshold: 1, next: [c1.id], nextThreshold: 1, devices: devices.map(device), createdAt: T0 }),
    [[0, c0]],
  );
  const state = applyKeyEvent(null, icp);
  return { icp: icp as KeyEvent, state, c0, c1 };
}

export function entry(event: KeyEvent, witnesses: Signer[], at = T0): KelEntry {
  return { event, receipts: witnesses.map((w) => makeReceipt(w, event, at)) };
}
