# Report

Asks someone who can act on it to look at a person, a record or anything else
with a URI: whoever runs a relay, a space's owner and moderators, or the turnstile
of an app. Only they, its author and the relay can read it. To take it back, delete
it.

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<report>",
  "slot": "h3vqy6tkc2wna",
  "published": "2026-12-27T15:20:00.000Z",
  "updated": "2026-12-27T15:20:00.000Z",
  "body": {
    "to": ["did:key:uoCQVf6g…tppw"],
    "subject": "ankh:did:key:uoCQQb8w…k2lQ/<post>/r7dmx4zfe2jqs",
    "reason": "scam",
    "content": "Promises to send back twice what it's sent.",
    "refs": [{ "uri": "ankh:did:key:uoCQQb8w…k2lQ/<post>/r7dmx4zfe2jqs", "id": "bafkreiaaa3…a4" }]
  },
  …
}
```

It's a request, not a verdict: nothing follows from it but what its readers
decide. To see no more of someone, [mute](mute.md) them.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `to` | `array` of `identity` | yes | 1 to 16 who are asked to act, and may read it ([below](#who-its-to)) |
| `subject` | URI | yes | What is reported, in its one form ([02 §5.2](../spec/02-records.md#52-referring-to-things)): a person as in `mentions` ([Mentions](fields.md#mentions)), a record, a web page |
| `reason` | `string` | yes | What's wrong with it, in a word ([below](#reasons)) |
| `content` | `string` | no | More, in the author's own words |
| `refs` | `array` of refs | no | Which version was seen, as its author may edit it later ([References](fields.md#references)). It has no previews |

There is no `mentions`. That would tell the person reported
([Notifications](feeds.md#notifications)), and clients MUST NOT add one.

## Reasons

| `reason` | What is reported |
| --- | --- |
| `spam` | Is sent in bulk, or again and again, to people who don't want it |
| `scam` | Tries to cheat people of money, keys or passwords |
| `harassment` | Bullies or stalks someone, or gives away where they live |
| `hate` | Attacks people for what they are, such as their race, religion or sex |
| `violence` | Threatens or calls for violence, or shows it without a label |
| `self-harm` | Encourages suicide or self-harm, or shows that someone is at risk |
| `sexual` | Is sexual, without a label that says so ([Labels](fields.md#labels)) |
| `sexual-minors` | Sexualizes minors |
| `non-consensual` | Shows someone naked or in a sexual act who didn't agree to it |
| `impersonation` | Pretends to be someone else |
| `malware` | Is or leads to software that does harm |
| `illegal` | Is against the law in another way |
| `other` | Is wrong in a way without a word here: `content` says how |

Others may be used, of the same form. Whoever reads one they don't know SHOULD
treat it as `other`, and show the word.

## Who it's to

| What is reported | `to` | Goes to |
| --- | --- | --- |
| Something seen on a relay | the `operator` in its `/info` ([10 §1](../spec/10-policy.md#1-relay-information)) | that relay |
| Something in a space, to those who run it | the space's owner, and members whose `role` is `moderator` ([12 §3](../spec/12-spaces.md#3-members)) | the space's `relays`, in the space |
| Someone or something seen in an app that goes by a turnstile | the turnstile ([Standing](standing.md)) | the turnstile's homes ([11](../spec/11-homes.md)) |

- **It goes nowhere else**, not even to its author's homes
  ([11 §3](../spec/11-homes.md#3-publishing)): only those in `to` can do
  anything with it. For several relays, make one for each.
- **Clients MUST NOT send it to the homes of whoever is reported** unless the
  user asks: they may run them, and would learn who reported them.
- **Leave out of `to` whoever is reported**, such as a moderator. If nobody is
  left, there's nobody to report it to there.
- Without an `operator`, or if the relay refuses it, show the relay's `contact`
  instead.
- Only a space's writers and moderators can publish in it. A `reader` can report
  to the relay's operator, who can read the space anyway.

## Writing

- **The slot MUST be random**
  ([Storage and slots](design.md#storage-and-slots)), and tell nothing of the
  subject. Deletions are public ([04 §5](../spec/04-versions.md#5-deletion)), so
  a slot made from the subject would tell everyone who was reported, once the
  report is taken back.
- To add to a report, edit it.
- **Clients MUST say who will read it, and that they'll see who sent it**,
  before it's sent. They SHOULD offer to mute the person or thread as well.
- Clients SHOULD put in `refs` the version the user saw, by its `id`.
- `content` SHOULD NOT repeat what is reported, least of all links to pictures of
  abuse.

## Acting on it

- **What to do is for whoever reads it.** An operator can refuse or stop serving
  a record on their relay, and a moderator can take it out of the space
  ([12 §4](../spec/12-spaces.md#4-removal)). Neither reaches other relays. A
  turnstile can change someone's standing, in the apps that go by it.
- **Count people, not records,** with `distinct`
  ([08 §11](../spec/08-queries.md#11-counts)). One author may have several reports of
  one thing.
- **Relays SHOULD NOT hide anything for the number of reports alone.** Identities
  cost little, so anyone can make as many as it takes.
- **A report is its author's claim.** Look at the subject itself, in the
  version `refs` names if the relay still has it.
- Don't tell the person reported who did it.
- **A relay that wants reports** names an `operator`, and has a rule that takes
  this kind ([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)). It can
  ask for work or a challenge, as for any record, but SHOULD ask little: people
  give up.

## What it doesn't hide

- The relay reads it, whoever it's to.
- Everyone in `to` sees who else is.
- If it's deleted, the deletion shows everyone that its author had made a report,
  and when it was taken back, but not of what.

## Queries

Each is authenticated as whoever asks, who has to be one of its readers
([08 §12](../spec/08-queries.md#12-readers)):

| Finds | Query |
| --- | --- |
| Reports to an operator or a turnstile | `{"kind": <report>, "body.to": <me>}` |
| Reports to a moderator, in all their spaces | the same with `"space": {"$exists": true}` |
| All those of one thing | either with `"body.subject": <its URI>` |
| Those of one sort | either with `"body.reason": "scam"` |
| One's own | `{"kind": <report>, "author": <me>}` |

A subscription ([08 §10](../spec/08-queries.md#10-subscriptions)) or a push
registration ([14](../spec/14-push.md)) with the first tells an operator as they
come.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "report",
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
  "readers": ["author", "body.to"],
  "body": {
    "type": "object",
    "fields": {
      "to": { "type": "array", "of": { "type": "identity" }, "min": 1, "max": 16, "unique": true, "index": ["exact"] },
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "reason": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*", "index": ["exact"] },
      "content": { "type": "string", "max": 10000 },
      "refs": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "uri": { "type": "url", "max": 2048 },
            "id": { "type": "id" },
            "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true },
            "protocol": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }
          },
          "required": ["uri"]
        },
        "max": 64
      }
    },
    "required": ["to", "subject", "reason"]
  }
}
```
