// Simulates ways of reading a feed from several relays (docs/several-relays.md):
// how soon posts are on the screen, their signatures checked, and what it takes
// to download.
//
//   node scripts/measure-relays.ts [runs, 1000 by default] [relays] [part of the posts each has] [part of the time each is down]
//
// Answers go in packets: a server sends ten, then two for each that arrives, as
// TCP does at first, and all of a client's share its link. Connections are open
// beforehand. What answers weigh is measured (feed.ts). Each run is the same
// relays, posts and delays for every way.

import { bytes, keys as keysOf, page, rng } from './feed.ts';

const RUNS = Number(process.argv[2] ?? 1_000);
const RELAYS = Number(process.argv[3] ?? 3);
const HAS = Number(process.argv[4] ?? 0.95);
const DOWN = Number(process.argv[5] ?? 0.03);

const PAGE = 20;
const SCREEN = 5;
/** Posts there are, more than a page, as relays lack some. */
const POSTS = 40;
/** What checking takes on a phone, in ms: some four times a laptop's. */
const CHECK_POST = 4;
const CHECK_KEY = 9;
const HEADERS = 150;

/** Bytes by how many records are in an answer. */
const by = (answer: (n: number) => object) => {
  const all = Array.from({ length: POSTS + 1 }, (_, n) => HEADERS + bytes(answer(n)));
  return (n: number) => all[Math.min(n, POSTS)]!;
};
const SIZE = {
  whole: by((n) => page({ limit: n })),
  ids: by((n) => page({ limit: n, fields: { published: 1 } })),
  text: by((n) => page({ limit: n, fields: { sig: 0 } })),
  sig: by((n) => page({ limit: n, fields: { sig: 1 } })),
  /** One key record: they are signatures nearly whole, so several weigh as many times that. */
  key: bytes({ records: page({ limit: 1, include: [keysOf] }).included! }),
};

interface Network {
  /** The median round trip to a relay, and the link, in ms and Mbit/s. */
  rtt: number;
  mbps: number;
}
const NETWORKS: Record<string, Network> = {
  'fast (40 ms, 50 Mbit/s)': { rtt: 40, mbps: 50 },
  'phone (90 ms, 10 Mbit/s)': { rtt: 90, mbps: 10 },
  'slow (200 ms, 1.5 Mbit/s)': { rtt: 200, mbps: 1.5 },
  'bad (350 ms, 0.4 Mbit/s)': { rtt: 350, mbps: 0.4 },
};
/** How many posts are new since the app last looked, and whether it has their authors' keys. */
const VISITS: Record<string, { fresh: number; keys: boolean }> = {
  'back soon, 3 new': { fresh: 3, keys: true },
  'back later, 10 new': { fresh: 10, keys: true },
  'back after days, all new': { fresh: POSTS, keys: true },
  'first start, no keys': { fresh: POSTS, keys: false },
};

/** A way to ask. */
interface Way {
  /** How many of the newest posts to ask for whole, and of how many relays: the fastest so far if not all. */
  whole: number;
  of: number;
  /** What to ask for of a page from those not asked for all of it whole. */
  list?: 'ids' | 'text';
  /** Whether to ask only for whole posts newer than the newest the app has. Lists are always of a page, to find gaps. */
  newer?: boolean;
  /** Whether key records come with whole posts. */
  keys?: boolean;
  /** How long to wait for others after the first answer, at least, in ms, and by how long that one took. */
  wait?: number;
  times?: number;
}
const ALL = Infinity;
const WAYS: Record<string, Way> = {
  'whole page, all relays': { whole: PAGE, of: ALL },
  'whole, newer only, all relays': { whole: PAGE, of: ALL, newer: true },
  'whole page of fastest, ids of rest': { whole: PAGE, of: 1, list: 'ids' },
  'ids first': { whole: 0, of: 0, list: 'ids' },
  'without sig first': { whole: 0, of: 0, list: 'text' },
  '3 whole and ids': { whole: 3, of: ALL, list: 'ids', newer: true },
  '5 whole and ids': { whole: 5, of: ALL, list: 'ids', newer: true },
  '8 whole and ids': { whole: 8, of: ALL, list: 'ids', newer: true },
  '10 whole and ids': { whole: 10, of: ALL, list: 'ids', newer: true },
  '5 whole of 2, ids of all': { whole: 5, of: 2, list: 'ids', newer: true },
  '5 whole of 3, ids of all': { whole: 5, of: 3, list: 'ids', newer: true },
  '  waiting 200 ms, or as long again': { whole: 5, of: 3, list: 'ids', newer: true, wait: 200, times: 1 },
  '5 whole with keys and ids': { whole: 5, of: ALL, list: 'ids', newer: true, keys: true },
};

/** Events by time. */
class Clock {
  now = 0;
  private heap: { at: number; n: number; run: () => void }[] = [];
  private n = 0;
  private before(a: number, b: number) {
    const [x, y] = [this.heap[a]!, this.heap[b]!];
    return x.at < y.at || (x.at === y.at && x.n < y.n);
  }
  private swap(a: number, b: number) {
    [this.heap[a], this.heap[b]] = [this.heap[b]!, this.heap[a]!];
  }
  in(ms: number, run: () => void) {
    let i = this.heap.push({ at: this.now + ms, n: this.n++, run }) - 1;
    for (let up; i > 0 && this.before(i, (up = (i - 1) >> 1)); i = up) this.swap(i, up);
  }
  run() {
    while (this.heap.length > 0) {
      const { at, run } = this.heap[0]!;
      const last = this.heap.pop()!;
      if (this.heap.length > 0) {
        this.heap[0] = last;
        for (let i = 0; ; ) {
          let least = i;
          for (const c of [2 * i + 1, 2 * i + 2]) if (c < this.heap.length && this.before(c, least)) least = c;
          if (least === i) break;
          this.swap(i, least);
          i = least;
        }
      }
      this.now = at;
      run();
    }
  }
}

const PACKET = 1_460;
interface Answer {
  left: number;
  done: () => void;
  canceled: boolean;
}

/** One client's link, with a connection to each relay. */
class Net {
  received = 0;
  private free = 0;
  private readonly connections: { rtt: number; credit: number; queue: Answer[] }[];
  private readonly clock: Clock;
  private readonly perMs: number;
  constructor(clock: Clock, rtts: number[], mbps: number) {
    this.clock = clock;
    this.perMs = (mbps * 1e6) / 8 / 1_000;
    this.connections = rtts.map((rtt) => ({ rtt, credit: 10, queue: [] }));
  }
  /** Asks a relay, which takes `think` ms, for so many bytes. Returns how to cancel it. */
  ask(relay: number, think: number, size: number, done: () => void): () => void {
    const c = this.connections[relay]!;
    const answer: Answer = { left: size, done, canceled: false };
    this.clock.in(c.rtt / 2 + think, () => {
      c.queue.push(answer);
      this.send(relay);
    });
    return () => this.clock.in(c.rtt / 2, () => (answer.canceled = true));
  }
  private send(relay: number) {
    const c = this.connections[relay]!;
    while (c.credit > 0 && c.queue.length > 0) {
      const a = c.queue[0]!;
      if (a.canceled) {
        c.queue.shift();
        continue;
      }
      const size = Math.min(PACKET, a.left);
      a.left -= size;
      c.credit--;
      const last = a.left <= 0;
      if (last) c.queue.shift();
      this.clock.in(c.rtt / 2, () => {
        this.free = Math.max(this.free, this.clock.now) + size / this.perMs;
        this.clock.in(this.free - this.clock.now, () => {
          this.received += size;
          if (last && !a.canceled) a.done();
          this.clock.in(c.rtt / 2, () => {
            c.credit += 2;
            this.send(relay);
          });
        });
      });
    }
  }
}

interface World {
  rtts: number[];
  /** How long each takes to find a page, and records by id. */
  finds: number[];
  gets: number[];
  up: boolean[];
  /** The posts each has, the newest first. */
  has: number[][];
  authors: number[];
  /** How many are newer than the newest it has. */
  fresh: number;
  kept: Set<number>;
  keys: boolean;
  mbps: number;
}

function world(random: () => number, net: Network, visit: { fresh: number; keys: boolean }): World {
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const around = (median: number, spread: number) => median * Math.exp(spread * normal());
  // Now and then a relay is busy.
  const think = (median: number) => around(median, 0.6) * (random() < 0.05 ? 15 : 1);
  const each = <T>(make: () => T) => Array.from({ length: RELAYS }, make);
  return {
    rtts: each(() => around(net.rtt, 0.5)),
    finds: each(() => think(12)),
    gets: each(() => think(3)),
    up: each(() => random() >= DOWN),
    has: each(() => Array.from({ length: POSTS }, (_, i) => i).filter(() => random() < HAS)),
    authors: Array.from({ length: POSTS }, () => Math.floor(random() ** 1.5 * 14)),
    // Of older posts, a few reached no relay that the app read last time.
    fresh: visit.fresh,
    kept: new Set(Array.from({ length: POSTS }, (_, i) => i).filter((i) => i >= visit.fresh && random() < 0.98)),
    keys: visit.keys,
    mbps: net.mbps,
  };
}

interface Outcome {
  first: number;
  screen: number;
  page: number;
  bytes: number;
  missed: number;
}

function read(w: World, way: Way): Outcome | undefined {
  const clock = new Clock();
  const net = new Net(clock, w.rtts, w.mbps);
  const shown = new Map<number, number>();
  /** Whom the app has asked for each post, as `lists` says who has it. */
  const loading = new Map<number, number>();
  const lists: Set<number>[] = w.rtts.map(() => new Set());
  const keysHad = new Set<number>(w.keys ? w.authors : []);
  const waiting = new Map<number, number[]>();
  const got = new Set<number>();
  let busy = 0;
  const check = (ms: number, then: () => void) => {
    busy = Math.max(busy, clock.now) + ms;
    clock.in(busy - clock.now, then);
  };

  const take = (relay: number, posts: number[], withKeys = false) => {
    const want: number[] = [];
    for (const p of posts) {
      if (got.has(p) || w.kept.has(p)) continue;
      got.add(p);
      const author = w.authors[p]!;
      const show = () => check(CHECK_POST, () => shown.set(p, clock.now));
      if (keysHad.has(author)) show();
      else if (withKeys) {
        keysHad.add(author);
        check(CHECK_KEY, () => {});
        show();
      } else {
        if (!waiting.has(author)) {
          waiting.set(author, []);
          want.push(author);
        }
        waiting.get(author)!.push(p);
      }
    }
    if (want.length === 0) return;
    // One request for each key, so that each is of use as it comes. The posts come first, so their authors' keys do.
    for (const author of want)
      net.ask(relay, w.gets[relay]!, HEADERS / 3 + SIZE.key, () => {
        if (keysHad.has(author)) return;
        keysHad.add(author);
        check(CHECK_KEY, () => {});
        for (const p of waiting.get(author)!) check(CHECK_POST, () => shown.set(p, clock.now));
      });
  };

  const load = (relay: number, posts: number[], after: number) => {
    const ask = posts.filter((p) => !got.has(p) && !w.kept.has(p));
    if (ask.length === 0) return;
    for (const p of ask) loading.set(p, relay);
    const size = way.list === 'text' ? SIZE.sig(ask.length) : SIZE.whole(ask.length);
    const cancel = net.ask(relay, w.gets[relay]!, size, () => take(relay, ask));
    // If they don't come, another that has listed them may be asked too.
    clock.in(Math.max(200, 3 * after), () => {
      const still = ask.filter((p) => !got.has(p));
      const next = lists.findIndex((l, r) => r !== relay && still.some((p) => l.has(p)));
      if (still.length > 0 && next >= 0) {
        cancel();
        load(next, still.filter((p) => lists[next]!.has(p)), after * 2);
      }
    });
  };

  const order = w.rtts.map((_, r) => r).sort((a, b) => w.rtts[a]! - w.rtts[b]!);
  const page = (r: number, n: number, newer = false) => w.has[r]!.filter((p) => !newer || p < w.fresh).slice(0, n);
  const open = new Map<object, () => void>();
  let answered = 0;
  let started = false;
  const held: (() => void)[] = [];
  const oneMain = way.whole === PAGE && way.of < RELAYS;
  let mainIn = !oneMain;
  const answer = (posts: number[]) => {
    answered++;
    if (started || posts.length === 0) return;
    started = true;
    clock.in(Math.max(way.wait ?? 500, (way.times ?? 2) * clock.now), () => {
      for (const cancel of open.values()) cancel();
      open.clear();
    });
  };
  const query = (r: number, size: (posts: number[]) => number, n: number, then: (posts: number[]) => void, newer = false) => {
    if (!w.up[r]) return;
    const posts = page(r, n, newer);
    const id = {};
    open.set(id, net.ask(r, w.finds[r]!, size(posts), () => {
      if (!open.delete(id)) return;
      answer(posts);
      then(posts);
    }));
  };
  const wholes = new Set<number>();
  const whole = (r: number) => {
    if (wholes.has(r)) return;
    wholes.add(r);
    const authors = (posts: number[]) => (way.keys ? new Set(posts.map((p) => w.authors[p]).filter((a) => !keysHad.has(a!))).size : 0);
    query(r, (posts) => SIZE.whole(posts.length) + authors(posts) * SIZE.key, way.whole, (posts) => {
      for (const p of posts) lists[r]!.add(p);
      take(r, posts, way.keys);
      mainIn = true;
      for (const h of held.splice(0)) h();
      wholes.delete(r);
    }, way.newer);
  };
  const list = (r: number) =>
    query(r, (posts) => (way.list === 'text' ? SIZE.text : SIZE.ids)(posts.length), PAGE, (posts) => {
      for (const p of posts) lists[r]!.add(p);
      const at = clock.now;
      const go = () => {
        // What the same relay is sending whole is on its way.
        const coming = wholes.has(r) ? page(r, way.whole, way.newer) : [];
        for (const p of coming) if (!loading.has(p)) loading.set(p, r);
        load(r, posts.filter((p) => !loading.has(p) && !coming.includes(p)), at);
      };
      if (mainIn) go();
      else held.push(go);
    });

  const wholeOf = order.slice(0, way.of);
  for (const r of wholeOf) whole(r);
  if (way.list) for (const r of order) if (way.whole < PAGE || !wholeOf.includes(r)) list(r);
  // The main relay is slower than it nearly always is.
  if (oneMain) {
    const next = order[way.of];
    if (next !== undefined) clock.in(w.rtts[wholeOf.at(-1)!]! + 40, () => void (mainIn || whole(next)));
  }
  clock.run();
  if (answered === 0) return undefined;

  const there = new Set(w.has.flatMap((h, r) => (w.up[r] ? h : [])));
  const newest = [...there, ...w.kept].filter((p, i, a) => a.indexOf(p) === i).sort((a, b) => a - b).slice(0, PAGE);
  const lacked = newest.filter((p) => !w.kept.has(p));
  if (lacked.length === 0) return undefined;
  const times = (of: number[]) => of.filter((p) => shown.has(p)).map((p) => shown.get(p)!);
  const at = times(lacked);
  if (at.length === 0) return undefined;
  // The screen and page as they end up.
  const final = newest.filter((p) => w.kept.has(p) || shown.has(p));
  return {
    first: Math.min(...at),
    screen: Math.max(0, ...times(final.slice(0, SCREEN))),
    page: Math.max(...at),
    bytes: net.received,
    missed: 1 - at.length / lacked.length,
  };
}

const at = (all: number[], part: number) => all.sort((a, b) => a - b)[Math.floor(part * (all.length - 1))]!;
const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / all.length;

export function simulate(net: Network, visit: { fresh: number; keys: boolean }, way: Way, runs = RUNS) {
  const out: Outcome[] = [];
  for (let i = 0; i < runs; i++) {
    const random = rng(1_000 + i * 7919);
    for (let warm = 0; warm < 5; warm++) random();
    const o = read(world(random, net, visit), way);
    if (o) out.push(o);
  }
  const of = (m: keyof Outcome) => out.map((o) => o[m]);
  return {
    first: Math.round(at(of('first'), 0.5)),
    'first, 95%': Math.round(at(of('first'), 0.95)),
    screen: Math.round(at(of('screen'), 0.5)),
    'screen, 95%': Math.round(at(of('screen'), 0.95)),
    page: Math.round(at(of('page'), 0.5)),
    'page, 95%': Math.round(at(of('page'), 0.95)),
    KB: Number((mean(of('bytes')) / 1_000).toFixed(1)),
    'missed %': Number((100 * mean(of('missed'))).toFixed(1)),
  };
}

export { NETWORKS, VISITS, WAYS };

if (import.meta.main) {
  console.log(`${RUNS} runs with ${RELAYS} relays, each with ${HAS * 100}% of posts and down ${DOWN * 100}% of the time. Times in ms: medians, and what 95% are within.`);
  for (const [visit, v] of Object.entries(VISITS)) {
    for (const [network, n] of Object.entries(NETWORKS)) {
      console.log(`\n${visit}; ${network}`);
      console.table(Object.fromEntries(Object.entries(WAYS).map(([name, way]) => [name, simulate(n, v, way)])));
    }
  }
}
