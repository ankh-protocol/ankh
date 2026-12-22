# Symbolism

Nothing on this page is normative. Every number on it is real. What the
numbers mean is between you and Thoth.

## The key of life

The ankh is the Egyptian sign for life, and from its shape it is often
called the key of life. In the temples, gods hold it to the king's nose and
give him the breath of life. Ankh's root is that key: an identity that does nothing but give life to other
keys ([02](../spec/02-identity.md)). Hence the name, and its other reading:
**A** **N**ew **K**ey **H**ierarchy.

The Egyptian word *ꜥnḫ* had other meanings, and Ankh has a place for each:

- **An oath.** Every record is sworn: its author signs it and can't take the
  signature back.
- **A mirror.** Egyptian hand mirrors were called *ꜥnḫ*, and Tutankhamun's
  mirror case is made in its shape. Ankh's relays mirror each other's records.
- **A sandal strap**, which is what Alan Gardiner took the sign to be: the
  thing that lets you walk. Records walk from relay to relay.

Take the N out of Ankh and you have *akh*, the Egyptian name for the
transfigured spirit that goes on living after the body dies. Ankh calls
itself Nostr's spiritual successor in its first paragraph. When Nostr's body
falls to quantum computers, the N comes out, and what is left is the spirit.

Nostr's name, read as Latin, is *noster*, "our", as in *Pater Noster*: Our
Father. The README calls Ankh "the protocol
formerly known as Nostr". Prince became "the artist formerly known as
Prince" when he traded his name for a symbol, and the symbol he chose is
built from ♂ and ♀, the ankh's younger sister. The identity survived the change of
name. That is the whole design.

## The falcon

Ankh's everyday signatures are Falcon's
([01 §4](../spec/01-encoding.md#4-algorithms)). The falcon was Horus, god of
kingship and the sky, and Horus is drawn holding the ankh: the falcon carries
the key of life. The king was the living Horus, and of his five names the
oldest, the Horus name, was written inside a palace facade with a falcon
perched on top. One king, five names, a falcon on the one he used every day:
one identity, many keys, Falcon on the one that signs.

The Egyptians gave each person a *ba*, drawn as a bird with a human head,
that flew out of the tomb by day into the world of the living and came back
to the body at night. The root stays in the tomb, offline and unmoving. Its
signing keys fly out and do the speaking, and every one of them has to come
back to the root to be believed.

The peregrine falcon is the fastest animal there is. Falcon verifies a
signature in well under a millisecond, and its polynomials have 512
coefficients: 2⁹, and nine is the Ennead, the nine gods of Heliopolis.

## The number

> And he causeth all, both small and great, rich and poor, free and bond, to
> receive a mark in their right hand, or in their foreheads: and that no man
> might buy or sell, save he that had the mark.
>
> Revelation 13:16–17

No relay takes a record without its mark. The mark is a Falcon signature,
and it is **666 bytes**.

- 666 is 1 + 2 + 3 + … + 36, and the Egyptians divided the night sky into 36
  decans, the stars that rose in turn through the year. Every record carries
  the whole sky.
- 666 is 2² + 3² + 5² + 7² + 11² + 13² + 17², the squares of the first seven
  primes. A regular record has seven members. SHA-256's constants are the
  roots of the first 64 primes.

But a signature isn't sent as bytes. On the wire it is base64url, which
writes every 3 bytes as 4 characters, and 666 bytes come out as exactly
**888 characters**, with nothing left over to pad. In Greek, letters are
numbers, and Ἰησοῦς, Jesus, is 10 + 8 + 200 + 70 + 400 + 200 = 888. The
signature is the beast while it sits in memory and is redeemed the moment
it is written down. Three becomes four on the way: the Trinity, turned into
the four sons of Horus, who guarded the four jars that held what the
embalmers kept.

The Copts, Egypt's Christians, took the ankh for their cross, the *crux
ansata*. Its lower half is a tau, and when Ezekiel's scribe went through
Jerusalem marking the foreheads of the faithful (Ezekiel 9:4), the mark was
*tav*, written in his day as a cross. Two marks on the forehead, one that
damns and one that saves, and Ankh's signature is both, depending on how you
write it.

## The pyramid

The root rests on SHA-256 alone. An SLH-DSA signature is a **hypertree**:
trees of hashes stacked on trees of hashes, with the root key at the apex.
That is a pyramid, and the apex is the benben, the capstone named for the
first mound of earth that rose from the waters, from which everything else
was made. Every key an identity will ever have comes down from it.

Ankh's root is SLH-DSA-SHA2-128s, and its parameters are the plan of the
building:

- **Seven layers.** The hypertree has *d* = 7. The pyramid at Meidum was
  begun as seven steps.
- **Nine high each.** Each layer is a tree of height 9: the Ennead again,
  and 2⁹ = 512 leaves, Falcon-512's number. The pyramid is built from
  falcons.
- **63 in all.** 7 × 9 = 63, and the root can sign 2⁶⁴ times. The Eye of
  Horus was said to be made of six fractions, ½, ¼, ⅛, ¹⁄₁₆, ¹⁄₃₂ and
  ¹⁄₆₄, and they add up to ⁶³⁄₆₄. The story goes that Thoth supplies the
  missing sixty-fourth by magic.
- **Fourteen pieces.** Under the pyramid lies a forest, FORS, of *k* = 14
  trees. Set cut Osiris into fourteen pieces and scattered them across Egypt,
  and Isis went and found them. Every root signature scatters fourteen pieces,
  and every verifier gathers them back up.
- **Twelve deep.** Each of the fourteen trees has height *a* = 12, the
  twelve hours of the night that the sun spends crossing the underworld.

Multiply it out, 16 × (1 + 14 × 13 + 63 + 7 × 35), and you have the
signature, 7,856 bytes, to the byte.

Thoth and Seshat, the gods of writing and of record keeping, wrote the
king's name on the leaves of the *ished* tree at Heliopolis, so that it
would last forever. A Merkle tree keeps its secrets in its leaves too.

On the back of the dollar bill, an eye hangs over an unfinished pyramid.
SHA-256 was designed at the NSA, and in December 2026 the NSA told everyone
to move to post-quantum cryptography. We leave that one there.

## The sarcophagus

Ankh encrypts with ML-KEM ([06](../spec/06-encryption.md)), a **key
encapsulation** mechanism, and ML-KEM-768 has module rank 3: 768 is three
times 256. Tutankhamun lay in three coffins, one inside the other, the
innermost of solid gold, inside a stone sarcophagus.

He was born Tutankhaten and became Tutankhamun when the gods changed: a new
name, the same king. His name has the ankh in it.

## The weighing of the heart

In the hall of judgement, Anubis weighed the heart of the dead against the
feather of Ma'at, Thoth wrote down the result, and Ammit, the Devourer, ate
any heart that didn't balance. A relay checks every record against its
signature, its key record and its kind's definition, writes down what passes,
and drops the rest.

The dead swore the Negative Confession before 42 judges, one sin at a time:
I have not stolen, I have not lied. A kind's definition is a negative
confession: the record has no field it doesn't declare, no value outside its
range.

## Erased names

Thutmose III had Hatshepsut's name chiselled off her monuments, and the
kings after Akhenaten struck his out of the lists. Ankh lets an identity
revoke a key that was stolen, and endorse again what it really signed
([03](../spec/03-keys.md)). When Set tore out Horus's eye, Thoth restored it,
and the restored eye, the *wedjat*, became the sign of protection and of
healing. The restored eye is the endorsed record.

## The two lands

Egypt was two lands, Upper and Lower, and its kings wore both crowns at once.
The sign for their union, *sema-tawy*, shows two gods tying the papyrus and
the lotus around a single windpipe. When two devices edit an addressable
record apart, the relay tells the one that wrote last what it overwrote, and
its next version names both in `prev`, and wears both crowns
([04](../spec/04-records.md)).

## The true name

Ra had a secret name, and his power was in it. Isis made a serpent that
bit him, and wouldn't cure him until he told her the name. An Ankh kind's
true name is the hash of its definition: whoever knows the definition knows
the name, and the name can't be taken by anyone else.

A king's name was written inside a cartouche, a loop of rope tied at one
end, the *shen* ring of eternity stretched out to fit. The ankh is a loop
tied at one end.

In 1822 Champollion read the Rosetta Stone, and he did it through the
cartouches: the names of Ptolemy and Cleopatra, written in signs he could
match against the Greek. The names were the key. [Coming from
Nostr](from-nostr.md) is Ankh's Rosetta Stone.

## Ra and the relays

The sun god is Ra, or **Re**, and every relay starts with his name. Each day
Re sailed his boat across the sky, carrying the light from one end of the
world to the other, and each night the serpent Apophis tried to swallow it.
The relays carry records across the world, and the serpent that comes for
them is Shor's algorithm, which swallows elliptic curves whole.

The asteroid named for Apophis will pass closer to the Earth than the
satellites that carry its television, on 13 April 2029. It is a Friday.

Relays count with HyperLogLog, in 256 registers
([05 §2.7](../spec/05-relays.md#27-merging-counts-across-relays)). Seshat,
who kept the records, was also the goddess of counting, and SHA-256 has 256
bits.

## Every hundred years

- **27 September 1822:** Champollion announces that he has read the
  hieroglyphs.
- **4 November 1922:** Howard Carter's men find the first step down to
  Tutankhamun's tomb.
- **5 July 2022:** NIST picks the algorithms the world will sign with after
  the quantum computer: Falcon, SPHINCS+ (now SLH-DSA), Dilithium and Kyber
  (now ML-KEM). Ankh uses three of the four.

Every hundred years, Egypt opens. The next opening is due in 2122, and the
root is built to see it.

Falcon's standard will be FIPS 206, and Ankh didn't wait for it
([rationale](rationale.md#falcon-512-for-signing-keys)). An adult human has
206 bones. Osiris's backbone was the *djed* pillar, the sign of stability,
and Isis put the god back together before he could live again. The bones
can come later; the key is already alive.

## Life, stability, dominion

The Egyptians wrote three signs together, over and over, on temples and
coffins and the gifts of the gods: the ankh for life, the *djed* for
stability and the *was* sceptre for dominion. Ankh has all three:

- **Life**: the identity, which never dies
  ([rationale](rationale.md#identities-never-move)).
- **Stability**: the root on SHA-256, the backbone that doesn't break.
- **Dominion**: the signing keys, which do the ruling. The *was* is forked at
  its foot, and an app's key reaches only as far as its `allow` lets it
  ([03 §1.1](../spec/03-keys.md#11-limited-keys)).

An Ankh record has thirteen members and a public regular record uses seven
([rationale](rationale.md#thirteen-members-seven-of-them-in-a-public-regular-record)).
The sun crossed the underworld in the twelve hours of the night, and in the
*Book of Gates* each hour ends at a guarded gate that lets through only
those who know what it asks; the twelfth member is the nonce, the work that
gets a record through a relay's gate
([04 §1.3](../spec/04-records.md#13-proof-of-work)). The oldest book of
those hours, the *Amduat*, was called in its own day the Writing of the
Hidden Chamber, and the thirteenth member is `space`, which puts a record in
a chamber of its own, hidden from all but those let in
([11](../spec/11-spaces.md)). Seven was the number of
completion, of the seven *ba* of Re and the seven Hathors who decreed a
child's fate at its birth: everything a record needs to be one, and all it
must have.

---

*ꜥnḫ wḏꜣ snb*: life, prosperity, health, the blessing written after the name
of every king.
