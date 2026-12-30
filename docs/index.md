# Index

Where each word, kind, error and limit is defined, and each member of records,
definitions and queries. Fields that many kinds
share, such as `mentions`, are in [Shared fields](../kinds/fields.md), and those of a
file in [Media and emoji](../kinds/media.md).

## Words

| Word | Is | Defined in |
| --- | --- | --- |
| Address | Where an addressable record's versions are | [04 §1](../spec/04-versions.md#1-addresses-and-versions) |
| Addressable | Of a record: can be edited | [02 §2](../spec/02-records.md#2-the-envelope) |
| Challenge | What a relay asks before it takes a request | [10 §2](../spec/10-policy.md#2-challenges) |
| Current version | Which of an address's versions counts | [04 §1](../spec/04-versions.md#1-addresses-and-versions) |
| Definition | What a kind says of its records | [03](../spec/03-definitions.md) |
| Facet | A range of text that is a link, a mention or styled | [Facets](../kinds/fields.md#facets) |
| Gateway | What passes relays' pushes on to Apple and Google | [13 §5](../spec/13-push.md#5-gateways) |
| Home | A relay that holds all someone publishes | [11](../spec/11-homes.md) |
| Identity | A DID with a root key in it | [01 §1](../spec/01-keys.md#1-the-identity) |
| Key record | What issues, changes and revokes a signing key | [01 §4](../spec/01-keys.md#4-key-records) |
| Limited key | One that may sign only some records | [01 §4.1](../spec/01-keys.md#41-limited-keys) |
| Locator | Where relays keep what is said in a room | [The secret](../kinds/room.md#the-secret) |
| Name of a key | The CID by which records name it | [01 §4](../spec/01-keys.md#4-key-records) |
| Markdown | What the text of articles, issues and some others is written in | [Markdown](../kinds/fields.md#markdown) |
| Nobody | `did:null:null`, the author of unsigned records | [01 §1.1](../spec/01-keys.md#11-nobody) |
| Operation | Something a service does, which a token can be limited to | [09 §8](../spec/09-authentication.md#8-operations) |
| Readers | The only ones relays serve a record to | [08 §12](../spec/08-queries.md#12-readers) |
| Registration | What an app is pushed, and where | [13 §1](../spec/13-push.md#1-registrations) |
| Regular | Of a record: never changes | [02 §2](../spec/02-records.md#2-the-envelope) |
| Room | A private conversation of up to 64 people | [Room](../kinds/room.md) |
| Root key | What signs the identity's other keys, and is the identity | [01 §2](../spec/01-keys.md#2-keys) |
| Rule | Which records a relay takes, and on what terms | [10 §1.1](../spec/10-policy.md#11-which-records-it-takes) |
| Scheduled | Of a record: held by a relay until its time comes | [07 §7](../spec/07-relays.md#7-scheduled-records) |
| Secret | An identity's seed, as text or as a picture | [01 §10.1](../spec/01-keys.md#101-as-text), [The secret ankh](secret-ankh.md) |
| Seed | The 24 bytes that an identity's root and encryption keys are made from | [01 §10](../spec/01-keys.md#10-the-seed) |
| Signer | What holds someone's keys and signs for apps | [12](../spec/12-signers.md) |
| Subscription | A query that stays open | [08 §10](../spec/08-queries.md#10-subscriptions) |
| Target | Where to push, and the keys for it | [13 §2](../spec/13-push.md#2-targets) |
| Unresolved, unsupported, invalid | Why a record can't be accepted | [02 §8](../spec/02-records.md#8-validation) |
| Unlisted | Of a record: found only by who knows a value in it | [08 §12.1](../spec/08-queries.md#121-unlisted-records) |
| Work | Computing done for one record, proved by its `work`, and counted in bits | [02 §7](../spec/02-records.md#7-proof-of-work) |

## In a record

The envelope, the same for every kind ([02 §2](../spec/02-records.md#2-the-envelope)).

| Name | Is | Defined in |
| --- | --- | --- |
| `author` | Whose record it is | [02 §2.2](../spec/02-records.md#22-author) |
| `body` | What it says, as its kind defines | [02 §3](../spec/02-records.md#3-the-body) |
| `client` | The app that made it | [02 §2.9](../spec/02-records.md#29-client) |
| `expires` | When it ends | [02 §2.8](../spec/02-records.md#28-expires) |
| `id` | Its hash | [02 §2.1](../spec/02-records.md#21-id) |
| `key` | The name of the key that signed it | [02 §2.3](../spec/02-records.md#23-key) |
| `kind` | The hash of its definition | [02 §2.4](../spec/02-records.md#24-kind) |
| `published` | When it was first published | [02 §2.6](../spec/02-records.md#26-published) |
| `sig` | The signature of its id | [02 §2.12](../spec/02-records.md#212-sig) |
| `slot` | Which of its author's records of the kind it is | [02 §2.5](../spec/02-records.md#25-slot) |
| `source` | What it's a copy of | [02 §2.10](../spec/02-records.md#210-source) |
| `updated` | When this version was made | [02 §2.7](../spec/02-records.md#27-updated) |
| `work` | Proofs of work done on it, by algorithm | [02 §2.11](../spec/02-records.md#211-work) |

## In `meta`

What a relay knows about a record ([02 §4](../spec/02-records.md#4-meta)).

| Name | Is | Defined in |
| --- | --- | --- |
| `meta.bytes` | Its size | [02 §4.4](../spec/02-records.md#44-metabytes) |
| `meta.deletes` | What it deletes | [02 §4.6](../spec/02-records.md#46-metadeletes) |
| `meta.received` | When the relay stored it | [02 §4.3](../spec/02-records.md#43-metareceived) |
| `meta.score` | How well it matches a text search | [02 §4.7](../spec/02-records.md#47-metascore) |
| `meta.seq` | Its place in the order the relay stored records | [02 §4.2](../spec/02-records.md#42-metaseq) |
| `meta.uri` | The record's one URI | [02 §4.1](../spec/02-records.md#41-metauri) |
| `meta.work` | Its proof of work, in bits by algorithm, from the proofs a relay has | [02 §4.5](../spec/02-records.md#45-metawork) |

## In a definition

What a kind says of its records ([03 §3](../spec/03-definitions.md#3-members)).

| Name | Is | Defined in |
| --- | --- | --- |
| `body` | Their fields | [03 §3.3](../spec/03-definitions.md#33-body) |
| `deleters` | Who may delete them | [03 §3.6](../spec/03-definitions.md#36-deleters) |
| `expires` | Whether they expire | [03 §3.5](../spec/03-definitions.md#35-expires-and-maxlifetime) |
| `key` | Which key signs them: a signing key, the root, or none | [03 §3.11](../spec/03-definitions.md#311-key) |
| `maxLifetime` | How long they last at most | [03 §3.5](../spec/03-definitions.md#35-expires-and-maxlifetime) |
| `name` | The kind's name, for people | [03 §3.1](../spec/03-definitions.md#31-name) |
| `publish` | What relays do with one: keep it, pass it on or refuse it | [03 §3.9](../spec/03-definitions.md#39-publish) |
| `readers` | Who may read them | [03 §3.7](../spec/03-definitions.md#37-readers) |
| `scope` | What signers ask about | [03 §3.10](../spec/03-definitions.md#310-scope) |
| `slot` | That they can be edited, and what there can be only one of | [03 §3.2](../spec/03-definitions.md#32-slot) |
| `types` | Types used more than once | [03 §3.4](../spec/03-definitions.md#34-types) |
| `unlisted` | What one must know to find them | [03 §3.8](../spec/03-definitions.md#38-unlisted) |

## Types

What a field may hold ([03 §5](../spec/03-definitions.md#5-types)).

| Name | Is | Defined in |
| --- | --- | --- |
| `address` | The `ankh:` URI of an addressable record | [03 §5.7](../spec/03-definitions.md#57-address) |
| `array` | Elements of one type | [03 §5.12](../spec/03-definitions.md#512-array) |
| `base64url` | Bytes | [03 §5.11](../spec/03-definitions.md#511-base64url) |
| `boolean` | `true` or `false` | [03 §5.3](../spec/03-definitions.md#53-boolean) |
| `cid` | Any CID | [03 §5.8](../spec/03-definitions.md#58-cid) |
| `ciphertext` | Something encrypted, its type in it | [03 §5.18](../spec/03-definitions.md#518-ciphertext) |
| `encrypted` | A value only the record's author can open | [03 §5.19](../spec/03-definitions.md#519-encrypted) |
| `filter` | A query's `where` | [03 §5.17](../spec/03-definitions.md#517-filter) |
| `id` | A record's id | [03 §5.6](../spec/03-definitions.md#56-id) |
| `identity` | A DID | [03 §5.5](../spec/03-definitions.md#55-identity) |
| `integer` | A whole number from 0 | [03 §5.2](../spec/03-definitions.md#52-integer) |
| `key` | A key, its type in it | [03 §5.9](../spec/03-definitions.md#59-key) |
| `map` | Any members, of one type | [03 §5.14](../spec/03-definitions.md#514-map) |
| `object` | Members it names | [03 §5.13](../spec/03-definitions.md#513-object) |
| `ref` | A type from `types` | [03 §5.15](../spec/03-definitions.md#515-ref) |
| `sealed` | A signed record only one identity can open | [03 §5.20](../spec/03-definitions.md#520-sealed) |
| `string` | Text | [03 §5.1](../spec/03-definitions.md#51-string) |
| `timestamp` | A time, in UTC | [03 §5.4](../spec/03-definitions.md#54-timestamp) |
| `union` | One of several objects | [03 §5.16](../spec/03-definitions.md#516-union) |
| `url` | An absolute URL or URI | [03 §5.10](../spec/03-definitions.md#510-url) |

## On a type

What a type takes besides `type` ([03 §5](../spec/03-definitions.md#5-types)).

| Name | Is | Defined in |
| --- | --- | --- |
| `deletes` | Publishing the record deletes what this names | [03 §6.2](../spec/03-definitions.md#62-deletes) |
| `fields` | An object's members | [03 §5.13](../spec/03-definitions.md#513-object) |
| `from` | What a slot is made from | [03 §3.2](../spec/03-definitions.md#32-slot) |
| `index` | How relays index it: `exact`, `text`, `prefix`, `sort` | [03 §7](../spec/03-definitions.md#7-indexes) |
| `key` | Where the name of the key that opens it is | [03 §5.19](../spec/03-definitions.md#519-encrypted) |
| `kind` | Where the kind of the sealed record is | [03 §5.20](../spec/03-definitions.md#520-sealed) |
| `max` | The most, or the longest | [03 §5](../spec/03-definitions.md#5-types) |
| `min` | The least, or the shortest | [03 §5](../spec/03-definitions.md#5-types) |
| `of` | The type of what is in it | [03 §5.12](../spec/03-definitions.md#512-array) |
| `open` | Members or variants it does not name are allowed | [03 §5.13](../spec/03-definitions.md#513-object) |
| `pattern` | What the whole string must match | [03 §5.1](../spec/03-definitions.md#51-string) |
| `ratchet` | Values that only move forward | [03 §6.1](../spec/03-definitions.md#61-ratchet) |
| `required` | The members an object must have | [03 §5.13](../spec/03-definitions.md#513-object) |
| `requiredAny` | Groups of which it must have one | [03 §5.13](../spec/03-definitions.md#513-object) |
| `role` | What a key is for | [03 §5.9](../spec/03-definitions.md#59-key) |
| `to` | The type a `ref` is, or whom a field is sealed to | [03 §5.15](../spec/03-definitions.md#515-ref), [03 §5.20](../spec/03-definitions.md#520-sealed) |
| `unique` | No two elements are the same | [03 §5.12](../spec/03-definitions.md#512-array) |
| `values` | The only values allowed | [03 §5.1](../spec/03-definitions.md#51-string) |
| `variants` | The objects a union may be | [03 §5.16](../spec/03-definitions.md#516-union) |

## In a query

[08 §1](../spec/08-queries.md#1-a-query).

| Name | Is | Defined in |
| --- | --- | --- |
| `accept` | The forms the client can use | [08 §7](../spec/08-queries.md#7-accept) |
| `distinct` | Only one record of each author, or a count of authors | [08 §5.1](../spec/08-queries.md#51-one-of-each-author), [08 §11](../spec/08-queries.md#11-counts) |
| `fields` | Which parts to send, and which `meta` | [08 §6](../spec/08-queries.md#6-fields) |
| `include` | Records the page's lead to | [08 §9](../spec/08-queries.md#9-includes) |
| `limit` | How many to send | [08 §1](../spec/08-queries.md#1-a-query) |
| `sort` | In what order | [08 §1](../spec/08-queries.md#1-a-query) |
| `versions` | Current ones, or all | [08 §4](../spec/08-queries.md#4-versions) |
| `where` | The filter | [08 §2](../spec/08-queries.md#2-filters) |

## Operators

In filters ([08 §2](../spec/08-queries.md#2-filters)).

| Name | Is | Defined in |
| --- | --- | --- |
| `$all` | Has every value | [08 §2](../spec/08-queries.md#2-filters) |
| `$and` | Matches every filter | [08 §2](../spec/08-queries.md#2-filters) |
| `$elemMatch` | One element matches the filter | [08 §2](../spec/08-queries.md#2-filters) |
| `$eq` | Equals | [08 §2](../spec/08-queries.md#2-filters) |
| `$exists` | Is there, or isn't | [08 §2](../spec/08-queries.md#2-filters) |
| `$from` | The filter of a subquery | [08 §8](../spec/08-queries.md#8-joins) |
| `$gt` | Is greater | [08 §2](../spec/08-queries.md#2-filters) |
| `$gte` | Is greater, or equal | [08 §2](../spec/08-queries.md#2-filters) |
| `$in` | Equals one of several | [08 §2](../spec/08-queries.md#2-filters) |
| `$lt` | Is less | [08 §2](../spec/08-queries.md#2-filters) |
| `$lte` | Is less, or equal | [08 §2](../spec/08-queries.md#2-filters) |
| `$ne` | Doesn't equal | [08 §2](../spec/08-queries.md#2-filters) |
| `$nin` | Equals none of several | [08 §2](../spec/08-queries.md#2-filters) |
| `$not` | Doesn't match the operators | [08 §2](../spec/08-queries.md#2-filters) |
| `$only` | Has values, all among several | [08 §2](../spec/08-queries.md#2-filters) |
| `$or` | Matches one of the filters | [08 §2](../spec/08-queries.md#2-filters) |
| `$prefix` | Has a word that starts so | [08 §2](../spec/08-queries.md#2-filters) |
| `$select` | Which values a subquery or include takes | [08 §8](../spec/08-queries.md#8-joins), [08 §9](../spec/08-queries.md#9-includes) |
| `$text` | Full text search | [08 §3](../spec/08-queries.md#3-full-text) |

## In a request to publish

The body of `POST /records` ([07 §2](../spec/07-relays.md#2-publishing-records)).

| Name | Is | Defined in |
| --- | --- | --- |
| `definitions` | Those the record is checked against | [07 §2](../spec/07-relays.md#2-publishing-records) |
| `record` | The record | [07 §2](../spec/07-relays.md#2-publishing-records) |
| `replaces` | The version it takes the place of | [07 §2.1](../spec/07-relays.md#21-replacing-a-version) |

## In a count

A query to `/count`, and its answer ([08 §11](../spec/08-queries.md#11-counts)).
It has `where`, `versions` and `accept` as any query.

| Name | Is | Defined in |
| --- | --- | --- |
| `approximate` | It's an estimate | [08 §11](../spec/08-queries.md#11-counts) |
| `count` | How many records match, or are in a range | [08 §11](../spec/08-queries.md#11-counts) |
| `fingerprint` | A hash of the ids in a range | [08 §11.1](../spec/08-queries.md#111-splitting-by-time) |
| `from` | When a range starts | [08 §11.1](../spec/08-queries.md#111-splitting-by-time) |
| `ranges` | The count in ranges of time | [08 §11.1](../spec/08-queries.md#111-splitting-by-time) |
| `by` | The path whose values to count one by one; and the counts | [08 §11.2](../spec/08-queries.md#112-for-each-of-several-values) |
| `split` | Into how many ranges | [08 §11.1](../spec/08-queries.md#111-splitting-by-time) |

## Endpoints and headers

Of a relay ([07 §1.2](../spec/07-relays.md#12-endpoints)).

| Name | Is | Defined in |
| --- | --- | --- |
| `/count` | How many records match | [08 §11](../spec/08-queries.md#11-counts) |
| `/files/<kind>.json` | A definition | [07 §4.1](../spec/07-relays.md#41-serving-definitions) |
| `/info` | What the relay takes, asks and allows | [10 §1](../spec/10-policy.md#1-relay-information) |
| `/push`, `/push/<id>` | Push notifications | [13 §1](../spec/13-push.md#1-registrations) |
| `/query` | Records that match, as a page or a stream | [08 §1](../spec/08-queries.md#1-a-query), [08 §10](../spec/08-queries.md#10-subscriptions) |
| `/records` | Publishing | [07 §2](../spec/07-relays.md#2-publishing-records) |
| `/scheduled`, `/scheduled/<id>` | Records to be published later | [07 §7](../spec/07-relays.md#7-scheduled-records) |
| `Ankh-Challenge` | A challenge offered early | [10 §2](../spec/10-policy.md#2-challenges) |
| `Authorization` | Who a request is from | [09 §2](../spec/09-authentication.md#2-the-token) |
| `Link` | Where the schema of an answer is | [07 §1.7](../spec/07-relays.md#17-schemas) |
| `WWW-Authenticate` | What a service asks | [09 §5](../spec/09-authentication.md#5-refusals) |

And of one that stores files ([14 §1](../spec/14-files.md#1-relays-that-store-files)):

| Name | Is | Defined in |
| --- | --- | --- |
| `/files` | The files it keeps for someone | [14 §4](../spec/14-files.md#4-keeping-files-without-sending-them), [14 §5](../spec/14-files.md#5-listing) |
| `/files/<cid>` | A file | [14 §2](../spec/14-files.md#2-reading), [14 §3](../spec/14-files.md#3-uploading), [14 §6](../spec/14-files.md#6-deleting) |
| `/files/<cid>.<ext>` | A file, read as the type its extension says | [14 §2.1](../spec/14-files.md#21-extensions) |

## Errors

A relay's ([07 §1.6](../spec/07-relays.md#16-errors)). A signer's are in [12 §2.2](../spec/12-signers.md#22-errors).

| Name | Is | Defined in |
| --- | --- | --- |
| `auth-required` | Say who you are | [09 §7](../spec/09-authentication.md#7-relays) |
| `blocked` | The author, client or file is blocked | [07 §1.6](../spec/07-relays.md#16-errors), [14 §3](../spec/14-files.md#3-uploading) |
| `challenge-required` | Meet a challenge first | [10 §2](../spec/10-policy.md#2-challenges) |
| `conflict` | The version it replaces isn't the current one | [07 §2.1](../spec/07-relays.md#21-replacing-a-version) |
| `deleted` | It was deleted | [04 §5](../spec/04-versions.md#5-deletion) |
| `expired` | It has ended | [04 §4](../spec/04-versions.md#4-expiration) |
| `failed` | The relay failed | [07 §1.6](../spec/07-relays.md#16-errors) |
| `future` | Its time is too far ahead | [07 §2](../spec/07-relays.md#2-publishing-records), [07 §7.1](../spec/07-relays.md#71-scheduling) |
| `invalid` | Malformed, or against a rule | [02 §8](../spec/02-records.md#8-validation) |
| `key-expired` | Made after the key's `until` | [01 §8](../spec/01-keys.md#8-what-relays-and-clients-do) |
| `key-missing` | Publish the key record first | [07 §3](../spec/07-relays.md#3-keys) |
| `key-revoked` | The key may have leaked | [01 §8](../spec/01-keys.md#8-what-relays-and-clients-do) |
| `not-found` | The relay has no such definition, scheduled record, registration or file | [07 §4.1](../spec/07-relays.md#41-serving-definitions), [07 §7.3](../spec/07-relays.md#73-listing-and-canceling), [13 §1.3](../spec/13-push.md#13-removing), [14 §2](../spec/14-files.md#2-reading) |
| `rate-limited` | Too many requests | [07 §1.6](../spec/07-relays.md#16-errors) |
| `refused` | None of the relay's rules takes it, or a file's type isn't taken | [10 §1.1](../spec/10-policy.md#11-which-records-it-takes), [14 §3](../spec/14-files.md#3-uploading) |
| `restricted` | The identity is not allowed, or its token is for other operations | [10 §1](../spec/10-policy.md#1-relay-information), [09 §8](../spec/09-authentication.md#8-operations) |
| `too-large` | Over a limit | [10 §1.1](../spec/10-policy.md#11-which-records-it-takes), [10 §1.2](../spec/10-policy.md#12-limits), [14 §3](../spec/14-files.md#3-uploading) |
| `unsupported` | A form or query the relay can't do | [08 §13](../spec/08-queries.md#13-what-relays-index) |

## A relay's limits

In `/info` ([10 §1.2](../spec/10-policy.md#12-limits)), at least these.

| Name | Is | Defined in |
| --- | --- | --- |
| `maxConditions` | 100 conditions in a query | [10 §1.2](../spec/10-policy.md#12-limits) |
| `maxDefinitionBytes` | 65,536 bytes of definitions in a request | [07 §2](../spec/07-relays.md#2-publishing-records) |
| `maxIncluded` | 1,000 records included with a page | [08 §9](../spec/08-queries.md#9-includes) |
| `maxIncludes` | 8 includes in a query | [08 §9](../spec/08-queries.md#9-includes) |
| `maxLimit` | 100 records sent | [08 §1](../spec/08-queries.md#1-a-query) |
| `maxPushBytes` | 65,536 bytes of a registration | [13 §1.1](../spec/13-push.md#11-registering) |
| `maxPushQueries` | 10 queries in one | [13 §1.1](../spec/13-push.md#11-registering) |
| `maxQueryBytes` | 4,194,304 bytes of a query's body | [10 §1.2](../spec/10-policy.md#12-limits) |
| `maxQueryValues` | 1,000 values in one `$in` | [10 §1.2](../spec/10-policy.md#12-limits) |
| `maxRegistrations` | 20 for push notifications, of an identity | [13 §1.1](../spec/13-push.md#11-registering) |
| `maxScheduled` | 100 records scheduled, of an identity | [07 §7.1](../spec/07-relays.md#71-scheduling) |
| `maxScheduleDays` | 90 days ahead that one can be | [07 §7.1](../spec/07-relays.md#71-scheduling) |
| `maxSubqueries` | 4 subqueries in a query | [08 §8](../spec/08-queries.md#8-joins) |
| `maxSubqueryValues` | 10,000 values of a query's subqueries | [08 §8](../spec/08-queries.md#8-joins) |
| `maxSubscriptions` | 20 open at once | [08 §10](../spec/08-queries.md#10-subscriptions) |

## Kinds

All of them, with what each is: [All kinds](../kinds/README.md).

| Name | Is | Defined in |
| --- | --- | --- |
| `account-check` | Whether an account is an identity's, as someone found | [Account check](../kinds/account-check.md) |
| `app` | A program people use | [App](../kinds/app.md) |
| `app-release` | One version of an app | [App release](../kinds/app-release.md) |
| `article` | A text with a title, in Markdown | [Article](../kinds/article.md) |
| `auth` | Who a request is from | [09 §1](../spec/09-authentication.md#1-the-auth-record) |
| `badge` | Something to award people | [Badge](../kinds/badge.md) |
| `badge-award` | That someone has earned a badge | [Badge award](../kinds/badge-award.md) |
| `calendar-event` | Something that happens at a time | [Calendar event](../kinds/calendar-event.md) |
| `classified-ad` | Something offered or wanted | [Classified ad](../kinds/classified-ad.md) |
| `comment` | An answer to anything | [Comment](../kinds/comment.md) |
| `connection-message` | A request or answer between programs | [Connection message](../kinds/connection-message.md) |
| `connection-request` | What an app asks for in a pairing URI | [Connection request](../kinds/connection-request.md) |
| `container-image` | What a name and tag of a container's image stand for | [Container image](../kinds/container-image.md) |
| `deletion` | A deletion of records | [04 §5](../spec/04-versions.md#5-deletion) |
| `draft` | A record that isn't finished | [Draft](../kinds/draft.md) |
| `emoji-pack` | Custom emoji to pick from | [Emoji pack](../kinds/emoji-pack.md) |
| `encryption-key` | The key to encrypt to | [06 §1](../spec/06-encryption.md#1-encryption-keys) |
| `erasure` | A deletion of all an identity published | [04 §5.1](../spec/04-versions.md#51-deleting-everything) |
| `follow` | Whom or what someone follows, on Ankh or elsewhere | [Follow](../kinds/follow.md) |
| `fundraiser` | What someone is raising money for | [Fundraiser](../kinds/fundraiser.md) |
| `highlight` | A passage that someone picked out of something | [Highlight](../kinds/highlight.md) |
| `homes` | The relays that hold all someone publishes | [11 §1](../spec/11-homes.md#1-the-homes-record) |
| `issue-status` | What became of an issue or a pull request | [Issue status](../kinds/issue-status.md) |
| `issue` | Something to do or discuss about a repository | [Issue](../kinds/issue.md) |
| `known-accounts` | Whose accounts were checked, to tell when they change | [Known accounts](../kinds/known-accounts.md) |
| `label` | What someone says of a person, a record or anything else | [Label](../kinds/label.md) |
| `linked-account` | An account elsewhere | [Linked account](../kinds/linked-account.md) |
| `list` | A list of people, records or anything else | [List](../kinds/list.md) |
| `list-item` | One thing on a list | [List item](../kinds/list-item.md) |
| `live-chat-message` | Something said in the chat beside a live stream | [Live chat message](../kinds/live-chat-message.md) |
| `live-stream` | Something shown as it happens | [Live stream](../kinds/live-stream.md) |
| `message` | Something said in a private conversation | [Message](../kinds/message.md) |
| `message-reaction` | Someone's reactions to one message | [Message reaction](../kinds/message-reaction.md) |
| `music-track` | A song, or another piece of music | [Music track](../kinds/music-track.md) |
| `mute` | A person or thread someone wants to see no more of | [Mute](../kinds/mute.md) |
| `muted-words` | Words and topics someone wants to see no more of | [Muted words](../kinds/muted-words.md) |
| `payment-methods` | How to pay someone | [Payment methods](../kinds/payment-methods.md) |
| `podcast` | A show with episodes | [Podcast](../kinds/podcast.md) |
| `podcast-episode` | One episode of a podcast | [Podcast episode](../kinds/podcast-episode.md) |
| `poll` | A question with answers to choose from | [Poll](../kinds/poll.md) |
| `poll-vote` | What someone chose in a poll | [Poll vote](../kinds/poll-vote.md) |
| `post` | Something said | [Post](../kinds/post.md) |
| `private-bookmark` | Something someone wants to find again | [Private bookmark](../kinds/private-bookmark.md) |
| `private-follow` | Whom or what someone follows, known only to them | [Private follow](../kinds/private-follow.md) |
| `profile` | Who an identity is | [Profile](../kinds/profile.md) |
| `publication` | A book, an issue of a magazine, or another work with pages | [Publication](../kinds/publication.md) |
| `pull-request` | Commits for a repository to take | [Pull request](../kinds/pull-request.md) |
| `quick-reactions` | The reactions someone wants at hand, encrypted | [Quick reactions](../kinds/quick-reactions.md) |
| `reaction` | Someone's reactions to one thing | [Reaction](../kinds/reaction.md) |
| `report` | A request to look at something | [Report](../kinds/report.md) |
| `repository` | A Git repository | [Repository](../kinds/repository.md) |
| `repository-state` | Where a repository's branches are, and its packs | [Repository state](../kinds/repository-state.md) |
| `repost` | Something passed on | [Repost](../kinds/repost.md) |
| `review` | What someone thinks of a thing, with a rating if they like | [Review](../kinds/review.md) |
| `room` | A private conversation, and its secret | [Room](../kinds/room.md) |
| `room-record` | What relays see of a room | [Room record](../kinds/room-record.md) |
| `rsvp` | Whether someone is coming to an event | [RSVP](../kinds/rsvp.md) |
| `signing-key` | A signing key | [01 §4](../spec/01-keys.md#4-key-records) |
| `site` | A website | [Site](../kinds/site.md) |
| `standing` | What someone is in an app or a community | [Standing](../kinds/standing.md) |
| `tip` | That its author paid someone | [Tip](../kinds/tip.md) |
| `tip-receipt` | That a tip arrived | [Tip receipt](../kinds/tip-receipt.md) |
| `topic-follow` | A topic someone wants to read about, known to them and their relays | [Topic follow](../kinds/topic-follow.md) |
| `torrent` | Files that people share by BitTorrent | [Torrent](../kinds/torrent.md) |
| `user-status` | What someone is doing now, until it ends | [User status](../kinds/user-status.md) |
| `wrap` | A record sealed to one reader | [Wrap](../kinds/wrap.md) |

## Signers' methods

[12 §3](../spec/12-signers.md#3-methods).

| Name | Is | Defined in |
| --- | --- | --- |
| `connect` | Asks for an identity | [12 §3.1](../spec/12-signers.md#31-connect) |
| `decrypt` | Opens a record's encrypted and sealed fields | [12 §3.4](../spec/12-signers.md#34-decrypt) |
| `derive` | Gives a secret of the app's own | [12 §3.5](../spec/12-signers.md#35-derive) |
| `disconnect` | Lets go of an identity | [12 §3.2](../spec/12-signers.md#32-disconnect) |
| `issue` | Makes a key | [12 §3.6](../spec/12-signers.md#36-issue) |
| `nostr-key` | Gives the identity's Nostr key | [12 §3.8](../spec/12-signers.md#38-nostr-key) |
| `nostr-nip04-decrypt` | Decrypts by NIP-04 | [12 §3.13](../spec/12-signers.md#313-nostr-nip04-decrypt) |
| `nostr-nip04-encrypt` | Encrypts by NIP-04 | [12 §3.12](../spec/12-signers.md#312-nostr-nip04-encrypt) |
| `nostr-nip44-decrypt` | Decrypts by NIP-44 | [12 §3.11](../spec/12-signers.md#311-nostr-nip44-decrypt) |
| `nostr-nip44-encrypt` | Encrypts by NIP-44 | [12 §3.10](../spec/12-signers.md#310-nostr-nip44-encrypt) |
| `nostr-sign` | Signs a Nostr event | [12 §3.9](../spec/12-signers.md#39-nostr-sign) |
| `revoke` | Revokes a key | [12 §3.7](../spec/12-signers.md#37-revoke) |
| `sign` | Signs a record | [12 §3.3](../spec/12-signers.md#33-sign) |
