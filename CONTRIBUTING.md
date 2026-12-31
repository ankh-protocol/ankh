# Contributing to Ankh

Ankh is a specification first: the [`spec/`](spec/README.md) and
[`kinds/`](kinds/README.md) Markdown is the protocol, and the code in this
repository follows it. Proposals, questions and fixes are all welcome, as
issues or pull requests. If you're not sure where something stands,
[To do](docs/todo.md) lists what's open, and the
[rationale](docs/rationale.md) says why each choice was made.

## Nothing is released: change anything

Ankh is under active development and unreleased. It has never been deployed,
and no outside implementation exists. Everything there is of it is in this
repository.

**So backwards compatibility and breaking changes are of no concern
whatsoever.** The specification can and should still undergo major changes
while it can, to be the best protocol possible for future generations. Once
it's released, its mistakes are permanent.

- Judge a design by whether it's right, never by how much it changes. Don't
  settle for a worse one because it's already written, and propose a major
  change where you see a better one.
- Replace things outright: no aliases, deprecated forms, fallbacks, version
  switches, migrations or "formerly" notes. Delete what's superseded.
- Kind ids, record ids, wire formats and test vectors may all change. A
  changed definition gets a new kind id; the old one is simply gone.
- The relay's database has no migrations. When its schema changes, raise its
  version in `relay/src/sqlite.ts`; it refuses databases of other versions.
- Don't call anything a breaking change, or weigh it as a cost.

This is about Ankh's own past, not its future. How the protocol evolves
*after* release (new algorithms, new kinds, `unsupported` rather than
invalid) is part of the design, and worth getting right now.

## What's where

| Path | |
| --- | --- |
| `spec/` | The specification, 01 to 15: the protocol alone. It's the authority: where code disagrees with it, one of them is a bug. `README.md` is its overview, and lists the chapters. |
| `kinds/` | The kinds, a page each, the protocol's own too, and how to design others. `README.md` lists them all. |
| `docs/walkthrough.md` | One post from definition to deletion, for those new to it |
| `docs/index.md` | Where each member of a record or definition, operator, error and limit is defined |
| `docs/rationale.md` | Why each choice was made, and what was rejected |
| `docs/from-nostr.md` | Ankh explained to those who know Nostr |
| `docs/messages.md` | How to add direct messages to an app |
| `docs/moderation.md` | How to build an app that shows only whom its community has let in |
| `docs/several-relays.md` | How to read from several relays fast, and sync apps and relays |
| `docs/secret-ankh.md` | How to draw and read the picture that an identity is kept as |
| `docs/todo.md` | What's open, and only that |
| `scripts/` | What runs the checks |
| `ref/` | Reference implementation in TypeScript: the rules, the test vectors, JSON Schemas with the OpenAPI document of relays, and in `proofs/`, [proofs](#proofs) of what the rules lead to |
| `relay/` | A relay: `ref/`'s rules over HTTP, in SQLite, and people's files on a disk |
| `push/` | A push gateway: relays' pushes, passed on to Apple and Google |
| `live/` | A game with voice and video over a live channel ([15](spec/15-live.md)), and WebTransport for a relay. What isn't the game's is in `ref/src/live/` and `relay/src/live.ts` |
| `containers/` | A command to push and pull container images on Ankh |
| `site/` | The website, built from the Markdown, the vectors, the schemas and `ref/`'s code |

Read the rationale for a choice before changing it. If its reasons no longer
hold, or were only about effort, change it.

**What belongs in `spec/`:** if someone else could have published it as a kind,
and every relay and signer would work the same, it goes in `kinds/`. No rule in
`spec/` may rely on a standard kind; it may use one as an example.

The protocol's own kinds are in both. The chapter has the rules and the definition, and the
page in `kinds/` what every kind's page has: an example, its fields, how to write one,
queries, and the same definition again. It links to the chapter for the rest.

## Changing the protocol

A change to the protocol is one commit that leaves everything agreeing:

1. **`spec/` or `kinds/`**: the rule, in the one document it belongs to, and
   every other place that relies on it. Search for the old name and the section
   numbers. A kind's page has an example, a table of its fields and its exact
   definition, all of which must agree.
2. **`ref/`**: the implementation and tests. Definitions in the text
   must equal those in `ref/src/kinds.ts`; `ref/test/spec.test.ts` checks them,
   the kinds' pages and `docs/index.md`.
3. **`ref/vectors/`**: never edit the JSON by hand. Change
   `ref/scripts/build-vectors.ts`, run `npm run vectors`, and read the diff
   to see that only what you meant to change did. Update its README if what
   the vectors cover changed. If JSON other than a kind's body changed, change
   `ref/src/schemas.ts` or `openapi.ts` too, and run `npm run schemas`.
   The secret ankh's templates in `ref/picture/` are made by `npm run picture` from
   `ref/src/picture/` and `signs.json`, which has the outlines of its signs.
4. **`ref/proofs/`**: the model of a rule that changed, if it has one
   ([Proofs](#proofs)).
5. **`relay/`**, **`push/`**, **`live/`** and **`containers/`**: whatever the change touches.
   If it's of what a relay does that can be seen from outside, `ref/src/relay-tests/` gets a
   test of it too: that's what the site's Test a relay runs.
6. **`docs/`**: the rationale for the new choice, replacing the old one's;
   `index.md` for anything named; `walkthrough.md` and `from-nostr.md` if they
   cover it; `todo.md`, removing what's settled
   and adding what's now open.
7. **`spec/README.md`** and **`README.md`**: if the overview, or the
   repository's summary, changed. The README's example is a whole post, so
   it must still be one.

## Checks

Node 24. The TypeScript in `ref/`, `relay/`, `push/`, `live/` and
`containers/` runs with no build step.

```sh
npm test                 # in the repository's root: all that a change could have broken
npm test relay           # only the checks with this in their names
npm test -- --list       # what would run
npm test -- --all        # also what passed before
```

It runs each test file, type check and the site's build, unless it passed before with
the same files: its own, those it imports, those it names by a relative path, and the
locked versions of packages. So there's no choosing what to run. All worktrees share
what passed, so after a rebase or a merge only what that changed runs. It installs
dependencies too, whenever a lock file changes.

**All of it takes under a minute, and has to stay so.** Two things make that possible, both
kept in Git's own folder: the code that Node has compiled, and the keys and signatures that
`ref/test/helpers.ts` makes, as a root takes a third of a second to sign. Those are made
again when `algs.ts`, `codec.ts` or `ref/`'s packages change, which takes that one run
half a minute more.

- `scripts/test.ts` finds what a test needs by reading it, so a test names a file by a
  path relative to its own. One made any other way isn't seen, and its changes wouldn't
  run the test.
- A file of tests that takes over ten seconds by itself is one to make smaller, or to split,
  as files run at the same time and the tests in one don't. `npm test` says how long each took.
- What takes long is mostly signing as a root. Only `makeIdentity`'s signatures are kept, and
  only if what they sign is the same in every run: so give records a fixed time, not the
  clock's. What a test needs a hundred of can be fewer if the number is an argument.
- Wait for what is to happen, not for some milliseconds: other things are running too.

### Proofs

Some rules are proved to lead to what they're for, whatever records there are and in
whatever order they come, in [`ref/proofs/`](ref/proofs/):

| | Proves, among others |
| --- | --- |
| `deletion.clvr` | What a store has left doesn't depend on the order of arrival, and nothing deleted comes back, if no key was stolen |
| `version.clvr` | Everyone finds the same version current, though some dropped older ones, and a ratchet only moves forward |
| `key.clvr` | Revocation is permanent, and nothing more is taken from a compromised key |
| `replace.clvr` | Of two requests that replace one version, at most one is taken, and one that was taken can be sent again |
| `split.clvr` | Each record is in one range, no time is in two, and there are no more than were asked for |
| `missing.clvr` | Comparing finds all that the other has and we lack, and ends |
| `paging.clvr` | What matches all along is on one page, and nothing is on two, if what it's sorted by doesn't change |
| `readers.clvr` | Answers and counts are as if what someone may not read weren't there |
| `permission.clvr` | A refusal stands unless a rule with more values allows, in whatever order rules were made |

- A `.clvr` file is a model of the rule in CleverLang, with laws that its kernel checks.
  A model isn't the code. So the test beside it runs the code on made-up examples, and has
  the kernel check that the model says the same of each.
- It takes [CleverLang](https://cleverlang.org) 0.4.2, as `clever` on the path or in
  `~/.clever/bin`. Without it `npm test` says that it leaves the proofs out.
- What a model leaves out or assumes is said at its top. All of them take signatures to be
  good, and hashes to be of one thing each.
- A law about lists goes through best if recursive functions take only numbers and
  booleans besides the list, and if each step of an induction is a law of its own, an
  equation of what is claimed of the longer list and of the shorter.

### Measurements

Numbers in the text come from these. Run them again if what they measure changed:

| | Measures |
| --- | --- |
| `npm run measure:reading` in `ref/` | What a page of a feed costs ([Several relays](docs/several-relays.md)) |
| `npm run measure:relays` in `ref/` | Ways of reading from several relays, simulated ([Several relays](docs/several-relays.md#what-it-costs)) |
| `npm run measure:sync` in `ref/` | Following and comparing ([Relays compare by ranges of time](docs/rationale.md#relays-compare-by-ranges-of-time)) |
| `npm run measure:work` in `ref/` | Proof of work |
| `npm run measure` in `ref/` | JSON, compressed, against a binary layout |
| `npm run bench` in `relay/` | How long the relay takes |

## Before a commit

- `npm test` passes.
- Only what the project needs goes in. Screenshots, scripts to try something, logs and
  drafts are made outside the repository, such as in `/tmp`.
- Stage files by name, never with `git add -A` or `git add .`, and read
  `git diff --cached --stat` before committing.
- Before a push, read `git diff --stat origin/main HEAD`, and stop if there's
  a file in it that you can't explain.

## Writing

- **What's in `docs/`, `spec/` and `kinds/`, and the READMEs of `ref/vectors/` and
  `ref/schemas/`, are pages of a website.** Write for someone who reads it there, has
  never seen this repository, and can't run or open anything in it. So no commands,
  such as `npm run`, no paths of its files or folders, no "this repository", and
  nothing on how a page, a number or a file is made: that goes here, or in the README
  of the code. A link is to another page, or to a file that the site serves. The build
  fails on a link to anything else, and on commands and paths in the text.
- Plain, short sentences that say exactly what's required. MUST, SHOULD and
  MAY only as in RFC 2119.
- State each rule once and link to it elsewhere, as
  `[08 §2](08-queries.md#2-filters)`, or by name to a page of `kinds/`. A
  section of the same page is only `§2`: the site links it, and its build fails
  if there's none. If you renumber or rename a section, fix the links to it, and
  the section numbers in code comments.
- **Every `json` code block says what it shows** after the language:
  ```` ```json record ````, `definition`, `query`, `post.body`. Strings of the
  protocol's own are blocks of theirs: `identity`, `uri`, `cid`, `key`. The site
  explains each name and value from it, and its build fails if it can't:

  | Block | Shows |
  | --- | --- |
  | `json record`, `json definition`, `json query`… | One of those, or some members of one |
  | `json post.body` | Fields of a kind, or what's in one of them that's encrypted |
  | `json type.fields` | Fields as a definition has them |
  | `http publish` | A request or answer whose body is that |
  | `identity`, `uri`, `cid`, `key`, `timestamp` | One string of that form |
  | `diagram push` and others | Boxes and arrows, which are a moving picture on the site: the names are in `site/src/sim/index.ts` |
  | `notation` | A formula of [05](spec/05-encoding.md) or [06](spec/06-encryption.md) |

- **A diagram is a `diagram` block** of boxes and arrows in text, which
  `site/src/diagram.ts` says how to write, with a name after `diagram`. The site
  shows a moving picture of that name instead, and its build fails without one: what's
  drawn is in `site/src/sim/<name>.ts`, how it's told in `scripts/sim/<name>.ts`, and
  how it looks in `styles/sim/<name>.css`, each listed in the `index` beside it.
  Every chapter of the specification opens with one, as do its overview and the
  walkthrough. What it shows must agree with
  the text it's in, so a change to the one may need a change to the other. It's for someone who knows nothing of it yet, so it shows
  rather than says: real things, one happening at a time, none there before it's
  needed, each looking the same wherever it is, and hardly any words.
- The spec says what the protocol is now, not what it was. Reasons go in the
  rationale, history in git.
- Commit messages say what changed and why, starting with a verb.

## The website

- A page is a Markdown file, listed with its hieroglyph under one of the
  sections in `site/src/site.ts`. No two pages or tools have the same
  hieroglyph, and the build fails if they do.
- The kinds are in groups, the same and in the same order in `kinds/README.md`,
  `ALL_DEFINITIONS` and `site.ts`, which `ref/test/spec.test.ts` checks. The sign
  tool has them too, with the protocol's own last.
- A tool is an entry in `site/src/tools.ts` and a body, `site/src/tools/<slug>.astro`.
  It calls `ref/`'s own code through `scripts/ref.worker.ts`, never a copy of
  a rule.
- What the tools know of the user's accounts is in `site/src/scripts/accounts/`.
  Keys and secrets stay in the browser, in IndexedDB. The user can take an
  account's secret off it, so what needs the root says so when it isn't there. An account
  with a signer elsewhere goes through the same calls as one that's here.
- Whatever the site asks or says over a page is a dialog of its own, from
  `scripts/dialog.ts`: never `alert`, `confirm` or `prompt`.
- Signing up and logging in are in `scripts/accounts/join.ts`, and any button with
  `data-join` opens them. What a dialog calls things is what other sites do: sign up,
  log in, log out. An account's secret is its secret ankh, or as text its code.
- The sign tool's templates are in `site/src/templates.ts`. A new kind needs one,
  or to be among those that nobody signs by hand: the build fails otherwise.
- The relay that everyone new to the site starts with is in `site/src/relays.ts`.
- Each part of the site is in one of the homepage's realms, given in
  `site.ts`: it's behind the titles, and lights the page under them at night.
  The pictures in `site/src/art/realms/` are of what the homepage's shaders
  draw, without the sun or the light behind the ankh, so a changed realm needs
  new ones. Each hangs from the title's sign by its own middle, which
  `styles/style.css` says the place of.
- The Rosetta Stone on Coming from Nostr is text (`site/src/stone.ts`), which
  `site/src/scripts/granite.ts` cuts into a slab that it draws with WebGL. The
  pictures in `site/src/art/stone/` are of that slab with nothing on it, for where
  there's no WebGL, so a changed slab needs new ones.
- Links between pages load nothing anew: `scripts/router.ts` replaces what
  differs, so nothing around it moves. A page's script starts in `onPage`
  (`scripts/page.ts`), given a selector for what it's for, and a signal to stop
  whatever it has running when the page is left.
- Each kind of thing in the text has a color of its own, the same in prose,
  tables and examples: headings, bold, code, links, and MUST, SHOULD and MAY.
  They're at the top of `styles/style.css`, for light and dark.
- The example record of each kind, on the page that defines it, has a drawing
  above it of what the record looks like to whoever uses it, in
  `site/src/explain/preview.ts`. Its parts are the record's fields. A new kind
  needs one: the build fails without it, or if it shows a field that the
  example hasn't got. So an example has the fields that its kind is known by,
  such as a profile's pictures.
- A hieroglyph is in `site/src/glyphs.ts` with what it depicts; the font served
  has only those. Say what a sign is truly of, and never invent a translation.
- Clicking the sign beside a title opens facts about it, from `site/src/facts.ts`.
  Nothing hints at it, on purpose. Check a fact before adding it, and say so
  where scholars disagree.
- The homepage's hero is the ankh, and a line at its foot. The ankh says the
  name, so no word there does, and what Ankh is comes below it.
  Its loop is a door to the realms in `site/src/scripts/realms.ts`: to add one,
  write its painter there, list it, and give it a light to throw on the gold.
- That one ankh goes down the whole homepage, and `site/src/scripts/journey.ts`
  says where it is at each point. The pictures in `site/src/art/plates/` are
  drawn around it, so its places there must match theirs.
- The homepage's ankh is a shape in `site/src/art/ankh.ts`, cast in gold by
  WebGL. Where that's missing or slow, `site/src/scripts/pictures.ts` tells the
  same with pictures of what WebGL draws, and films of the realms. Change what
  WebGL draws and those have to be made again. Try both, and a browser that
  blocks autoplay or any canvas: LibreWolf has no WebGL and plays no video by
  itself.
- The logo and the site's icon are that ankh, small: an SVG that `site/src/art/logo.ts`
  draws from the measures in `ankh.ts`, so a change to those changes it too.
- The homepage is told in scenes, listed at `settle(` in `journey.ts`, each about
  a window and a half from the next. Whoever stops between two is taken on to the
  next by `site/src/scripts/settle.ts`, which must never fight a reader who goes
  on. Words come and go where they are, and don't move with the page.
- Each realm is a shader of its own, since a phone is ready for one in a moment
  and for all of them together in seconds.
- The homepage must hold still under `prefers-reduced-motion`.
