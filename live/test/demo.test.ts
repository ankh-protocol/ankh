// The demo's formats and rules, and that its server gives a browser what it runs.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkDefinition } from '../../ref/src/kinds.ts';
import { decodeEvent, decodeSaid, decodeShip, encodeEvent, encodeSaid, encodeShip, LOBBY_DEFINITION, playerId, RESULT_DEFINITION, WORLD, type GameEvent, type Picture, type Said, type Ship } from '../src/formats.ts';
import { Frames } from '../src/frames.ts';
import { between, HEALTH, Pilot, shotOf, type Shot } from '../src/game.ts';
import { JitterBuffer } from '../src/jitter.ts';
import { startDemo } from '../demo/server.ts';

const still = { turn: 0, thrust: false, fire: false };

test('its kinds are valid definitions', () => {
  checkDefinition(LOBBY_DEFINITION);
  checkDefinition(RESULT_DEFINITION);
});

test('a ship is 17 bytes, and read back near enough', () => {
  const s: Ship = { tick: 7_200, x: 1599.9, y: 0.4, vx: -460, vy: 12.3, angle: 5, thrust: true, dead: false, safe: true, health: 2, score: 4 };
  const bytes = encodeShip(s);
  assert.equal(bytes.length, 17);
  const back = decodeShip(bytes)!;
  assert.ok(Math.abs(back.angle - s.angle) < 0.001);
  assert.deepEqual({ ...back, angle: 5 }, s);
  assert.equal(decodeShip(bytes.subarray(1)), undefined);
});

test('all that\'s sent is read back, and nothing else is', () => {
  const events: GameEvent[] = [
    { type: 'shot', id: 65_535, x: 10.5, y: 899.9, vx: -800, vy: 3.1 },
    { type: 'hit', by: 4_000_000_000, shot: 3 },
    { type: 'died', by: 1 },
    { type: 'round', round: 3 },
    { type: 'over', round: 2, scores: [{ player: 1, score: 5 }, { player: 4_000_000_000, score: 0 }] },
  ];
  for (const e of events) assert.deepEqual(decodeEvent(encodeEvent(e)), e);
  for (const bad of [[], [9], [1, 2], [4, 1, 2]]) assert.equal(decodeEvent(Uint8Array.from(bad)), undefined);
  const data = Uint8Array.of(1, 2, 3);
  const said: Said[] = [
    { type: 'event', event: events[0]! },
    { type: 'sound', number: 90_000, data },
    { type: 'picture', size: 2, key: true, number: 300, data },
    { type: 'offer', sound: false, pictures: true },
    { type: 'want', size: 0 },
  ];
  for (const s of said) assert.deepEqual(decodeSaid(encodeSaid(s)), s);
  for (const bad of [[], [9], [1, 2], [2, 9], [3], [4, 3, 0, 1], [4, 1, 2, 1], [5, 4], [6, 3], [6]]) assert.equal(decodeSaid(Uint8Array.from(bad)), undefined, String(bad));
});

test('a ship is hit by others\' shots alone, and comes back', () => {
  const p = new Pilot(1, () => 0.5);
  const shots: Shot[] = [];
  const at = (by: number) => shotOf(by, { type: 'shot', id: 1, x: p.ship.x, y: p.ship.y, vx: 0, vy: 0 });
  shots.push(at(2));
  assert.deepEqual(p.step(0.01, still, shots), [], 'it has just come');
  for (let i = 0; i < 200; i++) p.step(0.01, still, []);
  shots.splice(0, 1, at(1));
  assert.deepEqual(p.step(0.01, still, shots), [], 'its own');
  shots.length = 0;
  const heard: string[] = [];
  for (let i = 0; i < HEALTH; i++) {
    shots.push(at(2));
    heard.push(...p.step(0.01, still, shots).map((e) => e.type));
  }
  assert.deepEqual([heard, p.ship.dead, shots.length], [['hit', 'hit', 'hit', 'died'], true, 0]);
  for (let i = 0; i < 200; i++) p.step(0.01, still, []);
  assert.deepEqual([p.ship.dead, p.ship.safe, p.ship.health], [false, true, HEALTH]);
  assert.equal(between(10, WORLD.width - 10, WORLD.width), -20, 'the edges meet');
});

test('sound waits for a little, plays evenly, and skips when it\'s late', () => {
  const b = new JitterBuffer(4, 10);
  const out = new Float32Array(2);
  b.push(Float32Array.of(1, 2, 3));
  b.pull(out);
  assert.deepEqual([...out], [0, 0], 'too little yet');
  b.push(Float32Array.of(4));
  b.pull(out);
  assert.deepEqual([...out], [1, 2]);
  b.pull(out);
  b.pull(out);
  assert.deepEqual([[...out], b.underruns], [[0, 0], 1]);
  b.push(Float32Array.from({ length: 12 }, (_, i) => i));
  b.pull(out);
  assert.deepEqual([[...out], b.skipped], [[8, 9], 8]);
});

test('pictures are shown in order, and after a gap from the next whole one, which is asked for', () => {
  const shown: number[] = [];
  let asked = 0;
  const f = new Frames((p) => shown.push(p.number), () => asked++, 0);
  const take = (number: number, now: number, key = false) => f.take({ size: 1, number, key, data: new Uint8Array() } satisfies Picture, now);
  // The first is large, so the next overtake it.
  take(1, 0);
  take(2, 40);
  take(0, 60, true);
  assert.deepEqual([shown, asked], [[0, 1, 2], 0]);
  // One that's lost.
  take(4, 100);
  take(5, 140);
  assert.equal(asked, 0, 'it may still come');
  take(6, 320);
  assert.deepEqual([shown.length, asked], [3, 1]);
  take(7, 360);
  assert.equal(asked, 1, 'not again so soon');
  take(8, 900);
  assert.equal(asked, 2);
  take(3, 910);
  take(10, 950);
  take(9, 960, true);
  assert.deepEqual([shown, asked], [[0, 1, 2, 9, 10], 2]);
  take(8, 970);
  assert.equal(shown.length, 5, 'what comes after its time is nothing');
});

test('a player\'s id is of their hello', () => {
  assert.notEqual(playerId('bafkreie6kau56jhuwamv4yj3byppmby4pfhrprojacpwvlhnffvaaawhwy'), playerId('bafkreiamd4ndlah753jr4vlfh3yxmk6uk4auyd2x32vkwaizywn7wjqpd4'));
});

test('the server gives a browser the page and all that it imports, and no other files', async () => {
  const demo = await startDemo({ port: 0, relayPort: 0 });
  try {
    const page = await (await fetch(demo.url)).text();
    const seen = new Set<string>();
    const next = [...page.matchAll(/<script type="module" src="([^"]+)"/g)].map((m) => new URL(m[1]!, demo.url).href);
    for (const other of ['identity.worker.ts', 'sound.worklet.ts']) next.push(new URL(`/live/demo/${other}`, demo.url).href);
    while (next.length > 0) {
      const url = next.pop()!;
      if (seen.has(url)) continue;
      seen.add(url);
      const res = await fetch(url);
      assert.equal(res.status, 200, url);
      assert.match(res.headers.get('content-type')!, /javascript/, url);
      for (const [, , from] of (await res.text()).matchAll(/^(import|(?:import|export)\b[^;'"=]*?\bfrom)\s*['"]([^'"]+)['"]/gm)) {
        assert.match(from!, /^[./]/, url);
        next.push(new URL(from!, url).href);
      }
    }
    assert.ok(seen.size > 20);
    for (const no of ['/relay/src/server.ts', '/live/package.json', '/live/demo/../../package.json', '/live/demo/%2e%2e/%2e%2e/package.json', '/ref/test/helpers.ts']) assert.equal((await fetch(demo.url + no.slice(1))).status, 404, no);
  } finally {
    await demo.close();
  }
});
