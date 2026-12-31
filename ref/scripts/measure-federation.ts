// Simulates homes that get what their users' follows publish from those people's homes (11 §4):
// what each relay sends and gets, how late records come, and what a big home's restart does.
//
//   node scripts/measure-federation.ts [people, 100000 by default] [relays] [zipf: how unequal homes are, 1 by default]
//
// The people are made up: how many follow whom, and how much they publish, are guesses, given
// below. What each thing costs a relay is measured by measure-federation-costs.ts in relay/,
// on a laptop and in JavaScript, one core.

const PEOPLE = Number(process.argv[2] ?? 100_000);
const RELAYS = Number(process.argv[3] ?? Math.round(PEOPLE / 100));
const ZIPF = Number(process.argv[4] ?? 1);

/** Guesses. */
const FOLLOWS = 100; // the mean that someone chooses; those who follow back come on top
const NEARBY = 0.3; // of follows, to someone at the same first home
const BACK = 0.35; // of follows, those that are returned
const RECORDS = 20; // a day for each person, the mean: posts, comments, reactions
const ACTIVE = 0.4; // of people, those who read in a day
const ONLINE = 0.1; // of the time, how long someone active has a feed open
const PEAK = 3; // the busiest hour, by the mean

/** Measured, in ms and bytes. */
const COST = {
  take: 6.2, // check and store a record
  match: 0.0011, // a record against one stream of 1,000 authors
  send: 0.092, // a record written to a stream
  list: 525, // resuming 1,000 authors by their own records, as the reference relay does once `cap` others have arrived since
  cap: 1_000,
  scan: 0.053, // resuming by all that arrived since, for each of them
  record: 868,
  key: 9_141,
};
const LIST = 1_000;
const DAY = 86_400;

let state = 11;
const random = () => {
  state = (state + 0x6d2b79f5) | 0;
  let x = Math.imul(state ^ (state >>> 15), 1 | state);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const n = (x: number, digits = 0) => x.toLocaleString('en', { maximumFractionDigits: digits, minimumFractionDigits: digits });
const at = (sorted: ArrayLike<number>, q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;

/** Draws an index by weight. */
function drawer(weights: ArrayLike<number>) {
  const sums = new Float64Array(weights.length);
  let sum = 0;
  for (let i = 0; i < weights.length; i++) sums[i] = sum += weights[i]!;
  return () => {
    const x = random() * sum;
    let [a, b] = [0, sums.length - 1];
    while (a < b) {
      const m = (a + b) >> 1;
      if (sums[m]! > x) b = m;
      else a = m + 1;
    }
    return a;
  };
}

// --- The world -------------------------------------------------------------------------------

const drawHome = drawer(Array.from({ length: RELAYS }, (_, i) => 1 / (i + 1) ** ZIPF));
const homes: number[][] = Array.from({ length: PEOPLE }, () => {
  const count = random() < 0.3 ? 1 : random() < 0.7 ? 2 : 3;
  const set = new Set<number>();
  while (set.size < Math.min(count, RELAYS)) set.add(drawHome());
  return [...set];
});
const users: number[][] = Array.from({ length: RELAYS }, () => []);
const firsts: number[][] = Array.from({ length: RELAYS }, () => []);
homes.forEach((hs, p) => {
  hs.forEach((h) => users[h]!.push(p));
  firsts[hs[0]!]!.push(p);
});
const active = Uint8Array.from({ length: PEOPLE }, () => (random() < ACTIVE ? 1 : 0));

const fame = Float64Array.from({ length: PEOPLE }, () => Math.min((1 - random()) ** (-1 / 1.2), PEOPLE / 20));
const rate = Float64Array.from({ length: PEOPLE }, (_, p) => Math.exp(1.5 * normal()) * fame[p]! ** 0.3);
{
  // No more than 500 a day each, which is what a relay would allow.
  const scale = (RECORDS * PEOPLE) / rate.reduce((a, b) => a + b);
  for (let p = 0; p < PEOPLE; p++) rate[p] = Math.min(500, rate[p]! * scale);
}
const drawPerson = drawer(fame);
const drawNear = firsts.map((ps) => (ps.length > 0 ? drawer(ps.map((p) => fame[p]!)) : undefined));
const follows: Set<number>[] = Array.from({ length: PEOPLE }, () => new Set());
for (let p = 0; p < PEOPLE; p++) {
  const wants = Math.min(2_000, PEOPLE / 10, Math.round(FOLLOWS * Math.exp(0.9 * normal() - 0.405)));
  for (let i = 0; i < wants; i++) {
    const near = random() < NEARBY;
    const q = near ? firsts[homes[p]![0]!]![drawNear[homes[p]![0]!]!()]! : drawPerson();
    if (q === p) continue;
    follows[p]!.add(q);
    // The famous follow back few.
    if (random() < BACK / Math.max(1, fame[q]! / 20)) follows[q]!.add(p);
  }
}

const perDay = rate.reduce((a, b) => a + b);
const counts = follows.map((f) => f.size).sort((a, b) => a - b);
const sizes = users.map((u) => u.length).sort((a, b) => b - a);
console.log(`${n(PEOPLE)} people at ${n(RELAYS)} relays, ${n(perDay / DAY, 1)} records a second. Follows: median ${at(counts, 0.5)}, 99% under ${at(counts, 0.99)}.`);
console.log(`The biggest home has ${n((100 * sizes[0]!) / PEOPLE)}% of people, the ten biggest ${n((100 * sizes.slice(0, 10).reduce((a, b) => a + b)) / homes.reduce((a, h) => a + h.length, 0))}% of places, the median ${at(sizes, 0.5)}.\n`);

// --- Ways of getting records to homes --------------------------------------------------------

/** What one relay follows at another. */
interface Link {
  from: number;
  to: number;
  authors: number[];
  /** Records a day. */
  rate: number;
}
type Choose = 'fewest' | 'spread' | 'smallest';

/** Those whom a relay's users follow, and who aren't there. */
function wanted(relay: number, onlyActive: boolean, seen: Int32Array): number[] {
  const out: number[] = [];
  for (const p of users[relay]!) {
    if (onlyActive && !active[p]) continue;
    for (const q of follows[p]!) {
      if (seen[q] === relay) continue;
      seen[q] = relay;
      if (!homes[q]!.includes(relay)) out.push(q);
    }
  }
  return out;
}

function pull(choose: Choose, onlyActive = false): Link[] {
  const seen = new Int32Array(PEOPLE).fill(-1);
  const links: Link[] = [];
  for (let to = 0; to < RELAYS; to++) {
    const authors = wanted(to, onlyActive, seen);
    const by = new Map<number, number[]>();
    const give = (h: number, q: number) => {
      const had = by.get(h);
      if (had) had.push(q);
      else by.set(h, [q]);
    };
    if (choose === 'fewest') {
      // The home that has the most of those left, again and again.
      const have = new Map<number, number[]>();
      for (const q of authors) for (const h of homes[q]!) (have.get(h) ?? have.set(h, []).get(h)!).push(q);
      const left = new Map([...have].map(([h, qs]) => [h, qs.length]));
      const done = new Set<number>();
      while (done.size < authors.length) {
        let best = -1;
        let most = 0;
        for (const [h, c] of left) if (c > most) [best, most] = [h, c];
        for (const q of have.get(best)!) {
          if (done.has(q)) continue;
          done.add(q);
          give(best, q);
          for (const h of homes[q]!) left.set(h, left.get(h)! - 1);
        }
        left.delete(best);
      }
    } else
      for (const q of authors) {
        const hs = homes[q]!;
        give(choose === 'spread' ? hs[(q * 7 + to * 13) % hs.length]! : hs.reduce((a, b) => (users[b]!.length < users[a]!.length ? b : a)), q);
      }
    for (const [from, qs] of by) links.push({ from, to, authors: qs, rate: qs.reduce((a, q) => a + rate[q]!, 0) });
  }
  return links;
}

interface Load {
  in: Float64Array;
  out: Float64Array;
  streams: Float64Array;
  peers: Float64Array;
}
const published = new Float64Array(RELAYS);
homes.forEach((hs, p) => hs.forEach((h) => (published[h]! += rate[p]!)));

/** What apps get from each home, if feeds come from there: users read at their first. */
const toApps = new Float64Array(RELAYS);
const feeds = new Float64Array(RELAYS);
for (let p = 0; p < PEOPLE; p++) {
  if (!active[p]) continue;
  let r = 0;
  for (const q of follows[p]!) r += rate[q]!;
  toApps[homes[p]![0]!]! += r * ONLINE;
  feeds[homes[p]![0]!]! += ONLINE;
}

function loadOf(links: Link[]): Load {
  const l: Load = { in: new Float64Array(RELAYS), out: new Float64Array(RELAYS), streams: new Float64Array(RELAYS), peers: new Float64Array(RELAYS) };
  for (const k of links) {
    l.in[k.to]! += k.rate;
    l.out[k.from]! += k.rate;
    l.streams[k.from]! += Math.ceil(k.authors.length / LIST);
    l.peers[k.from]!++;
  }
  return l;
}
/** The part of one core that a relay takes at its busiest hour, to follow and be followed; and for its own users alone. */
const core = (l: Load, r: number) => (PEAK * (l.in[r]! * (COST.take + l.streams[r]! * COST.match) + published[r]! * l.streams[r]! * COST.match + l.out[r]! * COST.send)) / DAY / 1_000;
const own = (r: number) => (PEAK * (published[r]! * (COST.take + feeds[r]! * COST.match) + toApps[r]! * COST.send)) / DAY / 1_000;

const big = users.reduce((b, u, i) => (u.length > users[b]!.length ? i : b), 0);
const middle = users.map((_, i) => i).sort((a, b) => users[a]!.length - users[b]!.length)[RELAYS >> 1]!;

console.log('Relays pull. Records are per second on average, cores are at the busiest hour, "own" is what users there cost anyway:\n');
console.log('| Which home is followed | Biggest: records out | peers | streams | core | own | Median: records in | homes followed | core | own |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
const ways: Record<string, Link[]> = {
  'the fewest homes': pull('fewest'),
  'any of the author’s, spread': pull('spread'),
  'the author’s smallest': pull('smallest'),
  'the fewest, for active users only': pull('fewest', true),
};
for (const [name, links] of Object.entries(ways)) {
  const l = loadOf(links);
  const followed = new Float64Array(RELAYS);
  for (const k of links) followed[k.to]!++;
  console.log(`| ${name} | ${n(l.out[big]! / DAY, 1)} | ${n(l.peers[big]!)} | ${n(l.streams[big]!)} | ${n(core(l, big), 3)} | ${n(own(big), 3)} | ${n(l.in[middle]! / DAY, 2)} | ${n(followed[middle]!)} | ${n(core(l, middle), 3)} | ${n(own(middle), 4)} |`);
}

// --- What one relay takes, by its size -------------------------------------------------------

{
  const l = loadOf(ways['the fewest homes']!);
  console.log('\nWhat a home gets, following the fewest homes:\n');
  console.log('| Users | People followed elsewhere | MB a day | GB for 30 days of copies | GB of keys, once | MB sent a day to other homes |');
  console.log('| --- | --- | --- | --- | --- | --- |');
  const by = users.map((_, i) => i).filter((i) => users[i]!.length > 0).sort((a, b) => users[a]!.length - users[b]!.length);
  const authors = new Float64Array(RELAYS);
  for (const k of ways['the fewest homes']!) authors[k.to]! += k.authors.length;
  for (const q of [0.1, 0.5, 0.9, 0.99, 1]) {
    const r = at(by, q);
    // On a disk they take what they weigh as JSON, some 1.6 times as much as compressed.
    console.log(`| ${n(users[r]!.length)} | ${n(authors[r]!)} | ${n((l.in[r]! * COST.record) / 1e6)} | ${n((l.in[r]! * 30 * COST.record * 1.6) / 1e9, 1)} | ${n((authors[r]! * COST.key) / 1e9, 2)} | ${n((l.out[r]! * COST.record) / 1e6)} |`);
  }
}

// --- Pushing instead -------------------------------------------------------------------------

{
  const followers: number[][] = Array.from({ length: PEOPLE }, () => []);
  for (let p = 0; p < PEOPLE; p++) for (const q of follows[p]!) followers[q]!.push(p);
  let [wantedRecords, gotByMutuals] = [0, 0];
  const sends: Record<'mutuals' | 'followers', Float64Array> = { mutuals: new Float64Array(PEOPLE), followers: new Float64Array(PEOPLE) };
  const phoneHomes = new Float64Array(PEOPLE);
  const need = new Map<number, true>();
  for (let p = 0; p < PEOPLE; p++) {
    const own = homes[p]!;
    const to = { mutuals: new Set<number>(), followers: new Set<number>() };
    for (const f of followers[p]!) {
      const mutual = follows[p]!.has(f);
      for (const h of homes[f]!) {
        if (own.includes(h)) continue;
        to.followers.add(h);
        if (mutual) to.mutuals.add(h);
      }
    }
    sends.mutuals[p] = to.mutuals.size;
    sends.followers[p] = to.followers.size;
    // What each follower's first home has of it.
    for (const f of followers[p]!) {
      wantedRecords += rate[p]!;
      const h = homes[f]![0]!;
      if (own.includes(h) || to.mutuals.has(h)) gotByMutuals += rate[p]!;
    }
    need.clear();
    for (const q of follows[p]!) need.set(homes[q]![0]!, true);
    phoneHomes[p] = need.size;
  }
  const own = (() => {
    let sum = 0;
    for (let p = 0; p < PEOPLE; p++) for (const q of follows[p]!) if (homes[q]!.includes(homes[p]![0]!)) sum += rate[q]!;
    return sum;
  })();
  console.log(`\nOf what people follow, their first home has ${n((100 * own) / wantedRecords)}% with no federation, ${n((100 * gotByMutuals) / wantedRecords)}% if clients push to the homes of mutuals, and all if homes pull.\n`);
  console.log('| A phone, | median | 90% | 99% |');
  console.log('| --- | --- | --- | --- |');
  const row = (name: string, xs: Float64Array) => {
    const s = xs.slice().sort();
    console.log(`| ${name} | ${n(at(s, 0.5))} | ${n(at(s, 0.9))} | ${n(at(s, 0.99))} |`);
  };
  row('homes it sends each record to, for mutuals', sends.mutuals);
  row('homes it sends each record to, for followers', sends.followers);
  row('homes it would read a feed from by itself', phoneHomes);
  let [m, f, d] = [0, 0, 0];
  for (let p = 0; p < PEOPLE; p++) {
    m += sends.mutuals[p]! * rate[p]!;
    f += sends.followers[p]! * rate[p]!;
  }
  for (const k of ways['the fewest homes']!) d += k.rate;
  console.log(`\nDeliveries between a record and another home, a day: ${n(d / 1e6, 1)} million pulled, ${n(m / 1e6, 1)} pushed to mutuals, ${n(f / 1e6, 1)} pushed to all followers.`);
}

// --- Small links -----------------------------------------------------------------------------

{
  const links = ways['the fewest homes']!;
  const total = links.reduce((a, k) => a + k.rate, 0);
  console.log('\n| Authors followed at one home | Of streams | Of records |');
  console.log('| --- | --- | --- |');
  for (const [a, b] of [[1, 2], [3, 10], [11, 100], [101, 1_000], [1_001, Infinity]] as const) {
    const some = links.filter((k) => k.authors.length >= a && k.authors.length <= b);
    console.log(`| ${b === Infinity ? 'over 1,000' : `${a} to ${n(b)}`} | ${n((100 * some.length) / links.length)}% | ${n((100 * some.reduce((x, k) => x + k.rate, 0)) / total)}% |`);
  }
}

// --- How late records come -------------------------------------------------------------------

/** Numbers by time, as many millions wait at once. */
class Queue {
  private times = new Float64Array(1 << 16);
  private what = new Float64Array(1 << 16);
  size = 0;
  push(t: number, w: number) {
    if (this.size === this.times.length) {
      const [a, b] = [new Float64Array(this.size * 2), new Float64Array(this.size * 2)];
      a.set(this.times);
      b.set(this.what);
      [this.times, this.what] = [a, b];
    }
    let i = this.size++;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.times[up]! <= t) break;
      this.times[i] = this.times[up]!;
      this.what[i] = this.what[up]!;
      i = up;
    }
    this.times[i] = t;
    this.what[i] = w;
  }
  pop(): [number, number] {
    const out: [number, number] = [this.times[0]!, this.what[0]!];
    const t = this.times[--this.size]!;
    const w = this.what[this.size]!;
    for (let i = 0; ; ) {
      let c = 2 * i + 1;
      if (c >= this.size) {
        this.times[i] = t;
        this.what[i] = w;
        break;
      }
      if (c + 1 < this.size && this.times[c + 1]! < this.times[c]!) c++;
      if (t <= this.times[c]!) {
        this.times[i] = t;
        this.what[i] = w;
        break;
      }
      this.times[i] = this.times[c]!;
      this.what[i] = this.what[c]!;
      i = c;
    }
    return out;
  }
}

/** Ten minutes of the busiest hour: each relay is one core, that does one thing after another. */
function late(links: Link[], times: number, pollUnder = 0, pollEvery = 300_000) {
  const span = 600_000;
  const followed = new Map<number, { to: number; poll: number }[]>();
  const l = loadOf(links);
  for (const k of links) {
    const poll = k.authors.length <= pollUnder ? random() * pollEvery : -1;
    for (const q of k.authors) {
      const id = q * RELAYS + k.from;
      const had = followed.get(id);
      if (had) had.push({ to: k.to, poll });
      else followed.set(id, [{ to: k.to, poll }]);
    }
  }
  const rtts = Float64Array.from({ length: RELAYS }, () => 60 * Math.exp(0.5 * normal()));
  const free = new Float64Array(RELAYS);
  const busy = new Float64Array(RELAYS);
  const born: number[] = [];
  const what: number[] = [];
  const by: number[] = [];
  const queue = new Queue();
  const drawAuthor = drawer(rate);
  const events = (perDay / DAY / 1_000) * times;
  for (let t = 0; (t += -Math.log(1 - random()) / events) < span; ) {
    const p = drawAuthor();
    for (const h of homes[p]!) {
      born.push(t);
      what.push(p);
      by.push(h);
      queue.push(t, born.length - 1);
    }
  }
  const HOP = 2 ** 32;
  const lateness: number[] = [];
  let deliveries = 0;
  while (queue.size > 0) {
    const [t, w] = queue.pop();
    const e = w % HOP;
    const hop = Math.floor(w / HOP) - 1;
    const relay = hop < 0 ? by[e]! : hop;
    const begin = Math.max(t, free[relay]!);
    let end = begin + COST.take + (l.streams[relay]! + feeds[relay]!) * COST.match;
    if (hop < 0) {
      for (const { to, poll } of followed.get(what[e]! * RELAYS + relay) ?? []) {
        end += COST.send;
        const gone = poll < 0 ? end : poll + Math.ceil(Math.max(0, end - poll) / pollEvery) * pollEvery;
        queue.push(gone + (rtts[relay]! + rtts[to]!) / 4, (to + 1) * HOP + e);
      }
    } else {
      deliveries++;
      if (deliveries % 16 === 0) lateness.push(end - born[e]!);
    }
    busy[relay]! += end - begin;
    free[relay] = end;
  }
  lateness.sort((a, b) => a - b);
  const s = (ms: number) => (ms < 1_000 ? `${n(ms)} ms` : `${n(ms / 1_000, 1)} s`);
  return `${s(at(lateness, 0.5))} | ${s(at(lateness, 0.99))} | ${s(at(lateness, 0.999))} | ${n((100 * busy[big]!) / span)}% | ${n((100 * Math.max(...busy)) / span)}%`;
}
console.log('\nHow late records come to the follower’s home, in ten busy minutes:\n');
console.log('| | Median | 99% | 99.9% | Biggest home busy | Busiest home |');
console.log('| --- | --- | --- | --- | --- | --- |');
console.log(`| the fewest homes, ${PEAK} times the mean | ${late(ways['the fewest homes']!, PEAK)} |`);
console.log(`| the same, polling every 5 min where 10 authors or fewer | ${late(ways['the fewest homes']!, PEAK, 10)} |`);
console.log(`| spread, ${PEAK} times the mean | ${late(ways['any of the author’s, spread']!, PEAK)} |`);
console.log(`| the fewest homes, ${PEAK * 3} times the mean | ${late(ways['the fewest homes']!, PEAK * 3)} |`);

// --- The biggest home restarts ---------------------------------------------------------------

/**
 * The biggest home was down for ten busy minutes. Nothing was stored there meanwhile, so whoever
 * resumes at once has missed nothing, and whoever comes later only what it has taken since: what
 * its users' clients kept for it, which they send within a minute, and what it pulls itself.
 */
function restart(o: { spread: number; ordered: boolean; plan: 'capped' | 'cheaper' }) {
  const load = loadOf(ways['the fewest homes']!);
  const DOWN = 600_000;
  const HALF_HOUR = 1_800_000;
  const perMs = PEAK / DAY / 1_000;
  const taking = COST.take + load.streams[big]! * COST.match;
  const share = own(big);
  // Its users' requests, 5 ms each; streams that resume; and records to take.
  const jobs: [number[], number[], number[]] = [[], [], []];
  for (let t = 0; (t += (-Math.log(1 - random()) * 5) / share) < HALF_HOUR; ) jobs[0].push(t);
  for (let i = 0; i < load.streams[big]!; i++) jobs[1].push(random() * o.spread);
  for (let i = 0; i < DOWN * perMs * published[big]!; i++) jobs[2].push(random() * 60_000);
  for (let i = 0; i < DOWN * perMs * load.in[big]!; i++) jobs[2].push(1_000);
  const more = perMs * (published[big]! + load.in[big]!);
  for (let t = 0; (t += -Math.log(1 - random()) / more) < HALF_HOUR; ) jobs[2].push(t);
  for (const j of jobs) j.sort((a, b) => a - b);
  const next = [0, 0, 0];
  const waits: number[] = [];
  let [t, stored, resumed, caught] = [0, 0, 0, 0];
  for (;;) {
    let kind = -1;
    let came = Infinity;
    let soonest = Infinity;
    for (let k = 0; k < 3; k++) {
      const j = jobs[k]![next[k]!];
      if (j === undefined) continue;
      soonest = Math.min(soonest, j);
      if (j <= t && (kind < 0 || (!o.ordered && j < came))) [kind, came] = [k, j];
    }
    if (kind < 0) {
      if (soonest === Infinity) break;
      t = soonest;
      continue;
    }
    next[kind]!++;
    if (kind === 0) waits.push((t += 5) - came);
    else if (kind === 1) resumed = t += o.plan === 'capped' && stored >= COST.cap ? COST.list : Math.min(COST.list, 1 + stored * COST.scan);
    else {
      t += taking;
      stored++;
      if (came <= 60_000) caught = t;
    }
  }
  const first = waits.slice(0, Math.ceil(waits.length / 6)).sort((a, b) => a - b);
  const s = (ms: number) => (ms < 1_000 ? `${n(ms)} ms` : ms < 120_000 ? `${n(ms / 1_000, 1)} s` : `${n(ms / 60_000)} min`);
  return `${s(resumed)} | ${s(caught)} | ${s(at(first, 0.5))} | ${s(at(first, 0.99))}`;
}
console.log(`\nThe biggest home is back after ten busy minutes, and ${n(loadOf(ways['the fewest homes']!).streams[big]!)} streams with it:\n`);
console.log('| Resuming | Streams come back within | First | All resumed after | It has caught up after | A user’s request, in the first 5 min: median | 99% |');
console.log('| --- | --- | --- | --- | --- | --- | --- |');
for (const plan of ['capped', 'cheaper'] as const)
  for (const spread of [1_000, 60_000, 300_000])
    for (const ordered of [false, true])
      console.log(`| ${plan === 'capped' ? 'as the reference relay does' : 'by arrival or author, whichever is cheaper'} | ${n(spread / 1_000)} s | ${ordered ? 'users, then streams, then records' : 'whatever came first'} | ${restart({ spread, ordered, plan })} |`);
