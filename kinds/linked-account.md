# Linked account

Says that its author has an account elsewhere: a name on a domain, a GitHub or
fediverse account, a Nostr key. Anyone can say so, so it counts only if the
account says the same of the identity.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<linked-account>",
  "slot": "bafkreib4zt…7yqe",
  "published": "2026-12-26T12:00:00.000Z",
  "updated": "2026-12-26T12:00:00.000Z",
  "body": {
    "subject": "https://github.com/heidi",
    "proof": "5f0c2d9e7ab14c6388d1e2b7a9403c5d"
  },
  …
}
```

One record is one account, and an identity can have any number. To unlink an
account, delete its record.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | The account ([Which accounts](#which-accounts)) |
| `proof` | `string` | no | Where the account says so, if its URI doesn't tell: on GitHub the id of a [gist](#gists), and on Nostr an [event](#nostr). Those two need it |

## Which accounts

Each account has one URI, the one [Mentions](fields.md#mentions) use, so equal
accounts are equal strings. Clients MUST ignore a `subject` written otherwise.

| Account | `subject` | Names the identity in |
| --- | --- | --- |
| A name on a domain | `acct:heidi@heidi.example`, in lowercase | the domain's names file ([Names](#names)) |
| GitHub | `https://github.com/heidi`, in lowercase | a gist, which `proof` names ([Gists](#gists)) |
| ActivityPub | the actor's `id` | a field on its profile ([Fields on a profile](#fields-on-a-profile)) |
| Nostr | `nostr:npub1…`, with no relays | an event, which is in `proof` ([Nostr](#nostr)) |

An account of another sort is valid, and clients that don't know how to check
it treat it as unknown ([Checking](#checking)).

## Gists

A GitHub account says whose it is in a [gist](https://docs.github.com/en/get-started/writing-on-github/editing-and-sharing-content-with-gists),
public or secret, with one file that says this and no more:

```
The GitHub account heidi is linked to the Ankh identity did:key:uoCQVf6g…tppw
```

- The account is as in `subject`, in lowercase. The file can have any name.
- `proof` is the gist's id, the last part of its URL. Clients MUST ignore one that
  isn't 1 to 64 of `0`–`9` and `a`–`f`, as it goes in a URL.
- Clients read it from `https://api.github.com/gists/<proof>`. **Its
  `owner.login` MUST be the account**, in any case.
- One of its `files` MUST have a `content` that is the text exactly, but for
  spaces and line breaks around it. A gist that only mentions an identity doesn't
  count.

To unlink the account from GitHub's side, delete the gist.

## Fields on a profile

Mastodon, and other fediverse servers, let people add fields to their profile, each with a
name and a value. One named `Ankh` has the identity as its value:

| Ankh | did:key:uoCQVf6g…tppw |
| --- | --- |

- Clients fetch the actor's `id`, asked for as `application/activity+json`. The
  answer MUST have that media type, or `application/ld+json` with ActivityStreams'
  profile. Otherwise a file that anyone may upload to a server could pass for an
  account there.
- Its `id` MUST be the `subject` exactly, once written as a `url` is
  ([03 §5.10](../spec/03-definitions.md#510-url)), and its `type` one of an actor:
  `Application`, `Group`, `Organization`, `Person`, `Service`.
- The field is one of its `attachment`, with `name` and `value`. The name is `Ankh`
  in any case. The value MUST be the identity and no more, but for HTML tags, and
  spaces around either.
- **Clients MUST NOT look for it anywhere else**, such as in a bio: people write
  about others there.

A gist or an actor that isn't as said here isn't the account's, and the account
is unknown ([Checking](#checking)). One that is, but doesn't name the identity, isn't
linked.

## Names

A domain says whose its names are in one file, which can be static:

```
GET https://heidi.example/.well-known/ankh.json?name=heidi
```

```json names-file
{
  "names": {
    "heidi": "did:key:uoCQVf6g…tppw",
    "_": "did:key:uoCQVf6g…tppw"
  },
  "relays": {
    "did:key:uoCQVf6g…tppw": ["https://relay.example.com", "https://ankh.example.org"]
  }
}
```

| Member | Required | Meaning |
| --- | --- | --- |
| `names` | yes | Whose each name is, by what's before its `@` |
| `relays` | no | Up to 3 relays to look for an identity's records on ([07 §1.1](../spec/07-relays.md#11-relay-urls)), SHOULD be its [homes](../spec/11-homes.md) |

- A name is 1 to 64 of `a`–`z`, `0`–`9`, `.`, `_` and `-`. Its domain has at
  least two labels, no port, and is in ASCII (`xn--…`).
- `_@heidi.example` is the domain's own, and is shown as `heidi.example`.
- `?name=` lets a server with many names answer with one. A static file ignores
  it, so the answer MAY have others.
- The server MUST NOT redirect ([Checking](#checking)).
- The server MUST send `Access-Control-Allow-Origin: *`, or apps on the web
  can't read it.
- Clients MUST ignore members they don't know, and MAY stop reading at 64 KiB.

**To find someone by name**, fetch the file, take the identity, and ask the
`relays` for their homes, profile and account records. Until those name the
account too, it's only the domain's claim, and clients MUST NOT show the name as
the identity's.

## Nostr

A Nostr account signs an event
([NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)) of kind
`26540`, whose `i` tag is the identity. `proof` is the whole event, as JSON in a
string:

```json nostr-event
{
  "id": "5c83…",
  "pubkey": "17162c92…",
  "created_at": 1798286400,
  "kind": 26540,
  "tags": [["i", "did:key:uoCQVf6g…tppw"]],
  "content": "This Nostr account is linked to an Ankh identity.",
  "sig": "908a…"
}
```

- Clients MUST check its `kind`, `id` and `sig`, that `pubkey` is the account's, and that
  an `i` tag has the record's author.
- `content` is for whoever is asked to sign it. Clients MUST ignore what it says, and
  other tags.
- A signer makes it with `nostr-sign` ([12 §3.9](../spec/12-signers.md#39-nostr-sign)).
- It isn't published on Nostr, whose relays don't store events of this kind. So
  clients check it without asking any.

**The Nostr account can't take it back.** It counts for as long as the identity
publishes it.

## Checking

A client finds an account **linked** to an identity if both name each other:

1. The identity names the account: in the `subject` of an account record, or the
   `account` of its [Profile](profile.md#the-account-shown), whose author it is.
2. The account names the identity, where [Which accounts](#which-accounts) says.

| State | When | Clients |
| --- | --- | --- |
| Linked | Both name each other | MAY show it, with where it is and when it was checked |
| Not linked | The account was read and doesn't name the identity; its server answered `404` or `410`; or it needs a `proof`, and there's none or it's wrong | MUST NOT show it as theirs |
| Unknown | It couldn't be read, by any other answer or none, or the client can't check it | MUST NOT show it as theirs, nor say that it isn't |

- **Clients MUST NOT follow redirects** when they read an account: many sites
  have one that leads wherever its URL says, and whatever is there would pass for
  the site's.
- **It says that one person controls both, not who they are.** Clients SHOULD say
  what was found, `heidi on GitHub, checked today`, and not that someone is
  "verified".
- **Checking tells the account's server who looks.** Clients SHOULD keep what
  they found for a day or so, and in feeds SHOULD use only that.
- Browsers can't read some servers, and some fediverse servers answer only signed
  requests. To a client there, those are unknown.
- GitHub answers 60 requests an hour from an address that isn't logged in. After that,
  its accounts are unknown for a while.
- Whoever fetches for others, as an app's own server may, MUST refuse domains that lead
  to private addresses: anyone can name any domain.

## What it's worth

- **A stolen signing key** can link the thief's accounts to the identity, but not
  its identity to the owner's accounts. A client that keeps what it found can show what's new.
- **Domains and names change hands.** So do GitHub's, once freed. The new owner's
  doesn't name the identity, so the link ends.
- **A lost or stolen identity** goes on claiming the owner's accounts. A domain, GitHub
  and the fediverse can end that from their side, and Nostr can't.
- **Nostr's signatures aren't post-quantum.** Whoever breaks its curve can link
  anyone's Nostr account to an identity of their own.

## Queries

| Finds | Query |
| --- | --- |
| Someone's accounts | `{"kind": <linked-account>, "author": <them>}` |
| Who says that an account is theirs | `{"kind": <linked-account>, "body.subject": <its URI>}`: each to be checked |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "linked-account",
  "slot": { "type": "cid", "from": ["body.subject"] },
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "proof": { "type": "string", "min": 1, "max": 4096 }
    },
    "required": ["subject"]
  }
}
```
