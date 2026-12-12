# Test vectors

Run `npm run vectors` in `ref/` to rebuild these files from
[`scripts/build-vectors.ts`](../scripts/build-vectors.ts).
The files show the JSON representation, with UTC timestamps to the millisecond
and lowercase Bech32m identifiers (`ankh`, `aevt`, and `akey`).
The `_hex` fields give exact bytes. The edited note's `wire_hex` includes its
id and signature. In `seal.json`, `envelope_hex` is the CBOR envelope, and the
plaintext inside it is the full binary `letter` event.

| File | Checks |
| --- | --- |
| `encoding.json` | JCS text and deterministic CBOR bytes for the same inputs, valid and invalid timestamps, typed keys and key digests, signatures by an `slh128s` root and a `falcon512` signing key, an ML-KEM key, and an identity |
| `keys.json` | An identity with three `falcon512` keys: one revoked as compromised, one with an `until` time that is renewed, one retired; another identity with one key; and the resolved state of each of the first identity's keys |
| `events.json` | Events checked against the key events in `keys.json`: notes signed with a compromised, an active and a retired key, an edit (`prev`), a deletion, a profile, a follow with an empty body, an event whose signature doesn't match its key, an event naming a key nobody issued (unresolved), a key event, and another identity's note, with the expected result of each |
| `queries.json` | Queries over the valid events and key events above, with expected ids in order. Cases cover header and body fields, `$in`, `$prefix`, timestamp ranges, edit history, a join on follow slots, and sort ties broken by raw id bytes. |
| `seal.json` | Sealing to two keys and an envelope, with fixed randomness, and the key event that checks the letter |

## Deriving keys

Keys come from seeds: `seed(label, n)` is the first `n` bytes of
`SHA-256("<label>:0") || SHA-256("<label>:1") || …`. A key with label `L` and
algorithm `A` uses `seed("A/L", n)` as its key generation seed: 48 bytes for
`slh128s` (SK.seed, SK.prf, PK.seed, FIPS 205) and `falcon512` (the seed of
the reference implementation's key generation), and 64 bytes for `mlkem768`
(d ‖ z, FIPS 203). Identity keys use labels `<name>/root` and `<name>/key/<n>`.

## Signatures

In `encoding.json`, `digest` is the `aevt` encoding of the SHA-256 hash of
the UTF-8 string `ankh test message`. Both signers use the raw 32-byte hash.

SLH-DSA signatures use the deterministic variant (`opt_rand` = PK.seed). Real
signers should use hedged signing; verifiers accept both.

Falcon signatures are randomized, so the vectors fix the randomness. Block
`c` is `SHA-256(m ‖ sk ‖ c)`, where `m` is the signed message
([01 §6](../../spec/01-encoding.md#6-signatures)), `sk` is the encoded secret
key and `c` is a decimal ASCII counter. The 40-byte nonce is the first 40
bytes of blocks 0 and 1; the 48-byte sampler seed is the first 48 bytes of
blocks 2 and 3. Real signers MUST use fresh randomness.
