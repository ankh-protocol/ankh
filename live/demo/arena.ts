// Drawing a match: ships like the boat that takes the sun across the night,
// which throw suns at each other.

import { WORLD, type Ship } from '../src/formats.ts';
import { HEALTH } from '../src/game.ts';
import type { Match } from './match.ts';

/** Gold is one's own. */
export const GOLD = '#ffcf6b';
const COLORS = ['#4fd6c9', '#ff7a59', '#7f9bff', '#8fe388', '#f28ad0', '#c9b6ff', '#f4f1e4'];
const given = new Map<number, string>();
/** Someone's color: the next that nobody has had. */
export function colorOf(id: number): string {
  if (!given.has(id)) given.set(id, COLORS[given.size % COLORS.length]!);
  return given.get(id)!;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  of: number;
  color: string;
  size: number;
}

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Arena {
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly stars = Array.from({ length: 170 }, () => ({ x: Math.random(), y: Math.random(), far: 0.3 + Math.random() * 0.7, beat: Math.random() * 7 }));
  private sparks: Spark[] = [];
  private shake = 0;
  private scale = 1;
  private left = 0;
  private top = 0;
  names = new Map<number, string>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d')!;
  }

  /** Where a point of the screen is in the world. */
  at(x: number, y: number): { x: number; y: number } {
    const d = devicePixelRatio;
    return { x: (x * d - this.left) / this.scale, y: (y * d - this.top) / this.scale };
  }

  effect(what: 'shot' | 'hit' | 'died' | 'came', x: number, y: number, color: string, mine: boolean): void {
    const n = { shot: 3, hit: 12, died: 60, came: 24 }[what];
    for (let i = 0; i < (calm ? n / 4 : n); i++) {
      const a = what === 'came' ? (i / n) * Math.PI * 2 : Math.random() * Math.PI * 2;
      const v = { shot: 60, hit: 170, died: 330, came: 120 }[what] * (what === 'came' ? 1 : 0.25 + Math.random());
      const life = { shot: 0.18, hit: 0.4, died: 1, came: 0.5 }[what] * (0.6 + Math.random() * 0.6);
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, of: life, color: i % 3 === 0 ? '#fff3cf' : color, size: what === 'died' ? 3.4 : 2.2 });
    }
    if (mine && !calm && (what === 'hit' || what === 'died')) this.shake = what === 'died' ? 16 : 7;
  }

  draw(match: Match | undefined, dt: number, time: number): void {
    const { canvas, g } = this;
    const [w, h] = [Math.round(canvas.clientWidth * devicePixelRatio), Math.round(canvas.clientHeight * devicePixelRatio)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    this.scale = Math.min(w / WORLD.width, h / WORLD.height);
    this.left = (w - WORLD.width * this.scale) / 2;
    this.top = (h - WORLD.height * this.scale) / 2;

    g.setTransform(1, 0, 0, 1, 0, 0);
    const night = g.createRadialGradient(w * 0.5, h * 1.15, 0, w * 0.5, h * 1.15, h * 1.3);
    night.addColorStop(0, '#3a1f3d');
    night.addColorStop(0.45, '#17143a');
    night.addColorStop(1, '#090a1c');
    g.fillStyle = night;
    g.fillRect(0, 0, w, h);
    for (const s of this.stars) {
      g.globalAlpha = s.far * (calm ? 0.8 : 0.65 + 0.35 * Math.sin(time * 1.3 + s.beat));
      g.fillStyle = '#efe6ff';
      const size = s.far * 1.8 * devicePixelRatio;
      g.fillRect(((s.x + (calm ? 0 : time * 0.002 * s.far)) % 1) * w, s.y * h, size, size);
    }
    g.globalAlpha = 1;
    if (!match) return;

    this.shake *= Math.exp(-9 * dt);
    g.setTransform(this.scale, 0, 0, this.scale, this.left + (Math.random() - 0.5) * this.shake * this.scale, this.top + (Math.random() - 0.5) * this.shake * this.scale);
    // Where the world ends, as its edges meet.
    g.strokeStyle = 'rgba(255, 207, 107, 0.16)';
    g.lineWidth = 2;
    g.strokeRect(0, 0, WORLD.width, WORLD.height);
    g.save();
    g.beginPath();
    g.rect(0, 0, WORLD.width, WORLD.height);
    g.clip();

    g.globalCompositeOperation = 'lighter';
    for (const s of match.shots) {
      const color = s.by === match.pilot.id ? GOLD : colorOf(s.by);
      const glow = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, 20);
      glow.addColorStop(0, '#fffbe8');
      glow.addColorStop(0.25, color);
      glow.addColorStop(1, 'transparent');
      g.globalAlpha = Math.min(1, s.life * 5);
      g.fillStyle = glow;
      g.fillRect(s.x - 20, s.y - 20, 40, 40);
    }
    for (const s of this.sparks) {
      s.life -= dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= 1 - 2.2 * dt;
      s.vy *= 1 - 2.2 * dt;
      g.globalAlpha = Math.max(0, s.life / s.of);
      g.fillStyle = s.color;
      g.beginPath();
      g.arc(s.x, s.y, s.size, 0, Math.PI * 2);
      g.fill();
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';

    for (const o of match.others.values()) this.ship(o.ship, match.shown(o), colorOf(o.id), this.names.get(o.id) ?? '', time);
    this.ship(match.pilot.ship, match.pilot.ship, GOLD, '', time);
    g.restore();
  }

  private ship(s: Ship, at: { x: number; y: number }, color: string, name: string, time: number): void {
    if (s.dead) return;
    // One that's half over an edge is at the other too.
    for (const dx of [-WORLD.width, 0, WORLD.width]) {
      for (const dy of [-WORLD.height, 0, WORLD.height]) {
        const [x, y] = [at.x + dx, at.y + dy];
        if (x > -60 && x < WORLD.width + 60 && y > -60 && y < WORLD.height + 60) this.shipAt(s, x, y, color, name, time);
      }
    }
  }

  private shipAt(s: Ship, x: number, y: number, color: string, name: string, time: number): void {
    const { g } = this;
    g.save();
    g.translate(x, y);
    if (name) {
      g.font = '600 17px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillStyle = color;
      g.globalAlpha = 0.85;
      g.fillText(name, 0, 52);
      g.globalAlpha = 1;
    }
    // What's left of it.
    for (let i = 0; i < HEALTH; i++) {
      g.fillStyle = i < s.health ? color : 'rgba(255, 255, 255, 0.18)';
      g.fillRect(-17 + i * 12, -40, 10, 3);
    }
    if (s.safe) {
      g.strokeStyle = color;
      g.globalAlpha = calm ? 0.5 : 0.35 + 0.25 * Math.sin(time * 14);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(0, 0, 31, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
    }
    g.rotate(s.angle);
    if (s.thrust) {
      const long = 20 + (calm ? 4 : Math.random() * 12);
      const flame = g.createLinearGradient(-16, 0, -16 - long, 0);
      flame.addColorStop(0, '#fff3cf');
      flame.addColorStop(0.4, '#ff9d4d');
      flame.addColorStop(1, 'transparent');
      g.fillStyle = flame;
      g.beginPath();
      g.moveTo(-14, -6);
      g.lineTo(-16 - long, 0);
      g.lineTo(-14, 6);
      g.fill();
    }
    // A hull with a high prow and stern, seen from above.
    g.shadowColor = color;
    g.shadowBlur = 16;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(27, 0);
    g.quadraticCurveTo(8, -5, -6, -17);
    g.quadraticCurveTo(-13, -19, -18, -14);
    g.quadraticCurveTo(-9, 0, -18, 14);
    g.quadraticCurveTo(-13, 19, -6, 17);
    g.quadraticCurveTo(8, 5, 27, 0);
    g.fill();
    g.shadowBlur = 0;
    // The sun it carries.
    g.fillStyle = '#1a1233';
    g.beginPath();
    g.arc(-2, 0, 7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff3cf';
    g.beginPath();
    g.arc(-2, 0, 4, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
}
