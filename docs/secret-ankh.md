# The secret ankh

How an identity is kept as a picture. Someone who signs up saves a golden ankh,
and logs in to any app by giving it the picture back.

It says what the identity's text does
([01 §10.1](../spec/01-keys.md#101-as-text)), a hieroglyph for each character. So
an app reads the pictures that every other app made, and anyone with the picture
**has the identity**. This guide has all that it takes to draw one and to read one.

![A golden ankh set with coloured glass. Sixty small hieroglyphs run around its loop, along its arms and down its stem, between five red and gold suns. A plate says: Ankh, SECRET, Never share this.](../ref/picture/example.svg)

This one is an example, and its secret is in the test vectors. Never use it.

| File | Has |
| --- | --- |
| [`template.svg`](../ref/picture/template.svg) | The whole ankh, with no signs |
| [`signs.json`](../ref/picture/signs.json) | The 64 signs and the words, as outlines |
| [`cells.json`](../ref/picture/cells.json) | Where each sign and sun goes, and how large |
| [`example.svg`](../ref/picture/example.svg) | The ankh above |

The reference implementation is
[`ref/src/picture/`](../ref/src/picture/index.ts): `drawSecret` makes the SVG, and
`readPicture` takes the pixels of any image.

## 1. What must be the same

| | |
| --- | --- |
| **The 60 signs** | Which are in which cells (§2, §3) |
| **Their outlines** | From `signs.json`. Another font's owl isn't the same owl |
| **Their places** | From `cells.json`, with their turns and sizes |
| **Their light** | Each sign brighter than what's behind it, in black and white too |
| **The five suns** | Their places, sizes and two colours (§4.2) |
| **The words** | They say that it's a secret, whoever finds it |

An app MUST keep to all of these. It SHOULD leave the rest as it is in the template
as well, so that people know a secret ankh when they see one. A simpler one, for
engraving or a printer without colour, is still read if it has what's in the table.

None of it changes after release, or pictures that people have kept for years
couldn't be read.

## 2. From the seed to 36 signs

The identity's text is `ankh-secret:` and 36 characters. Each character is a sign:

![The 64 signs, each with its character: an ankh is A, a scarab is B, an owl is C, and so on through base64url.](../ref/picture/signs.svg)

The first character's goes in cell 1, the next in cell 2, and so on to cell 36,
those with gold numbers here:

![The ankh with its cells numbered: 1 to 20 clockwise around the outside of the loop, 21 to 34 around the inside, 35 to 40 on the left arm, 41 to 46 on the right, and 47 to 60 down the stem.](../ref/picture/cells.svg)

So a person can read one with no app at all: write down the characters of cells 1
to 36.

## 3. The 24 that repair it

Cells 37 to 60 restore signs that are cut off, covered or misread. They're a
Reed–Solomon code, as QR codes have:

- **A sign's number** is its place in `signs.json`, from 0: A is 0, B is 1, and `_`
  is 63.
- **Numbers add and multiply in GF(64)**, modulo `x⁶ + x + 1`. Adding is XOR.
  Multiplying by 2 shifts left by a bit, and then, if the result is 64 or more,
  XORs it with 67.
- **The generator** is `g(x) = (x − 2¹)(x − 2²)…(x − 2²⁴)`, with powers in GF(64).
- **The 60 signs**, as the coefficients of a polynomial from `x⁵⁹` in cell 1 to
  `x⁰` in cell 60, are a multiple of `g(x)`. So signs 37 to 60 are what's left
  of signs 1 to 36, times `x²⁴`, after dividing by `g(x)`.

That restores any 24 signs known to be missing, or 12 that are wrong, or a mix in
which each wrong one counts twice.

## 4. Drawing it

### 4.1 From the template

For each cell, add its sign to the template's group `signs`, which gives them their
light and shadow:

1. Take the cell's `x`, `y`, `turn` and `size` from `cells.json`, and the sign's
   `width`, `height`, `body` and `lines` from `signs.json`.
2. Its scale is `size` times the lesser of `70 / width` and `88 / height`.
3. Fill `body` by the even-odd rule in `#f3c14c`, with a rim of the same colour that
   goes `2.6 × size` out from it. Then fill `lines` in `#6e3f0a`.

```svg
<g transform="translate(x y) rotate(turn) scale(k) translate(-width/2 -height/2)">
  <path d="body" fill-rule="evenodd" fill="#f3c14c" stroke="#f3c14c" stroke-width="5.2 × size / k" stroke-linejoin="round"/>
  <path d="lines" fill="#6e3f0a"/>
</g>
```

The template is an SVG with filters, which browsers draw. Elsewhere, draw it once
in a browser as an image, and put the signs over that.

### 4.2 From nothing

The ankh is 900 units wide and 1,462 high, with at least 40 of something plain
around it. A **sun** is four discs, each on the one before:

| Radius | Colour |
| --- | --- |
| 37 | gold, `#f6c94f` |
| 30 | red, `#8e1c12` |
| 21.5 | gold |
| 13 | red |

Nothing else in the picture may look like one: a dark dot alone in a dark ring.

### 4.3 As a file

- **Save a JPEG at least 900 pixels wide**, of quality 85 or so, and give the text as
  well. Every phone and photo app takes one. A PNG is read too, but the gold and glass
  make it many times as large.
- **Name the file** so that its owner finds it, such as `ankh-secret-heidi.jpg`.
- **Put nothing in it that the ankh hasn't got**: no identity or name on the picture,
  so whoever finds one can't tell whose it is before trying it.

## 5. Reading it

1. **Find the suns.** Look for dark dots alone inside dark rings, at several
   thresholds of brightness and several sizes.
2. **Guess how it lies.** Two suns say where the ankh is, how large, and how it's
   turned. Four say so of a photo taken at an angle. One is enough for a
   screenshot that's upright. The suns are all alike, so try each as each.
3. **Read each cell** by which sign it's most like, turned as the cell is, going by
   brightness alone. Say how sure that is.
4. **Restore the rest** (§3), first leaving out what's outside the image, and then what's
   least sure.
5. **Check it.** The first 36 characters end in a check of the seed
   ([01 §10.1](../spec/01-keys.md#101-as-text)). If it doesn't agree, the guess was
   wrong: go on to the next. A reader MUST NOT take a seed whose check fails.

With more than 22 signs missing, don't try: there's too little left to tell an ankh
from noise.

This is how the reference reader did, with 40 ankhs or more of each:

| What happened to it | Read |
| --- | ---: |
| Nothing, or a whole phone's screen around it | 100% |
| Cropped to its edge, or by a tenth on every side | 100% |
| Its left fifth cut off, or its right quarter | 100% |
| Its bottom 45% cut off | 100% |
| Its top 30% cut off, or a whole half | 0% |
| Sent through a chat app, or saved as a poor JPEG | 100% |
| Shrunk to 150 pixels wide | 100% |
| Blurred, dimmed, or without colour | 100% |
| Upside down | 100% |
| Photographed at an angle | 100% |
| A sixth of it covered | 100% |
| A quarter of it covered | 75% |

It never read a wrong seed. The photographs were simulated.

## 6. In your app

**When someone signs up:**

- Show the ankh, say that it's the only way back in, and that nobody can replace it.
- **On a phone, save it among the photos.** People find it there years later, and a cloud
  that backs up their photos keeps it when the phone is lost. A website on an iPhone does so
  from the share sheet, as its downloads go to Files. Elsewhere, save it as a file.
- Say that a screenshot works too.
- Offer the text beside it, for a password manager, and for whoever can't see or
  use the picture, or wants it in no cloud.
- Until they say it's saved, remind them. Never show it again unless they ask to see it.

**When someone logs in:**

- Take the picture from a file, the clipboard or a camera, and take the text.
- **Read it on the device.** An app MUST NOT send the picture or the text anywhere,
  not even to its own server or in a report of an error.
- Issue a signing key for the device ([01 §4](../spec/01-keys.md#4-key-records)), and
  forget the seed unless the user has asked you to keep it.
- If it can't be read, say why: no ankh in the picture, too much of it cut off, or
  too unclear.

**Always:** no app needs someone's secret but the one that they log in to with it.
Others use a [signer](../spec/13-signers.md), and SHOULD offer that first.

## 7. Checking yours

- `signers.json`, among the [test vectors](../ref/vectors/README.md), has seeds with their
  texts, the numbers of their 60 signs, and the identity each makes.
- Read `example.svg`, drawn as an image, and compare it with the vector called
  `example`.
- Log in on Ankh's site with one that you drew, of a seed made for the purpose.

## 8. Using the art

The template and the ankh's shape are in the public domain, as all of Ankh is. The
signs' outlines are from [Noto Sans Egyptian
Hieroglyphs](https://github.com/notofonts/egyptian-hieroglyphs), and the words' from
[Rokkitt](https://github.com/googlefonts/RokkittFont), both under the [SIL Open Font
License](https://openfontlicense.org): use them in anything, but don't sell them
by themselves.
