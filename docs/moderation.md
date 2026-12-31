# Moderation

How to build an app for a community, which shows only what people it has let in
write. A **turnstile**, a program of yours, lets them in, however you like, and
publishes each one's **standing**. The app then asks relays only for what people
of the right standing wrote.

You need no relay of your own:

1. Someone opens your app, which finds that they have no standing.
2. It sends them to the turnstile, which asks of them whatever you decide.
3. They pass. The turnstile publishes a [Standing](../kinds/standing.md): this
   identity is a `member`.
4. Every query of your app names the turnstile. What they write now shows,
   and what strangers write still doesn't.

Their posts aren't moved, copied or approved one by one. They stay on the
author's homes and any other relay, where another app can go by another turnstile,
and show the same people differently.

In this guide, `<turnstile>` stands for the turnstile's identity, and `<me>` for
the user's.

## Is it what you need?

| To | Use |
| --- | --- |
| Choose whose public posts your app shows | A turnstile: this guide |
| Keep what people write from everyone else | A [Room](../kinds/room.md), of up to 64 people ([Direct messages](messages.md)) |
| Choose what your own relay takes | Its rules and challenges ([10](../spec/10-policy.md)) |
| Let users hide people for themselves | [Mute](../kinds/mute.md), which works beside a turnstile |

## 1. Make the turnstile an identity

Give it one of its own ([01 §1](../spec/01-keys.md#1-the-identity)), for this app
alone, and build that identity into the app. It's what your community trusts, and
it can't be replaced, so keep its root offline.

The program gets a signing key that can do little but its work
([01 §4.1](../spec/01-keys.md#41-limited-keys)):

```json signing-key.body.allow
[{ "kind": "<standing>" }, { "kind": "<deletion>" }]
```

The second is to forget someone who asks ([§5](#5-moderate)). It also lets the program delete
anything else that the turnstile publishes, so leave it out if the root is to do that.

If the server is broken into, the root revokes that key and issues another
([01 §8.1](../spec/01-keys.md#81-undoing-what-a-stolen-key-did) says how it
undoes what a thief did with the old one). The app needn't change.

## 2. Choose the standings

They're words of your own. Start with few:

| Standing | Your app might |
| --- | --- |
| `member` | show their comments and reactions |
| `trusted` | show their posts as well |
| `suspended` | show nothing of theirs, and tell them why |
| none | show them the turnstile |

**Name those you let through, never those you leave out.** With
`{"$ne": "suspended"}`, a word you add later is let through before you've thought
about it.

## 3. Build the turnstile

It's an ordinary web service. It does three things.

### Learn who is asking

The app sends a request with the user's `auth` record
([09](../spec/09-authentication.md)), which their signer signs:

```http
POST /enter HTTP/2
Host: turnstile.example
Authorization: Ankh eyJpZCI6ImJhZmty…
```

The turnstile checks it ([09 §3](../spec/09-authentication.md#3-what-a-service-checks)),
and answers with the URL of a page for the app to open, made for that identity
and impossible to guess.

- **Give standing only to the identity that signed in**, never to one that was
  typed or sent beside it. Otherwise anyone could pass for anyone else.
- **Say on the page whom it's for.** Someone could send their own page to another
  person, who would pass it for them.
- Say that their standing will be public, as it shows that they use the app.

It needn't be a website. A bot that people write to in a [Room](../kinds/room.md)
knows who they are too, as each [Message](../kinds/message.md) is signed.

### Decide

This part is yours, and can be anything. For example:

- a captcha, or a page of rules to agree to
- an invite code, or a member who vouches for them
- a question that only your community can answer
- a payment, or an account you already know, such as a school's or a shop's
- a [Linked account](../kinds/linked-account.md) elsewhere that is old enough
- a person, who reads what they wrote and says yes

**One person can have many identities**, and each can try. How much spam gets
through depends on what a pass costs whoever wants a thousand of them.

### Publish their standing

```json record
{
  "author": "did:key:uoCQQb8w…k2lQ",
  "kind": "<standing>",
  "slot": "bafkreic7z…3hqa",
  "published": "2026-12-27T10:00:00.000Z",
  "updated": "2026-12-27T10:00:00.000Z",
  "body": {
    "place": "did:key:uoCQQb8w…k2lQ",
    "subject": "did:key:uoCQVf6g…tppw",
    "standing": "member"
  },
  …
}
```

`place` is where the standing counts. Here that's the turnstile's own identity, for all that goes by it. If
some of your members may be let in to one part of the app and not another, each part gets a `place` of its
own ([Standing](../kinds/standing.md#fields)).

**Send it to every relay your app reads feeds from**, as a relay can only go by
the standings it has. Keep trying one that doesn't answer. On one that has none,
your app is empty; on one that missed some, those people are missing.

- Choose relays whose rules take the kind and keep it `"forever"`
  ([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)). One that drops it
  shuts everyone out.
- To add a relay, publish all the standings there first.
- With `expires`, people have to come back now and then. Without it, a standing
  lasts until you change it.

The app hears of it by a subscription
([08 §10](../spec/08-queries.md#10-subscriptions)) to the user's own standing, so
the turnstile needn't call it back:

```json query
{ "where": { "kind": "<standing>", "author": "<turnstile>", "body.place": "<turnstile>", "body.subject": "<me>" } }
```

Until then, tell the user that others in the app don't see what they write.
Once they're in, what they wrote before shows too.

## 4. Show only those let in

One condition on `author` does it, with a subquery
([08 §8](../spec/08-queries.md#8-joins)) for everyone with a standing you let
through:

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": {
      "$from": { "kind": "<standing>", "author": "<turnstile>", "body.place": "<turnstile>", "body.standing": { "$in": ["member", "trusted"] } },
      "$select": "body.subject" } } } }
```

**Never leave out the turnstile's `author`.** Anyone can publish a standing for
themselves. Nor `body.place`, or whoever is let in anywhere is let in everywhere.

Put it in every query of the app: feeds, search, topics, profiles, threads.
Members write in other apps too, so narrow the rest as you like, by kind or by
`topics`. Where standings differ in what they may do, each kind gets a condition
of its own:

```json query
{ "where": { "$or": [
    { "kind": "<post>", "author": { "$in": {
      "$from": { "kind": "<standing>", "author": "<turnstile>", "body.place": "<turnstile>", "body.standing": "trusted" }, "$select": "body.subject" } } },
    { "kind": "<comment>", "author": { "$in": {
      "$from": { "kind": "<standing>", "author": "<turnstile>", "body.place": "<turnstile>", "body.standing": { "$in": ["member", "trusted"] } }, "$select": "body.subject" } } } ] } }
```

**Count the same way.** Likes from a thousand new identities then count for
nothing ([08 §11](../spec/08-queries.md#11-counts)):

```json count-query
{ "where": {
    "kind": "<reaction>",
    "body.subject": "ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x",
    "author": { "$in": {
      "$from": { "kind": "<standing>", "author": "<turnstile>", "body.place": "<turnstile>", "body.standing": { "$in": ["member", "trusted"] } },
      "$select": "body.subject" } } } }
```

### What members repost and quote

A member can repost or quote a stranger, and an include
([08 §9](../spec/08-queries.md#9-includes)) then brings the stranger's post in.
So ask for the standings of everyone who wrote any of it, after the includes that
find it:

```json query
{ "where": {
    "kind": { "$in": ["<post>", "<repost>"] },
    "author": { "$in": {
      "$from": { "kind": "<standing>", "author": "<turnstile>", "body.place": "<turnstile>", "body.standing": { "$in": ["member", "trusted"] } },
      "$select": "body.subject" } } },
  "limit": 20,
  "include": [
    { "where": { "meta.uri": { "$in": { "$select": "body.subject" } } } },
    { "where": { "meta.uri": { "$in": { "$select": "body.quote" } } } },
    { "where": { "kind": "<profile>", "slot": "", "author": { "$in": { "$select": "author" } } } },
    { "where": { "kind": "<standing>", "author": "<turnstile>", "body.place": "<turnstile>", "body.subject": { "$in": { "$select": "author" } } } }
  ] }
```

The app hides whatever is by someone whose standing isn't in `included`, or isn't
one it lets through. That also checks the relay: a standing is signed, so a relay
can't slip a stranger into the page.

### What comes from other relays

The user's homes, where their notifications are
([11 §4](../spec/11-homes.md#4-reading)), and the homes of other people don't have
your standings. The query above finds nothing there. Ask them without the
condition on `author`, then ask a relay that has the standings about whoever wrote
what came:

```json query
{ "where": {
    "kind": "<standing>", "author": "<turnstile>", "body.place": "<turnstile>",
    "body.subject": { "$in": ["did:key:uoCQVf6g…tppw", "did:key:uoCQ1CJy…dKsw"] } },
  "limit": 100 }
```

Do the same for what someone opens by a link. Private messages are for the app to
check too, once it has opened them, as relays can't tell who wrote them.

### Open streams

A subscription goes by standings as they change, but only for what comes later
([08 §8](../spec/08-queries.md#8-joins) rule 5). It doesn't bring what a new
member wrote before, or take back what a suspended one did. Ask again when the
user comes back to a feed.

### Over 10,000 members

A relay refuses a subquery that finds more than its `maxSubqueryValues`, which is
at least 10,000 for all of a query's subqueries together
([10 §1.2](../spec/10-policy.md#12-limits)). It never leaves some out. Before you
get there:

- Read from relays whose information document has a higher limit; or
- Leave out the condition on `author`, keep the include for standings, and have
  the app hide the rest. That works for any number of members, but pages come with
  gaps, so ask for more of them.

## 5. Moderate

**To change someone's standing**, publish a new version of their record. Every
query goes by it as soon as its relay has it, for all they ever wrote.

| To | Publish |
| --- | --- |
| Promote someone | `trusted` |
| Suspend someone | `suspended` |
| Hide one post of theirs | `excluded`, with the post's URI as `subject` ([below](#hide-one-post)) |
| Suspend them for a week | `suspended`, and schedule the `member` that replaces it ([07 §7](../spec/07-relays.md#7-scheduled-records)) |
| Forget someone who asks | a deletion of the record ([04 §5](../spec/04-versions.md#5-deletion)) |

- **Don't use `expires` to end a suspension.** They would be left with no standing,
  not with the one they had.
- Forgetting them lets them try again. If they shouldn't, the turnstile has to
  remember that itself.
- A suspension is public. A mild word is kinder, and says enough. Keep the reasons
  in the turnstile, and tell the person themselves.

**Reports.** The app can send a [Report](../kinds/report.md) `to` the turnstile, on
its homes, where only the turnstile, whoever sent it and the relay can read it. To
read them, or to schedule anything, the turnstile signs in to the relay, so its
key's `allow` needs that too:

```json signing-key.body.allow
[{ "kind": "<standing>" }, { "kind": "<deletion>" }, { "kind": "<auth>", "body.url": "https://relay.example.com/" }]
```

**Moderators** needn't hold a key of the turnstile's. Let them sign in to it as
themselves, as members do, and have it publish what they decide. It then knows who
did what, and you can let one go without revoking anything.

### Hide one post

A standing can be of a record too, so its author stays, and one thing they wrote goes. Beside the
condition on `author`, another leaves out what is `excluded`:

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": {
      "$from": { "kind": "<standing>", "author": "<turnstile>", "body.place": "<turnstile>", "body.standing": { "$in": ["member", "trusted"] } },
      "$select": "body.subject" } },
    "meta.uri": { "$nin": {
      "$from": { "kind": "<standing>", "author": "<turnstile>", "body.place": "<turnstile>", "body.standing": "excluded" },
      "$select": "body.subject" } } } }
```

To show only what someone has read and approved, do the opposite: a word such as `approved` for each
record, and `$in`.

## 6. Go by others' turnstiles

A turnstile is only an identity, so an app can go by several. People let in by
either of two:

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": {
      "$from": { "kind": "<standing>", "author": { "$in": ["<turnstile>", "<another>"] }, "body.place": { "$in": ["<turnstile>", "<another>"] }, "body.standing": "member" },
      "$select": "body.subject" } } } }
```

Or your own members, but for those another community has suspended:

```json query
{ "where": {
    "kind": "<post>",
    "author": {
      "$in": { "$from": { "kind": "<standing>", "author": "<turnstile>", "body.place": "<turnstile>", "body.standing": "member" }, "$select": "body.subject" },
      "$nin": { "$from": { "kind": "<standing>", "author": "<another>", "body.place": "<another>", "body.standing": "suspended" }, "$select": "body.subject" } } } }
```

Each turnstile has words of its own, so ask what another's mean. Its standings have
to be on the relays you read, too. Anyone may publish them there, as they're signed.

## What it doesn't do

- **It removes nothing.** What a suspended member wrote is still public, and other
  apps may show it. Only its author, or a relay for itself, can take it away.
- **It hides nobody from anyone.** Strangers can read what your members write, and
  answer it. Your app just doesn't show the answers.
- **It doesn't make them who they say.** A standing says that an identity passed,
  and nothing else.
