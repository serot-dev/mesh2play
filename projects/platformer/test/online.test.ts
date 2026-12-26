// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Rng } from '@mesh2play/core';
import { createHub } from '@mesh2play/hub/server';
import { Mesh2Play, joinWorld, type Connect, type GameLinks, type World } from 'mesh2play';
import { BODIES, BODY_IDS } from '../src/rules/bodies';
import { contacts, runnerKind, type ContactMemo } from '../src/rules/online';
import { RaceSim, soloStart, standings, type RaceSetup, type RaceState } from '../src/rules/race';
import { SPRINT } from '../src/tracks/sprint';
import { Track } from '../src/rules/track';
import { OnlineRace, type RaceHolder } from '../src/app/online-race';

/** A network on a clock the test moves: delay, jitter, loss on the fast lane, and players cut off. */
class Net {
  t = Date.now();
  readonly cut = new Set<string>();
  private q: { at: number; from: string; to: string; msg: unknown }[] = [];
  private readonly members = new Map<string, { msg: Set<(f: string, m: unknown) => void>; status: Set<(p: string, s: 'open' | 'closed') => void> }>();
  private readonly rng = new Rng(3);
  constructor(private readonly o: { delay: number; jitter: number; loss: number }) {}
  connect: Connect = async ({ me }) => {
    const self = { msg: new Set<(f: string, m: unknown) => void>(), status: new Set<(p: string, s: 'open' | 'closed') => void>() };
    this.members.set(me, self);
    const others = () => [...this.members.keys()].filter((id) => id !== me);
    const send = (to: string, msg: unknown, opt?: { reliable?: boolean }) => {
      if (!this.members.has(to) || this.cut.has(me) || this.cut.has(to)) return false;
      if (opt?.reliable === false && this.rng.float() < this.o.loss) return true;
      this.q.push({ at: this.t + this.o.delay + (this.rng.float() * 2 - 1) * this.o.jitter, from: me, to, msg: structuredClone(msg) });
      return true;
    };
    // Every test plays in one room: the whole game is that room's players.
    const links: GameLinks = {
      send,
      broadcast: (msg, opt) => others().filter((id) => send(id, msg, opt)).length,
      onMessage: (fn) => (self.msg.add(fn), () => self.msg.delete(fn)),
      onStatus: (fn) => (self.status.add(fn), () => self.status.delete(fn)),
      get peers() {
        return others();
      },
      route: () => 'direct',
      enter: async () => {},
      contacts: [],
      connect: () => {},
      release: () => {},
      close: () => void this.members.delete(me),
    };
    return links;
  };
  deliver(): void {
    const due = this.q.filter((m) => m.at <= this.t).sort((a, b) => a.at - b.at);
    this.q = this.q.filter((m) => m.at > this.t);
    for (const m of due) if (!this.cut.has(m.to)) for (const fn of this.members.get(m.to)?.msg ?? []) fn(m.from, m.msg);
  }
}

const turn = () => new Promise((r) => setTimeout(r, 0));

/** Players in one room of a hub, each with its own world on the network `net`. */
async function room(net: Net, n: number) {
  const hub = createHub({
    secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, guests: { perIpPerHour: 1000 },
    roomTypes: { race: { max: 8, visibility: ['public', 'private'] } },
  });
  const fetch = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof globalThis.fetch;
  const players: { world: World; holder: RaceHolder }[] = [];
  let code = '';
  for (let i = 0; i < n; i++) {
    const holder: RaceHolder = { setup: null };
    const world = await joinWorld({
      hub: await Mesh2Play.create({ hubUrl: 'http://hub.test', fetch }),
      game: { id: 'platform-race', version: 'test' },
      things: { runner: runnerKind(() => holder.setup) },
      spawn: false,
      connect: net.connect,
      run: false,
      now: () => net.t,
      dropAfter: 120_000,
    });
    if (!code) code = (await world.rooms.create({ type: 'race', visibility: 'private' })).code;
    else await world.rooms.join(code);
    players.push({ world, holder });
  }
  // Everyone shows its seat to everyone.
  for (let k = 0; k < 40; k++) {
    net.t += 16;
    net.deliver();
    await turn();
  }
  for (const p of players) expect(p.world.players).toHaveLength(n - 1);
  return players;
}

/** A race on every screen at once, the automatic runner pressing the buttons; until all screens see it end. */
async function race(net: Net, players: { world: World; holder: RaceHolder }[], o: { bots?: number; seconds: number; each?: (t: number, races: OnlineRace[]) => void }) {
  const ids = players.map((p) => p.world.me);
  const bots = Array.from({ length: o.bots ?? 0 }, (_, i) => ({ id: `bot-${i + 1}`, level: 'hard' as const }));
  const setup: RaceSetup = {
    track: SPRINT,
    players: [...ids, ...bots.map((b) => b.id)].map((id, i) => ({ id, body: BODY_IDS[i % 3]! })),
    seed: 7,
    bots,
  };
  const start = net.t + 300;
  const races = players.map((p, i) => new OnlineRace({ world: p.world, holder: p.holder, match: 'm1', setup, start, runs: true, bots: i === 0 ? bots.map((b) => b.id) : [] }));
  const t0 = net.t;
  const ticks: number[][] = races.map(() => []);
  for (let f = 0; net.t - t0 < o.seconds * 1000; f++) {
    net.t += 16;
    net.deliver();
    races.forEach((r, i) => {
      if (!r.state || r.state.phase !== 'done') r.input(r.auto());
      r.frame();
      ticks[i]!.push(players[i]!.world.tick);
    });
    o.each?.(net.t - t0, races);
    if (f % 30 === 0) await turn();
    if (races.every((r) => r.state?.phase === 'done')) break;
  }
  return { races, ticks };
}

describe('the race online: nobody waits for anybody', () => {
  it('four screens and a bot, 100 ± 50 ms and 10 % loss: everyone ends the race with the same results', async () => {
    const net = new Net({ delay: 100, jitter: 50, loss: 0.1 });
    const players = await room(net, 4);
    const { races, ticks } = await race(net, players, { bots: 1, seconds: 90 });
    for (const r of races) expect(r.state!.phase).toBe('done');
    // The results come from what each runner's own screen sent: the same places and times everywhere.
    const order = standings(races[0]!.known!);
    expect(order).toHaveLength(5);
    for (const r of races) expect(standings(r.known!)).toEqual(order);
    for (const id of order) {
      const finishes = new Set(races.map((r) => r.known!.runners[id]!.finish));
      expect(finishes.size, id).toBe(1);
      // Every person finishes; the bot may still be running when the last person finishes (the race
      // waits for no bot), stopped where it is on every screen alike.
      if (!id.startsWith('bot-')) expect([...finishes][0], id).toBeGreaterThan(0);
    }
    // Every screen ran every tick on time (never held back by anyone): one tick each 16.7 ms.
    for (const tk of ticks) for (let i = 1; i < tk.length; i++) expect(tk[i]! - tk[i - 1]!).toBeLessThanOrEqual(2);
    for (const p of players) expect(p.world.net().waits).toBe(0);
  }, 120_000);

  it('a runner hit just before the line on its own screen: every screen shows the same results the moment the race ends there', async () => {
    const net = new Net({ delay: 250, jitter: 100, loss: 0.1 });
    const players = await room(net, 3);
    const gates = new Track(SPRINT).gates;
    const line = gates[gates.length - 1]!.x;
    const hit = new Set<number>();
    // What each screen shows as results: taken once, when the race ends on it (as the game does).
    const shown = new Map<number, string[]>();
    const { races } = await race(net, players, {
      seconds: 120,
      each: (_t, rs) =>
        rs.forEach((r, i) => {
          // A fireball reaches each runner a few steps before the line (more than the fastest runs in
          // a frame of two ticks), on its own screen only: the others learn of it a quarter of a
          // second later.
          const w = players[i]!.world;
          const mine = w.view<RaceState>('runner').get(w.me)?.state;
          const me = mine?.runners[w.me];
          if (me && !hit.has(i) && me.finish < 0 && me.x + BODIES[me.body].w / 2 >= line - 80) {
            hit.add(i);
            w.affect(w.me, 'hit', { kind: 'fireball', vx: -6 }, 'runner');
          }
          const s = r.known;
          if (!shown.has(i) && r.state?.phase === 'done' && s) shown.set(i, standings(s).map((id) => `${id}:${s.runners[id]!.finish}`));
        }),
    });
    expect(hit.size).toBe(3);
    for (const r of races) expect(r.state!.phase).toBe('done');
    expect(shown.size).toBe(3);
    for (const i of [1, 2]) expect(shown.get(i)).toEqual(shown.get(0));
  }, 120_000);

  it('a screen cut off for 5 seconds: the others never stop, it races on as an Echo, then it is back', async () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0 });
    const players = await room(net, 3);
    const cutId = players[2]!.world.me;
    let echoed = false, backAt = -1;
    const { races, ticks } = await race(net, players, {
      seconds: 90,
      each: (t, rs) => {
        if (t >= 6000 && t < 11_000) net.cut.add(cutId);
        else net.cut.delete(cutId);
        const seen = players[0]!.world.view<RaceState>('runner').get(cutId);
        if (t > 7000 && t < 11_000 && seen?.echo) echoed = true;
        if (t > 11_000 && backAt < 0 && seen && !seen.echo) backAt = t;
        void rs;
      },
    });
    expect(echoed).toBe(true);
    expect(backAt).toBeGreaterThan(11_000);
    expect(backAt).toBeLessThan(12_500);
    // The others' ticks went on at the clock's pace all along, cut or not.
    for (const tk of ticks.slice(0, 2)) for (let i = 1; i < tk.length; i++) expect(tk[i]! - tk[i - 1]!).toBeLessThanOrEqual(2);
    for (const r of races) expect(r.state!.phase).toBe('done');
    const order = standings(races[0]!.known!);
    for (const r of races) expect(standings(r.known!)).toEqual(order);
    for (const id of order) expect(new Set(races.map((r) => r.known!.runners[id]!.finish)).size, id).toBe(1);
  }, 120_000);

  it('a player who leaves is out of every screen at once, and the race ends without waiting for it', async () => {
    const net = new Net({ delay: 40, jitter: 10, loss: 0 });
    const players = await room(net, 3);
    const leaver = players[2]!.world.me;
    let left = false;
    const { races } = await race(net, players.slice(0, 3), {
      seconds: 90,
      each: (t, rs) => {
        if (!left && t > 5000) {
          left = true;
          rs[2]!.leave();
        }
      },
    });
    for (const r of races.slice(0, 2)) {
      expect(r.state!.phase).toBe('done');
      expect(r.known!.runners[leaver]!.gone).toBe(true);
      expect(r.known!.runners[leaver]!.finish).toBe(-1);
    }
    expect(standings(races[0]!.known!)).toEqual(standings(races[1]!.known!));
  }, 120_000);
});

describe('what runners do to each other online', () => {
  const setup: RaceSetup = { track: SPRINT, players: [{ id: 'a', body: 'short' }, { id: 'b', body: 'heavy' }], seed: 1 };
  const sim = new RaceSim(setup);
  /** A runner's race well into the race, with its runner at `x`. */
  const at = (id: string, x: number): RaceState => {
    const s = soloStart(setup, id);
    s.tick = 400;
    s.phase = 'race';
    Object.assign(s.runners[id]!, { x, y: s.runners[id]!.y });
    return s;
  };
  const apply = (s: RaceState, name: string, data: unknown, by: string, self: boolean) => {
    sim.restore(s);
    sim.apply(name, data, by, self);
    return sim.state;
  };
  const seen = (s: RaceState) => ({ thing: s.order[0]!, owner: s.order[0]!, name: '', state: s });

  it('a fireball reaching a runner: its screen applies the hit, and the fireball goes for everyone', () => {
    const a = at('a', 1000);
    const b = at('b', 1400);
    const r = a.runners.a!;
    b.fireballs.push({ n: 3, x: r.x + 10, y: r.y + 10, vx: -16, vy: 0, owner: 'b', life: 100 });
    const memo: ContactMemo = new Set();
    const out = contacts({ ...seen(a) }, [seen(b)], ['b', 'a'], memo);
    expect(out).toEqual([
      { self: true, player: 'a', thing: '', action: 'hit', data: { kind: 'fireball', vx: -6 } },
      { self: false, player: 'b', thing: '', action: 'gone', data: { what: 'fireball', n: 3 } },
    ]);
    expect(contacts(seen(a), [seen(b)], ['b', 'a'], memo)).toEqual([]); // once
    expect(apply(a, 'hit', { kind: 'fireball', vx: -6 }, 'a', true).runners.a!.stun).toBeGreaterThan(0);
    expect(apply(a, 'hit', { kind: 'fireball', vx: -6 }, 'b', false).runners.a!.stun).toBe(0); // only its own screen decides a hit
    expect(apply(b, 'gone', { what: 'fireball', n: 3 }, 'a', false).fireballs).toHaveLength(0);
  });

  it('a dropped coin goes to the first who asks its owner, and is counted once', () => {
    const a = at('a', 1000);
    let b = at('b', 1600);
    b.loose.push({ n: 5, x: a.runners.a!.x + 20, y: a.runners.a!.y + 20, vx: 0, vy: 0, from: 'b', at: 380 });
    const memo: ContactMemo = new Set();
    expect(contacts(seen(a), [seen(b)], ['b', 'a'], memo)).toContainEqual({ self: false, player: 'b', thing: '', action: 'take', data: { n: 5, to: 'a' } });
    b = apply(b, 'take', { n: 5, to: 'a' }, 'a', false);
    expect(b.loose).toHaveLength(0);
    const again = apply(b, 'take', { n: 5, to: 'c' }, 'c', false); // someone else, a moment later: nothing left
    expect(again.gave).toEqual([{ n: 5, to: 'a', tick: 400 }]);
    const credit = contacts(seen(a), [seen(b)], ['b', 'a'], memo);
    expect(credit).toContainEqual({ self: true, player: 'a', thing: '', action: 'coin', data: {} });
    expect(contacts(seen(a), [seen(b)], ['b', 'a'], memo).filter((c) => c.action === 'coin')).toEqual([]);
    expect(apply(a, 'coin', {}, 'a', true).runners.a!.coins).toBe(1);
    expect(apply(a, 'coin', {}, 'b', false).runners.a!.coins).toBe(0); // nobody else gives coins
  });

  it('items that need the others are aimed by whoever used them; pushes move the lighter runner more', () => {
    const a = at('a', 1000);
    const b = at('b', 3000);
    a.casts = [{ n: 1, item: 'bolt', tick: 399 }, { n: 2, item: 'comet', tick: 399 }];
    const out = contacts(seen(a), [seen(b)], ['b', 'a'], new Set());
    expect(out).toContainEqual({ self: false, player: 'b', thing: '', action: 'bolt', data: {} });
    expect(out).toContainEqual({ self: false, player: 'b', thing: '', action: 'comet', data: { at: 399 + 120 } });
    expect(apply(b, 'bolt', {}, 'a', false).runners.b!.slowUntil).toBeGreaterThan(400);
    // Side by side, overlapping: the short one (a) is pushed further than the heavy one (b) would be.
    const near = at('b', a.runners.a!.x + 20);
    near.runners.b!.y = a.runners.a!.y + BODIES.short.h - BODIES.heavy.h; // feet on the same ground
    const pa = contacts(seen(a), [seen(near)], ['b', 'a'], new Set()).find((c) => c.action === 'push');
    const pb = contacts(seen(near), [seen(a)], ['b', 'a'], new Set()).find((c) => c.action === 'push');
    expect(Math.abs(pa!.data.dx as number)).toBeGreaterThan(Math.abs(pb!.data.dx as number));
  });
});
