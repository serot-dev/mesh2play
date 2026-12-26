// Mesh2Play — developed by Serot.Dev — MIT License
// The game's races online in a test: a hub, a network on a clock the test moves, and a world for each player.
import { expect } from 'vitest';
import { Rng } from '@mesh2play/core';
import { createHub, type HubOptions } from '@mesh2play/hub/server';
import { Mesh2Play, joinWorld, type Connect, type GameLinks, type World } from 'mesh2play';
import { BODY_IDS } from '../src/rules/bodies';
import { runnerKind } from '../src/rules/online';
import type { RaceSetup } from '../src/rules/race';
import { BOARDS, resultKind } from '../src/rules/result';
import type { TrackData } from '../src/rules/track';
import { SPRINT } from '../src/tracks/sprint';
import { OnlineRace, type RaceHolder } from '../src/app/online-race';

/** A network on a clock the test moves: delay, jitter, loss on the fast lane, and players cut off. */
export class Net {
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

/** A player of a test. */
export interface Player {
  world: World;
  holder: RaceHolder;
  game: Mesh2Play;
}

/**
 * Players in one room of a hub, each with its own world on the network `net`: guests, or with an
 * account each (`accounts`). `things`: the runner that player `i`'s game runs (a modified one).
 */
export async function room(net: Net, n: number, o: { accounts?: boolean; things?: (i: number, holder: RaceHolder) => ReturnType<typeof runnerKind>; hub?: Partial<HubOptions> } = {}): Promise<Player[]> {
  const hub = createHub({
    secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, guests: { perIpPerHour: 1000 },
    roomTypes: { race: { max: 8, visibility: ['public', 'private'] } }, ...BOARDS, ...o.hub,
  });
  const fetch = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof globalThis.fetch;
  const players: Player[] = [];
  let code = '';
  for (let i = 0; i < n; i++) {
    const holder: RaceHolder = { setup: null };
    const game = await Mesh2Play.create({ hubUrl: 'http://hub.test', fetch });
    if (o.accounts) await game.register(`p${i}@test.dev`, 'a-good-password');
    const world = await joinWorld({
      hub: game,
      game: { id: 'platform-race', version: 'test' },
      things: { runner: o.things?.(i, holder) ?? runnerKind(() => holder.setup), result: resultKind((p) => holder.raced?.(p) ?? false) },
      spawn: false,
      connect: net.connect,
      run: false,
      now: () => net.t,
      dropAfter: 120_000,
    });
    if (!code) code = (await world.rooms.create({ type: 'race', visibility: 'private' })).code;
    else await world.rooms.join(code);
    players.push({ world, holder, game });
  }
  // Everyone shows its seat to everyone.
  for (let k = 0; k < 40 || (k < 400 && players.some((p) => p.world.players.length < n - 1)); k++) {
    net.t += 16;
    net.deliver();
    await turn();
  }
  for (const p of players) expect(p.world.players).toHaveLength(n - 1);
  return players;
}

/**
 * A race on every screen at once, the automatic runner pressing the buttons; until all screens see it
 * end, and `after` ms more (the results). `racers`: the first of them; the others wait in the room.
 */
export async function race(net: Net, players: readonly Player[], o: { bots?: number; racers?: number; seconds: number; track?: TrackData; seed?: number; match?: string; after?: number; asleep?: (i: number, t: number) => boolean; each?: (t: number, races: OnlineRace[]) => void }) {
  const ids = players.slice(0, o.racers).map((p) => p.world.me);
  const bots = Array.from({ length: o.bots ?? 0 }, (_, i) => ({ id: `bot-${i + 1}`, level: 'hard' as const }));
  const setup: RaceSetup = {
    track: o.track ?? SPRINT,
    players: [...ids, ...bots.map((b) => b.id)].map((id, i) => ({ id, body: BODY_IDS[i % 3]! })),
    seed: o.seed ?? 7,
    bots,
  };
  const start = net.t + 300;
  const races = players.slice(0, o.racers).map((p, i) => new OnlineRace({ world: p.world, holder: p.holder, match: o.match ?? 'm1', setup, start, runs: true, bots: i === 0 ? bots.map((b) => b.id) : [] }));
  const t0 = net.t;
  const ticks: number[][] = races.map(() => []);
  let doneAt = Infinity;
  for (let f = 0; net.t - t0 < o.seconds * 1000; f++) {
    net.t += 16;
    net.deliver();
    races.forEach((r, i) => {
      if (o.asleep?.(i, net.t - t0)) return; // a tab left for a while
      if (!r.state || r.state.phase !== 'done') r.input(r.auto());
      r.frame();
      ticks[i]!.push(players[i]!.world.tick);
    });
    o.each?.(net.t - t0, races);
    for (const p of players.slice(races.length)) p.world.frame(); // in the room, not in the race
    if (f % (doneAt < Infinity ? 1 : 30) === 0) await turn();
    if (races.every((r) => r.state?.phase === 'done')) doneAt = Math.min(doneAt, net.t);
    if (net.t - doneAt >= (o.after ?? 0)) break;
  }
  return { races, ticks };
}
