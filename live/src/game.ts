// Star duel: the rules, with nothing of the network or the screen. Each player
// moves their own ship and says when it's hit, as nobody else knows better.

import { WORLD, type GameEvent, type Ship } from './formats.ts';

export interface Controls {
  /** -1 to 1. */
  turn: number;
  thrust: boolean;
  fire: boolean;
  /** An angle to turn to, instead of `turn`. */
  aim?: number;
}

export interface Shot {
  id: number;
  /** Whose: a `playerId`. */
  by: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Seconds it has left. */
  life: number;
}

export const HEALTH = 3;
/** Kills that win a round. */
export const TO_WIN = 5;
export const SHIP_RADIUS = 20;
const TURN_SPEED = 4.2;
const THRUST = 420;
const DRAG = 0.55;
const MAX_SPEED = 460;
const SHOT_SPEED = 640;
const SHOT_LIFE = 1.15;
const RELOAD = 0.24;
const GONE = 1.8;
const SAFE = 1.6;

export const wrap = (n: number, size: number) => ((n % size) + size) % size;
/** The shortest way from one to the other, in a world whose edges meet. */
export const between = (from: number, to: number, size: number) => wrap(to - from + size / 2, size) - size / 2;

export function moveShot(s: Shot, dt: number): void {
  s.x = wrap(s.x + s.vx * dt, WORLD.width);
  s.y = wrap(s.y + s.vy * dt, WORLD.height);
  s.life -= dt;
}

/** A player's own ship. */
export class Pilot {
  readonly id: number;
  readonly ship: Ship;
  private reload = 0;
  private wait = 0;
  private safe = SAFE;
  private shots = 0;
  private readonly random: () => number;

  constructor(id: number, random: () => number = Math.random) {
    this.id = id;
    this.random = random;
    this.ship = { tick: 0, x: 0, y: 0, vx: 0, vy: 0, angle: 0, thrust: false, dead: false, safe: true, health: HEALTH, score: 0 };
    this.place();
  }

  private place(): void {
    const { ship: s, random } = this;
    Object.assign(s, { x: random() * WORLD.width, y: random() * WORLD.height, vx: 0, vy: 0, angle: random() * Math.PI * 2, dead: false, safe: true, health: HEALTH });
    this.safe = SAFE;
  }

  /** A new round. */
  restart(): void {
    this.ship.score = 0;
    this.place();
  }

  /** Moves the ship, and gives what others must hear of: a shot, or that it's hit by one of theirs. Shots that hit are taken away. */
  step(dt: number, c: Controls, shots: Shot[]): GameEvent[] {
    const s = this.ship;
    const events: GameEvent[] = [];
    this.reload -= dt;
    if (s.dead) {
      if ((this.wait -= dt) <= 0) this.place();
      return events;
    }
    this.safe -= dt;
    s.safe = this.safe > 0;
    if (c.aim !== undefined) {
      const off = between(s.angle, c.aim, Math.PI * 2);
      s.angle += Math.max(-TURN_SPEED * dt, Math.min(TURN_SPEED * dt, off));
    } else s.angle += c.turn * TURN_SPEED * dt;
    s.thrust = c.thrust;
    if (c.thrust) {
      s.vx += Math.cos(s.angle) * THRUST * dt;
      s.vy += Math.sin(s.angle) * THRUST * dt;
    }
    const slow = Math.exp(-DRAG * dt);
    const speed = Math.hypot(s.vx, s.vy) * slow;
    const keep = slow * Math.min(1, MAX_SPEED / (speed || 1));
    s.vx *= keep;
    s.vy *= keep;
    s.x = wrap(s.x + s.vx * dt, WORLD.width);
    s.y = wrap(s.y + s.vy * dt, WORLD.height);

    if (c.fire && this.reload <= 0) {
      this.reload = RELOAD;
      const [cos, sin] = [Math.cos(s.angle), Math.sin(s.angle)];
      this.shots = (this.shots + 1) & 0xffff;
      const shot = { id: this.shots, x: wrap(s.x + cos * 30, WORLD.width), y: wrap(s.y + sin * 30, WORLD.height), vx: s.vx + cos * SHOT_SPEED, vy: s.vy + sin * SHOT_SPEED };
      shots.push({ ...shot, by: this.id, life: SHOT_LIFE });
      events.push({ type: 'shot', ...shot });
    }
    if (!s.safe) {
      for (const [i, shot] of shots.entries()) {
        if (shot.by === this.id) continue;
        if (Math.hypot(between(s.x, shot.x, WORLD.width), between(s.y, shot.y, WORLD.height)) > SHIP_RADIUS) continue;
        shots.splice(i, 1);
        events.push({ type: 'hit', by: shot.by, shot: shot.id });
        if (--s.health <= 0) {
          s.dead = true;
          s.thrust = false;
          this.wait = GONE;
          events.push({ type: 'died', by: shot.by });
        }
        break;
      }
    }
    return events;
  }
}

/** What someone's shot is to those who hear of it. */
export const shotOf = (by: number, e: Extract<GameEvent, { type: 'shot' }>): Shot => ({ id: e.id, by, x: e.x, y: e.y, vx: e.vx, vy: e.vy, life: SHOT_LIFE });

/** How the computer plays: it turns to where the nearest ship will be, and shoots when it's about right. */
export function rival(me: Ship, others: readonly Ship[], time: number): Controls {
  let best: { dx: number; dy: number; far: number; s: Ship } | undefined;
  for (const s of others) {
    if (s.dead) continue;
    const [dx, dy] = [between(me.x, s.x, WORLD.width), between(me.y, s.y, WORLD.height)];
    const far = Math.hypot(dx, dy);
    if (!best || far < best.far) best = { dx, dy, far, s };
  }
  if (!best) return { turn: 0.4, thrust: Math.sin(time) > 0.6, fire: false };
  const lead = best.far / SHOT_SPEED;
  // It isn't as good as it could be.
  const sway = Math.sin(time * 1.7) * 0.22;
  const aim = Math.atan2(best.dy + (best.s.vy - me.vy) * lead, best.dx + (best.s.vx - me.vx) * lead) + sway;
  const off = Math.abs(between(me.angle, aim, Math.PI * 2));
  return { turn: 0, aim, thrust: best.far > 260 && off < 0.8, fire: off < 0.16 && best.far < 620 && Math.sin(time * 0.9) > -0.35 };
}
