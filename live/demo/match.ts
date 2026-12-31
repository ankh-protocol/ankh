// One player in a match: their part of the channel, their ship, and what they
// know of the others. The computer's player is one too, by the same rules, so
// this has nothing of the page.

import { cidOf } from '../../ref/src/codec.ts';
import { channelOf } from '../../ref/src/live/keys.ts';
import { LiveChannel, type Person as Peer, type SendOptions } from '../../ref/src/live/channel.ts';
import { connectLive, type Transport } from '../../ref/src/live/socket.ts';
import { decodeSaid, encodeSaid, GAME, matchOf, playerId, RESULT_KIND, WORLD, type GameEvent, type Picture, type Said, type Ship, type Size, type Sound } from '../src/formats.ts';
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
  said: Said;
  /** What the message holds, and what the relay passes on. */
  data: Uint8Array;
  sealed: Uint8Array;
}

/** What someone has for whoever wants it. */
export interface Offer {
  sound: boolean;
  pictures: boolean;
}

export interface Hooks {
  controls: () => Controls;
  onpeople?: () => void;
  /** Something to see or hear at a place. */
  oneffect?: (what: 'shot' | 'hit' | 'died' | 'came', x: number, y: number, id: number) => void;
  onover?: (scores: { identity: string; score: number }[], round: number) => void;
  onsound?: (peer: Peer, sound: Sound) => void;
  onpicture?: (peer: Peer, picture: Picture) => void;
  /** Someone wants pictures of this size, from a whole one on. */
  onwant?: (size: Size) => void;
  onmessage?: (seen: Seen) => void;
  onend?: (reason: string) => void;
}

const SAY_MS = 50;
/**
 * How each thing goes. What the next one replaces may be lost, and when someone
 * can't keep up, a large picture goes first and a voice last. What has to arrive
 * is reliable, and a shot doesn't wait for who offers what.
 */
const WAY = {
  sound: { priority: 7 },
  ship: { priority: 6 },
  small: { priority: 3 },
  large: { priority: 1 },
  event: { reliable: true, lane: 1 },
  offer: { reliable: true, lane: 2 },
} as const satisfies Record<string, SendOptions>;

export class Match {
  readonly person: Person;
  readonly secret: string;
  readonly channel: LiveChannel;
  pilot!: Pilot;
  readonly others = new Map<number, Other>();
  readonly shots: Shot[] = [];
  round = 0;
  private readonly hooks: Hooks;
  /** What each of the others has, and which of this one's pictures they want. */
  readonly offers = new Map<number, Offer>();
  private readonly wants = new Map<number, Size>();
  private offered: Offer = { sound: false, pictures: false };
  private readonly count = { sound: 0, 1: 0, 2: 0 };
  private said = 0;
  private started = false;

  private constructor(person: Person, secret: string, hooks: Hooks, transports?: Transport[]) {
    this.person = person;
    this.secret = secret;
    this.hooks = hooks;
    this.channel = new LiveChannel({
      secret,
      connect: () => connectLive(person.relay.url, { transports }),
      token: () => person.auth(),
      sign: person.sign,
      keyRecords: keyRecordsAt(person.relay),
      onjoin: (p) => {
        this.event({ type: 'round', round: this.round }, [p]);
        this.send({ type: 'offer', ...this.offered }, { ...WAY.offer, to: [p] });
        hooks.onpeople?.();
      },
      onleave: (p) => {
        for (const m of [this.others, this.offers, this.wants]) m.delete(p.number);
        hooks.onpeople?.();
      },
      ondata: (p, data, { sealed }) => {
        const said = decodeSaid(data);
        if (!said) return;
        hooks.onmessage?.({ mine: false, peer: p, said, data, sealed });
        this.arrived(p, said);
      },
      onend: (reason) => hooks.onend?.(reason),
    });
  }

  static async enter(person: Person, secret: string, hooks: Hooks, transports?: Transport[]): Promise<Match> {
    const match = new Match(person, secret, hooks, transports);
    await match.channel.join();
    match.pilot = new Pilot(playerId(match.channel.hello!.id));
    match.started = true;
    return match;
  }

  leave(): void {
    this.started = false;
    this.channel.leave();
  }

  /** Says whether this sends sound and pictures too. */
  offer(offered: Offer): void {
    this.offered = offered;
    this.send({ type: 'offer', ...offered }, WAY.offer);
  }

  /** Asks someone for their pictures of a size, from a whole one on, or for none. */
  want(peer: Peer, size: Size | 0): void {
    this.send({ type: 'want', size }, { ...WAY.offer, to: [peer] });
  }

  /** Those who want pictures of this size. */
  private wanting(size: Size): Peer[] {
    return this.channel.people.filter((p) => this.wants.get(p.number) === size);
  }

  /** Does anyone? If not, there's no need to make them. */
  wanted = (size: Size): boolean => this.wanting(size).length > 0;

  sound(data: Uint8Array): void {
    this.send({ type: 'sound', number: this.count.sound++, data }, WAY.sound);
  }

  picture(size: Size, key: boolean, data: Uint8Array): void {
    this.send({ type: 'picture', size, key, number: this.count[size]++, data }, { ...(size === 1 ? WAY.small : WAY.large), to: this.wanting(size) });
  }

  private send(said: Said, o: SendOptions): void {
    const data = encodeSaid(said);
    const { messages } = this.channel.sent;
    this.channel.send(data, o);
    if (this.channel.sent.messages > messages) this.hooks.onmessage?.({ mine: true, said, data, sealed: this.channel.sent.last! });
  }

  private event(event: GameEvent, to?: Peer[]): void {
    this.send({ type: 'event', event }, { ...WAY.event, to });
  }

  /** The bytes that wait to be sent. */
  get waiting(): number {
    return this.channel.waiting;
  }

  /** Who's in it, and their scores, the best first. */
  get table(): { id: number; identity: string; score: number; mine: boolean; peer?: Peer }[] {
    if (!this.started) return [];
    const all = [
      { id: this.pilot.id, identity: this.person.identity, score: this.pilot.ship.score, mine: true },
      ...this.channel.people.map((peer) => ({ id: playerId(peer.hello.id), identity: peer.identity, score: this.others.get(peer.number)?.ship.score ?? 0, mine: false, peer })),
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
    this.send({ type: 'ship', ship }, WAY.ship);
  }

  private arrived(peer: Peer, said: Said): void {
    if (said.type === 'ship') {
      const { ship } = said;
      const o = this.others.get(peer.number);
      // One that comes late is of the past.
      if (o && ship.tick <= o.ship.tick) return;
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
    if (said.type === 'sound') return this.hooks.onsound?.(peer, said);
    if (said.type === 'picture') return this.hooks.onpicture?.(peer, said);
    if (said.type === 'offer') {
      this.offers.set(peer.number, said);
      return this.hooks.onpeople?.();
    }
    if (said.type === 'want') {
      if (said.size === 0) return void this.wants.delete(peer.number);
      this.wants.set(peer.number, said.size);
      return this.hooks.onwant?.(said.size);
    }
    const e = said.event;
    if (!this.started) return;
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
