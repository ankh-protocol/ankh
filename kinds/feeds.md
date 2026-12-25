# Feeds and notifications

**TL;DR:** each is one query over the social kinds.

## A home feed

Posts and reposts by those someone follows
([06 §8](../spec/06-queries.md#8-joins)), with what was reposted or quoted,
the profiles of everyone who wrote any of it, and the reader's own reactions
to it ([06 §9](../spec/06-queries.md#9-includes)):

```json query
{ "where": {
    "kind": { "$in": ["<post>", "<repost>"] },
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>" }, "$select": "slot" } } },
  "limit": 20,
  "include": [
    { "where": { "meta.uri": { "$in": { "$select": "body.subject" } } } },
    { "where": { "meta.uri": { "$in": { "$select": "body.quote" } } } },
    { "where": { "kind": "<profile>", "slot": "", "author": { "$in": { "$select": "author" } } } },
    { "where": { "kind": "<reaction>", "author": "<me>", "body.subject": { "$in": { "$select": "meta.uri" } } } }
  ] }
```

- Private follows ([Follow](follow.md)) are only in a feed that asks for them: an
  `$or` of two conditions on `author`, the second's subquery naming their
  `space`.
- **In a space**, filters name it, in subqueries and includes too. For
  profiles, include the public ones as well, for members who have none there
  ([In a space](profile.md#in-a-space)).
- What several people reposted comes once for each. Clients SHOULD show it
  once.

## Notifications

What mentions the reader, whatever its kind, and follows of them, on each of
the reader's homes ([09 §4](../spec/09-homes.md#4-reading)):

```json query
{ "where": { "$or": [{ "body.mentions": "<me>" }, { "kind": "<follow>", "slot": "<me>" }] } }
```

Mentions are their authors' claims, so clients SHOULD check that a comment,
reaction or repost is of something of the reader's before saying so.

**As push notifications**, an app registers the same with each home
([14 §1.1](../spec/14-push.md#11-registering)), and for new private
conversations, which start with a wrap ([Room](room.md)). As every push is shown, the queries leave out what
the reader wouldn't want to see, such as their own:

```json push-queries
{ "mentions": { "where": { "body.mentions": "<me>", "author": { "$ne": "<me>" } } },
  "follows": { "where": { "kind": "<follow>", "slot": "<me>" } },
  "rooms": { "where": { "kind": "<wrap>", "body.to": "<me>", "body.kind": "<room>" } } }
```

What is said in rooms is registered for apart from these
([Push notifications](room.md#push-notifications)).
