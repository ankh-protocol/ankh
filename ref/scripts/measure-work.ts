// Measures what proof of work costs (02 §7; rationale, "Proof of work that
// graphics cards do little faster"): tries per second on one core, by how many
// nonces a hash function serves for, compiled to WebAssembly and interpreted;
// the time for 8, 16, 20 and 24 bits; and what checking a record's work takes,
// next to its signature.
//
//   node scripts/measure-work.ts

import { CONTEXT, signer, verify } from '../src/algs.ts';
import { cidOf } from '../src/codec.ts';
import { compileHashWX, interpretHashWX, makeHashWX } from '../src/hashwx.ts';
import { NONCES_PER_FUNCTION, workOf } from '../src/work.ts';
import { at, K, makeIdentity } from '../test/helpers.ts';

const ivy = makeIdentity('measure/ivy');
const seed = (n: number) => {
  const s = new Uint8Array(32);
  new DataView(s.buffer).setUint32(0, n);
  return s;
};

/** Milliseconds that one call takes, once warm. */
function cost(f: (n: number) => void, ms = 1500): number {
  for (let n = 0; n < 50; n++) f(n);
  let n = 0;
  const start = performance.now();
  while (performance.now() - start < ms) f(1_000 + n++);
  return (performance.now() - start) / n;
}

function report(name: string, perSecond: number) {
  const t = (bits: number) => `${bits} bits ${((2 ** bits / perSecond) * 1000).toFixed(bits < 16 ? 1 : 0)} ms`;
  console.log(`  ${name.padEnd(34)} ${Math.round(perSecond).toLocaleString('en').padStart(9)} tries/s   ${[8, 16, 20, 24].map(t).join('   ')}`);
}

console.log('trying nonces');
for (const nonces of [463, 4_096, NONCES_PER_FUNCTION]) {
  // 64 bits are never found, so every nonce is tried.
  const ms = cost((n) => compileHashWX(makeHashWX(seed(n))).find(0n, BigInt(nonces), 64), 3_000);
  report(`compiled, ${nonces.toLocaleString('en')} to a function`, (nonces / ms) * 1000);
}
const f = makeHashWX(seed(0));
report('interpreted', 1000 / cost((n) => interpretHashWX(f, BigInt(n))));

console.log('\nchecking a record');
const record = { author: ivy.identity, key: ivy.signing(0).id, kind: K.statement, published: at(1), body: { content: 'Falcon signatures are 666 bytes. Worth it.' } };
const id = cidOf(record);
console.log(`  its work       ${cost((nonce) => workOf({ id, work: { hashwx: nonce } }, 'hashwx')).toFixed(2)} ms`);
const falcon = signer('falcon512');
const sig = falcon.sign(id, CONTEXT.record);
console.log(`  its signature  ${cost(() => verify(falcon.key, sig, id, CONTEXT.record)).toFixed(2)} ms`);
