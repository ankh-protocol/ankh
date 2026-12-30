// The demo's page: finding a match, playing it, talking in it, and looking at
// what goes over its channel.

import { RelayClient } from '../../ref/src/client.ts';
import type { AnkhRecord } from '../../ref/src/record.ts';
import { channelOf, createChannelSecret } from '../../ref/src/live/keys.ts';
import { PACKET_TAG, PERSON_TAG, readHeader } from '../../ref/src/live/packet.ts';
import type { Peer, Track } from '../../ref/src/live/session.ts';
import type { Transport } from '../../ref/src/live/socket.ts';
import { decodeEvent, decodeMedia, decodeShip, FORMAT, GAME, LOBBY_KIND, playerId, TRACK } from '../src/formats.ts';
import { rival, type Controls } from '../src/game.ts';
import { Arena, colorOf, GOLD } from './arena.ts';
import { nameOf, Person, valid } from './identity.ts';
import { Match, type Seen } from './match.ts';
import { framesOf, Pictures, Screen, sendSound, sound, Speaker, testCard, tone } from './media.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const relay = new RelayClient(document.querySelector<HTMLMetaElement>('meta[name=relay]')!.content);
/** With `?tone`, a tone in place of the microphone, for trying it without one. */
const TONE = new URLSearchParams(location.search).has('tone');
/** With `?websocket`, no WebTransport, to compare. */
const TRANSPORTS: Transport[] | undefined = new URLSearchParams(location.search).has('websocket') ? ['websocket'] : undefined;
const MAX_PLAYERS = 8;

const arena = new Arena($<HTMLCanvasElement>('arena'));
let me: Promise<Person> | undefined;
let match: Match | undefined;
const rivals: Match[] = [];

const say = (text: string) => ($(match ? 'notice' : 'status').textContent = text);
let quiet: ReturnType<typeof setTimeout> | undefined;
function notice(text: string): void {
  say(text);
  clearTimeout(quiet);
  quiet = setTimeout(() => say(''), 4_000);
}
const problem = (e: unknown) => {
  console.error(e);
  notice(e instanceof Error ? e.message : String(e));
};

// ---------------------------------------------------------------------------
// Before a match.

const name = $<HTMLInputElement>('name');
name.value = localStorage.getItem('star-duel/name') ?? '';

/** The identity takes a few seconds to make, so that starts at once. */
me = Person.create(relay);
me.catch(problem);

const lobbies = new Map<string, AnkhRecord>();
async function listLobbies(): Promise<void> {
  for (;;) {
    try {
      await relay.follow({ where: { kind: LOBBY_KIND, 'body.game': GAME }, limit: 20 }, (r) => {
        void valid(relay, [r]).then(([ok]) => {
          if (!ok) return;
          lobbies.set(ok.author + ok.slot, ok);
          showLobbies();
        });
      });
    } catch {
      // It's tried again below.
    }
    await new Promise((r) => setTimeout(r, 2_000));
  }
}

function showLobbies(): void {
  const open = [...lobbies.values()].filter((l) => Date.parse(l.expires!) > Date.now());
  $('lobbies').replaceChildren(
    ...(open.length === 0 ? [Object.assign(document.createElement('li'), { textContent: 'None yet.' })] : []),
    ...open.map((l) => {
      const li = document.createElement('li');
      const button = document.createElement('button');
      const { title, players, maxPlayers, secret } = l.body as { title: string; players: number; maxPlayers: number; secret: string };
      const count = Object.assign(document.createElement('small'), { textContent: `${players} of ${maxPlayers}` });
      button.append(title, count);
      button.disabled = players >= maxPlayers;
      button.onclick = () => void enter(secret);
      li.append(button);
      return li;
    }),
  );
}
showLobbies();
setInterval(showLobbies, 5_000);
void listLobbies();

/** The record that lets anyone find a match, while it goes on. */
let listing: { slot: string; timer: ReturnType<typeof setInterval> } | undefined;
async function list(): Promise<void> {
  if (!listing || !match) return;
  await (await me!).publish({
    kind: LOBBY_KIND,
    slot: listing.slot,
    expires: Date.now() + 180_000,
    body: { game: GAME, title: `${name.value.trim()}'s match`, players: match.session.peers.length + 1, maxPlayers: MAX_PLAYERS, secret: match.secret, relays: [relay.url] },
  });
}

$('enter').onsubmit = (e) => {
  e.preventDefault();
  const listed = $<HTMLInputElement>('listed').checked;
  void enter(createChannelSecret(), listed);
};

let entering = false;
async function enter(secret: string, listed = false): Promise<void> {
  if (entering || match) return;
  if (!name.value.trim()) {
    name.focus();
    return void say('Give a name first.');
  }
  entering = true;
  $<HTMLButtonElement>('new').disabled = true;
  // It was clicked for, so sound may start.
  void sound().catch(() => {});
  try {
    say('Making your keys. This takes a few seconds the first time…');
    const person = await me!;
    localStorage.setItem('star-duel/name', name.value.trim());
    await person.rename(name.value.trim());
    say('Joining…');
    match = await Match.enter(person, secret, {
      controls,
      onpeople: people,
      oneffect: (what, x, y, id) => {
        const mine = id === match?.pilot.id;
        arena.effect(what, x, y, mine ? GOLD : colorOf(id), mine);
        noise(what, mine);
      },
      onover: over,
      onmedia: (p, t, a) => tiles.get(p.number)?.take(t, a.payload, a.header.group, a.header.sequence),
      onpacket: (s) => inspect(s),
      onend: (reason) => {
        if (match) leave(reason);
      },
    }, TRANSPORTS);
    history.replaceState(null, '', `${location.pathname}${location.search}#${secret}`);
    $('status').textContent = '';
    $('home').hidden = true;
    $('play').hidden = false;
    if (listed) {
      listing = { slot: crypto.randomUUID(), timer: setInterval(() => void list().catch(problem), 60_000) };
      await list();
    }
    people();
  } catch (e) {
    match = undefined;
    problem(e);
  } finally {
    entering = false;
    $<HTMLButtonElement>('new').disabled = false;
  }
}

function leave(reason = ''): void {
  const was = match;
  match = undefined;
  if (listing) {
    clearInterval(listing.timer);
    // It's nobody's to join now.
    const { slot } = listing;
    listing = undefined;
    void me!.then((p) => p.publish({ kind: LOBBY_KIND, slot, expires: Date.now() + 1_000, body: { game: GAME, title: 'Over', players: MAX_PLAYERS, maxPlayers: MAX_PLAYERS, secret: was!.secret, relays: [relay.url] } })).catch(() => {});
  }
  for (const r of rivals.splice(0)) r.leave();
  for (const stop of Object.values(stops)) stop?.();
  for (const t of tiles.values()) t.stop();
  tiles.clear();
  inside(false);
  $<HTMLDialogElement>('over').close();
  $('people').replaceChildren();
  was?.leave();
  history.replaceState(null, '', location.pathname + location.search);
  $('play').hidden = true;
  $('home').hidden = false;
  $('status').textContent = reason ? `The match ended: ${reason}.` : '';
}
addEventListener('pagehide', () => match && leave());

// An invitation is a link with the channel's secret after the #, which browsers send to nobody.
if (/^#[A-Za-z0-9_-]{43}$/.test(location.hash)) {
  const secret = location.hash.slice(1);
  say('You\'re invited to a match. Give your name to join it.');
  const button = $<HTMLButtonElement>('new');
  button.textContent = 'Join the match';
  $('listed').closest('label')!.hidden = true;
  $('enter').onsubmit = (e) => {
    e.preventDefault();
    void enter(secret);
  };
}

// ---------------------------------------------------------------------------
// Playing.

const keys = new Set<string>();
/** What was let go again before a step saw it. It counts for one. */
const tapped = new Set<string>();
let pointer: { x: number; y: number } | undefined;
let touched: typeof pointer;
const typing = (e: Event) => e.target instanceof HTMLInputElement;
const PLAYED = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'KeyA', 'KeyD', 'KeyW', 'Space'];
addEventListener('keydown', (e) => {
  if (!match || typing(e) || e.ctrlKey || e.metaKey || e.altKey || !PLAYED.includes(e.code)) return;
  // A button that has the focus keeps the space bar.
  if (e.code === 'Space' && e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) return;
  keys.add(e.code);
  tapped.add(e.code);
  e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const canvas = $('arena');
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointer = touched = { x: e.clientX, y: e.clientY };
};
canvas.onpointermove = (e) => pointer && (pointer = { x: e.clientX, y: e.clientY });
canvas.onpointerup = canvas.onpointercancel = () => (pointer = undefined);

function controls(): Controls {
  const has = (...codes: string[]) => codes.some((c) => keys.has(c) || tapped.has(c));
  const c: Controls = { turn: Number(has('ArrowRight', 'KeyD')) - Number(has('ArrowLeft', 'KeyA')), thrust: has('ArrowUp', 'KeyW'), fire: has('Space') };
  const to = pointer ?? touched;
  tapped.clear();
  touched = undefined;
  if (to && match) {
    const [at, s] = [arena.at(to.x, to.y), match.pilot.ship];
    return { turn: 0, aim: Math.atan2(at.y - s.y, at.x - s.x), thrust: Math.hypot(at.x - s.x, at.y - s.y) > 140, fire: true };
  }
  return c;
}

/** The match goes on in a tab that's hidden, whose own timers are slowed: a worker's aren't. */
const ticker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 1000 / 60)'], { type: 'text/javascript' })));
let last = performance.now();
ticker.onmessage = () => {
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  match?.step(dt);
  for (const r of rivals) r.step(dt);
};

let drawn = performance.now();
const draw = (now: number) => {
  arena.draw(match, Math.min(0.05, (now - drawn) / 1000), now / 1000);
  drawn = now;
  requestAnimationFrame(draw);
};
requestAnimationFrame(draw);

/** Small sounds, made as they're needed. */
function noise(what: 'shot' | 'hit' | 'died' | 'came', mine: boolean): void {
  void sound().then((c) => {
    const [from, to, long, loud, type] = ({ shot: [760, 240, 0.09, 0.025, 'triangle'], hit: [220, 90, 0.16, 0.07, 'square'], died: [170, 32, 0.7, 0.13, 'sawtooth'], came: [260, 720, 0.28, 0.04, 'sine'] } as const)[what];
    const [o, g] = [c.createOscillator(), c.createGain()];
    o.type = type;
    o.frequency.setValueAtTime(from, c.currentTime);
    o.frequency.exponentialRampToValueAtTime(to, c.currentTime + long);
    g.gain.setValueAtTime(loud * (mine ? 1 : 0.5), c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + long);
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + long);
  }).catch(() => {});
}

function over(scores: { identity: string; score: number }[], round: number): void {
  const dialog = $<HTMLDialogElement>('over');
  const [title, table, signed] = [dialog.querySelector('h2')!, dialog.querySelector('ol')!, dialog.querySelector('p')!];
  const best = [...scores].sort((a, b) => b.score - a.score);
  void Promise.all(best.map((s) => nameOf(relay, s.identity))).then((names) => {
    title.textContent = best[0]?.identity === match?.person.identity ? 'You won' : `${names[0]} won`;
    table.replaceChildren(
      ...best.map((s, i) => {
        const li = document.createElement('li');
        li.append(names[i]!, Object.assign(document.createElement('b'), { textContent: String(s.score) }));
        return li;
      }),
    );
    signed.textContent = 'The players are signing the result…';
    dialog.show();
  });
  setTimeout(() => void match?.agreed(round).then(({ same, of }) => (signed.textContent = `${same} of ${of} players signed this same result.`)).catch(problem), 1_500);
  setTimeout(() => dialog.close(), 6_000);
}

// ---------------------------------------------------------------------------
// The others.

class Tile {
  readonly li = document.createElement('li');
  private readonly canvas = document.createElement('canvas');
  private readonly label = document.createElement('span');
  private readonly screen = new Screen(this.canvas);
  private readonly speaker = new Speaker((level) => this.li.classList.toggle('speaking', level > 0.012));
  private readonly peer: Peer;
  private wanted?: number;
  private speaking = false;

  constructor(peer: Peer) {
    this.peer = peer;
    this.li.className = 'quiet';
    this.label.style.color = colorOf(idOf(peer));
    void nameOf(relay, peer.identity).then((n) => {
      this.label.textContent = n;
      button.setAttribute('aria-label', `Enlarge ${n}`);
      arena.names.set(idOf(peer), n);
    });
    const button = document.createElement('button');
    button.onclick = () => {
      this.li.classList.toggle('large');
      this.update();
    };
    this.li.append(this.canvas, this.label, button);
  }

  /** Asks for the picture that fits, and for no other. */
  update(): void {
    const videos = this.peer.tracks.filter((t) => t.kind === FORMAT.video).sort((a, b) => (a.width as number) - (b.width as number));
    const track = (this.li.classList.contains('large') ? videos.at(-1) : videos[0])?.track;
    this.li.classList.toggle('quiet', track === undefined);
    if (track !== this.wanted) {
      if (this.wanted !== undefined) match?.session.want(this.peer, this.wanted, false);
      if (track !== undefined) match?.session.want(this.peer, track);
      else this.screen.stop();
      this.wanted = track;
    }
    const audio = this.peer.tracks.some((t) => t.kind === FORMAT.audio);
    if (audio && !this.speaking) void this.speaker.start().catch(problem);
    this.speaking ||= audio;
    if (!audio) this.li.classList.remove('speaking');
  }

  take(track: Track, payload: Uint8Array, group: number, sequence: number): void {
    if (track.kind === FORMAT.audio) this.speaker.take(payload);
    else if (track.track === this.wanted) {
      if (this.from !== track.track) this.screen.stop();
      this.from = track.track;
      this.screen.take(payload, group, sequence);
    }
  }
  private from?: number;

  stop(): void {
    this.speaker.stop();
    this.screen.stop();
    this.li.remove();
  }
}

const tiles = new Map<number, Tile>();
const idOf = (p: Peer) => playerId(p.hello.id);

function people(): void {
  if (!match) return;
  const { peers } = match.session;
  for (const [number, tile] of tiles) {
    if (peers.some((p) => p.number === number)) continue;
    tile.stop();
    tiles.delete(number);
  }
  for (const p of peers) {
    let tile = tiles.get(p.number);
    if (!tile) {
      tiles.set(p.number, (tile = new Tile(p)));
      $('people').append(tile.li);
      // They need a picture to start from.
      pictures?.refresh();
      void nameOf(relay, p.identity).then((n) => notice(`${n} is here`));
    }
    tile.update();
  }
  $('alone').hidden = peers.length > 0;
  void list().catch(problem);
}

setInterval(() => {
  if (!match) return;
  $('scores').replaceChildren(
    ...match.table.map((t) => {
      const li = document.createElement('li');
      li.style.color = t.mine ? GOLD : colorOf(t.id);
      li.append(Object.assign(document.createElement('b'), { textContent: String(t.score) }), t.mine ? 'You' : (arena.names.get(t.id) ?? '…'));
      return li;
    }),
  );
}, 250);

// ---------------------------------------------------------------------------
// Voice and video.

type Sent = 'mic' | 'camera' | 'screen' | 'card';
const stops: Partial<Record<Sent, () => void>> = {};
let pictures: Pictures | undefined;

const AUDIO: Track = { track: TRACK.audio, kind: FORMAT.audio, delivery: 'datagram', codec: 'opus' };
const VIDEO: Track[] = [
  { track: TRACK.large, kind: FORMAT.video, delivery: 'group', codec: 'vp8', width: 960, height: 540 },
  { track: TRACK.small, kind: FORMAT.video, delivery: 'group', codec: 'vp8', width: 320, height: 180 },
];
const offer = () => match?.offer([...(stops.mic ? [AUDIO] : []), ...(pictures ? VIDEO : [])]);

/** What stops sending something, once it's called; the button and the others know. */
function sending(what: Sent, stop: () => void): void {
  const button = document.querySelector(`#bar [data-do=${what}]`)!;
  button.setAttribute('aria-pressed', 'true');
  stops[what] = () => {
    delete stops[what];
    button.setAttribute('aria-pressed', 'false');
    stop();
    offer();
  };
}

async function voice(): Promise<void> {
  const made = TONE ? await tone() : undefined;
  const stream = made?.stream ?? (await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }));
  const stop = await sendSound(
    stream,
    (packet) => match?.sendMedia(TRACK.audio, packet),
    (level) => document.querySelector('#bar [data-do=mic]')!.classList.toggle('speaking', level > 0.012),
  );
  sending('mic', () => {
    stop();
    made?.stop();
    for (const t of stream.getTracks()) t.stop();
  });
  offer();
}

async function show(what: 'camera' | 'screen' | 'card'): Promise<void> {
  const card = what === 'card' ? testCard(name.value) : undefined;
  const stream = card ? undefined : await (what === 'camera' ? navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, frameRate: 24 } }) : navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 24 } }));
  // One picture at a time.
  for (const w of ['camera', 'screen', 'card'] as const) stops[w]?.();
  // What waits for the network this long is late already.
  const full = () => (match?.waiting ?? 0) > 200_000;
  const p = (pictures = new Pictures([
    { width: 960, height: 540, bitrate: 1_100_000, every: 1, send: (b, start) => match?.sendMedia(TRACK.large, b, start), full },
    { width: 320, height: 180, bitrate: 160_000, every: 2, send: (b, start) => match?.sendMedia(TRACK.small, b, start), full },
  ]));
  const stop = card ? card.each((image) => p.frame(image, 640, 360)) : framesOf(stream!, (image, w, h) => p.frame(image, w, h));
  sending(what, () => {
    stop();
    p.stop();
    if (pictures === p) pictures = undefined;
    for (const t of stream?.getTracks() ?? []) t.stop();
  });
  // Its own button in the browser stops it too.
  stream?.getVideoTracks()[0]?.addEventListener('ended', () => pictures === p && stops[what]?.());
  offer();
  p.refresh();
}

// ---------------------------------------------------------------------------
// The bar.

const RIVALS = ['Apophis', 'Seth', 'Ammit', 'Babi'];
async function addRival(): Promise<void> {
  const secret = match!.secret;
  const n = rivals.length;
  if (n >= RIVALS.length) return notice('That\'s all of them.');
  notice(`Waking ${RIVALS[n]}…`);
  const person = await Person.create(relay, false);
  await person.rename(RIVALS[n]!);
  // It's a player like any other: it has an identity, says hello, and gets what the relay sends it.
  const r: Match = await Match.enter(person, secret, { controls: () => rival(r.pilot.ship, [...r.others.values()].map((o) => ({ ...o.ship, ...r.shown(o) })), performance.now() / 1000 + n * 2) }, TRANSPORTS);
  if (match?.secret !== secret) return r.leave();
  rivals.push(r);
}

function inside(open: boolean): void {
  $('inside').hidden = !open;
  document.body.classList.toggle('looking', open);
  document.querySelector('#bar [data-do=inside]')!.setAttribute('aria-pressed', String(open));
}

const actions: Record<string, () => unknown> = {
  mic: () => (stops.mic ? stops.mic() : voice()),
  camera: () => (stops.camera ? stops.camera() : show('camera')),
  screen: () => (stops.screen ? stops.screen() : show('screen')),
  card: () => (stops.card ? stops.card() : show('card')),
  rival: addRival,
  invite: async () => {
    await navigator.clipboard.writeText(`${location.origin}${location.pathname}#${match!.secret}`);
    notice('Copied. Whoever has the link can join.');
  },
  inside: () => inside($('inside').hidden === true),
  leave: () => leave(),
};
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-do]')) {
  b.onclick = async () => {
    b.disabled = true;
    try {
      await actions[b.dataset.do!]!();
    } catch (e) {
      problem(e);
    } finally {
      b.disabled = false;
      b.blur();
    }
  };
}

// ---------------------------------------------------------------------------
// Looking inside.

const VIEWS = { ship: ['Ships', FORMAT.ship], event: ['Events', FORMAT.event], audio: ['Voice', FORMAT.audio], video: ['Video', FORMAT.video] } as const;
let view: keyof typeof VIEWS = 'ship';
const latest = new Map<string, Seen>();
function inspect(s: Seen): void {
  // One of another's, if there is one.
  if (!s.mine || latest.get(s.track.kind)?.mine !== false) latest.set(s.track.kind, s);
}

for (const [id, [title]] of Object.entries(VIEWS)) {
  const b = Object.assign(document.createElement('button'), { textContent: title });
  b.setAttribute('aria-pressed', String(id === view));
  b.onclick = () => {
    view = id as keyof typeof VIEWS;
    for (const x of $('kinds').children) x.setAttribute('aria-pressed', String(x === b));
    look();
  };
  $('kinds').append(b);
}

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join(' ');
const round = (_: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);

function read(s: Seen): string {
  if (s.track.kind === FORMAT.ship) {
    const p = decodeShip(s.payload)!;
    return `x ${p.x.toFixed(1)}  y ${p.y.toFixed(1)}\nspeed ${Math.hypot(p.vx, p.vy).toFixed(0)}  angle ${p.angle.toFixed(2)}\nhealth ${p.health}  score ${p.score}\nmoment ${p.tick}`;
  }
  if (s.track.kind === FORMAT.event) return JSON.stringify(decodeEvent(s.payload), round).replace(/[{}"]/g, '').replaceAll(',', '\n').replaceAll(':', ' ');
  const m = decodeMedia(s.payload)!;
  return `${s.track.codec as string}, ${m.data.length} bytes\n${(m.time / 1e6).toFixed(2)} s${m.key && s.track.kind === FORMAT.video ? '\na whole picture' : ''}`;
}

const counted = { sent: 0, got: 0 };
function look(): void {
  if (!match || $('inside').hidden) return;
  const s = latest.get(VIEWS[view][1]);
  $('yours').textContent = s ? `from ${s.mine ? 'you' : (arena.names.get(idOf(s.peer!)) ?? '…')}\n${read(s)}` : 'None yet.';
  const theirs = $('theirs');
  if (!s) theirs.textContent = '';
  else {
    const { header, length } = readHeader(s.packet)!;
    const end = s.packet.length - header.tags * PERSON_TAG;
    const body = s.packet.subarray(length, end - PACKET_TAG);
    const part = (of: string, b: Uint8Array, rest = '') => Object.assign(document.createElement('span'), { className: of, textContent: `${hex(b)}${rest} ` });
    theirs.replaceChildren(
      part('head', s.packet.subarray(0, length)),
      part('body', body.subarray(0, 40), body.length > 40 ? ` … ${body.length - 40} more` : ''),
      part('seal', s.packet.subarray(end - PACKET_TAG, end)),
      part('tags', s.packet.subarray(end)),
      `\n\n${s.packet.length} bytes on track ${header.track}, number ${header.sequence}`,
    );
  }
}
setInterval(look, 250);

setInterval(() => {
  if (!match) return;
  const { session } = match;
  const got = session.peers.reduce((n, p) => n + p.stats.bytes, 0);
  const rate = (n: number) => `${((Math.max(0, n) * 8) / 1000).toFixed(0)} kbit/s`;
  const { bytes, payload, packets } = session.sent;
  const facts: [string, string][] = [
    ['Carried by', session.transport === 'webtransport' ? 'WebTransport' : 'WebSocket'],
    ['People', String(session.peers.length + 1)],
    ['Sent', rate(bytes - counted.sent)],
    ['Received', rate(got - counted.got)],
    ['Added to each packet', packets === 0 ? '–' : `${Math.round((bytes - payload) / packets)} bytes`],
    ['A tag for each person', session.tagged ? 'yes' : session.peers.length < 2 ? 'not needed for two' : 'no'],
    ['Your key', `number ${session.keyNumber}`],
    ['Missed', String(session.peers.reduce((n, p) => n + p.stats.missed, 0))],
    ['Refused', String(session.peers.reduce((n, p) => n + p.stats.refused, 0))],
    ['Channel, as the relay knows it', `${channelOf(match.secret).locator.slice(0, 8)}…`],
  ];
  Object.assign(counted, { sent: bytes, got });
  $('facts').replaceChildren(...facts.flatMap(([k, v]) => [Object.assign(document.createElement('dt'), { textContent: k }), Object.assign(document.createElement('dd'), { textContent: v })]));
}, 1_000);
