// What the parts of the protocol's strings are: an identity's three, a CID's
// codes, a key's type. Blocks of the text that show one are coloured by them,
// and what a string in an example is says them too.

import type { Tip } from './tip';

/** A piece of a string. One without a tip only sits between others. */
export interface Part {
  text: string;
  tip?: Tip;
}

const part = (text: string, name: string, words: string, at: string, type?: string): Part => ({
  text,
  // Names of parts are words, but for a pairing URI's parameters.
  tip: { name, prose: /^[A-Z]/.test(name), type, words, at },
});
const plain = (text: string): Part => ({ text });

/** The start of each type of key that the protocol has (05 §5). */
const KEY_TYPES: [string, string, string][] = [
  ['oC', 'SLH-DSA-SHA2-128s', 'what root keys are'],
  ['sC', 'Falcon-512', 'what signing keys are'],
  ['jC', 'ML-KEM-768', 'what encryption keys are'],
  ['gMAC', 'ChaCha20-Poly1305', 'what opens an encrypted file'],
];

function key(text: string): Part[] | undefined {
  const type = KEY_TYPES.find(([start]) => text.startsWith(`u${start}`));
  if (!type) return undefined;
  const [start, name, use] = type;
  return [
    part('u', 'Encoding', 'The rest is base64url.', '05 §5', 'multibase'),
    part(start, 'Type of key', `The start of the bytes: the code of ${name}, ${use}. A few of its bits are in the next character.`, '05 §5', 'multicodec'),
    part(text.slice(1 + start.length), 'The key', 'The key’s own bytes.', '05 §5'),
  ];
}

function cid(text: string): Part[] | undefined {
  if (!/^bafkrei[a-z2-7…]+$/.test(text)) return undefined;
  return [
    part('b', 'Encoding', 'The rest is base32, in lowercase.', '05 §2', 'multibase'),
    part('afkrei', 'What it is', 'The codes `01 55 12 20`: a CID of version 1, of `raw` bytes, by SHA-256, 32 bytes long. So all of Ankh’s start the same. The last bits of them are in the next character.', '05 §2', 'multicodec'),
    part(text.slice(7), 'The hash', 'The SHA-256 hash itself, of the canonical form if it’s of JSON.', '05 §2'),
  ];
}

function identity(text: string): Part[] | undefined {
  const m = /^did:([a-z0-9]+):(.*)$/s.exec(text);
  if (!m) return undefined;
  const [, method, id] = m as unknown as [string, string, string];
  const parts = [part('did', 'Scheme', 'It’s a DID, a decentralized identifier: a standard form for names that nobody hands out.', '01 §1'), plain(':')];
  if (method === 'null') return [...parts, part('null', 'Method', 'The method of DIDs that name no one.', '01 §1.1'), plain(':'), part(id, 'Nobody', 'There’s only this one. It has no keys, so its records are unsigned.', '01 §1.1')];
  if (method !== 'key') return [...parts, part(method, 'Method', 'How to read what follows.', '01 §1'), plain(':'), part(id, 'Id', 'Whom it names, as the method says.', '01 §1')];
  return [
    ...parts,
    part('key', 'Method', 'How to read what follows: it’s a public key itself, so there’s nothing to look up.', '01 §1'),
    plain(':'),
    part(id, 'Root key', 'The identity’s root key, an SLH-DSA-SHA2-128s public key. It signs only the records of the identity’s other keys. `u` says that it’s in base64url, and `oC` which type of key it is.', '05 §5'),
  ];
}

/** What a link's parameters say (02 §5.3), and those of a kind's own. */
const LINK_PARAMETERS: Record<string, [string, string]> = {
  relay: ['A relay to find it on, by its base URL. There may be up to four.', '02 §5.3'],
  invite: ['The code of an invitation to the space.', 'kinds/invitation.md#the-link'],
  path: ['Which page of the site.', 'kinds/site.md#links'],
};

/** A link (02 §5.3): a URI, or a person's DID after `ankh:`, and its parameters. */
function link(text: string): Part[] | undefined {
  const at = text.indexOf('?');
  const [to, query] = [text.slice(0, at), text.slice(at + 1)];
  const person = /^ankh:(did:[^/]+)$/.exec(to)?.[1];
  const parts = person ? [part('ankh', 'Scheme', 'It’s a link to someone.', '02 §5.3'), plain(':'), part(person, 'Identity', 'Whom it leads to.', '01 §1', 'identity')] : uri(to);
  if (!parts) return undefined;
  return [
    ...parts,
    plain('?'),
    ...query.split('&').flatMap((p, i) => {
      const name = p.split('=')[0]!;
      const [words, where] = LINK_PARAMETERS[name] ?? ['A parameter.', '02 §5.3'];
      const piece = part(p, name, words, where);
      return i ? [plain('&'), piece] : [piece];
    }),
  ];
}

/** An `ankh:` URI (02 §5.1): the space's part, if it's in one, and the record's; or a link, if it has a query. */
function uri(text: string): Part[] | undefined {
  if (!text.startsWith('ankh:')) return undefined;
  if (text.includes('?')) return link(text);
  const segments = text.slice('ankh:'.length).split('/');
  const record = (s: string[]): Part[] =>
    s.length === 2
      ? [part(s[0]!, 'Author', 'Whose record it is.', '02 §2.2', 'identity'), part(s[1]!, 'Id', 'The record’s hash. It’s regular, so it has no slot.', '02 §2.1', 'CID')]
      : [
          part(s[0]!, 'Author', 'Whose record it is.', '02 §2.2', 'identity'),
          part(s[1]!, 'Kind', 'What kind of record it is: the hash of its definition.', '02 §2.4', 'CID'),
          part(s[2]!, 'Slot', 'Which of the author’s records of that kind it is. Percent-encoded, and it may be empty.', '02 §2.5', 'string'),
        ];
  const parts =
    segments.length === 2 || segments.length === 3
      ? record(segments)
      : segments.length === 5 || segments.length === 6
        ? [
            part(segments[0]!, 'Owner', 'Whose space the record is in.', '12 §1', 'identity'),
            part(segments[1]!, 'Kind `space`', 'What comes before is an owner, and what follows is their space.', '12 §2', 'CID'),
            part(segments[2]!, 'The space’s slot', 'Which of the owner’s spaces it is.', '12 §1', 'string'),
            ...record(segments.slice(3)),
          ]
        : undefined;
  if (!parts) return undefined;
  return [part('ankh', 'Scheme', 'It’s the URI of a record, or of its address.', '02 §5.1'), plain(':'), ...parts.flatMap((p, i) => (i ? [plain('/'), p] : [p]))];
}

function timestamp(text: string): Part[] | undefined {
  const m = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)\.(\d{3})Z$/.exec(text);
  if (!m) return undefined;
  return [
    part(m[1]!, 'Date', 'Year, month and day.', '05 §7'),
    plain('T'),
    part(m[2]!, 'Time', 'Hours, minutes and seconds.', '05 §7'),
    plain('.'),
    part(m[3]!, 'Milliseconds', 'Always three digits, even `000`: so each time has one form, and string order is time order.', '05 §7'),
    part('Z', 'UTC', 'Always `Z`. Other time zones are invalid.', '05 §7'),
  ];
}

/** A URI that one side of a channel shows the other (kinds/channel-message.md#pairing). */
function pairing(text: string): Part[] | undefined {
  const at = 'kinds/channel-message.md#pairing';
  const m = /^ankh\+([^:]+):([^?]+)\?(.*)$/.exec(text);
  if (!m) return undefined;
  const [, protocol, id, query] = m as unknown as [string, string, string, string];
  const PARAMETERS: Record<string, string> = {
    relay: 'A relay the channel is on, by its base URL. There may be several.',
    secret: '32 random bytes that show the other side has seen this URI. Good once.',
    protocol: 'What the client wants to speak over the channel.',
  };
  return [
    part('ankh', 'Scheme', 'It’s a pairing URI of Ankh’s.', at),
    plain('+'),
    protocol === 'connect'
      ? part(protocol, 'Shown by the client', 'The client shows this one, and the service answers it.', at)
      : part(protocol, 'Shown by the service', 'The service shows this one, and names the protocol it speaks.', at),
    plain(':'),
    part(id, 'Connection identity', 'An identity made for this channel alone, never the user’s own.', 'kinds/channel-message.md#connection-identities', 'identity'),
    plain('?'),
    ...query.split('&').flatMap((p, i) => {
      const name = p.split('=')[0]!;
      const piece = part(p, name, PARAMETERS[name] ?? 'A parameter.', at);
      return i ? [plain('&'), piece] : [piece];
    }),
  ];
}

const FORMATS: Record<string, (text: string) => Part[] | undefined> = {
  identity,
  cid,
  id: cid,
  kind: cid,
  key,
  uri,
  address: uri,
  url: (text) => uri(text) ?? identity(text),
  timestamp,
  'pairing-uri': pairing,
};

/** A string's parts, one after another, if it's of a form that has some. */
export function anatomy(format: string, text: string): Part[] | undefined {
  return FORMATS[format]?.(text);
}
