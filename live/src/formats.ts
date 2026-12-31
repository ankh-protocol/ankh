// What players send each other, and the kinds of the records that the demo
// publishes: whose match one can join, and how it ended.

import { cidHash, cidOf, concat, readVarint, varint } from '../../ref/src/codec.ts';
import { kindOf, type Definition } from '../../ref/src/kinds.ts';

// ---------------------------------------------------------------------------
// Sound and pictures.

/** A moment of sound, as Opus. */
export interface Sound {
  /** One more for each. */
  number: number;
  data: Uint8Array;
}

/** One of someone's pictures, as VP8. Each size has numbers of its own. */
export interface Picture extends Sound {
  size: Size;
  /** It's whole, and doesn't build on the one before. */
  key: boolean;
}
/** 1 is the small one, and 2 the large. */
export type Size = 1 | 2;

// ---------------------------------------------------------------------------
// The game.

export const WORLD = { width: 1600, height: 900 } as const;

/** Where a ship is, 20 times a second, in 17 bytes. */
export interface Ship {
  tick: number;
  x: number;
  y: number;
  /** In pixels a second. */
  vx: number;
  vy: number;
  angle: number;
  thrust: boolean;
  dead: boolean;
  /** Just come back: nothing hits it. */
  safe: boolean;
  health: number;
  score: number;
}

const TURN = Math.PI * 2;
/** Tenths of a pixel. */
const FINE = 10;

export function encodeShip(s: Ship): Uint8Array {
  const v = new DataView(new ArrayBuffer(17));
  v.setUint32(0, s.tick);
  v.setUint16(4, Math.round(s.x * FINE));
  v.setUint16(6, Math.round(s.y * FINE));
  v.setInt16(8, Math.round(s.vx * FINE));
  v.setInt16(10, Math.round(s.vy * FINE));
  v.setUint16(12, Math.round((((s.angle % TURN) + TURN) % TURN) * (65_535 / TURN)));
  v.setUint8(14, (s.thrust ? 1 : 0) | (s.dead ? 2 : 0) | (s.safe ? 4 : 0));
  v.setUint8(15, s.health);
  v.setUint8(16, s.score);
  return new Uint8Array(v.buffer);
}

export function decodeShip(b: Uint8Array): Ship | undefined {
  if (b.length !== 17) return undefined;
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  const flags = v.getUint8(14);
  return {
    tick: v.getUint32(0),
    x: v.getUint16(4) / FINE,
    y: v.getUint16(6) / FINE,
    vx: v.getInt16(8) / FINE,
    vy: v.getInt16(10) / FINE,
    angle: v.getUint16(12) * (TURN / 65_535),
    thrust: (flags & 1) !== 0,
    dead: (flags & 2) !== 0,
    safe: (flags & 4) !== 0,
    health: v.getUint8(15),
    score: v.getUint8(16),
  };
}

/** Which player is meant, in four bytes: of the hash of their hello, as a relay could give anyone any number. */
export const playerId = (hello: string): number => new DataView(cidHash(hello).slice().buffer).getUint32(0);

/** What must arrive. */
export type GameEvent =
  | { type: 'shot'; id: number; x: number; y: number; vx: number; vy: number }
  /** The sender's ship was hit by someone's shot: each says so of their own. */
  | { type: 'hit'; by: number; shot: number }
  | { type: 'died'; by: number }
  /** Which round it is, for whoever has just come. */
  | { type: 'round'; round: number }
  /** Someone has won, and the scores as they have them. */
  | { type: 'over'; round: number; scores: { player: number; score: number }[] };

const CODE = { shot: 1, hit: 2, died: 3, over: 4, round: 5 } as const;

export function encodeEvent(e: GameEvent): Uint8Array {
  const v = new DataView(new ArrayBuffer(e.type === 'over' ? 2 + e.scores.length * 5 : { shot: 11, hit: 7, died: 5, round: 2 }[e.type]));
  v.setUint8(0, CODE[e.type]);
  if (e.type === 'shot') {
    v.setUint16(1, e.id);
    [e.x, e.y].forEach((n, i) => v.setUint16(3 + i * 2, Math.round(n * FINE)));
    [e.vx, e.vy].forEach((n, i) => v.setInt16(7 + i * 2, Math.round(n * FINE)));
  } else if (e.type === 'round') {
    v.setUint8(1, e.round);
  } else if (e.type === 'over') {
    v.setUint8(1, e.round);
    e.scores.forEach((s, i) => {
      v.setUint32(2 + i * 5, s.player);
      v.setUint8(6 + i * 5, s.score);
    });
  } else {
    v.setUint32(1, e.by);
    if (e.type === 'hit') v.setUint16(5, e.shot);
  }
  return new Uint8Array(v.buffer);
}

export function decodeEvent(b: Uint8Array): GameEvent | undefined {
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  if (b[0] === CODE.shot && b.length === 11) return { type: 'shot', id: v.getUint16(1), x: v.getUint16(3) / FINE, y: v.getUint16(5) / FINE, vx: v.getInt16(7) / FINE, vy: v.getInt16(9) / FINE };
  if (b[0] === CODE.hit && b.length === 7) return { type: 'hit', by: v.getUint32(1), shot: v.getUint16(5) };
  if (b[0] === CODE.died && b.length === 5) return { type: 'died', by: v.getUint32(1) };
  if (b[0] === CODE.round && b.length === 2) return { type: 'round', round: b[1]! };
  if (b[0] === CODE.over && b.length >= 2 && (b.length - 2) % 5 === 0) {
    return { type: 'over', round: b[1]!, scores: Array.from({ length: (b.length - 2) / 5 }, (_, i) => ({ player: v.getUint32(2 + i * 5), score: v.getUint8(6 + i * 5) })) };
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// All that's sent.

/** What a message says. */
export type Said =
  | { type: 'ship'; ship: Ship }
  | { type: 'event'; event: GameEvent }
  | ({ type: 'sound' } & Sound)
  | ({ type: 'picture' } & Picture)
  /** What its sender has for whoever wants it. */
  | { type: 'offer'; sound: boolean; pictures: boolean }
  /** Which of the pictures of whoever gets this its sender wants, from a whole one on. 0 is none. */
  | { type: 'want'; size: Size | 0 };

const SAID = { ship: 1, event: 2, sound: 3, picture: 4, offer: 5, want: 6 } as const;

export function encodeSaid(s: Said): Uint8Array {
  const of = (...parts: Uint8Array[]) => concat(Uint8Array.of(SAID[s.type]), ...parts);
  switch (s.type) {
    case 'ship':
      return of(encodeShip(s.ship));
    case 'event':
      return of(encodeEvent(s.event));
    case 'sound':
      return of(varint(s.number), s.data);
    case 'picture':
      return of(Uint8Array.of(s.size, s.key ? 1 : 0), varint(s.number), s.data);
    case 'offer':
      return of(Uint8Array.of((s.sound ? 1 : 0) | (s.pictures ? 2 : 0)));
    case 'want':
      return of(Uint8Array.of(s.size));
  }
}

export function decodeSaid(b: Uint8Array): Said | undefined {
  const rest = b.subarray(1);
  switch (b[0]) {
    case SAID.ship: {
      const ship = decodeShip(rest);
      return ship && { type: 'ship', ship };
    }
    case SAID.event: {
      const event = decodeEvent(rest);
      return event && { type: 'event', event };
    }
    case SAID.sound: {
      const number = readVarint(rest, 0);
      return number && { type: 'sound', number: number.n, data: rest.subarray(number.next) };
    }
    case SAID.picture: {
      const number = readVarint(rest, 2);
      const [size, key] = rest;
      if (!number || (size !== 1 && size !== 2) || key! > 1) return undefined;
      return { type: 'picture', size, key: key === 1, number: number.n, data: rest.subarray(number.next) };
    }
    case SAID.offer:
      return rest.length === 1 && rest[0]! < 4 ? { type: 'offer', sound: (rest[0]! & 1) !== 0, pictures: (rest[0]! & 2) !== 0 } : undefined;
    case SAID.want:
      return rest.length === 1 && rest[0]! < 3 ? { type: 'want', size: rest[0] as Size | 0 } : undefined;
    default:
      return undefined;
  }
}

// ---------------------------------------------------------------------------
// What's published: it should outlast the match.

/** A match that anyone may join. Whoever reads it has the channel's secret. */
export const LOBBY_DEFINITION: Definition = {
  name: 'game-lobby',
  slot: { type: 'string', max: 128, pattern: '[A-Za-z0-9._~\\-]+' },
  expires: 'required',
  maxLifetime: 600,
  body: {
    type: 'object',
    fields: {
      /** Any URI of the game. */
      game: { type: 'url', max: 2048, index: ['exact'] },
      title: { type: 'string', min: 1, max: 128 },
      players: { type: 'integer', index: ['exact'] },
      maxPlayers: { type: 'integer', min: 2 },
      secret: { type: 'base64url', min: 43, max: 43 },
      relays: { type: 'array', of: { type: 'url', max: 2048 }, min: 1, max: 3, unique: true },
    },
    required: ['game', 'title', 'players', 'maxPlayers', 'secret', 'relays'],
  },
};

/** How a match ended, as one of its players saw it. It counts for as much as its players' records agree. */
export const RESULT_DEFINITION: Definition = {
  name: 'game-result',
  slot: { type: 'cid', from: ['body.match', 'body.round'] },
  body: {
    type: 'object',
    fields: {
      game: { type: 'url', max: 2048, index: ['exact'] },
      match: { type: 'cid', index: ['exact'] },
      round: { type: 'integer', index: ['exact'] },
      scores: {
        type: 'array',
        of: { type: 'object', fields: { player: { type: 'identity', index: ['exact'] }, score: { type: 'integer' } }, required: ['player', 'score'] },
        min: 1,
        max: 64,
      },
    },
    required: ['game', 'match', 'round', 'scores'],
  },
};
export const LOBBY_KIND = kindOf(LOBBY_DEFINITION);
export const RESULT_KIND = kindOf(RESULT_DEFINITION);
export const GAME = 'https://ankh.social/live/star-duel';

/** What a match is known by afterwards, which doesn't say where its channel is. */
export const matchOf = (locator: string): string => cidOf({ match: locator });
