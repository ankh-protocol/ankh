import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { b32, b64u, cidOf } from '../src/codec.ts';
import {
  AUTH_KIND,
  checkDefinition,
  checkValue,
  DEFINITION_SCHEMA,
  DELETION_KIND,
  ENCRYPTION_KEY_KIND,
  indexOf,
  SIGNING_KEY_KIND,
  kindOf,
  COMMENT_DEFINITION,
  COMMENT_KIND,
  POST_DEFINITION,
  HOMES_KIND,
  ARTICLE_KIND,
  LIST_KIND,
  LIST_ITEM_KIND,
  LABEL_KIND,
  POLL_KIND,
  POLL_VOTE_KIND,
  TIP_KIND,
  TIP_RECEIPT_KIND,
  CALENDAR_EVENT_KIND,
  RSVP_KIND,
  USER_STATUS_KIND,
  TOPIC_FOLLOW_KIND,
  HIGHLIGHT_KIND,
  EMOJI_PACK_KIND,
  QUICK_REACTIONS_KIND,
  BADGE_KIND,
  BADGE_AWARD_KIND,
  LIVE_STREAM_KIND,
  LIVE_CHAT_MESSAGE_KIND,
  MUSIC_TRACK_KIND,
  PODCAST_KIND,
  PODCAST_EPISODE_KIND,
  PUBLICATION_KIND,
  TORRENT_KIND,
  REVIEW_KIND,
  CLASSIFIED_AD_KIND,
  FUNDRAISER_KIND,
  LINKED_ACCOUNT_KIND,
  ACCOUNT_CHECK_KIND,
  KNOWN_ACCOUNTS_KIND,
  PRIVATE_FOLLOW_KIND,
  PRIVATE_BOOKMARK_KIND,
  DRAFT_KIND,
  PAYMENT_METHODS_KIND,
  POST_KIND,
  FOLLOW_KIND,
  PROFILE_KIND,
  REACTION_KIND,
  REPOST_KIND,
  SITE_KIND,
  STANDING_KIND,
  CONNECTION_MESSAGE_KIND,
  CONNECTION_REQUEST_KIND,
  MESSAGE_KIND,
  MESSAGE_REACTION_KIND,
  ROOM_KIND,
  ROOM_RECORD_KIND,
  WRAP_KIND,
  slotFrom,
  ALL_DEFINITIONS,
  namedToDelete,
  textPaths,
  unindexedOf,
  type Definition,
  type Type,
  stepOf,
} from '../src/kinds.ts';
import type { Role } from '../src/algs.ts';
import { kem, makeIdentity } from './helpers.ts';

const err = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as Error).message;
  }
  return 'no error';
};
const defErr = (d: unknown) => err(() => checkDefinition(d));
/** A regular kind of these fields. What `more` has of an object type's own members goes to the body's, the rest to the definition. */
const regular = (fields: Record<string, unknown>, more: Record<string, unknown> = {}) => {
  const ofBody = Object.entries(more).filter(([k]) => ['required', 'requiredAny', 'open'].includes(k));
  const others = Object.entries(more).filter(([k]) => !['required', 'requiredAny', 'open'].includes(k));
  return { name: 'x', body: { type: 'object', fields, ...Object.fromEntries(ofBody) }, ...Object.fromEntries(others) };
};

test('the kinds the spec defines have the ids it lists (kinds/README.md)', () => {
  assert.equal(SIGNING_KEY_KIND, 'bafkreie6kau56jhuwamv4yj3byppmby4pfhrprojacpwvlhnffvaaawhwy');
  assert.equal(DELETION_KIND, 'bafkreihdbxnjbzamofe5g256oy4xutmppz6is4hnibiokmzwcnsx4ffnk4');
  assert.equal(AUTH_KIND, 'bafkreid65lhbsidm3w4nbjdim4s4khzsy7oekdy7tw7mrbt4nkfj426mgy');
  assert.equal(PROFILE_KIND, 'bafkreibbv2jzl2yocfwcli7rmluuwpksjnmzniba4rkbdosi5cmmvctdqy');
  assert.equal(FOLLOW_KIND, 'bafkreigfhsp72rgkyf2w2ewmrah7xsqtzmstpmrz5daogl5luw3yvvlbza');
  assert.equal(LINKED_ACCOUNT_KIND, 'bafkreidowovh27ieqbn4vaeteb736ekvejd5vz4klxq37xe2vpy27sscrm');
  assert.equal(ACCOUNT_CHECK_KIND, 'bafkreigovh35n54kim2qe26x7mp22xmezsu4mndqnqxqdzvrcx2r4e7dxi');
  assert.equal(KNOWN_ACCOUNTS_KIND, 'bafkreicnsuolkpbbv4hd6nizalycmac7xugnj24cwdfwlgtx3vnpoidk4a');
  assert.equal(PRIVATE_FOLLOW_KIND, 'bafkreid774wrqzd225io3zo5ytion5wws7o6py7mmzcglr77ekx33s7ope');
  assert.equal(PRIVATE_BOOKMARK_KIND, 'bafkreia3ek3a6qdh5luxnuz7osm4awozisfv5xrjvetrpr7naqepp3ibqe');
  assert.equal(DRAFT_KIND, 'bafkreiexj5mimodibnyyxwqx4ppas4tooqnzhjp7hufp25ua6m5fhznata');
  assert.equal(PAYMENT_METHODS_KIND, 'bafkreifhn3cnirq4zbcqyb7iyz4vorehty5sc7frjg6hrv3625tb3x2tae');
  assert.equal(ENCRYPTION_KEY_KIND, 'bafkreieffoytjruasbrkgxuontsnrdzfl25zhvsggk2ywvljmese7pyhfa');
  assert.equal(CONNECTION_MESSAGE_KIND, 'bafkreicytugpi7eqvzmjvpqgjvrbgi34hz5aaptnylah52d5q64pt2myme');
  assert.equal(CONNECTION_REQUEST_KIND, 'bafkreifmxly52gcjrws5zgthca6htvqcy3yy2rtm5425ayfmelm7o74b7m');
  assert.equal(WRAP_KIND, 'bafkreiajt4lwlkmbjb66s2lpgpsmk37y35sfatv4k7einugcix3s6kddoy');
  assert.equal(MESSAGE_KIND, 'bafkreigy5js6bui5fprwofd7vm6zysupaad6npwvbwze76k4vrqexhggom');
  assert.equal(ROOM_KIND, 'bafkreifeexr7qykakcetrax2e4zwxz3udtyknu2dcm2j5amelxa6egqegy');
  assert.equal(ROOM_RECORD_KIND, 'bafkreid5j4wfzobaodqtyd33mbhefwab4kvttcmwnayvuweos5oineqmnm');
  assert.equal(MESSAGE_REACTION_KIND, 'bafkreihvtfvjoelh2jrxjpxs2in4i3kbtzoqq3xzlq7urtco7rky74j42q');
  assert.equal(POST_KIND, 'bafkreiasq2eri2irucprpcv2grqbeduesv2bcswod4tzrjxrmcrp5bwn7e');
  assert.equal(COMMENT_KIND, 'bafkreigby65g3alb65hvd7awu2cwfirkdpbxkmsv5owkefxvg7knvp7s7m');
  assert.equal(REACTION_KIND, 'bafkreibpyufkilavtlcemyagpum3ecgmknypoyhw6jcwzwyqq6krpietoe');
  assert.equal(REPOST_KIND, 'bafkreia5yueawi2zanvnymze3oliq33vdqgqwdrkqdicki6upilqs3giwa');
  assert.equal(STANDING_KIND, 'bafkreihwuo5zlaa7eqlkrhy6eh44sywgtl5o4qo4icugmk5jeu5fbu7sqe');
  assert.equal(SITE_KIND, 'bafkreigmqg3m5564vu7lftcobbdflow2dwul3qgygl2rszctt7vocbx5bq');
  assert.equal(HOMES_KIND, 'bafkreihyo5htzpnslkyg5mnwv2kskpatk75cihczer2k3dohb3r2hhzj3y');
  assert.equal(ARTICLE_KIND, 'bafkreibvkwzbsebpdqxdj5sn4z2ei3x26ugjcmqawcqhve74lthwyn6mva');
  assert.equal(LIST_KIND, 'bafkreie224thpjbgcjfbbr44s2tucjtt4arlttg4vx77pplcb6gu3wqeji');
  assert.equal(LIST_ITEM_KIND, 'bafkreia4e6ojtqy2jy3figoobuxqfmtsd36lcd2ltbuc4d3ummwrtz3dhi');
  assert.equal(LABEL_KIND, 'bafkreiezgt47xbnrk6zgepkfojwnbjzyvakgbxofgwyzxg4i3s4atwrxhy');
  assert.equal(POLL_KIND, 'bafkreigkh2hseobh6wcbo243cb3ykl5wdktqbzuwyt7u3z2dodutw7fbla');
  assert.equal(POLL_VOTE_KIND, 'bafkreihcmsndhlfswxuavhujuhuvysmdro4itoi2qqbdooozkgvxh7i6z4');
  assert.equal(CALENDAR_EVENT_KIND, 'bafkreiawx27acvdn77nr7gjjzoirh5fgpvtbfpqxv4h72m25tyomypkmsa');
  assert.equal(RSVP_KIND, 'bafkreigv22btzht3coyxaoo2mccuuphqwh6kplzprdzc5n3muhkn7m2ihi');
  assert.equal(USER_STATUS_KIND, 'bafkreieyp473rs3aqowlw4koawwt6tnoelbgo2oqryw7ynujh4ks3su7am');
  assert.equal(TOPIC_FOLLOW_KIND, 'bafkreidyqzh5kqymn53b6ww66u4yoldyckwijdofzoypyb42kshxuspm2y');
  assert.equal(HIGHLIGHT_KIND, 'bafkreicguiqcpaao2euge37hgdrumtjjset4poizxkinwnkbnngktzd6u4');
  assert.equal(EMOJI_PACK_KIND, 'bafkreib5wn3aza5g3xdoswku26t7xlmpdjpmsnyrhhmyugab3ypvmlc5nu');
  assert.equal(QUICK_REACTIONS_KIND, 'bafkreibv3lap5g537gpadsxzy2twdjieqykqt6h6g7jer4gxwd5ff7donm');
  assert.equal(BADGE_KIND, 'bafkreigzwk7ig5gw7nwgxtbxu5y7rhsfdyl67phdrhfrwprytjyun5s3jm');
  assert.equal(BADGE_AWARD_KIND, 'bafkreifnn2p7fb6lfbse2dkqvisq7f4wmfjdq4dochmfw4ohtc2m4sbnoa');
  assert.equal(LIVE_STREAM_KIND, 'bafkreifdlzizhbmevvjseephevlaq5alsdsvpe2n2kq43dav4w6dicox4m');
  assert.equal(LIVE_CHAT_MESSAGE_KIND, 'bafkreicvmhuynqk7agpc6prcinw6bdjb6luwnrsvm6i3b64lym7hvqvrcq');
  assert.equal(MUSIC_TRACK_KIND, 'bafkreie66yuls5kkvvrl6awfq7glx54veu2jexjbjexf3mldyswtxx5bpm');
  assert.equal(PODCAST_KIND, 'bafkreiad2bc54usikfuasiot7kcxza3nv7j66wug4kzgvymiulp6xpspmm');
  assert.equal(PODCAST_EPISODE_KIND, 'bafkreih3ttvnjkusp2qoxvxqkglzgbeytaeo7rzzheuxmatijmtdn2kwru');
  assert.equal(PUBLICATION_KIND, 'bafkreigwa6yyh2sx34qibxxtaiv7cjdvhokajkcmvacukwvufppccqjole');
  assert.equal(TORRENT_KIND, 'bafkreiaoej7mxeqxqk55e57uz54oncj2p677bnzmki3ahm6szk45c7cwly');
  assert.equal(REVIEW_KIND, 'bafkreietjjmpvfmficja46w345ncev6nftvrvk2x3ntelrusa77jel23dq');
  assert.equal(CLASSIFIED_AD_KIND, 'bafkreid6y3gmo26stiaqehh4wgtqkbj53dtw2c25wy3buffpkjmmotxfau');
  assert.equal(FUNDRAISER_KIND, 'bafkreicbeefamdu737cigwcnj3nmzgbht2izfjt3coiealwq7vuznnydym');
  assert.equal(TIP_KIND, 'bafkreidaxyxs7gqp423llfv23ya62pbzxeuvzomwkqaxjtzjk5szpfehv4');
  assert.equal(TIP_RECEIPT_KIND, 'bafkreib2pe2iusnrwui526unp4wovskk5roultatcy5ryuyo4nxoibde6a');
  for (const [name, d] of Object.entries(ALL_DEFINITIONS)) {
    assert.equal(d.name, name);
    assert.equal(kindOf(d), cidOf(d as unknown as Record<string, unknown>));
    assert.equal(defErr(d), 'no error', name);
  }
});

test('the schema of definitions describes every definition the spec gives, and is in the language it describes', () => {
  for (const d of Object.values(ALL_DEFINITIONS)) {
    checkValue(DEFINITION_SCHEMA.body, d, 'definition', DEFINITION_SCHEMA.types);
  }
  // Its types are types, as a definition's are: the schema checks its own named type.
  checkValue({ type: 'ref', to: 'type' }, DEFINITION_SCHEMA.types.type, 'type', DEFINITION_SCHEMA.types);
  // A definition of a kind whose records were definitions, with the schema's fields, is valid.
  assert.equal(defErr({ name: 'definition', ...DEFINITION_SCHEMA }), 'no error');
});

test('the spec\'s example definitions are valid, and index what they say', () => {
  assert.deepEqual(Object.fromEntries(indexOf(POST_DEFINITION)), {
    content: ['text'],
    mentions: ['exact'],
    topics: ['exact'],
    quote: ['exact'],
    languages: ['exact'],
    labels: ['exact'],
    'media.variant': ['exact'],
  });
  // What a comment answers and what is above it are URIs; refs isn't indexed (kinds/fields.md#references, kinds/comment.md).
  assert.deepEqual(Object.fromEntries(indexOf(COMMENT_DEFINITION)), {
    content: ['text'],
    mentions: ['exact'],
    topics: ['exact'],
    parent: ['exact'],
    ancestors: ['exact'],
    depth: ['exact', 'sort'],
    quote: ['exact'],
    languages: ['exact'],
    labels: ['exact'],
    'media.variant': ['exact'],
  });
  const route: Definition = {
    name: 'route',
    slot: { type: 'string', min: 1, max: 128 },
    body: {
      type: 'object',
      fields: {
        title: { type: 'string', max: 200, index: ['prefix', 'text'] },
        region: { type: 'string', max: 64, index: ['exact'] },
        distanceM: { type: 'integer', index: ['exact'] },
        elevationM: { type: 'array', of: { type: 'integer' } },
        content: { type: 'string', index: ['text'] },
      },
      required: ['title'],
    },
  };
  assert.deepEqual(Object.fromEntries(indexOf(route)), { title: ['prefix', 'text'], region: ['exact'], distanceM: ['exact'], content: ['text'] });
  assert.deepEqual(textPaths(route), ['title', 'content']);
  // A path goes through objects and arrays, into each element.
  const media = regular({ media: { type: 'array', of: { type: 'object', fields: { url: { type: 'url', index: ['exact'] }, meta: { type: 'object', fields: { w: { type: 'integer', index: ['exact'] } } } } } } });
  assert.deepEqual([...indexOf(media as Definition).keys()], ['media.url', 'media.meta.w']);
});

test('definitions: their members, name and slot (03 §3.2, §8.2)', () => {
  assert.equal(defErr(regular({})), 'no error');
  assert.match(defErr([]), /a definition is an object/);
  assert.match(defErr({ name: 'x' }), /definition: missing body/);
  assert.match(defErr(regular({}, { title: 'X' })), /unknown member title/);
  assert.match(defErr(regular({}, { max_lifetime: 60 })), /unknown member max_lifetime/, 'the old snake_case name');
  assert.match(defErr(regular({ reply_version: { type: 'id' } })), /member names/);
  assert.equal(defErr(regular({ replyVersion: { type: 'id', index: ['exact'] } })), 'no error');
  for (const name of ['Post', 'post-', '-post', 'two--words', 'a_b', 'a.b', '']) assert.match(defErr({ ...regular({}), name }), /name/, name);
  assert.match(defErr({ ...regular({}), name: 'x'.repeat(65) }), /at most 64 characters/);
  assert.equal(defErr({ ...regular({}), name: 'encryption-key2' }), 'no error');
  for (const type of ['string', 'identity', 'id', 'address', 'cid']) {
    assert.equal(defErr({ name: 'x', slot: { type }, body: { type: 'object', fields: {} } }), 'no error', type);
  }
  for (const type of ['integer', 'boolean', 'timestamp', 'key', 'url', 'base64url']) {
    assert.match(defErr({ name: 'x', slot: { type }, body: { type: 'object', fields: {} } }), /a slot holds/, type);
  }
  assert.match(defErr({ name: 'x', slot: { type: 'string', index: ['exact'] }, body: { type: 'object', fields: {} } }), /takes index/);
  assert.match(defErr({ name: 'x', slot: { type: 'identity', max: 3 }, body: { type: 'object', fields: {} } }), /an identity takes no max/);
});

test('definitions: required, scope, expires and maxLifetime', () => {
  assert.equal(defErr(regular({ a: { type: 'string' } }, { required: ['a'] })), 'no error');
  assert.match(defErr(regular({ a: { type: 'string' } }, { required: ['b'] })), /definition.body: required names b, which is not in its fields/);
  assert.match(defErr(regular({ a: { type: 'string' } }, { required: ['a', 'a'] })), /twice/);
  assert.equal(defErr(regular({ a: { type: 'string' }, u: { type: 'url' } }, { scope: ['body.a', 'body.u'] })), 'no error');
  assert.match(defErr(regular({ n: { type: 'integer' } }, { scope: ['body.n'] })), /scope: body.n is neither slot nor body. and a field of type string or url/);
  assert.equal(defErr(regular({ a: { type: 'array', of: { type: 'cid' } } }, { scope: ['body.a'] })), 'no error');
  assert.match(defErr(regular({ a: { type: 'array', of: { type: 'string' } } }, { scope: ['body.a'] })), /scope: body.a is neither slot/);
  assert.match(defErr(regular({ c: { type: 'cid' } }, { scope: ['body.c'] })), /scope: body.c is neither slot/);
  assert.match(defErr(regular({}, { scope: ['body.missing'] })), /scope: body.missing is neither slot/);
  assert.match(defErr(regular({ a: { type: 'string' } }, { scope: Array(9).fill('a') })), /at most 8 elements/);
  // slot, of any type, in a kind with one.
  assert.equal(defErr({ name: 'x', slot: { type: 'cid' }, body: { type: 'object', fields: {} }, scope: ['slot'] }), 'no error');
  assert.match(defErr(regular({}, { scope: ['slot'] })), /scope: a regular kind has no slot/);
  for (const s of ['a', 'author', 'space']) assert.match(defErr(regular({ a: { type: 'string' } }, { scope: [s] })), /is neither slot nor/, s);
  // key root (03 §3.11): with nobody but the root able to undo it, and nothing for signers to ask about.
  assert.equal(defErr(regular({}, { key: 'root', deleters: [] })), 'no error');
  assert.match(defErr(regular({}, { key: 'signing', deleters: [] })), /definition.key/);
  for (const deleters of [undefined, ['author']]) assert.match(defErr(regular({}, { key: 'root', ...(deleters ? { deleters } : {}) })), /key: root only with deleters \[\]/);
  assert.match(defErr(regular({ a: { type: 'string' } }, { key: 'root', deleters: [], scope: ['body.a'] })), /scope: not with key root/);
  assert.equal(defErr(regular({}, { expires: 'required', maxLifetime: 60 })), 'no error');
  assert.equal(defErr(regular({}, { maxLifetime: 60 })), 'no error', 'no expires is optional');
  assert.match(defErr(regular({}, { expires: 'forbidden', maxLifetime: 60 })), /maxLifetime: not with expires forbidden/);
  assert.match(defErr(regular({}, { maxLifetime: 0 })), /maxLifetime: must be at least 1/);
  // deleters (03 §3.6): author, fields of identities in a regular kind, or no one. There is no editable: an addressable record can always be replaced.
  const addressable = (more: Record<string, unknown>) => defErr({ name: 'x', slot: { type: 'string' }, body: { type: 'object', fields: {} }, ...more });
  assert.equal(addressable({ deleters: [] }), 'no error');
  assert.equal(defErr(regular({}, { deleters: [] })), 'no error');
  assert.match(addressable({ editable: true }), /unknown member editable/);
  assert.match(addressable({ deletable: false }), /unknown member deletable/);
  const people = { to: { type: 'array', of: { type: 'identity' } }, from: { type: 'identity' }, note: { type: 'string' } };
  assert.equal(defErr(regular(people, { deleters: ['author', 'body.to', 'body.from'] })), 'no error', 'neither required nor indexed');
  assert.match(defErr(regular(people, { deleters: ['body.note'] })), /deleters: body.note is not of type identity/);
  assert.match(defErr(regular(people, { deleters: ['slot'] })), /deleters: a regular kind has no slot/);
  for (const w of ['to', 'body.x', 'key', 'body.', 'space']) assert.match(defErr(regular(people, { deleters: [w] })), /is neither author, slot nor body. and a field/, w);
  assert.match(defErr(regular(people, { deleters: ['author', 'author'] })), /deleters/);
  assert.match(addressable({ body: { type: 'object', fields: people }, deleters: ['author', 'body.to'] }), /deleters: a body field only in a regular kind/);
  // Every version of an address has the same slot, so whom it names may delete it.
  assert.equal(addressable({ slot: { type: 'identity' }, deleters: ['author', 'slot'] }), 'no error');
  assert.match(addressable({ deleters: ['slot'] }), /deleters: slot is not of type identity/);
  assert.equal(addressable({ slot: { type: 'identity' }, readers: ['author', 'slot'] }), 'no error');
  assert.match(addressable({ readers: ['slot'] }), /readers: slot is not of type identity/);
  assert.match(defErr(regular({}, { space: 'optional' })), /unknown member space/);
  // publish: store, pass or refuse. store, the boolean it replaced, is gone.
  for (const publish of ['pass', 'refuse']) assert.equal(defErr(regular({}, { publish })), 'no error', publish);
  assert.match(defErr(regular({}, { publish: false })), /publish: must be a string/);
  assert.match(defErr(regular({}, { publish: 'drop' })), /publish: must be one of/);
  assert.match(defErr(regular({}, { store: false })), /unknown member store/);
  assert.match(defErr(regular({}, { expires: 'never' })), /expires: must be one of/);
});

test('a definition writes out no defaults (03 §2)', () => {
  const field = (t: unknown) => defErr(regular({ f: t }));
  assert.match(defErr(regular({}, { expires: 'optional' })), /definition.expires: "optional" is the default, so it's left out/);
  assert.match(defErr(regular({}, { publish: 'store' })), /publish: "store" is the default/);
  assert.match(defErr(regular({}, { deleters: ['author'] })), /deleters: \["author"\] is the default/);
  assert.match(defErr(regular({}, { types: {} })), /types: \{\} is the default/);
  assert.match(defErr(regular({}, { scope: [] })), /at least 1/);
  assert.match(field({ type: 'object', fields: {}, required: [] }), /at least 1/);
  for (const type of ['string', 'integer', 'base64url']) assert.match(field({ type, min: 0 }), /fields.f.min: 0 is the default/, type);
  assert.match(field({ type: 'array', of: { type: 'string' }, min: 0 }), /min: 0 is the default/);
  assert.match(field({ type: 'array', of: { type: 'string' }, unique: false }), /unique: false is the default/);
  assert.match(field({ type: 'integer', max: Number.MAX_SAFE_INTEGER }), /max: 9007199254740991 is the default/);
  assert.match(field({ type: 'object', fields: {}, open: false }), /open: false is the default/);
  assert.equal(field({ type: 'string', max: 0 }), 'no error', 'the empty string alone, which says something');
});

test('types take only the members the table gives them (03 §5)', () => {
  const field = (t: unknown) => defErr(regular({ f: t }));
  const ok: unknown[] = [
    { type: 'string', min: 1, max: 2, values: ['a', 'bb'] },
    { type: 'integer', min: 1, max: 9 },
    { type: 'boolean' },
    { type: 'timestamp' },
    { type: 'identity' },
    { type: 'id' },
    { type: 'address' },
    { type: 'cid' },
    { type: 'key' },
    { type: 'url', max: 2000 },
    { type: 'base64url', min: 4, max: 1000 },
    { type: 'array', of: { type: 'string' }, min: 1, max: 3, unique: true },
    { type: 'object', fields: { a: { type: 'string' } }, required: ['a'] },
    { type: 'map', of: { type: 'integer' }, max: 5 },
  ];
  for (const t of ok) assert.equal(field(t), 'no error', JSON.stringify(t));
  assert.match(field({ type: 'boolean', max: 1 }), /a boolean takes no max/);
  assert.equal(field({ type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*' }), 'no error');
  for (const type of ['url', 'integer', 'identity', 'base64url']) assert.match(field({ type, pattern: 'a' }), /takes no pattern/, type);
  assert.match(field({ type: 'array', of: { type: 'string', pattern: '\\d+' } }), /fields.f.of.pattern: \\d isn't an I-Regexp escape/);
  assert.match(field({ type: 'string', pattern: '(a{2}){2}' }), /fields.f.pattern: a range quantifier can't quantify one inside it/);
  assert.match(field({ type: 'string', pattern: 'a{257}' }), /fields.f.pattern: written out, it has 257 atoms, more than 256/);
  assert.equal(field({ type: 'string', pattern: '.{0,256}' }), 'no error');
  assert.match(field({ type: 'string', pattern: '' }), /pattern: must be at least 1 characters/);
  assert.match(field({ type: 'string', pattern: 'x'.repeat(257) }), /pattern: must be at most 256 characters/);
  assert.match(field({ type: 'string', pattern: '[^]' }), /\[\^\] isn't allowed/);
  // A slot that's a string may take a pattern too.
  assert.equal(defErr({ name: 'x', slot: { type: 'string', pattern: '[a-z]{2}-[0-9]{4}' }, body: { type: 'object', fields: {} } }), 'no error');
  assert.match(defErr({ name: 'x', slot: { type: 'string', pattern: '\\w' }, body: { type: 'object', fields: {} } }), /definition.slot.pattern: \\w isn't/);
  assert.match(field({ type: 'integer', values: ['1'] }), /an? integer takes no values/);
  assert.match(field({ type: 'url', min: 1 }), /a url takes no min/);
  assert.match(field({ type: 'map', of: { type: 'string' }, unique: true }), /a map takes no unique/);
  assert.match(field({ type: 'string', min: 3, max: 2 }), /min is greater than max/);
  assert.match(field({ type: 'array' }), /an? array needs of/);
  assert.match(field({ type: 'object' }), /an? object needs fields/);
  assert.match(field({ type: 'map' }), /a map needs of/);
  assert.match(field({ type: 'ref' }), /a ref needs to/);
  assert.match(field({ type: 'float' }), /type: must be one of/);
  assert.match(field({ type: 'string', note: 'x' }), /unknown member note/);
  assert.match(field({ type: 'object', fields: { a: { type: 'string' } }, required: ['b'] }), /required names b, which is not in its fields/);
  assert.match(field({ type: 'string', values: [] }), /values: must have at least 1/);
  assert.match(field({ type: 'array', of: { type: 'array', of: { type: 'boolean', min: 1 } } }), /fields.f.of.of: a boolean takes no min/);
});

test('ref types name types in types, which may contain themselves but not be only a ref', () => {
  const tree = { node: { type: 'object', fields: { kids: { type: 'array', of: { type: 'ref', to: 'node' } }, label: { type: 'string' } } } };
  assert.equal(defErr(regular({ root: { type: 'ref', to: 'node' } }, { types: tree })), 'no error');
  assert.match(defErr(regular({ root: { type: 'ref', to: 'leaf' } }, { types: tree })), /no type named "leaf"/);
  assert.match(defErr(regular({ root: { type: 'ref', to: 'node' } })), /no type named "node"/);
  assert.match(defErr(regular({}, { types: { a: { type: 'ref', to: 'a' } } })), /can't be only a ref/);
  assert.match(defErr(regular({}, { types: { a: { type: 'object', fields: { b: { type: 'ref', to: 'nope' } } } } })), /no type named "nope"/);
  // A value of a ref type is checked against the type it names, all the way down.
  const d = { types: tree as Record<string, Type> };
  checkValue({ type: 'ref', to: 'node' }, { label: 'a', kids: [{ kids: [] }] }, 'body.root', d.types);
  assert.match(err(() => checkValue({ type: 'ref', to: 'node' }, { kids: [{ label: 1 }] }, 'body.root', d.types)), /body.root.kids\[0\].label: must be a string/);
});

test('index: only on a field\'s or an object member\'s type, on a path queries reach, in a mode its type allows (03 §7)', () => {
  const idx = (t: unknown, more = {}) => defErr(regular({ f: t }, more));
  for (const type of ['string', 'integer', 'boolean', 'timestamp', 'identity', 'id', 'address', 'cid', 'key', 'url']) {
    assert.equal(idx({ type, index: ['exact'] }), 'no error', type);
    assert.equal(idx({ type: 'array', of: { type }, index: ['exact'] }), 'no error', `array of ${type}`);
  }
  assert.equal(idx({ type: 'string', index: ['exact', 'text', 'prefix'] }), 'no error');
  assert.equal(idx({ type: 'array', of: { type: 'string' }, index: ['prefix', 'text'] }), 'no error');
  assert.match(idx({ type: 'base64url', index: ['exact'] }), /exact indexes/);
  assert.match(idx({ type: 'object', fields: {}, index: ['exact'] }), /exact indexes/);
  assert.match(idx({ type: 'map', of: { type: 'string' }, index: ['exact'] }), /exact indexes/);
  assert.match(idx({ type: 'array', of: { type: 'array', of: { type: 'string' } }, index: ['exact'] }), /exact indexes/);
  assert.match(idx({ type: 'array', of: { type: 'object', fields: {} }, index: ['exact'] }), /exact indexes/);
  assert.match(idx({ type: 'array', of: { type: 'base64url' }, index: ['exact'] }), /exact indexes/);
  assert.match(idx({ type: 'integer', index: ['text'] }), /text indexes strings/);
  assert.match(idx({ type: 'url', index: ['prefix'] }), /prefix indexes strings/);
  assert.match(idx({ type: 'array', of: { type: 'integer' }, index: ['prefix'] }), /prefix indexes strings/);
  // sort: one value of a type that orders, on a path through no array.
  for (const type of ['string', 'integer', 'timestamp', 'identity', 'id', 'address', 'cid', 'key', 'url']) {
    assert.equal(idx({ type, index: ['sort'] }), 'no error', type);
  }
  assert.equal(idx({ type: 'integer', index: ['exact', 'sort'] }), 'no error');
  assert.equal(idx({ type: 'object', fields: { w: { type: 'integer', index: ['sort'] } } }), 'no error');
  assert.match(idx({ type: 'boolean', index: ['sort'] }), /sort indexes one value of .*, not a boolean/);
  assert.match(idx({ type: 'array', of: { type: 'integer' }, index: ['sort'] }), /not an array/);
  assert.match(idx({ type: 'array', of: { type: 'object', fields: { w: { type: 'integer', index: ['sort'] } } } }), /a path with one value, not one through an array/);
  // Modes this document doesn't define are allowed, on any type, if they are lowercase words.
  assert.equal(idx({ type: 'string', index: ['exact', 'geo'] }), 'no error');
  assert.equal(idx({ type: 'object', fields: {}, index: ['geo'] }), 'no error');
  for (const mode of ['Geo', 'geo-hash', 'geo2', '']) assert.notEqual(idx({ type: 'string', index: [mode] }), 'no error', mode);
  assert.match(idx({ type: 'string', index: ['Geo'] }), /modes are lowercase words/);
  assert.match(idx({ type: 'string', index: ['x'.repeat(33)] }), /at most 32 characters/);
  assert.match(idx({ type: 'string', index: ['text', 'text'] }), /twice/);
  assert.match(idx({ type: 'string', index: [] }), /at least 1/);
  // Not on an array's or a map's of, nor a named type, nor anything a path can't reach.
  assert.match(idx({ type: 'array', of: { type: 'string', index: ['exact'] } }), /fields.f.of: only the type of a field/);
  assert.match(idx({ type: 'map', of: { type: 'string', index: ['exact'] } }), /only the type of a field/);
  assert.match(idx({ type: 'map', of: { type: 'object', fields: { a: { type: 'string', index: ['exact'] } } } }), /fields.f.of.fields.a: only the type of a field/);
  assert.match(idx({ type: 'ref', to: 't' }, { types: { t: { type: 'string', index: ['exact'] } } }), /types.t: only the type of a field/);
  assert.match(idx({ type: 'ref', to: 't' }, { types: { t: { type: 'object', fields: { a: { type: 'string', index: ['exact'] } } } } }), /types.t.fields.a: only the type of a field/);
  assert.match(idx({ type: 'ref', to: 't', index: ['exact'] }, { types: { t: { type: 'string' } } }), /exact indexes/);
});

test('a definition indexes at most 32 paths', () => {
  const fields = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${i}`, { type: 'string', index: ['exact', 'text'] }]));
  assert.equal(defErr(regular(fields(32))), 'no error');
  assert.match(defErr(regular(fields(33))), /indexes 33 paths, more than 32/);
  // Paths inside objects count too.
  assert.match(defErr(regular({ ...fields(32), o: { type: 'object', fields: { x: { type: 'integer', index: ['exact'] } } } })), /more than 32/);
});

test('what a store that supports only some modes leaves out (08 §13)', () => {
  const route = regular({ title: { type: 'string', index: ['prefix', 'text'] }, region: { type: 'string', index: ['exact'] } }) as Definition;
  assert.equal(unindexedOf(route), undefined);
  assert.deepEqual(unindexedOf(route, ['exact', 'text']), { 'body.title': ['prefix'] });
  assert.deepEqual(unindexedOf(route, ['exact']), { 'body.title': ['prefix', 'text'] });
  // A mode the store doesn't know is left out like one it doesn't support.
  const place = regular({ at: { type: 'string', index: ['exact', 'geo'] } }) as Definition;
  assert.deepEqual(Object.fromEntries(indexOf(place)), { at: ['exact', 'geo'] });
  assert.deepEqual(unindexedOf(place), { 'body.at': ['geo'] });
});

test('values of each type (03 §5)', () => {
  const ann = makeIdentity('kinds/ann');
  const id = cidOf({ x: 1 });
  const address = formatAddress(ann.identity, id, 'a b');
  const ok = (type: Type, v: unknown) => assert.equal(err(() => checkValue(type, v, 'v')), 'no error', `${type.type} ${JSON.stringify(v)?.slice(0, 40)}`);
  const bad = (type: Type, v: unknown, re: RegExp) => assert.match(err(() => checkValue(type, v, 'v')), re, `${type.type} ${JSON.stringify(v)?.slice(0, 40)}`);
  ok({ type: 'string' }, '');
  ok({ type: 'string', pattern: '[a-z]+' }, 'abc');
  bad({ type: 'string', pattern: '[a-z]+' }, 'abc1', /must match the pattern "\[a-z\]\+"/);
  bad({ type: 'string', pattern: '.+' }, 'a\nb', /must match the pattern/);
  ok({ type: 'string', min: 2, max: 2 }, '🦀é');
  bad({ type: 'string', max: 1 }, 'ab', /at most 1 characters/);
  bad({ type: 'string', min: 1 }, '', /at least 1 characters/);
  bad({ type: 'string', values: ['a'] }, 'b', /one of "a"/);
  bad({ type: 'string' }, 1, /must be a string/);
  ok({ type: 'integer', min: 1, max: 3 }, 3);
  bad({ type: 'integer', max: 3 }, 4, /at most 3/);
  bad({ type: 'integer' }, '1', /integer/);
  bad({ type: 'integer' }, true, /integer/);
  ok({ type: 'boolean' }, false);
  bad({ type: 'boolean' }, 'true', /true or false/);
  ok({ type: 'timestamp' }, '2026-12-11T21:13:20.123Z');
  bad({ type: 'timestamp' }, '2026-12-11T21:13:20Z', /timestamp/);
  ok({ type: 'identity' }, ann.identity);
  bad({ type: 'identity' }, ann.signing(0).key, /identity/);
  ok({ type: 'id' }, id);
  bad({ type: 'id' }, id.toUpperCase(), /record id/);
  ok({ type: 'cid' }, id);
  bad({ type: 'cid' }, `1620${id.slice(4)}`, /CID/);
  ok({ type: 'address' }, address);
  bad({ type: 'address' }, address.replace('%20', ' '), /address/);
  bad({ type: 'address' }, `ankh:${ann.identity}/${id}`, /address/);
  assert.match(defErr(regular({ f: { type: 'record' } })), /type: must be one of/, 'no type takes a record by URI');
  assert.match(defErr(regular({ f: { type: 'reference' } })), /type: must be one of/);
  for (const v of [ann.root.key, ann.signing(0).key, kem('kinds').key]) ok({ type: 'key' }, v);
  for (const v of ['u1', ann.identity, `did:key:${ann.signing(0).key}`]) bad({ type: 'key' }, v, /must be a key/);
  // What a later version may add, an identity of another DID method, a CID of another hash function, a key of
  // another type, need only be well-formed in a body (03 §5).
  const sha3 = 'b' + b32.encode(new Uint8Array([0x01, 0x55, 0x16, 0x20, ...new Array(32).fill(7)]));
  const json = 'b' + b32.encode(new Uint8Array([0x01, 0x80, 0x04, 0x12, 0x20, ...new Array(32).fill(7)]));
  ok({ type: 'identity' }, 'did:web:alice.example');
  bad({ type: 'identity' }, 'did:Web:alice.example', /identity/);
  ok({ type: 'id' }, sha3);
  ok({ type: 'id' }, json);
  bad({ type: 'id' }, 'z3v8Aua', /record id/);
  ok({ type: 'cid' }, sha3);
  ok({ type: 'address' }, formatAddress('did:web:alice.example%3A8443:users:alice', id, 'a b'));
  ok({ type: 'address' }, formatAddress(ann.identity, sha3, 'a b'));
  ok({ type: 'address' }, formatAddress(ann.identity, json, 'a b'));
  ok({ type: 'key' }, `u${b64u.encode(new Uint8Array([0x90, 0x24, ...new Array(1312).fill(1)]))}`);
  // An absolute URL in its one form: as the URL Standard serializes it, but with no `/` after an origin alone (03 §5.10).
  for (const v of ['https://relay.example.com', 'https://relay.example.com:8443', 'http://localhost:8080', 'https://example.com/ankh', 'https://example.com/ankh/', 'mailto:a@example.com', 'https://example.com/a?b=c#d', 'https://example.com/?b', 'https://a@example.com/', 'wss://example.com', 'web+x://example.com/', 'nostr:npub1xyz', 'acct:heidi@heidi.example', 'urn:isbn:9780141036144', ann.identity]) {
    ok({ type: 'url' }, v);
  }
  for (const v of ['https://example.com/', 'HTTPS://EXAMPLE.com', 'https://example.com:443/a', 'https://example.com/a/../b', 'https://example.com/a b', 'https://example.com?b', 'https://bücher.example', 'wss://example.com/', ' https://example.com/a']) {
    bad({ type: 'url' }, v, /absolute URL, as the URL Standard serializes it/);
  }
  for (const v of ['/relative', 'example.com', 'relay.example.com/ankh', 'https://', 'https://exa mple.com/', '']) bad({ type: 'url' }, v, /absolute URL/);
  bad({ type: 'url', max: 10 }, 'https://example.com', /at most 10/);
  ok({ type: 'base64url', max: 4 }, 'AQID');
  bad({ type: 'base64url' }, 'AQID==', /base64url/);
  bad({ type: 'base64url' }, 'AQIE+', /base64url/);
  bad({ type: 'base64url', max: 3 }, 'AQID', /at most 3/);
  ok({ type: 'base64url', min: 4 }, 'AQID');
  ok({ type: 'base64url' }, '');
  bad({ type: 'base64url', min: 1 }, '', /at least 1/);
  ok({ type: 'array', of: { type: 'integer' }, min: 1, max: 2, unique: true }, [1, 2]);
  bad({ type: 'array', of: { type: 'integer' }, max: 1 }, [1, 2], /at most 1 elements/);
  bad({ type: 'array', of: { type: 'integer' }, unique: true }, [1, 1], /twice/);
  bad({ type: 'array', of: { type: 'object', fields: { a: { type: 'integer' } } }, unique: true }, [{ a: 1 }, { a: 1 }], /twice/);
  bad({ type: 'array', of: { type: 'integer' } }, [1, 'a'], /v\[1\]: must be an integer/);
  ok({ type: 'object', fields: { a: { type: 'integer' } } }, {});
  bad({ type: 'object', fields: { a: { type: 'integer' } }, required: ['a'] }, {}, /missing a/);
  bad({ type: 'object', fields: {} }, { a: 1 }, /unknown member a/);
  bad({ type: 'object', fields: {} }, [], /must be an object/);
  ok({ type: 'map', of: { type: 'string' }, max: 2 }, { content: 'x', kind2: 'y' });
  bad({ type: 'map', of: { type: 'string' }, max: 1 }, { a: 'x', b: 'y' }, /at most 1 members/);
  bad({ type: 'map', of: { type: 'string' } }, { a: 1 }, /v.a: must be a string/);
  bad({ type: 'map', of: { type: 'string' } }, { A: 'x' }, /member names/);
  ok({ type: 'map', of: { type: 'string' } }, { replyVersion: 'x' });
  bad({ type: 'map', of: { type: 'string' } }, { reply_version: 'x' }, /member names are a lowercase letter, then letters and digits/);
  bad({ type: 'map', of: { type: 'string' } }, { 'reply-version': 'x' }, /member names/);
});

test('open objects and bodies take members their fields don\'t name (03 §5.13)', () => {
  const open: Type = { type: 'object', open: true, fields: { a: { type: 'integer' } }, required: ['a'] };
  assert.equal(err(() => checkValue(open, { a: 1, b: 'x', c: { dE: [1, { f: true }] } }, 'v')), 'no error');
  // The members it names keep their types, and required still holds.
  assert.match(err(() => checkValue(open, { a: 'x' }, 'v')), /v\.a: must be an integer/);
  assert.match(err(() => checkValue(open, { b: 1 }, 'v')), /missing a/);
  // Names it doesn't give are member names all the way down.
  assert.match(err(() => checkValue(open, { a: 1, b_c: 1 }, 'v')), /v\.b_c: member names/);
  assert.match(err(() => checkValue(open, { a: 1, b: [{ $c: 1 }] }, 'v')), /v\.b\[0\]\.\$c: member names/);
  assert.match(err(() => checkValue({ ...open, open: false }, { a: 1, b: 1 }, 'v')), /unknown member b/);
  // open is for objects and unions, and is a boolean.
  assert.equal(defErr(regular({ o: open }, { open: true })), 'no error');
  assert.match(defErr(regular({ s: { type: 'string', open: true } })), /a string takes no open/);
  assert.match(defErr(regular({ m: { type: 'map', of: { type: 'string' }, open: true } })), /a map takes no open/);
  assert.match(defErr(regular({}, { open: 'no' })), /definition\.body\.open: must be true or false/);
  // A path into a member the definition doesn't name has no type, so nothing indexes it.
  assert.deepEqual(Object.fromEntries(indexOf(regular({ o: { ...open, fields: { a: { type: 'integer', index: ['exact'] } } } }, { open: true }) as Definition)), { 'o.a': ['exact'] });
});

test('unions: objects whose variant says which they are (03 §5.16)', () => {
  const types = { link: { type: 'object', fields: { url: { type: 'url' } }, required: ['url'] } } satisfies Record<string, Type>;
  const u: Type = {
    type: 'union',
    variants: {
      image: { type: 'object', fields: { url: { type: 'url' }, alt: { type: 'string' } }, required: ['url'] },
      poll: { type: 'object', fields: { options: { type: 'array', of: { type: 'string' }, min: 2 } }, required: ['options'] },
      link: { type: 'ref', to: 'link' },
    },
  };
  const check = (v: unknown, t = u) => err(() => checkValue(t, v, 'v', types));
  assert.equal(check({ variant: 'image', url: 'https://example.com/a.png', alt: 'A' }), 'no error');
  assert.equal(check({ variant: 'poll', options: ['yes', 'no'] }), 'no error');
  assert.equal(check({ variant: 'link', url: 'https://example.com' }), 'no error');
  assert.match(check({ variant: 'poll', options: ['yes'] }), /v\.options: must have at least 2 elements/);
  assert.match(check({ variant: 'poll', options: ['a', 'b'], url: 'https://example.com' }), /unknown member url/);
  assert.match(check({ variant: 'image' }), /missing url/);
  assert.match(check({ url: 'https://example.com' }), /missing variant, which names what it is/);
  assert.match(check({ variant: 1 }), /missing variant/);
  assert.match(check({ variant: 'audio', url: 'https://example.com/a.mp3' }), /variant must be one of "image", "poll", "link"/);
  assert.match(check('image'), /must be an object/);
  // An open union takes variants it doesn't name, with any members.
  const open: Type = { ...u, open: true };
  assert.equal(check({ variant: 'audio', url: 'https://example.com/a.mp3', durationMs: 1000 }, open), 'no error');
  assert.match(check({ variant: 'audio', bit_rate: 1 }, open), /v\.bit_rate: member names/);
  // The variants it names are checked as before.
  assert.match(check({ variant: 'poll', options: [] }, open), /at least 2/);

  const def = (t: Type, more: Record<string, unknown> = {}) => defErr(regular({ u: t }, { types, ...more }));
  assert.equal(def(u), 'no error');
  assert.equal(def(open), 'no error');
  assert.match(def({ type: 'union' } as Type), /a union needs variants/);
  assert.match(def({ type: 'union', variants: {} }), /a union has at least one variant/);
  assert.match(def({ type: 'union', variants: { n: { type: 'integer' } } }), /variants\.n: a union's variants are objects, or refs to named objects/);
  assert.match(def({ type: 'union', variants: { m: { type: 'map', of: { type: 'string' } } } }), /are objects/);
  assert.match(def({ type: 'union', variants: { a: { type: 'object', fields: { variant: { type: 'string' } } } } }), /variants\.a: has a field variant/);
  assert.match(def({ ...u, tag: 'variant' } as Type), /unknown member tag/);
  assert.match(def({ type: 'union', variants: { Big: { type: 'object', fields: {} } } }), /member names/);
});

test('indexes through unions: a union\'s variant, and paths through variants (03 §7.5)', () => {
  const index = (fields: Record<string, unknown>) => Object.fromEntries(indexOf(regular(fields) as Definition));
  const image = { type: 'object', fields: { url: { type: 'url', index: ['exact'] }, width: { type: 'integer', index: ['exact', 'sort'] } } };
  const video = { type: 'object', fields: { url: { type: 'url', index: ['exact'] }, width: { type: 'integer', index: ['exact', 'sort'] } } };
  assert.deepEqual(index({ a: { type: 'union', index: ['exact', 'sort'], variants: { image, video } } }), { 'a.variant': ['exact', 'sort'], 'a.url': ['exact'], 'a.width': ['exact', 'sort'] });
  // A path through several variants is one path: indexed the same way in each, or in none, and sorted as one type.
  const unindexed = { type: 'object', fields: { url: { type: 'url' } } };
  const sorted = { type: 'object', fields: { url: { type: 'url', index: ['exact', 'sort'] } } };
  assert.match(defErr(regular({ a: { type: 'union', variants: { image, unindexed } } })), /variants\.unindexed\.fields\.url: a\.url is indexed in exact elsewhere in its union, and a path is indexed one way/);
  assert.match(defErr(regular({ a: { type: 'union', variants: { unindexed, image } } })), /a\.url is indexed not at all elsewhere in its union/);
  assert.match(defErr(regular({ a: { type: 'union', variants: { image: { ...image, fields: { url: image.fields.url } }, sorted } } })), /a\.url is indexed in exact elsewhere/);
  assert.match(defErr(regular({ a: { type: 'union', variants: { image, video: { ...video, fields: { ...video.fields, width: { type: 'string', index: ['exact', 'sort'] } } } } } })), /a\.width is sorted as an integer elsewhere in its union, so it can't be sorted as a string/);
  assert.equal(defErr(regular({ a: { type: 'union', variants: { image, unindexed: { type: 'object', fields: { alt: { type: 'string' } } } } } })), 'no error', 'a path only one variant has');
  // A variant isn't a field's type, so takes no index; its members do.
  assert.match(defErr(regular({ p: { type: 'union', variants: { n: { type: 'object', fields: {}, index: ['exact'] } } } })), /only the type of a field or an object's member/);
  // Paths don't go through a ref, a named variant's included.
  assert.deepEqual(Object.fromEntries(indexOf(regular({ a: { type: 'union', variants: { image: { type: 'ref', to: 'image' } } } }, { types: { image: { type: 'object', fields: { url: { type: 'url' } } } } }) as Definition)), {});
  // A union's variant indexes as a string, so not where a string can't be.
  assert.match(defErr(regular({ l: { type: 'array', of: { type: 'object', fields: { a: { type: 'union', index: ['sort'], variants: { image } } } } } })), /sort indexes a path with one value/);
});

test('a slot from the record, a key in a role, and a ratchet (03 §3.2, §6.1, 04 §1)', () => {
  const addressable = (fields: Record<string, unknown>, slot: Record<string, unknown> = { type: 'cid' }) => ({ name: 'x', slot, body: { type: 'object', fields } });
  // from: only a slot's, naming what is in the record by path.
  assert.equal(defErr(addressable({ a: { type: 'string' }, b: { type: 'integer' } }, { type: 'cid', from: ['author', 'body.a', 'body.b'] })), 'no error');
  assert.match(defErr(addressable({ a: { type: 'string' } }, { type: 'cid', from: ['body.a', 'body.c'] })), /definition.slot.from: body.c is neither author nor body. and a field/);
  for (const p of ['a', 'slot', 'key', 'space', 'body']) assert.match(defErr(addressable({ a: { type: 'string' } }, { type: 'cid', from: [p] })), /is neither author nor body/, p);
  assert.match(defErr(addressable({ a: { type: 'string' } }, { type: 'string', from: ['body.a'] })), /a string takes no from/);
  assert.match(defErr(addressable({ a: { type: 'string' } }, { type: 'cid', from: [] })), /at least 1/);
  assert.match(defErr(regular({ a: { type: 'cid', from: ['body.a'] } })), /only a slot takes from/);
  // role: on a key, those its type may have, one of which it needs.
  assert.equal(defErr(regular({ k: { type: 'key', role: ['encryption'] } })), 'no error');
  assert.match(defErr(regular({ k: { type: 'key', role: ['kem'] } })), /role\[0\]: must be one of/);
  assert.match(defErr(regular({ k: { type: 'identity', role: ['root'] } })), /an identity takes no role/);
  const ann = makeIdentity('kinds-roles');
  const role = (r: Role | Role[], v: string) => err(() => checkValue({ type: 'key', role: [r].flat() }, v, 'v'));
  assert.equal(role('signing', ann.signing(0).key), 'no error');
  assert.match(role('signing', ann.root.key), /slhdsa-sha2-128s-pub is not allowed for signing keys/);
  assert.match(role('signing', kem('kinds').key), /mlkem-768-pub is not allowed for signing keys/);
  assert.equal(role('encryption', kem('kinds').key), 'no error');
  assert.equal(role('root', ann.root.key), 'no error');
  for (const v of [ann.root.key, ann.signing(0).key]) assert.equal(role(['root', 'signing'], v), 'no error');
  assert.match(role(['root', 'signing'], kem('kinds').key), /not allowed for root or signing keys/);
  assert.match(defErr(regular({ k: { type: 'key', role: 'signing' } })), /role: must be an array/);
  // A key of a type this version doesn't support passes in any role.
  assert.equal(role('signing', 'z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK'), 'no error');
  // ratchet: a field's of an addressable kind, a string with values.
  const status = { type: 'string', values: ['placed', 'shipped', 'delivered'], ratchet: true };
  assert.equal(defErr(addressable({ status }, { type: 'string' })), 'no error');
  assert.match(defErr(regular({ status })), /only a field of an addressable kind takes ratchet/);
  assert.match(defErr(addressable({ o: { type: 'object', fields: { status } } }, { type: 'string' })), /only a field of an addressable kind takes ratchet/);
  assert.match(defErr(addressable({ s: { type: 'string', ratchet: true } }, { type: 'string' })), /ratchet orders values, so it needs them/);
  assert.match(defErr(addressable({ n: { type: 'integer', ratchet: true } }, { type: 'string' })), /an integer takes no ratchet/);
  const d = addressable({ status }, { type: 'string' }) as unknown as Definition;
  assert.match(defErr(addressable({ status, other: status }, { type: 'string' })), /only one field takes ratchet/);
  assert.deepEqual([{}, { status: 'placed' }, { status: 'shipped' }, { status: 'delivered' }].map((body) => stepOf(d, body)), [0, 1, 2, 3]);
  assert.equal(stepOf(addressable({ a: { type: 'string' } }) as unknown as Definition, { a: 'x' }), 0);
  // slotFrom: D of the record with only what the paths name, of what it has.
  const k = addressable({ a: { type: 'string' }, b: { type: 'integer' } }, { type: 'cid', from: ['author', 'body.a', 'body.b'] }) as unknown as Definition;
  const author = ann.identity;
  assert.equal(slotFrom(k, { author, body: { a: 'x', b: 1, c: 2 } }), cidOf({ author, body: { a: 'x', b: 1 } }));
  assert.equal(slotFrom(k, { author, body: { a: 'x' } }), cidOf({ author, body: { a: 'x' } }));
  assert.equal(slotFrom(k, { author, body: {} }), cidOf({ author }), 'no body, if nothing in it counts');
  assert.equal(slotFrom(d, { author, body: { status: 'placed' } }), undefined);
});

test('requiredAny, and what a body names to delete (03 §5.13, §6.2)', () => {
  assert.equal(defErr(regular({ a: { type: 'id' }, b: { type: 'address' } }, { requiredAny: [['a', 'b']] })), 'no error');
  assert.match(defErr(regular({ a: { type: 'id' } }, { requiredAny: [['a', 'c']] })), /definition.body: requiredAny names c, which is not in its fields/);
  assert.match(defErr(regular({ a: { type: 'id' } }, { requiredAny: [['a']] })), /at least 2/);
  // Of each group, at any depth, a value has at least one.
  const s = { type: 'string' } as const;
  const either: Type = { type: 'object', fields: { a: s, b: s, c: s, d: s }, requiredAny: [['a', 'b'], ['c', 'd']] };
  assert.equal(defErr(regular({ o: either })), 'no error');
  assert.equal(err(() => checkValue(either, { a: 'x', d: 'x' }, 'v')), 'no error');
  assert.match(err(() => checkValue(either, { a: 'x', b: 'x' }, 'v')), /v: must have at least one of c, d/);
  // What a body names in fields with deletes.
  const d = regular({ one: { type: 'address', deletes: true }, many: { type: 'array', of: { type: 'id', deletes: true } }, plain: { type: 'address' } }, { expires: 'forbidden', deleters: [] }) as unknown as Definition;
  assert.equal(defErr(d), 'no error');
  assert.deepEqual(namedToDelete(d, { one: 'ankh:x', many: ['b1', 'b2'], plain: 'ankh:y' }).map((t) => [t.type, t.value]), [['address', 'ankh:x'], ['id', 'b1'], ['id', 'b2']]);
});
