// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * One open world on a bad night. Two towns in two continents (30 ms inside one, 110 between them),
 * each with things its players share: a monster they all hit, chests that fill again and that many
 * go for at once, and doors. Meanwhile everything goes wrong, in turn: whoever leads a monster
 * crashes; a town's network splits in two for six seconds; some players' screens slow to a crawl;
 * others play with rules of their own (a monster that dies ten times faster, a chest that is always
 * theirs); a tenth of the players close the page.
 *
 * What it checks, of the players that play fair and are still there: nobody sees a thing stop; each
 * chest goes to one player each time it fills; every hit counts once; all show the same; and nobody
 * that plays fair is told to the hub as a cheat.
 *
 * Run: npx tsx examples/storm/run.ts [players] [seconds]   (STORM_SEED repeats a run)
 */
import { Rng, hashState } from '@mesh2play/core';
import { own, shared, type Outcome, type World, type WorldShared } from 'mesh2play';
import { SimWorldNet, simPlayers } from '../arena/sim';

const PLAYERS = Number(process.argv[2] ?? 40), SECONDS = Number(process.argv[3] ?? 45);
const SEED = Number(process.env.STORM_SEED ?? 1);
const TOWN = 90, SIGHT = 200;
/** One in ten cheats, as many in each town. */
const cheats = (i: number) => i % 20 === 5 || i % 20 === 16;

type Walker = { x: number; y: number };
type Monster = { hp: number; hits: number };
type Chest = { round: number; owner: string | null; at: number };
type Door = { open: boolean; uses: number };

/** Ticks a chest stays empty before it fills again (2.5 s). */
const FILLS = 25;
const things = (i: number) => {
  const bad = cheats(i);
  return {
    walker: own<Walker, { dx: number; dy: number; to?: [number, number] }>({
      idle: { dx: 0, dy: 0 },
      spawn: () => ({ x: 0, y: 0 }),
      step: (w, m) => ({ x: (m.to?.[0] ?? w.x) + m.dx, y: (m.to?.[1] ?? w.y) + m.dy }),
      position: (w) => w,
    }),
    monster: shared<Monster>({
      importance: 'high',
      spawn: () => ({ hp: 1e9, hits: 0 }),
      step: (b, _acts, _near, ctx) => {
        let n = 0;
        for (const x of ctx.added.values()) n += x;
        return n ? { hp: b.hp - n * (bad ? 100 : 10), hits: b.hits + n } : b;
      },
    }),
    chest: shared<Chest, null>({
      importance: 'high',
      fair: 150,
      spawn: () => ({ round: 0, owner: null, at: 0 }),
      step: (c, acts, _near, ctx) => {
        let now = c.owner !== null && ctx.tick - c.at >= FILLS ? { round: c.round + 1, owner: null, at: ctx.tick } : c;
        for (const a of acts) {
          if (now.owner !== null) ctx.refuse(a);
          else now = { ...now, owner: bad ? acts.find((x) => x.by === mine(i))?.by ?? a.by : a.by, at: ctx.tick };
        }
        return now;
      },
    }),
    door: shared<Door, null>({ step: (d, acts) => acts.reduce((s) => ({ open: !s.open, uses: s.uses + 1 }), d), spawn: () => ({ open: false, uses: 0 }) }),
  };
};
let worlds: World[] = [];
const mine = (i: number) => worlds[i]?.me ?? '';

const net = new SimWorldNet();
const rng = new Rng(SEED * 31 + 7);
worlds = await simPlayers(net, { players: PLAYERS, seed: SEED, game: 'storm', things, sight: SIGHT });
const townOf = new Map(worlds.map((w, i) => [w.me, i % 2]));
net.delayOf = (a, b) => (townOf.get(a) === townOf.get(b) ? 30 : 110);
const CHESTS = Math.max(1, Math.round(PLAYERS / 20));

interface Player {
  i: number;
  w: World;
  town: number;
  gone: boolean;
  slowUntil: number;
  ranAt: number;
  things: Map<string, { t: WorldShared<unknown, null>; tick: number; since: number; leader: string | null; next: number }>;
  hits: number;
}
/** Told to the hub, as a hint: who, by whom, and what for. */
const told: { of: string; by: number; what: string }[] = [];
const players: Player[] = worlds.map((w, i) => {
  w.hub.report = (async (of: string, _kind: string, what: string) => void told.push({ of, by: i, what })) as unknown as typeof w.hub.report;
  const town = i % 2, names = [`monster:${town}`, `door:${town}`, ...Array.from({ length: CHESTS }, (_, k) => `chest:${town}-${k}`)];
  return { i, w, town, gone: false, slowUntil: 0, ranAt: 0, hits: 0, things: new Map(names.map((n) => [n, { t: w.shared<unknown, null>(n), tick: 0, since: 0, leader: null, next: 0 }])) };
});
const here = (p: Player) => !p.gone;
const fair = (p: Player) => !cheats(p.i);
const leaderOf = (name: string) => players.find((p) => here(p) && p.things.get(name)?.t.leader === p.w.me);

// ---------- what goes wrong ----------

/** Shares of the run, so that a longer one gives each fault as much room. */
const at = (share: number) => share * SECONDS * 1000;
let splitFrom = Infinity;
let crashes = 0;
const faults: { at: number; name: string; run(): void }[] = [
  { at: at(0.25), name: "the monsters' leaders crash", run: () => { for (const town of [0, 1]) go(leaderOf(`monster:${town}`)); } },
  { at: at(0.4), name: 'a split of 6 s in the first town', run: split },
  { at: at(0.4) + 6000, name: 'the split mends', run: () => { net.apart = undefined; } },
  { at: at(0.65), name: 'one in ten slows to a frame every 0.9 s, for 4 s', run: () => { for (const p of players) if (p.i % 10 === 3) p.slowUntil = net.t + 4000; } },
  { at: at(0.8), name: 'one in ten closes the page', run: () => { for (const p of players) if (p.i % 10 === 8) go(p, true); } },
];
const half = (id: string) => players.findIndex((p) => p.w.me === id) % 4 < 2;
/** Who the split cuts from most of those that keep a thing: it stops for them, as nobody there may say what it does. */
const cutOff = new Set<string>();
function split(): void {
  splitFrom = net.t;
  net.apart = (a, b) => townOf.get(a) === 0 && townOf.get(b) === 0 && half(a) !== half(b);
  for (const name of players[0]!.things.keys()) {
    const members = leaderOf(name)?.things.get(name)!.t.members ?? [];
    const most = members.filter(half).length * 2 > members.length;
    for (const p of players) if (p.town === 0 && half(p.w.me) !== most) cutOff.add(`${p.i}|${name}`);
  }
}
/** A player goes: its page closed (it says so), or its network gone without a word. */
function go(p: Player | undefined, closed = false): void {
  if (!p || p.gone) return;
  p.gone = true;
  if (closed) void p.w.leave();
  else {
    net.cut(p.w.me);
    crashes++;
  }
}

// ---------- the night ----------

/** Per chest and round: who was told it is theirs. */
const winners = new Map<string, Set<string>>();
const outcomes: Record<Outcome, number> = { confirmed: 0, conflict: 0, undone: 0 };
/** The changes each leader made to a thing (by both), and how long each took to be on the screens of those that follow it. */
const changes = new Map<string, { hash: number; list: { n: number; at: number }[] }>();
const reached: number[] = [];
/** Things kept for a moment by a committee mostly of cheats with the same rules: what it said is what counted (a witness from outside is what tells: `gives`). */
const bought = new Set<string>();
let late = 0, lateOn = '';
let frozen = 0, frozenOn = '', stopped = 0;
const spot = (p: Player): [number, number] => [p.town * 5000 + rng.float() * TOWN, rng.float() * TOWN];
const heading = players.map(() => rng.float() * Math.PI * 2);
const began = Date.now();
for (let frame = 0; frame < SECONDS * 60; frame++) {
  await net.step(1000 / 60);
  while (faults[0] && net.t >= faults[0].at) faults.shift()!.run();
  for (const p of players) {
    if (p.gone || (net.t < p.slowUntil && net.t - p.ranAt < 900)) continue;
    p.ranAt = net.t;
    const own = p.w.view<Walker>('walker').get(p.w.me)?.state;
    if (own && frame % 30 === p.i % 30) {
      const cx = p.town * 5000 + TOWN / 2, cy = TOWN / 2;
      heading[p.i] = Math.hypot(own.x - cx, own.y - cy) > TOWN / 2 ? Math.atan2(cy - own.y, cx - own.x) : heading[p.i]! + rng.float() - 0.5;
    }
    p.w.move(frame < 2 ? { dx: 0, dy: 0, to: spot(p) } : { dx: Math.cos(heading[p.i]!) * 0.5, dy: Math.sin(heading[p.i]!) * 0.5 });
    const playing = net.t > 6000 && net.t < (SECONDS - 6) * 1000;
    if (playing && frame % 24 === p.i % 24) {
      p.things.get(`monster:${p.town}`)!.t.add(1);
      p.hits++;
    }
    if (playing && frame % 60 === (p.i * 7) % 60) {
      const name = `chest:${p.town}-${p.i % CHESTS}`, chest = p.things.get(name)!.t as WorldShared<Chest, null>;
      if (chest.state.owner === null) {
        const round = chest.state.round;
        void chest.attempt('take', null).outcome.then((how) => {
          outcomes[how]++;
          // (A round it saw may be over when its attempt runs: what counts is whose the chest says it is.)
          const now = chest.state;
          if (how !== 'confirmed' || cheats(p.i)) return;
          const r = now.owner === p.w.me ? now.round : round;
          const key = `${name}#${r}`;
          (winners.get(key) ?? winners.set(key, new Set()).get(key)!).add(p.w.me);
        });
      }
    }
    if (playing && frame % 600 === (p.i * 37) % 600) p.things.get(`door:${p.town}`)!.t.act('use', null);
    p.w.frame();
    for (const [name, x] of p.things) {
      if (x.t.leader === p.w.me && x.t.members[0] === p.w.me) {
        if (x.t.members.filter((m) => cheats(players.findIndex((q) => q.w.me === m))).length * 2 > x.t.members.length) bought.add(name);
        const key = `${name}|${p.w.me}`, c = changes.get(key) ?? { hash: NaN, list: [] }, h = hashState(x.t.state);
        changes.set(key, c);
        if (h !== c.hash) c.list.push({ n: x.t.newest, at: net.t });
        c.hash = h;
      }
      const of = changes.get(`${name}|${x.t.leader}`)?.list ?? [], counts = net.t >= 8000 && net.t >= p.slowUntil + 1500 && fair(p);
      // (Cut off for 6 s, and up to 3 more to find who keeps it now and hear from them.)
      const wasCut = cutOff.has(`${p.i}|${name}`) && net.t > splitFrom && net.t < splitFrom + 9000;
      if (x.leader !== x.t.leader) [x.leader, x.next] = [x.t.leader, of.length];
      for (; x.next < of.length && of[x.next]!.n <= x.t.newest; x.next++) if (counts && !wasCut) reached.push(net.t - of[x.next]!.at);
      const waits = x.next < of.length ? net.t - of[x.next]!.at : 0;
      if (counts && !wasCut && waits > late) [late, lateOn] = [waits, `${name} at ${(net.t / 1000).toFixed(1)} s, player ${p.i}`];
      // How long the monster, which never stops changing, stays the same on its screen (a tick is 100 ms).
      const n = x.t.tick;
      if (n !== x.tick) {
        x.tick = n;
        x.since = net.t;
      }
      if (!counts || !name.startsWith('monster') || !playing) continue;
      const still = net.t - x.since;
      if (wasCut) {
        stopped = Math.max(stopped, still);
        continue;
      }
      if (still > frozen) [frozen, frozenOn] = [still, `${name} at ${(net.t / 1000).toFixed(1)} s, player ${p.i}`];
    }
  }
}
const took = (Date.now() - began) / 1000;
console.log(`  messages per player per second: ${(net.sent / PLAYERS / SECONDS).toFixed(0)}, in ${(net.packets / PLAYERS / SECONDS).toFixed(0)} packets`);

// ---------- what came out ----------

const left = players.filter((p) => here(p) && fair(p));
const wrong: string[] = [];
const say = (ok: boolean, text: string) => {
  console.log(`  ${ok ? '✓' : '✗'} ${text}`);
  if (!ok) wrong.push(text);
};
reached.sort((a, b) => a - b);
const share = (q: number) => reached[Math.floor(reached.length * q)]?.toFixed(0) ?? '-';
if (bought.size) console.log(`  (for a moment, kept by a committee mostly of cheats that agree: ${[...bought].join(', ')})`);
console.log(`storm: ${PLAYERS} players (${players.filter((p) => !fair(p)).length} of them cheats) in two towns, ${SECONDS} s of play in ${took.toFixed(0)} s; ${crashes} crashed, ${players.filter((p) => p.gone).length - crashes} left`);
say(frozen < 500, `the longest the monster stood still on a screen: ${frozen.toFixed(0)} ms${frozen >= 500 ? ` (${frozenOn})` : ''} (a tick is 100)`);
say(late < 2500 && Number(share(0.99)) < 500, `a change of a thing is on the other screens after ${share(0.5)} ms (half of them), ${share(0.99)} (99 %), ${late.toFixed(0)} at most${late >= 2500 ? ` (${lateOn})` : ''}`);
say(stopped < 500, `cut off by the split from most of those that keep it, the monster stood still for ${stopped.toFixed(0)} ms at most (the split lasted 6,000)`);
const same = (name: string) => new Set(left.filter((p) => p.things.has(name)).map((p) => hashState(p.things.get(name)!.t.state))).size;
const names = [...new Set(left.flatMap((p) => [...p.things.keys()]))];
say(names.every((n) => same(n) === 1), `at the end every screen shows the same: ${names.filter((n) => same(n) !== 1).join(', ') || `all ${names.length} things`}`);
for (const town of [0, 1]) {
  const state = left.find((p) => p.town === town)!.things.get(`monster:${town}`)!.t.state as Monster;
  const of = (ps: Player[]) => ps.filter((p) => p.town === town).reduce((n, p) => n + p.hits, 0);
  const stayed = of(players.filter(here)), gone = of(players.filter((p) => p.gone));
  const lost = stayed + gone - state.hits;
  say(state.hits >= stayed && lost >= 0 && lost <= players.filter((p) => p.gone && p.town === town).length * 2, `monster ${town}: ${state.hits} hits counted of ${stayed + gone} (${gone} by players that went, ${lost} of them on their way then); its health says so too: ${1e9 - state.hp === state.hits * 10}`);
  if (1e9 - state.hp !== state.hits * 10 && !bought.has(`monster:${town}`)) wrong.push(`monster ${town}: a cheat's rules left their mark`);
}
const twice = [...winners].filter(([, who]) => who.size > 1);
say(twice.length === 0 && winners.size > 0, `chests: taken ${winners.size} times, by two players at once ${twice.length} (${outcomes.confirmed} confirmed, ${outcomes.conflict} came later, ${outcomes.undone} never got there)`);
const blamed = told.filter((x) => fair(players.find((p) => p.w.me === x.of)!) && fair(players[x.by]!));
say(blamed.length === 0, `told to the hub as odd: ${new Set(told.map((x) => x.of)).size} players; fair ones told of by fair ones: ${blamed.length}${blamed.length ? ` (${blamed.slice(0, 3).map((x) => x.what).join('; ')})` : ''}`);
if (splitFrom === Infinity) wrong.push('no split');
if (wrong.length) {
  console.error(`storm: something is off (STORM_SEED=${SEED})`);
  process.exit(1);
}
process.exit(0);
