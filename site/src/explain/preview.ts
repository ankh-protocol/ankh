// What a record of each kind looks like to whoever uses it, drawn from the
// example on the kind's page and put above it (blocks.ts). Each part of a
// drawing is a field of the record: pointing at one says what that field is,
// and marks it in the example (scripts/tips.ts). Fields that a drawing has no
// part for are listed under it, so none is left out.
//
// All that's drawn is in the record, but for the names and pictures of people
// and what a record only points to, which an app fetches: the tips say so.

import type { Element, ElementContent } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { h } from 'hastscript';
import { type Member, memberOf, type Token, type Value } from './json';
import type { Tip } from './tip';

type Child = ElementContent | string | undefined | false | Child[];

/** The names on the way to a value, joined: a name may have a `.` in it, but none has a `/`. */
const JOIN = '/';

/** The path of each token of a record that names or is a value. */
export function pathsOf(record: Value): Map<Token, string> {
  const out = new Map<Token, string>();
  const walk = (v: Value | undefined, path: string[]) => {
    if (!v) return;
    if (v.type === 'array') v.items.forEach((x, i) => walk(x, [...path, String(i)]));
    else if (v.type === 'object') {
      for (const m of v.members) {
        out.set(m.key, [...path, m.name].join(JOIN));
        walk(m.value, [...path, m.name]);
      }
    } else out.set(v.token, path.join(JOIN));
  };
  walk(record, []);
  return out;
}

// ---------------------------------------------------------------------------
// What drawings are made of

const svg = (body: string, className: string, box = 24) =>
  fromHtml(`<svg class="${className}" viewBox="0 0 ${box} ${box}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`, { fragment: true }).children[0] as Element;

const ICONS = {
  lock: '<path d="M5 11h14v9H5z"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l3 3"/>',
  phone: '<path d="M7 3h10v18H7z"/><path d="M11 18h2"/>',
  server: '<path d="M4 4h16v6H4zM4 14h16v6H4z"/><path d="M8 7h.01M8 17h.01"/>',
  link: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1"/><path d="M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
  pin: '<path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  repost: '<path d="M4 12V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3"/><path d="M20 12v3a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/>',
  arrow: '<path d="M4 12h16M14 6l6 6-6 6"/>',
  bin: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>',
  tag: '<path d="M4 4h8l8 8-8 8-8-8z"/><path d="M8 8h.01"/>',
  program: '<path d="M3 5h18v14H3zM3 9h18"/><path d="M6 7h.01"/>',
  leave: '<path d="M13 4H5v16h8M10 12h11M17 8l4 4-4 4"/>',
} as const;

const icon = (name: keyof typeof ICONS) => svg(ICONS[name], 'pv-icon');

/** Stands in for the picture of the examples' custom emoji, whose URL leads nowhere. */
const blobcat = () =>
  svg(
    '<path d="M5 14C4 8 5 4 7 4c2 0 3 3 4 3h10c1 0 2-3 4-3 2 0 3 4 2 10 2 5 1 13-11 13S3 19 5 14z" fill="#fcc21b" stroke="#c98a06"/><path d="M11 14v2.5M21 14v2.5" stroke="#3b2a12" stroke-width="2.6"/><path d="M13 19.5c1 1.6 2.6 1.6 3 0 .4 1.6 2 1.6 3 0" stroke="#3b2a12"/>',
    'pv-emoji',
    32,
  );

/** Who the examples' identities are. An app has a name from each one's profile. */
const PEOPLE: Record<string, string> = {
  'did:key:uoCQVf6g…tppw': 'Heidi',
  'did:key:uoCQ1CJy…dKsw': 'Ivy',
  'did:key:uoCQQb8w…k2lQ': 'Olivia',
};
const nameOf = (did: string) => {
  const name = PEOPLE[did];
  if (!name) throw new Error(`explain/preview.ts has no name for ${did}`);
  return name;
};

const PROFILE = 'The record has only the DID. The name is from their [Profile](kinds/profile.md).';
const FETCHED = 'The record has only the URI. An app fetches what it leads to.';

const avatar = (name: string) => h('span', { className: ['pv-avatar', `pv-${name.toLowerCase()}`], ariaHidden: 'true' }, name[0]);
const mono = (text: string) => h('span', { className: ['pv-mono'] }, text);
const div = (className: string, ...children: Child[]) => h('div', { className: className.split(' ') }, children as ElementContent[]);
const line = (...children: Child[]) => div('pv-line', ...children);

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const day = (t: string) => DAY.format(new Date(t));
const time = (t: string) => TIME.format(new Date(t));
const moment = (t: string) => `${day(t)}, ${time(t)}`;

const host = (url: string) => new URL(url).host;
const middle = (s: string) => (s.length > 34 ? `${s.slice(0, 18)}…${s.slice(-10)}` : s);

interface Options {
  className?: string;
  /** What this one is, after what its field is. In Markdown, with links from the repository's root. */
  note?: string;
  /** The element, a `span` if not said. */
  as?: string;
}

/** A record being drawn. Asking for a field that the example hasn't got fails the build. */
class View {
  readonly used = new Set<string>();
  private readonly record: Value;
  private readonly tips: ReadonlyMap<Token, Tip>;
  private readonly place: (tip: Tip) => number;

  constructor(record: Value, tips: ReadonlyMap<Token, Tip>, place: (tip: Tip) => number) {
    this.record = record;
    this.tips = tips;
    this.place = place;
  }

  /** A value, and what's said of the last named member on the way to it. */
  private find(path: string): { value: Value; tip: Tip } | undefined {
    let value: Value | undefined = this.record;
    let tip: Tip | undefined;
    for (const name of path.split(JOIN)) {
      if (value?.type === 'array') value = value.items[Number(name)];
      else if (value?.type === 'object') {
        const member: Member | undefined = value.members.find((m) => m.name === name);
        value = member?.value;
        tip = (member && this.tips.get(member.key)) ?? tip;
      } else return undefined;
    }
    return value && tip ? { value, tip } : undefined;
  }

  private get(path: string) {
    const found = this.find(path);
    if (!found) throw new Error(`the example has no ${path}, which its drawing shows`);
    return found;
  }

  has(path: string): boolean {
    return this.find(path) !== undefined;
  }

  /** A string or number as the example writes it, or the name of a kind it names. */
  text(path: string): string {
    const { value } = this.get(path);
    if (value.type === 'scalar') return String(value.value);
    if (value.type === 'placeholder') return value.name;
    throw new Error(`${path} is ${value.type}, not text`);
  }

  /** The path of each element of an array, or member of an object. */
  each(path: string): string[] {
    const { value } = this.get(path);
    const names = value.type === 'array' ? value.items.map((_, i) => String(i)) : value.type === 'object' ? value.members.map((m) => m.name) : [];
    return names.map((n) => path + JOIN + n);
  }

  /** A part of the drawing that shows a field. */
  part(path: string, children: Child, { className = '', note, as = 'span' }: Options = {}): Element {
    const { tip } = this.get(path);
    this.used.add(path);
    return h(as, { className: ['pv', ...className.split(' ').filter(Boolean)], dataTip: this.place(note ? { ...tip, note } : tip), dataField: path }, [children].flat() as ElementContent[]);
  }

  /** A field as it's written. */
  plain(path: string, options?: Options): Element {
    return this.part(path, mono(this.text(path)), options);
  }

  /** Whoever a field names. */
  person(path: string, { note = '', className = '' }: Options = {}): Element {
    const did = this.text(path);
    if (did === 'did:null:null') return this.part(path, 'nobody', { className, note: 'The DID that names no one. Who sent it isn’t to be seen.' });
    const name = nameOf(did);
    return this.part(path, [avatar(name), h('strong', name)], { className: `pv-person ${className}`, note: `${note} ${PROFILE}`.trim() });
  }

  when(path: string, as: (t: string) => string = moment, before = ''): Element {
    return this.part(path, before + as(this.text(path)), { className: 'pv-when', note: 'Shown here in UTC. An app shows it in the reader’s own time.' });
  }

  /** The record's `content`, with its facets. */
  content(): Element {
    const points = [...this.text('body/content')];
    const children: Child[] = [];
    let at = 0;
    for (const path of this.has('body/facets') ? this.each('body/facets') : []) {
      const [start, end] = [Number(this.text(`${path}/start`)), Number(this.text(`${path}/end`))];
      const variant = this.text(`${path}/feature/variant`);
      const text = points.slice(start, end).join('');
      const is: Record<string, string> = {
        mention: 'a mention, and `uri` says of whom',
        link: 'a link, and `uri` says where to, in full',
        topic: 'a hashtag, and `topic` says which',
        emoji: 'a custom emoji, and `cid` says which of `emojis`',
      };
      children.push(points.slice(at, start).join(''));
      children.push(this.part(path, variant === 'emoji' ? blobcat() : text, { className: `pv-${variant}`, note: `This one is ${is[variant]}. It’s characters ${start} to ${end} of \`content\`, which are \`${text}\`.` }));
      at = end;
    }
    children.push(points.slice(at).join(''));
    return this.part('body/content', children, { as: 'div', className: 'pv-content' });
  }

  /** Something the record only points to, as an app shows it once fetched. */
  fetched(path: string, says: string): Element {
    const did = /did:key:[^/]+/.exec(this.text(path))![0];
    return this.part(path, [h('span', { className: ['pv-person'] }, [avatar(nameOf(did)), h('strong', nameOf(did))]), h('span', { className: ['pv-says'] }, says)], { className: 'pv-fetched', note: FETCHED });
  }

  /** Something encrypted, as whoever can't open it sees it. */
  sealed(path: string, note: string): Element {
    return this.part(path, [icon('lock'), h('span', { className: ['pv-noise'], ariaHidden: 'true' }), h('span', { className: ['pv-sr'] }, 'Encrypted')], { className: 'pv-sealed', as: 'div', note });
  }

  relays(path: string): Element[] {
    return this.each(path).map((p) => this.part(p, [icon('server'), host(this.text(p))], { className: 'pv-tagged' }));
  }
}

// ---------------------------------------------------------------------------
// The kinds

interface Drawing {
  /** What it's a drawing of. */
  caption: string;
  draw: (v: View) => Child[];
}

/** The post of Ivy's that the examples answer, react to and pass on. */
const IVYS_POST = 'How big is a post-quantum signature?';

/** One entry of a list of facts. */
const fact = (name: string, ...value: Child[]) => div('pv-fact', h('span', { className: ['pv-name'] }, name), h('span', { className: ['pv-value'] }, value as ElementContent[]));

const DRAWINGS: Record<string, Drawing> = {
  profile: {
    caption: 'As an app might show it',
    draw: (v) => {
      const name = v.text('body/name');
      return [
        div('pv-banner'),
        v.part('body/name', [avatar(name), h('strong', name)], { as: 'div', className: 'pv-hero', note: 'This profile has no `avatar`, so an app shows something of its own, such as an initial.' }),
        v.plain('author'),
        v.content(),
        line(
          v.part('body/location', [icon('pin'), v.text('body/location')], { className: 'pv-tagged' }),
          v.each('body/links').map((p) => v.part(p, [icon('link'), host(v.text(`${p}/url`))], { className: 'pv-tagged pv-link' })),
        ),
        div('pv-foot', v.when('published', day, 'Since '), v.when('updated', day, 'Changed ')),
      ];
    },
  },
  follow: {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-pair', v.person('author'), h('span', { className: ['pv-between'] }, ['follows', icon('arrow')]), v.person('slot', { note: 'Whom they follow is the slot itself, so there’s one record for each person followed.' })),
      div('pv-foot', v.when('published', day, 'Since ')),
    ],
  },
  post: {
    caption: 'As an app might show it',
    draw: (v) => [div('pv-head', v.person('author'), v.when('published')), v.content()],
  },
  comment: {
    caption: 'As an app might show it',
    draw: (v) => [v.fetched('body/parent', IVYS_POST), div('pv-reply', div('pv-head', v.person('author'), v.when('published')), v.content())],
  },
  reaction: {
    caption: 'As an app might show it',
    draw: (v) => [
      v.fetched('body/subject', IVYS_POST),
      div(
        'pv-line',
        v.each('body/reactions').map((p) => {
          const custom = v.text(p).startsWith('bafkrei');
          return v.part(p, custom ? blobcat() : v.text(p), { className: 'pv-reaction', note: custom ? 'This one is a custom emoji: the `cid` of an entry in `emojis`, which says where its picture is.' : 'This one is an emoji.' });
        }),
        v.person('author'),
        v.when('published'),
      ),
    ],
  },
  repost: {
    caption: 'As an app might show it',
    draw: (v) => [div('pv-head', icon('repost'), v.person('author'), 'reposted', v.when('published')), v.fetched('body/subject', IVYS_POST)],
  },
  'payment-methods': {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-head', 'Pay', v.person('author')),
      div(
        'pv-rows',
        v.each('body/methods').map((p, i) => {
          const [, scheme, to] = /^([a-z]+):(.*)$/.exec(v.text(p))!;
          return v.part(p, [h('strong', scheme![0]!.toUpperCase() + scheme!.slice(1)), mono(middle(to!))], { as: 'div', className: 'pv-row', note: i ? undefined : 'This one is first, so it’s the one to use if the payer can.' });
        }),
      ),
    ],
  },
  wrap: {
    caption: 'As a relay sees it: an envelope it can’t open',
    draw: (v) => [
      div(
        'pv-envelope',
        div('pv-head', h('span', ['From ', v.person('author')]), v.when('published')),
        div('pv-address', h('span', 'To'), v.person('body/to')),
        v.sealed('body/ciphertext', 'Whoever it’s for sees a whole record here, signed by whoever sent it.'),
        div('pv-foot', h('span', ['Inside: ', v.part('body/kind', `a ${v.text('body/kind')}`)]), h('span', { className: ['pv-tagged'] }, [icon('key'), 'Opened by ', v.plain('body/key')])),
      ),
    ],
  },
  room: {
    caption: 'As an app might show it, to those in the room',
    draw: (v) => [
      div('pv-head', v.person('slot', { note: 'The slot is a person, so this room is between them and its author.' }), v.part('body/members', [...v.each('body/members').map((p) => avatar(nameOf(v.text(p)))), `${v.each('body/members').length} people`], { className: 'pv-stack' })),
      div(
        'pv-facts',
        fact('Started', v.person('author'), v.when('published')),
        fact('Encrypted', v.part('body/secret', [icon('lock'), mono(v.text('body/secret'))], { className: 'pv-tagged', note: 'An app uses it, and needn’t show it. Whoever has it can read all that’s said under it.' })),
        fact('Kept on', v.relays('body/relays')),
      ),
    ],
  },
  'room-record': {
    caption: 'As a relay sees it: something said, it can’t tell what or by whom',
    draw: (v) => [
      div('pv-head', h('span', ['From ', v.person('author')]), v.when('published')),
      v.sealed('body/ciphertext', 'The room’s members see a signed record here, such as a message.'),
      div('pv-foot', h('span', ['In the room ', v.plain('body/locator')])),
    ],
  },
  message: {
    caption: 'As an app might show it, to those in the room',
    draw: (v) => [
      div('pv-room', icon('lock'), ' Room ', v.plain('body/locator')),
      div('pv-chat', div('pv-head', v.person('author'), v.when('published', time)), v.content()),
    ],
  },
  'message-reaction': {
    caption: 'As an app might show it, to those in the room',
    draw: (v) => [
      div('pv-room', icon('lock'), ' Room ', v.plain('body/locator')),
      div('pv-chat', v.fetched('body/subject', 'Lunch?'), line(v.each('body/reactions').map((p) => v.part(p, v.text(p), { className: 'pv-reaction' })), v.person('author'))),
    ],
  },
  'room-leave': {
    caption: 'As an app might show it, to those in the room',
    draw: (v) => [
      div('pv-room', icon('lock'), ' Room ', v.plain('body/locator')),
      div('pv-event', icon('leave'), v.person('author'), 'left the room', v.when('published')),
    ],
  },
  site: {
    caption: 'As a browser might show it',
    draw: (v) => [
      div(
        'pv-window',
        div('pv-tab', v.part('body/title', v.text('body/title'))),
        div('pv-bar', v.person('author'), '/', v.plain('slot', { note: 'Which of its author’s sites it is.' })),
        v.part('body/manifest', [h('span', { className: ['pv-page'], ariaHidden: 'true' }, [h('i'), h('i'), h('i'), h('i')]), h('span', { className: ['pv-sr'] }, 'The site’s pages')], { as: 'div', note: 'Its pages are in none of this: the manifest lists them, and it’s fetched by its `cid`.' }),
      ),
      line(
        v.each('body/servers').map((p) => v.part(p, [icon('server'), host(v.text(p))], { className: 'pv-tagged' })),
        v.part('body/source', [icon('code'), 'Source'], { className: 'pv-tagged pv-link' }),
        v.when('updated', day, 'Published '),
      ),
    ],
  },
  'channel-message': {
    caption: 'As a relay sees it: one program writes to another',
    draw: (v) => [
      div(
        'pv-pair',
        v.part('author', [icon('program'), mono(v.text('author'))], { className: 'pv-program', note: 'An identity that this program made for the channel, and nobody’s own.' }),
        h('span', { className: ['pv-between'] }, icon('arrow')),
        v.part('body/to', [icon('program'), mono(v.text('body/to'))], { className: 'pv-program' }),
      ),
      v.sealed('body/ciphertext', 'The other program sees a request here, such as to sign a post, or the answer to one.'),
      div('pv-foot', h('span', { className: ['pv-tagged'] }, [icon('key'), 'Opened by ', v.plain('body/key')]), v.when('expires', time, 'Gone at ')),
    ],
  },
  'channel-request': {
    caption: 'As a relay sees it: an app asks to connect, to whoever has its QR code',
    draw: (v) => [
      div('pv-head', v.part('author', [icon('program'), mono(v.text('author'))], { className: 'pv-program', note: 'An identity that the app made for the channel, and nobody’s own.' }), v.when('expires', time, 'Good until ')),
      v.sealed('body/ciphertext', 'Whoever has the QR code sees what the app asks for here.'),
      div('pv-foot', h('span', ['Found by ', v.plain('body/locator')])),
    ],
  },
  'kind-info': {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-head', v.part('body/title', h('strong', v.text('body/title')), { className: 'pv-title' }), v.part('body/status', v.text('body/status'), { className: 'pv-badge' })),
      v.part('body/summary', v.text('body/summary'), { as: 'div' }),
      div(
        'pv-facts',
        fact('Kind', v.part('slot', mono(`<${v.text('slot')}>`), { note: 'The kind it describes.' })),
        v.each('body/fields').map((p) => v.part(p, [h('span', { className: ['pv-name', 'pv-mono'] }, p.split(JOIN).at(-1)!), h('span', { className: ['pv-value'] }, v.text(p))], { as: 'div', className: 'pv-fact' })),
        fact('If unknown', v.part('body/fallback', v.each('body/fallback').map((p) => v.text(p)).join(', or else '), { className: 'pv-mono' })),
      ),
      div('pv-foot', h('span', { className: ['pv-by'] }, ['By ', v.person('author')]), v.when('published', day)),
    ],
  },

  // The protocol's own
  key: {
    caption: 'As a signer might show it',
    draw: (v) => [
      div('pv-head', v.part('body/name', [icon('phone'), h('strong', v.text('body/name'))], { className: 'pv-tagged pv-title' }), v.when('body/until', day, 'Signs until ')),
      div('pv-facts', fact('Signs for', v.person('author')), fact('Public key', v.plain('body/publicKey')), fact('Added', v.when('published', day))),
    ],
  },
  'encryption-key': {
    caption: 'As a signer might show it',
    draw: (v) => [
      div('pv-head', v.part('body/name', [icon('lock'), h('strong', v.text('body/name'))], { className: 'pv-tagged pv-title' })),
      div('pv-facts', fact('Encrypt to', v.plain('body/publicKey')), fact('Since', v.when('published', day))),
    ],
  },
  deletion: {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-event', icon('bin'), v.person('author'), 'deleted', v.each('body/identities').map((p) => v.part(p, ['everything by ', nameOf(v.text(p))], { note: PROFILE }))),
      div('pv-foot', v.when('published')),
    ],
  },
  auth: {
    caption: 'As a signer might show it',
    draw: (v) => [
      div('pv-head', 'Sign in to', v.part('body/url', h('strong', host(v.text('body/url'))), { className: 'pv-title' })),
      div('pv-facts', fact('As', v.person('author')), fact('With the key', v.plain('key')), fact('Good', v.when('published', moment, 'from '), v.when('expires', time, 'to '))),
    ],
  },
  space: {
    caption: 'As an app might show it, to its members',
    draw: (v) => [
      div('pv-head', v.part('body/name', h('strong', v.text('body/name')), { className: 'pv-title' }), v.part('body/type', v.text('body/type'), { className: 'pv-badge' })),
      v.content(),
      div('pv-facts', fact('Owner', v.person('author')), fact('Kept on', v.relays('body/relays'))),
    ],
  },
  member: {
    caption: 'As an app might show it, to the space’s members',
    draw: (v) => [
      div('pv-head', 'Members of', v.part('space', h('strong', 'Book Club'), { className: 'pv-title', note: 'The record has only the URI. The name is from the [space’s own record](spec/10-spaces.md#1-the-space-record).' })),
      div('pv-rows', div('pv-row', v.person('slot', { note: 'Who the member is.' }), v.part('body/role', v.text('body/role'), { className: 'pv-badge' }))),
      div('pv-foot', h('span', { className: ['pv-by'] }, ['Added by ', v.person('author', { note: 'The space’s owner.' })])),
    ],
  },
  homes: {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-head', 'Where to find all they publish'),
      div('pv-rows', v.each('body/relays').map((p, i) => v.part(p, [icon('server'), h('strong', host(v.text(p))), h('span', { className: ['pv-name'] }, i ? 'then this' : 'try first')], { as: 'div', className: 'pv-row' }))),
    ],
  },
};

/** The drawing of a kind's example, with what it leaves out listed under it. */
export function preview(kind: string, record: Value, tips: ReadonlyMap<Token, Tip>, place: (tip: Tip) => number): Element {
  const drawing = DRAWINGS[kind];
  if (!drawing) throw new Error(`explain/preview.ts has no drawing of a ${kind}`);
  const view = new View(record, tips, place);
  const card = h('div', { className: ['pv-card', `pv-of-${kind}`] }, drawing.draw(view) as ElementContent[]);

  const names = (v: Value | undefined, before = '') => (v?.type === 'object' ? v.members.map((m) => before + m.name) : []);
  const seen = [...view.used];
  // `kind` is why it's drawn as it is.
  const unseen = [...names(record), ...names(memberOf(record, 'body'), `body${JOIN}`)].filter((p) => p !== 'body' && p !== 'kind' && !seen.some((s) => s === p || s.startsWith(p + JOIN)));
  return h('figure', { className: ['preview'] }, [
    h('figcaption', [h('strong', drawing.caption), h('span', 'Point at a part, or tap it, to see its field.')]),
    card,
    unseen.length ? h('p', { className: ['pv-unseen'] }, ['Not shown: ', ...unseen.flatMap((p) => [view.part(p, p.split(JOIN).at(-1)!, { as: 'code' }), ' '])]) : null,
  ]);
}
