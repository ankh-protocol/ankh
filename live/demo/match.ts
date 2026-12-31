// One player in a match: their part of the channel, their ship, and what they
// know of the others. The computer's player is one too, by the same rules, so
// this has nothing of the page.

import { cidOf } from '../../ref/src/codec.ts';
import { channelOf } from '../../ref/src/live/keys.ts';
import { LiveSession, type Arrived, type Peer, type Track } from '../../ref/src/live/session.ts';
import { joinChannel, type Transport } from '../../ref/src/live/socket.ts';
import { decodeEvent, decodeShip, encodeEvent, encodeShip, FORMAT, GAME, matchOf, playerId, RESULT_KIND, TRACK, WORLD, type GameEvent, type Ship } from '../src/formats.ts';
import { between, moveShot, Pilot, shotOf, TO_WIN, wrap, type Controls, type Shot } from '../src/game.ts';
import { keyRecordsAt, valid, type Person } from './identity.ts';

/** Someone else's ship: what they last said of it, and where it's drawn. */
export interface Other {
  peer: Peer;
  id: number;
  ship: Ship;
  /** When they said so. */
  at: number;
  /** How far from there it's still drawn, so that it doesn't jump. */
  offX: number;
  offY: number;
}

export interface Seen {
  mine: boolean;
  peer?: Peer;
  track: Track;
  packet: Uint8Array;
  payload: Uint8Array;
}

export interface Hooks {
  controls: () => Controls;
  onpeople?: () => void;
  /** Something to see or hear at a place. */
  oneffect?: (what: 'shot' | 'hit' | 'died' | 'came', x: number, y: number, id: number) => void;
  onover?: (scores: { identity: string; score: number }[], round: number) => void;
  onmedia?: (peer: Peer, track: Track, arrived: Arrived) => void;
  onpacket?: (seen: Seen) => void;
  onend?: (reason: string) => void;
}

const SAY_MS = 50;
const BASE: Track[] = [
  { track: TRACK.ship, kind: FORMAT.ship, delivery: 'datagram' },
  { track: TRACK.event, kind: FORMAT.event, delivery: 'reliable' },
];

export class Match {
  readonly person: Person;
  readonly secret: string;
  readonly session: LiveSession;
  pilot!: Pilot;
  readonly others = new Map<number, Other>();
  readonly shots: Shot[] = [];
  round = 0;
  private readonly hooks: Hooks;
  private media: Track[] = [];
  private said = 0;
  private started = false;

  private constructor(person: Person, secret: string, session: (hooks: Partial<ConstructorParameters<typeof LiveSession>[0]>) => LiveSession, hooks: Hooks) {
    this.person = person;
    this.secret = secret;
    this.hooks = hooks;
    this.session = session({
      onpeer: () => {
        this.event({ type: 'round', round: this.round });
        hooks.onpeople?.();
      },
      onleft: (p) => {
        this.others.delete(p.number);
        hooks.onpeople?.();
      },
      ontracks: (p) => {
        for (const t of p.tracks) if (([FORMAT.ship, FORMAT.event, FORMAT.audio] as string[]).includes(t.kind)) this.session.want(p, t.track);
        hooks.onpeople?.();
      },
      ondata: (p, t, a) => this.arrived(p, t, a),
    });
  }

  static async enter(person: Person, secret: string, hooks: Hooks, transports?: Transport[]): Promise<Match> {
    const { carrier } = await joinChannel(person.relay.url, secret, { auth: await person.auth(), transports });
    const match = new Match(person, secret, (o) => new LiveSession({ secret, carrier, sign: person.sign, keyRecords: keyRecordsAt(person.relay), ...o }), hooks);
    carrier.onclose = (reason) => hooks.onend?.(reason);
    match.session.publish(BASE);
    await match.session.start();
    match.pilot = new Pilot(playerId(match.session.hello!.id));
    match.started = true;
    return match;
  }

  leave(): void {
    this.started = false;
    this.session.close();
  }

  /** Says which sounds and pictures this sends too. */
  offer(media: Track[]): void {
    this.media = media;
    this.session.publish([...BASE, ...media]);
  }

  /** Sends some of them. */
  sendMedia(track: number, payload: Uint8Array, start = false): void {
    const t = this.media.find((m) => m.track === track);
    if (t) this.send(t, payload, start);
  }

  private send(track: Track, payload: Uint8Array, start = false): void {
    const { packets } = this.session.sent;
    this.session.send(track.track, payload, { start });
    if (this.session.sent.packets > packets) this.hooks.onpacket?.({ mine: true, track, packet: this.session.sent.last!, payload });
  }

  private event(e: GameEvent): void {
    this.send(BASE[1]!, encodeEvent(e));
  }

  /** The bytes that wait to be sent. */
  get waiting(): number {
    return this.session.waiting;
  }

  /** Who's in it, and their scores, the best first. */
  get table(): { id: number; identity: string; score: number; mine: boolean; peer?: Peer }[] {
    if (!this.started) return [];
    const all = [
      { id: this.pilot.id, identity: this.person.identity, score: this.pilot.ship.score, mine: true },
      ...this.session.peers.map((peer) => ({ id: playerId(peer.hello.id), identity: peer.identity, score: this.others.get(peer.number)?.ship.score ?? 0, mine: false, peer })),
    ];
    return all.sort((a, b) => b.score - a.score || a.id - b.id);
  }

  /** Where someone's ship is now, going by what they last said. */
  shown(o: Other): { x: number; y: number } {
    const age = Math.min(0.25, (performance.now() - o.at) / 1000);
    return { x: wrap(o.ship.x + o.ship.vx * age + o.offX, WORLD.width), y: wrap(o.ship.y + o.ship.vy * age + o.offY, WORLD.height) };
  }

  step(dt: number): void {
    if (!this.started) return;
    for (const s of this.shots) moveShot(s, dt);
    for (let i = this.shots.length; i-- > 0; ) if (this.shots[i]!.life <= 0) this.shots.splice(i, 1);
    const fade = Math.exp(-12 * dt);
    for (const o of this.others.values()) {
      o.offX *= fade;
      o.offY *= fade;
    }
    const { ship } = this.pilot;
    const was = ship.dead;
    for (const e of this.pilot.step(dt, this.hooks.controls(), this.shots)) {
      this.event(e);
      if (e.type === 'shot') this.hooks.oneffect?.('shot', e.x, e.y, this.pilot.id);
      else if (e.type === 'hit' || e.type === 'died') this.hooks.oneffect?.(e.type, ship.x, ship.y, this.pilot.id);
    }
    if (was && !ship.dead) this.hooks.oneffect?.('came', ship.x, ship.y, this.pilot.id);
    const now = performance.now();
    if (now - this.said < SAY_MS) return;
    // At an even pace, unless it fell behind.
    this.said = now - this.said > SAY_MS * 2 ? now : this.said + SAY_MS;
    ship.tick++;
    this.send(BASE[0]!, encodeShip(ship));
  }

  private arrived(peer: Peer, track: Track, a: Arrived): void {
    this.hooks.onpacket?.({ mine: false, peer, track, packet: a.packet, payload: a.payload });
    if (track.kind === FORMAT.ship) {
      const ship = decodeShip(a.payload);
      const o = this.others.get(peer.number);
      // One that comes late is of the past.
      if (!ship || (o && ship.tick <= o.ship.tick)) return;
      const next: Other = { peer, id: playerId(peer.hello.id), ship, at: performance.now(), offX: 0, offY: 0 };
      if (o && !o.ship.dead) {
        const from = this.shown(o);
        const [dx, dy] = [between(ship.x, from.x, WORLD.width), between(ship.y, from.y, WORLD.height)];
        // Farther than that, it didn't fly there.
        if (Math.hypot(dx, dy) < 160) Object.assign(next, { offX: dx, offY: dy });
      }
      if (o?.ship.dead && !ship.dead) this.hooks.oneffect?.('came', ship.x, ship.y, next.id);
      this.others.set(peer.number, next);
      return;
    }
    if (track.kind !== FORMAT.event) return this.hooks.onmedia?.(peer, track, a);
    const e = decodeEvent(a.payload);
    if (!e || !this.started) return;
    const id = playerId(peer.hello.id);
    const at = this.others.get(peer.number);
    const place = at ? this.shown(at) : undefined;
    switch (e.type) {
      case 'shot':
        this.shots.push(shotOf(id, e));
        this.hooks.oneffect?.('shot', e.x, e.y, id);
        return;
      case 'hit': {
        const i = this.shots.findIndex((s) => s.by === e.by && s.id === e.shot);
        if (i >= 0) this.shots.splice(i, 1);
        if (place) this.hooks.oneffect?.('hit', place.x, place.y, id);
        return;
      }
      case 'died':
        if (place) this.hooks.oneffect?.('died', place.x, place.y, id);
        if (e.by === this.pilot.id && ++this.pilot.ship.score >= TO_WIN) this.won();
        return;
      case 'round':
        this.round = Math.max(this.round, e.round);
        return;
      case 'over':
        // Only the winner says so.
        if (e.round < this.round || !e.scores.some((s) => s.player === id && s.score >= TO_WIN)) return;
        this.over(e.round, e.scores);
    }
  }

  private won(): void {
    const scores = this.table.map(({ id, score }) => ({ player: id, score }));
    this.event({ type: 'over', round: this.round, scores });
    this.over(this.round, scores);
  }

  /** A round's end. Whoever finds their own score right signs all of them. */
  private over(round: number, scores: { player: number; score: number }[]): void {
    const who = new Map(this.table.map((t) => [t.id, t.identity]));
    const named = scores.flatMap((s) => (who.has(s.player) ? [{ identity: who.get(s.player)!, score: s.score }] : []));
    const right = scores.some((s) => s.player === this.pilot.id && s.score === this.pilot.ship.score);
    this.round = round + 1;
    this.shots.length = 0;
    this.pilot.restart();
    if (right) {
      const body = { game: GAME, match: this.match, round, scores: named.map(({ identity, score }) => ({ player: identity, score })) };
      void this.person.publish({ kind: RESULT_KIND, slot: cidOf({ body: { match: body.match, round } }), body }).catch((e: unknown) => console.warn('the result wasn\'t published', e));
    }
    this.hooks.onover?.(named, round);
  }

  private get match(): string {
    return matchOf(channelOf(this.secret).locator);
  }

  /** How many of the players signed the same result of a round, of how many who were in it. */
  async agreed(round: number): Promise<{ same: number; of: number }> {
    const { relay } = this.person;
    const records = await valid(relay, await relay.query({ where: { kind: RESULT_KIND, 'body.match': this.match, 'body.round': round } }));
    const players = (r: (typeof records)[number]) => (r.body.scores as { player: string }[]).map((s) => s.player);
    const by = new Map<string, number>();
    for (const r of records) if (players(r).includes(r.author)) by.set(JSON.stringify(r.body), (by.get(JSON.stringify(r.body)) ?? 0) + 1);
    return { same: Math.max(0, ...by.values()), of: Math.max(0, ...records.map((r) => players(r).length)) };
  }
}
