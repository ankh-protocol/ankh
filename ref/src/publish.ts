// 05 §2.1: the body of a request to publish, a record with the definitions it is checked against.

import { fail, isObject } from './codec.ts';
import { checkDefinition, kindOf, type Definition, type KindLookup } from './kinds.ts';
import { checkEnvelope, checkRecord, KindMissing, type AnkhRecord } from './record.ts';

/** The body of `POST /records` (05 §2.1). */
export interface PublishRequest {
  record: AnkhRecord;
  definitions: Definition[];
}

/**
 * The request that publishes a record: with the definition of its kind, and
 * those of the kinds of the addresses it deletes. Throws if the record is
 * invalid, or `lookup` lacks one of them.
 */
export function publishRequest(record: AnkhRecord, lookup: KindLookup): PublishRequest {
  const needed = new Map<string, Definition>();
  checkRecord(record, (kind) => {
    const d = lookup(kind);
    if (d) needed.set(kind, d);
    return d;
  });
  return { record, definitions: [...needed.values()] };
}

/**
 * Read a request to publish: its record, and its definitions by kind, which
 * must be exactly those checking the record takes. `isKnown` says which kinds
 * needn't have their definitions checked again; it never excuses one from
 * being sent. Throws `invalid:`, or `unsupported:` for a record in forms this
 * version doesn't support. Signatures aren't checked.
 */
export function readPublishRequest(body: unknown, isKnown: (kind: string) => boolean = () => false): { record: AnkhRecord; definitions: Map<string, Definition> } {
  if (!isObject(body)) fail('invalid', 'a request to publish is an object with record and definitions');
  for (const m of Object.keys(body)) if (m !== 'record' && m !== 'definitions') fail('invalid', `a request to publish has record and definitions, not ${m}`);
  if (!('record' in body)) fail('invalid', 'record is missing: a request to publish has record and definitions');
  if (!Array.isArray(body.definitions)) fail('invalid', 'definitions must be an array: send the definition of the record\'s kind with it');
  const record = checkEnvelope(body.record);
  const definitions = new Map<string, Definition>();
  for (const d of body.definitions as unknown[]) {
    if (!isObject(d)) fail('invalid', 'definitions: each must be an object');
    const kind = kindOf(d as unknown as Definition);
    if (definitions.has(kind)) fail('invalid', `definitions: that of ${kind} is there twice`);
    if (!isKnown(kind)) checkDefinition(d);
    definitions.set(kind, d as unknown as Definition);
  }
  const unused = new Set(definitions.keys());
  try {
    checkRecord(record, (kind) => {
      unused.delete(kind);
      return definitions.get(kind);
    });
  } catch (err) {
    if (err instanceof KindMissing) fail('invalid', `definitions lacks that of ${err.kind}, which must be sent whether or not the relay has it`);
    throw err;
  }
  for (const kind of unused) fail('invalid', `definitions: the record doesn't need that of ${kind}`);
  return { record, definitions };
}
