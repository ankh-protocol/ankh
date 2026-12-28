// What a record of each kind looks like to whoever uses it, drawn from the
// example on the kind's page and put above it (blocks.ts). Each part of a
// drawing is a field of the record: pointing at one says what that field is,
// and marks it in the example (scripts/tips.ts).
//
// All that's drawn is in the record, but for the names and pictures of people
// and what a record only points to, which an app fetches: the tips say so.

import type { Element, ElementContent } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { h } from 'hastscript';
import { type Member, type Token, type Value } from './json';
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
  server: '<path d="M4 4h16v6H4zM4 14h16v6H4z"/><path d="M8 7h.01M8 17h.01"/>',
  link: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1"/><path d="M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
  pin: '<path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/>',
  repost: '<path d="M4 12V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3"/><path d="M20 12v3a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/>',
  arrow: '<path d="M4 12h16M14 6l6 6-6 6"/>',
  bin: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  program: '<path d="M3 5h18v14H3zM3 9h18"/><path d="M6 7h.01"/>',
  branch: '<circle cx="7" cy="5" r="2.200"/><circle cx="7" cy="19" r="2.200"/><circle cx="17" cy="8" r="2.200"/><path d="M7 7.200v9.600M17 10.200c0 4-10 2.500-10 6"/>',
  dot: '<circle cx="12" cy="12" r="9"/><path d="M12 12h.01"/>',
  mute: '<path d="M4 9.500v5h3.500L12 19V5L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5"/>',
  flag: '<path d="M5 21V4h13l-3 4.500 3 4.500H5"/>',
  leave: '<path d="M13 4H5v16h8M10 12h11M17 8l4 4-4 4"/>',
  enter: '<path d="M11 4h8v16h-8M3 12h11M10 8l4 4-4 4"/>',
  tag: '<path d="M4 4h8l8 8-8 8-8-8z"/><path d="M8 8h.01"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
} as const;

const icon = (name: keyof typeof ICONS) => svg(ICONS[name], 'pv-icon');

/** Stands in for the picture of the examples' custom emoji, whose URL leads nowhere. */
const blobcat = () =>
  svg(
    '<path d="M5 14C4 8 5 4 7 4c2 0 3 3 4 3h10c1 0 2-3 4-3 2 0 3 4 2 10 2 5 1 13-11 13S3 19 5 14z" fill="#fcc21b" stroke="#c98a06"/><path d="M11 14v2.5M21 14v2.5" stroke="#3b2a12" stroke-width="2.6"/><path d="M13 19.5c1 1.6 2.6 1.6 3 0 .4 1.6 2 1.6 3 0" stroke="#3b2a12"/>',
    'pv-emoji',
    32,
  );

/** A picture, in place of one of the examples', whose URLs lead nowhere. */
const picture = (name: keyof typeof PICTURES, className: string) => {
  const [width, height, body] = PICTURES[name];
  return fromHtml(`<svg class="${className}" viewBox="0 0 ${width} ${height}" aria-hidden="true" preserveAspectRatio="xMidYMid slice">${body}</svg>`, { fragment: true }).children[0] as Element;
};

const PICTURES = {
  Heidi: [64, 64, '<path fill="#8fc5ee" d="M0 0h64v64H0z"/><path fill="#5d76a8" d="M0 42 17 14l13 20L46 12l18 28v24H0z"/><path fill="#fff" d="m17 14-6 10 4-2 3 3 4-3zM46 12l-7 10 5-2 3 3 5-2z"/><path fill="#5a3420" d="M18 50V34a14 14 0 0 1 28 0v16z"/><path fill="#e8b48f" d="M28 40h8v11h-8z"/><ellipse cx="32" cy="35" rx="9" ry="10.5" fill="#f3c8a6"/><path fill="#5a3420" d="M22 34c1-9 6-11 11-11 6 0 9 4 9 11-5-1-9-3-11-7-1 4-4 6-9 7z"/><path fill="#cf3a1c" d="M9 64c1-12 10-16 19-16 1 3 7 3 8 0 9 0 18 4 19 16z"/><path fill="none" stroke="#5a3420" stroke-width="1.6" stroke-linecap="round" d="M28.500 35.500v.6M35.500 35.500v.6M29 40.500c2 1.700 4 1.700 6 0"/>'],
  Ivy: [64, 64, '<path fill="#cfe8c4" d="M0 0h64v64H0z"/><path fill="#1f7a4d" d="m32 8 7 13 15-3-5 14 7 11-16 1-8 12-8-12-16-1 7-11-5-14 15 3z"/><path fill="none" stroke="#cfe8c4" stroke-width="2" stroke-linecap="round" d="M32 18v42M32 42 18 26M32 42l14-16"/>'],
  Olivia: [64, 64, '<path fill="#f3e3b8" d="M0 0h64v64H0z"/><path fill="none" stroke="#6b5a2a" stroke-width="2.500" stroke-linecap="round" d="M14 54C24 44 38 28 50 10"/><path fill="#7d9a45" d="M24 43C12 42 8 34 7 28c9 0 16 5 17 15zM35 30c-9-3-12-10-12-17 8 2 13 8 12 17zM41 23c9 2 15-2 18-7-8-3-15 0-18 7z"/><circle cx="37" cy="42" r="7" fill="#4c5a24"/><circle cx="26" cy="53" r="5.500" fill="#5e6e2c"/>'],
  banner: [600, 200, '<path fill="#f7a35c" d="M0 0h600v200H0z"/><path fill="#f3c06b" d="M0 60h600v140H0z"/><circle cx="410" cy="92" r="34" fill="#fff1c9"/><path fill="#b9738c" d="m0 120 70-52 60 44 86-70 78 72 66-40 80 52 70-58 90 60v72H0z"/><path fill="#fff" opacity=".75" d="m216 42-26 21 14-3 13 8 12-10 12 6z"/><path fill="#6a5490" d="m0 158 90-54 74 46 96-62 84 60 90-44 76 40 90-34v90H0z"/><path fill="#2c2f63" d="m0 186 120-36 100 28 110-34 120 34 150-30v52H0z"/>'],
  whiteboard: [480, 270, '<path fill="#b9b3a6" d="M0 0h480v270H0z"/><path fill="#8d95a3" d="M52 24h376v210H52z"/><path fill="#fbfcfd" d="M60 32h360v194H60z"/><path fill="#6f7785" d="M150 234h180v9H150z"/><path fill="#1c3fb4" d="M172 228h34v7h-34z"/><path fill="#cf3a1c" d="M216 228h34v7h-34z"/><path fill="none" stroke="#1c3fb4" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" d="M240 121c-27-20-29-67 1-68 29 0 26 48-1 68zM197 129c28-3 58-2 86 0M240 124c2 28-1 52 1 80"/><path fill="none" stroke="#cf3a1c" stroke-width="4" stroke-linecap="round" d="M330 78c-14-3-30 1-44 10M286 88l11-10M286 88l14 4M340 70h44M340 84h30M92 180h54M92 194h38M92 166h46"/>'],
  books: [64, 64, '<path fill="#f0ac24" d="M0 0h64v64H0z"/><path fill="#cf3a1c" d="M12 42h40v10H12z"/><path fill="#1c3fb4" d="M16 30h36v10H16z"/><path fill="#0a665b" d="M11 18h36v10H11z"/><path fill="#fff" d="M44 44h8v6h-8zM16 32h7v6h-7zM39 20h8v6h-8z"/>'],
  pen: [64, 64, '<path fill="#132a86" d="M0 0h64v64H0z"/><path fill="#f6b73c" d="m32 8 13 25-8 14H27l-8-14z"/><path fill="none" stroke="#132a86" stroke-width="2.500" d="M32 8v24"/><circle cx="32" cy="34" r="3.500" fill="#132a86"/><path fill="#fff" d="M26 49h12v7H26z"/>'],
  lantern: [64, 64, '<path fill="#1d2140" d="M0 0h64v64H0z"/><circle cx="32" cy="36" r="22" fill="#f0ac24" opacity=".25"/><path fill="none" stroke="#e8e2d0" stroke-width="3" d="M24 18a8 8 0 0 1 16 0"/><path fill="#e8e2d0" d="M22 18h20l3 6H19zM19 50h26v5H19z"/><path fill="#ffe3a0" d="M22 24h20v26H22z"/><path fill="#ea7a1c" d="M32 29c5 6 7 9 7 13a7 7 0 0 1-14 0c0-4 2-7 7-13z"/><path fill="#fff1c9" d="M32 38c2 3 3 4 3 6a3 3 0 0 1-6 0c0-2 1-3 3-6z"/>'],
} as const satisfies Record<string, readonly [number, number, string]>;

/** Who the examples' identities are. An app has a name and a picture from each one's profile. */
const PEOPLE: Record<string, 'Heidi' | 'Ivy' | 'Olivia'> = {
  'did:key:uoCQVf6g…tppw': 'Heidi',
  'did:key:uoCQ1CJy…dKsw': 'Ivy',
  'did:key:uoCQQb8w…k2lQ': 'Olivia',
};
const nameOf = (did: string) => {
  const name = PEOPLE[did];
  if (!name) throw new Error(`explain/preview.ts has no name for ${did}`);
  return name;
};

const PROFILE = 'The record has only the DID. The name and picture are from their [Profile](kinds/profile.md).';
const FETCHED = 'The record has only the URI. An app fetches what it leads to.';

const avatar = (name: 'Heidi' | 'Ivy' | 'Olivia') => picture(name, 'pv-avatar');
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

/** What the types of the examples' builds are called (kinds/app.md#builds). */
const PACKAGES: Record<string, string> = {
  'text/html': 'Web',
  'application/vnd.android.package-archive': 'APK',
  'application/vnd.flatpak': 'Flatpak',
};
const SYSTEMS: Record<string, string> = { android: 'Android', linux: 'Linux' };

/** What a build of an app is for, in words: its system, if it says one, and what sort of package it is. */
function buildName(v: View, path: string): string {
  const type = v.text(`${path}/type`);
  const name = PACKAGES[type];
  if (!name) throw new Error(`explain/preview.ts has no name for ${type}`);
  return v.has(`${path}/os`) ? `${SYSTEMS[v.text(`${path}/os`)]} ${name}` : name;
}

/** The name of the repository that an issue or a pull request is about. */
const inRepository = (v: View) => v.part('body/repository', mono(v.text('body/repository').split('/').at(-1)!), { note: 'The record has the address, which ends in the repository’s name.' });

/** The little Markdown that the examples have: paragraphs, numbered lists and code. */
function markdown(v: View): Element {
  const inline = (s: string) => s.split('`').map((t, i) => (i % 2 ? mono(t) : t));
  const blocks = v.text('body/content').split('\n\n').map((block) => {
    const lines = block.split('\n');
    return lines.every((l) => /^\d+\. /.test(l)) ? h('ol', lines.map((l) => h('li', inline(l.replace(/^\d+\. /, ''))))) : h('p', inline(block));
  });
  return v.part('body/content', blocks, { as: 'div', className: 'pv-content' });
}

interface Drawing {
  /** What it's a drawing of, for those who can't see it. */
  caption: string;
  draw: (v: View) => Child[];
}

/** The post of Ivy's that the examples answer, react to and pass on. */
const IVYS_POST = 'How big is a post-quantum signature?';

/** One entry of a list of facts. */
const fact = (name: string, ...value: Child[]) => div('pv-fact', h('span', { className: ['pv-name'] }, name), h('span', { className: ['pv-value'] }, value as ElementContent[]));

/** An account as an app might show it: what it's called, and where. */
const elsewhere = (uri: string) => {
  if (uri.startsWith('acct:')) return uri.slice('acct:'.length);
  if (uri.startsWith('did:pkh:eip155:1:')) return `${middle(uri.split(':').at(-1)!)} on Ethereum`;
  const github = /^https:\/\/github\.com\/(.*)$/.exec(uri);
  if (!github) throw new Error(`explain/preview.ts can't name ${uri}`);
  return `${github[1]} on GitHub`;
};

/** A tip's amount in words (kinds/fields.md#money). */
const money = (amount: string, currency: string) => {
  if (currency !== 'msat') throw new Error(`explain/preview.ts can't write an amount of ${currency}`);
  return `${(Number(amount) / 1000).toLocaleString('en-US')} sats`;
};

/** The question of Heidi's that a vote is in, and the option it's for (kinds/poll.md). */
const POLL = { question: 'Which signature would you use for a chat app?', first: 'Falcon-512' };

const DRAWINGS: Record<string, Drawing> = {
  profile: {
    caption: 'As an app might show it',
    draw: (v) => {
      return [
        v.part('body/banner', picture('banner', 'pv-picture'), { as: 'div', className: 'pv-banner' }),
        v.part('body/avatar', picture('Heidi', 'pv-picture'), { as: 'div', className: 'pv-face' }),
        v.part('body/name', v.text('body/name'), { as: 'div', className: 'pv-hero' }),
        v.part('body/account', elsewhere(v.text('body/account')), { as: 'div', className: 'pv-title', note: 'Shown only once the domain’s file is found to name this identity.' }),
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
      div('pv-pair', v.person('author'), h('span', { className: ['pv-between'] }, ['follows', icon('arrow')]), v.person('body/subject', { note: 'This one is a person on Ankh. It could be anyone or anything with a URI.' })),
      div('pv-foot', v.part('body/protocol', ['Protocol: ', v.text('body/protocol')]), v.when('published', day, 'Since ')),
    ],
  },
  mute: {
    caption: 'As an app might show it, to its author alone',
    draw: (v) => [
      div('pv-event', icon('mute'), v.person('author'), 'muted', v.person('body/subject', { note: 'Whom they mute. The slot says nothing of it.' })),
      div('pv-foot', v.when('published', day, 'Since '), v.when('expires', day, 'Until ')),
    ],
  },
  'muted-words': {
    caption: 'As a relay sees it: a list it can’t open',
    draw: (v) => [
      div('pv-head', h('span', { className: ['pv-tagged', 'pv-title'] }, [icon('mute'), h('strong', 'Muted words')]), v.person('author'), v.when('updated', day, 'Changed ')),
      v.sealed('body/muted', 'Only its author sees the words and topics here.'),
      div('pv-foot', h('span', { className: ['pv-tagged'] }, [icon('key'), 'Opened by ', v.plain('body/key')])),
    ],
  },
  report: {
    caption: 'As an app might show it, to whoever it’s to',
    draw: (v) => [
      div('pv-event', icon('flag'), v.person('author'), 'reported', v.part('body/reason', v.text('body/reason'), { className: 'pv-title' })),
      v.fetched('body/subject', 'Send me 1 coin, and I’ll send you 2 back!'),
      v.content(),
      div('pv-foot', h('span', { className: ['pv-tagged'] }, ['To ', ...v.each('body/to').map((p) => v.person(p, { note: 'They run the relay, and only they and the author are given this.' }))]), v.when('published')),
    ],
  },
  standing: {
    caption: 'As an app that goes by its author might show it',
    draw: (v) => [
      div('pv-head', v.person('slot', { note: 'Whose standing it is.' }), v.part('body/standing', v.text('body/standing'), { className: 'pv-badge' })),
      div('pv-foot', h('span', { className: ['pv-by'] }, ['Let in by ', v.person('author', { note: 'The turnstile, whose word the app goes by.' })]), v.when('published', day)),
    ],
  },
  label: {
    caption: 'As an app might show it, to those who go by this labeler',
    draw: (v) => [
      v.fetched('body/subject', IVYS_POST),
      line(icon('tag'), v.each('body/words').map((p) => v.part(p, v.text(p), { className: 'pv-badge', note: 'What an app does with it, such as hide the post or only say so, its user chooses.' })), v.part('body/content', `“${v.text('body/content')}”`)),
      div('pv-foot', h('span', { className: ['pv-by'] }, ['Says ', v.person('author', { note: 'The labeler, whom the reader or the app chose.' })]), v.when('published', day)),
    ],
  },
  article: {
    caption: 'As an app might show it',
    draw: (v) => {
      const [first, heading, last] = v.text('body/content').split('\n\n') as [string, string, string];
      const [, before, name, after] = /^(.*)\[(.*)\]\([^)]*\)(.*)$/.exec(last)!;
      return [
        v.part('body/image', picture('whiteboard', 'pv-picture'), { as: 'div', className: 'pv-media' }),
        v.part('body/title', v.text('body/title'), { as: 'div', className: 'pv-hero' }),
        v.part('body/summary', v.text('body/summary'), { as: 'div' }),
        div('pv-head', v.person('author'), v.when('published', day), v.when('updated', day, 'Changed ')),
        v.part('body/content', [h('p', first), h('p', [h('strong', heading.replace(/^#+ /, ''))]), h('p', [before!, h('span', { className: ['pv-mention'] }, name), after!])], { as: 'div', className: 'pv-content' }),
        line(v.each('body/topics').map((p) => v.part(p, `#${v.text(p)}`, { className: 'pv-topic' }))),
      ];
    },
  },
  list: {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-head', v.part('body/name', h('strong', v.text('body/name')), { className: 'pv-title' }), v.part('body/type', v.text('body/type'), { className: 'pv-badge' }), v.each('body/topics').map((p) => v.part(p, `#${v.text(p)}`, { className: 'pv-topic' }))),
      v.part('body/summary', v.text('body/summary'), { as: 'div' }),
      div('pv-foot', h('span', { className: ['pv-by'] }, ['By ', v.person('author')]), v.when('updated', day)),
    ],
  },
  'list-item': {
    caption: 'As an app might show it, on its list',
    draw: (v) => [
      div('pv-head', 'On', v.part('body/list', h('strong', 'Cryptographers'), { className: 'pv-title', note: 'The record has only the address. The name is from the [List](kinds/list.md) there.' })),
      div('pv-rows', div('pv-row', v.person('body/subject', { note: 'What’s on the list. It could be anything with a URI.' }), v.part('body/content', v.text('body/content')))),
      div('pv-foot', h('span', { className: ['pv-by'] }, ['Added by ', v.person('author')]), v.when('published', day)),
    ],
  },
  poll: {
    caption: 'As an app might show it, before one votes',
    draw: (v) => [
      div('pv-head', v.person('author'), v.when('published')),
      v.part('body/content', h('strong', v.text('body/content')), { as: 'div' }),
      div('pv-rows', v.each('body/options').map((p, i) => v.part(p, [v.text(p)], { as: 'div', className: 'pv-row', note: `A vote for this one says \`${i}\`.` }))),
      div('pv-foot', v.when('body/end', moment, 'Ends ')),
    ],
  },
  vote: {
    caption: 'As an app might show it',
    draw: (v) => [
      v.fetched('body/subject', POLL.question),
      div('pv-event', v.person('author'), 'chose', v.each('body/choices').map((p) => v.part(p, [icon('check'), POLL.first], { className: 'pv-tagged pv-badge', note: 'The place of the option, from 0. What it says is in the [Poll](kinds/poll.md).' })), v.when('published')),
    ],
  },
  tip: {
    caption: 'As an app might show it, once its recipient confirms it',
    draw: (v) => [
      div('pv-event', v.person('author'), 'tipped', v.person('body/recipient', { note: 'Who was paid.' }), v.part('body/amount', h('strong', money(v.text('body/amount'), v.text('body/currency'))), { className: 'pv-title', note: 'In thousandths of a satoshi, as `currency` says.' })),
      v.fetched('body/subject', 'Why Ankh uses Falcon'),
      v.content(),
      div('pv-foot', h('span', ['By ', v.part('body/method', v.text('body/method'))]), h('span', ['Payment ', v.plain('body/transaction')]), v.when('published')),
    ],
  },
  'tip-receipt': {
    caption: 'As an app might show it',
    draw: (v) => [
      v.fetched('body/subject', 'tipped 21,000 sats'),
      div('pv-event', icon('check'), v.person('author', { note: 'Whoever the tip was to. Nobody else’s receipt counts.' }), 'got it', v.when('published')),
    ],
  },
  post: {
    caption: 'As an app might show it',
    draw: (v) => [div('pv-head', v.person('author'), v.when('published')), v.content(), v.each('body/media').map((p) => v.part(p, picture('whiteboard', 'pv-picture'), { as: 'div', className: 'pv-media', note: 'This one is an image. Its `alt` is for those who can’t see it.' }))],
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
  account: {
    caption: 'As an app might show it, once checked',
    draw: (v) => [
      div('pv-head', v.person('author'), 'is also', v.part('body/subject', h('strong', elsewhere(v.text('body/subject'))), { className: 'pv-title' })),
      div('pv-facts', fact('Signed', v.part('body/proof/signature', [icon('key'), mono(v.text('body/proof/signature'))], { className: 'pv-tagged' }), v.when('body/proof/signed', day)), fact('Counts until', v.when('body/proof/until', day))),
    ],
  },
  'account-check': {
    caption: 'As an app might show it, to those who chose this verifier',
    draw: (v) => [
      div('pv-head', v.person('body/identity'), v.part('body/linked', v.text('body/linked') === 'true' ? 'is also' : 'isn’t'), v.part('body/subject', h('strong', elsewhere(v.text('body/subject'))), { className: 'pv-title' })),
      div('pv-foot', h('span', { className: ['pv-by'] }, ['Checked by ', v.person('author')]), v.when('updated', day), v.when('expires', day, 'Too old after ')),
    ],
  },
  'known-accounts': {
    caption: 'As a relay that holds the space sees it: whom it’s about, and not what was found',
    draw: (v) => [
      div('pv-head', h('span', { className: ['pv-by'] }, ['Kept by ', v.person('author')]), h('span', { className: ['pv-by'] }, ['About ', v.person('slot', { note: 'The slot is whose accounts they are, so there’s one record for each person.' })])),
      v.sealed('body/known', 'Only its author sees the accounts here, and when each was last found linked.'),
      div('pv-foot', h('span', { className: ['pv-tagged'] }, [icon('key'), 'Opened by ', v.plain('body/key')]), v.when('updated', day)),
    ],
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
      div('pv-chat', v.fetched('body/subject', 'Lunch?'), line(v.each('body/reactions').map((p) => v.part(p, v.text(p), { className: 'pv-reaction' })), v.person('author'), v.when('published', time))),
    ],
  },
  'room-leave': {
    caption: 'As an app might show it, to those in the room',
    draw: (v) => [
      div('pv-room', icon('lock'), ' Room ', v.plain('body/locator')),
      div('pv-event', icon('leave'), v.person('author'), 'left the room', v.when('published')),
    ],
  },
  'join-request': {
    caption: 'As an app might show it, to the space’s owner',
    draw: (v) => [
      div('pv-event', icon('enter'), v.person('author'), 'asks to join', v.part('body/subject', h('strong', 'Book Club'), { className: 'pv-title', note: 'The record has only the address. The name is from the [space’s own record](spec/12-spaces.md#1-the-space-record).' })),
      v.part('body/content', `“${v.text('body/content')}”`, { as: 'div' }),
      div('pv-foot', h('span', { className: ['pv-tagged'] }, [icon('key'), 'With the code ', v.plain('body/code')]), h('span', { className: ['pv-tagged'] }, ['To ', v.person('body/to', { note: 'The space’s owner. Only they and the author are given this.' })]), v.when('expires', day, 'Until ')),
    ],
  },
  invitation: {
    caption: 'As an app might show it, to whoever made it',
    draw: (v) => [
      div('pv-head', 'Invitation to', v.part('space', h('strong', 'Book Club'), { className: 'pv-title', note: 'The record has only the URI. The name is from the [space’s own record](spec/12-spaces.md#1-the-space-record).' }), v.part('body/role', v.text('body/role'), { className: 'pv-badge', note: 'What whoever uses it becomes.' })),
      v.part('body/content', v.text('body/content'), { as: 'div' }),
      div('pv-facts', fact('Code', v.part('body/code', [icon('key'), mono(v.text('body/code'))], { className: 'pv-tagged' })), fact('By', v.person('author')), fact('Good until', v.when('expires', day))),
    ],
  },
  site: {
    caption: 'As a browser might show it',
    draw: (v) => [
      div(
        'pv-window',
        div('pv-tab', v.part('body/icon', picture('pen', 'pv-picture'), { className: 'pv-small' }), v.part('body/title', v.text('body/title'))),
        div('pv-bar', v.person('author'), '/', v.plain('slot', { note: 'Which of its author’s sites it is.' })),
        v.part('body/manifest', [h('span', { className: ['pv-page'], ariaHidden: 'true' }, [h('i'), h('i'), h('i'), h('i')]), h('span', { className: ['pv-sr'] }, 'The site’s pages')], { as: 'div', note: 'Its pages are in none of this: the manifest lists them, and it’s fetched by its `cid`.' }),
      ),
      v.part('body/summary', v.text('body/summary'), { as: 'div' }),
      line(
        v.each('body/mirrors').map((p) => v.part(p, [icon('server'), host(v.text(p))], { className: 'pv-tagged' })),
        v.part('body/source', [icon('code'), 'Source'], { className: 'pv-tagged pv-link' }),
        v.when('updated', day, 'Published '),
      ),
    ],
  },
  app: {
    caption: 'As a store might show it',
    draw: (v) => [
      div('pv-head', v.part('body/icon', picture('lantern', 'pv-picture'), { className: 'pv-square' }), v.part('body/name', h('strong', v.text('body/name')), { className: 'pv-title' }), v.each('body/topics').map((p) => v.part(p, v.text(p), { className: 'pv-badge' }))),
      v.part('body/summary', v.text('body/summary'), { as: 'div' }),
      div(
        'pv-facts',
        fact('By', v.person('author')),
        fact('For', v.each('body/builds').map((p) => v.part(p, buildName(v, p), { className: 'pv-badge' }))),
        fact('Opens', v.each('body/opens/0/kinds').map((p) => v.part(p, `${v.text(p)}s`, { note: 'Another app can send its user here to see one.' }))),
        fact('License', v.plain('body/license')),
      ),
      line(v.part('body/url', [icon('link'), host(v.text('body/url'))], { className: 'pv-tagged pv-link' }), v.part('body/source', [icon('code'), 'Source'], { className: 'pv-tagged pv-link' })),
    ],
  },
  release: {
    caption: 'As a store might show it',
    draw: (v) => [
      div(
        'pv-head',
        v.part('body/app', [h('span', { className: ['pv-square'] }, [picture('lantern', 'pv-picture')]), h('strong', { className: ['pv-title'] }, 'Lantern')], { className: 'pv-tagged', note: 'The record has only the address. The name and icon are from the [App](kinds/app.md) there.' }),
        v.part('body/version', v.text('body/version'), { className: 'pv-title' }),
        v.when('published', day),
      ),
      v.part('body/content', h('ul', v.text('body/content').split('\n').map((l) => h('li', l.replace(/^- /, '')))), { as: 'div' }),
      div(
        'pv-rows',
        v.each('body/files').map((p) =>
          v.part(p, [icon('download'), h('strong', buildName(v, p)), h('span', { className: ['pv-name'] }, v.each(`${p}/arches`).map((a) => v.text(a)).join(', ')), h('span', { className: ['pv-name'] }, `${(Number(v.text(`${p}/size`)) / 1024 ** 2).toFixed(1)} MiB`)], { as: 'div', className: 'pv-row' }),
        ),
      ),
      div('pv-foot', h('span', { className: ['pv-by'] }, ['By ', v.person('author')]), h('span', ['Channel: ', v.part('body/channel', v.text('body/channel'))]), h('span', ['Built from ', v.part('body/commit', mono(v.text('body/commit').slice(0, 7)))])),
    ],
  },
  'container-image': {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-head', h('span', { className: ['pv-tagged'] }, [icon('layers'), v.person('author'), '/', h('strong', { className: ['pv-title'] }, [v.plain('body/name'), ':', v.plain('body/tag')])]), v.when('updated', day, 'Pushed ')),
      v.part('body/summary', v.text('body/summary'), { as: 'div' }),
      div(
        'pv-facts',
        fact('Made for', v.part('body/manifest', 'any of several platforms', { note: 'The record has only that its manifest is an index, by its `type`. The index has the platforms, and it’s fetched by its `cid`.' })),
        fact('Kept on', v.each('body/mirrors').map((p) => v.part(p, [icon('server'), host(v.text(p))], { className: 'pv-tagged' }))),
      ),
      line(v.part('body/source', [icon('code'), 'Source'], { className: 'pv-tagged pv-link' })),
    ],
  },
  repository: {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-head', h('span', { className: ['pv-tagged'] }, [icon('code'), v.person('author'), '/', v.plain('slot', { note: 'The name that it’s cloned by.' })]), v.each('body/topics').map((p) => v.part(p, v.text(p), { className: 'pv-badge' }))),
      div('pv-line', v.part('body/name', h('strong', v.text('body/name')), { className: 'pv-title' })),
      v.part('body/summary', v.text('body/summary'), { as: 'div' }),
      div('pv-facts', fact('License', v.plain('body/license')), fact('First commit', v.part('body/firstCommit', mono(v.text('body/firstCommit').slice(0, 7))))),
      line(v.part('body/url', [icon('link'), host(v.text('body/url'))], { className: 'pv-tagged pv-link' }), v.each('body/clone').map((p) => v.part(p, [icon('server'), host(v.text(p))], { className: 'pv-tagged' })), v.when('updated', day, 'Changed ')),
    ],
  },
  'repository-state': {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-head', h('span', { className: ['pv-tagged'] }, [icon('branch'), v.person('author'), 'pushed to', v.plain('slot', { note: 'The slot is that of the [Repository](kinds/repository.md).' })]), v.when('updated')),
      div(
        'pv-facts',
        fact('Main branch at', v.part('body/commit', mono(v.text('body/commit').slice(0, 7)))),
        fact('Branches and commits', v.part('body/manifest', [icon('download'), `${v.text('body/manifest/size')} bytes`], { className: 'pv-tagged', note: 'Only the manifest’s size. It lists the branches, and the packs that have the commits.' })),
        fact('Kept on', v.each('body/mirrors').map((p) => v.part(p, [icon('server'), host(v.text(p))], { className: 'pv-tagged' }))),
      ),
    ],
  },
  issue: {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-head', h('span', { className: ['pv-tagged'] }, [icon('dot'), v.part('body/title', h('strong', v.text('body/title')), { className: 'pv-title' })]), v.each('body/topics').map((p) => v.part(p, v.text(p), { className: 'pv-badge' }))),
      markdown(v),
      div('pv-foot', h('span', { className: ['pv-by'] }, ['By ', v.person('author')]), h('span', ['In ', inRepository(v)]), v.when('published')),
    ],
  },
  'pull-request': {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-head', h('span', { className: ['pv-tagged'] }, [icon('branch'), v.part('body/title', h('strong', v.text('body/title')), { className: 'pv-title' })])),
      markdown(v),
      div(
        'pv-facts',
        fact('Into', v.plain('body/branch'), 'of', inRepository(v)),
        fact('Commits', v.part('body/base', mono(v.text('body/base').slice(0, 7))), '…', v.part('body/commit', mono(v.text('body/commit').slice(0, 7)))),
        fact('To fetch', v.each('body/packs').map((p) => v.part(p, [icon('download'), `${(Number(v.text(`${p}/size`)) / 1024).toFixed(1)} KiB`], { className: 'pv-tagged' }))),
      ),
      div('pv-foot', h('span', { className: ['pv-by'] }, ['By ', v.person('author')]), v.when('updated', moment, 'Changed ')),
    ],
  },
  'issue-status': {
    caption: 'As an app might show it, under the pull request',
    draw: (v) => [
      div('pv-event', icon('branch'), v.person('author'), v.part('body/status', v.text('body/status'), { className: 'pv-badge' }), 'as', v.part('body/commit', mono(v.text('body/commit').slice(0, 7))), v.when('updated')),
      v.fetched('body/subject', 'Draw the lantern in small windows'),
      line(v.each('body/topics').map((p) => v.part(p, v.text(p), { className: 'pv-badge' }))),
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

  // The protocol's own
  key: {
    caption: 'As a signer might show it',
    draw: (v) => [
      div('pv-head', h('span', { className: ['pv-tagged', 'pv-title'] }, [icon('key'), h('strong', 'Signing key')]), v.when('body/until', day, 'Signs until ')),
      div('pv-facts', fact('Signs for', v.person('author')), fact('Public key', v.plain('body/publicKey')), fact('Added', v.when('published', day))),
    ],
  },
  'encryption-key': {
    caption: 'As a signer might show it',
    draw: (v) => [
      div('pv-head', h('span', { className: ['pv-tagged', 'pv-title'] }, [icon('lock'), h('strong', 'Encryption key')])),
      div('pv-facts', fact('Encrypt to', v.plain('body/publicKey')), fact('For', v.person('author')), fact('Since', v.when('published', day))),
    ],
  },
  deletion: {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-event', icon('bin'), v.person('author'), 'deleted', v.each('body/addresses').map((p) => v.part(p, `a ${/<([a-z-]+)>/.exec(v.text(p))![1]}`, { note: 'Its address, which says what kind of record it was.' })), v.when('published')),
      v.part('body/content', `“${v.text('body/content')}”`, { as: 'div' }),
    ],
  },
  erasure: {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-event', icon('bin'), v.person('author'), 'erased', v.part('body/identity', 'everything they had published', { note: 'All records of the identity named, which is always the author’s own.' }), v.when('published')),
    ],
  },
  auth: {
    caption: 'As a signer might show it',
    draw: (v) => [
      div('pv-head', 'Sign in to', v.part('body/url', h('strong', host(v.text('body/url'))), { className: 'pv-title' }), 'for everything there'),
      div('pv-facts', fact('As', v.person('author')), fact('With the key', v.plain('key')), fact('Good', v.when('published', moment, 'from '), v.when('expires', time, 'to '))),
    ],
  },
  space: {
    caption: 'As an app might show it, to its members',
    draw: (v) => [
      div('pv-head', v.part('body/avatar', picture('books', 'pv-picture'), { className: 'pv-square', note: 'Encrypted, as any file in a hidden space is: `secret` opens it.' }), v.part('body/name', h('strong', v.text('body/name')), { className: 'pv-title' }), v.part('body/type', v.text('body/type'), { className: 'pv-badge' }), v.part('body/visibility', v.text('body/visibility'), { className: 'pv-badge' })),
      v.content(),
      div('pv-facts', fact('Owner', v.person('author'), v.when('published', day, 'since ')), fact('Kept on', v.relays('body/relays'))),
    ],
  },
  member: {
    caption: 'As an app might show it, to the space’s members',
    draw: (v) => [
      div('pv-head', 'Members of', v.part('space', h('strong', 'Book Club'), { className: 'pv-title', note: 'The record has only the URI. The name is from the [space’s own record](spec/12-spaces.md#1-the-space-record).' })),
      div('pv-rows', div('pv-row', v.person('slot', { note: 'Who the member is.' }), v.part('body/role', v.text('body/role'), { className: 'pv-badge' }))),
      div('pv-foot', h('span', { className: ['pv-by'] }, ['Added by ', v.person('author', { note: 'The space’s owner.' })]), v.when('published', day)),
    ],
  },
  homes: {
    caption: 'As an app might show it',
    draw: (v) => [
      div('pv-head', 'Where to find all that', v.person('author'), 'publishes'),
      div('pv-rows', v.each('body/relays').map((p, i) => v.part(p, [icon('server'), h('strong', host(v.text(p))), h('span', { className: ['pv-name'] }, i ? 'then this' : 'try first')], { as: 'div', className: 'pv-row' }))),
      div('pv-rows', v.each('body/files').map((p) => v.part(p, [icon('server'), h('strong', host(v.text(p))), h('span', { className: ['pv-name'] }, 'pictures and other files')], { as: 'div', className: 'pv-row' }))),
    ],
  },
};

/** The drawing of a kind's example. */
export function preview(kind: string, record: Value, tips: ReadonlyMap<Token, Tip>, place: (tip: Tip) => number): Element {
  const drawing = DRAWINGS[kind];
  if (!drawing) throw new Error(`explain/preview.ts has no drawing of a ${kind}`);
  const card = h('div', { className: ['pv-card', `pv-of-${kind}`] }, drawing.draw(new View(record, tips, place)) as ElementContent[]);
  return h('figure', { className: ['preview'], ariaLabel: drawing.caption }, [card]);
}
