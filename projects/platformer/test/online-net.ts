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
  /** Players whose device sleeps: what is sent to them waits until they wake. */
  readonly asleep = new Set<string>();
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
  /** A player whose page is gone: what it said last still arrives. */
  drop(id: string): void {
    this.members.delete(id);
  }
  deliver(): void {
    const now = (m: { at: number; to: string }) => m.at <= this.t && !this.asleep.has(m.to);
    const due = this.q.filter(now).sort((a, b) => a.at - b.at);
    this.q = this.q.filter((m) => !now(m));
    for (const m of due) if (!this.cut.has(m.to)) for (const fn of this.members.get(m.to)?.msg ?? []) fn(m.from, m.msg);
  }
}

const turn = () => new Promise((r) => setTimeout(r, 0));

/** A player of a test. */
export interface Player {
  world: World;
  holder: RaceHolder;
  game: Mesh2Play;
  /** Its page goes to the background, or comes back (`document.visibilityState`). */
  look(at: boolean): void;
  /** Its page is closed. */
  close(): void;
  /** The game opened again on the same device (after `close`), in the same room. */
  open(): Promise<Player>;
}

/** Joins with a page of its own: what the world listens to on it. */
async function onPage(open: () => Promise<World>): Promise<Pick<Player, 'world' | 'look' | 'close'>> {
  const page = { visibilityState: 'visible', change: new Set<() => void>(), addEventListener: (_: string, f: () => void) => void page.change.add(f), removeEventListener: (_: string, f: () => void) => void page.change.delete(f) };
  const hide = new Set<() => void>();
  const g = globalThis as { document?: unknown; addEventListener?: unknown };
  const was = g.addEventListener;
  g.document = page;
  g.addEventListener = (t: string, f: () => void) => void (t === 'pagehide' && hide.add(f));
  try {
    const world = await open();
    const look = (at: boolean) => {
      page.visibilityState = at ? 'visible' : 'hidden';
      for (const f of page.change) f();
    };
    return { world, look, close: () => hide.forEach((f) => f()) };
  } finally {
    delete g.document;
    g.addEventListener = was;
  }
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
    const game = await Mesh2Play.create({ hubUrl: 'http://hub.test', fetch });
    if (o.accounts) await game.register(`p${i}@test.dev`, 'a-good-password');
    const join = (holder: RaceHolder) => onPage(() => joinWorld({
      hub: game,
      game: { id: 'platform-race', version: 'test' },
      things: { runner: o.things?.(i, holder) ?? runnerKind(() => holder.setup), result: resultKind((p) => holder.raced?.(p) ?? false) },
      spawn: false,
      connect: net.connect,
      run: false,
      now: () => net.t,
      dropAfter: 120_000,
    }));
    const open = async (): Promise<Player> => {
      const holder: RaceHolder = { setup: null }, page = await join(holder);
      if (!code) code = (await page.world.rooms.create({ type: 'race', visibility: 'private' })).code;
      else await page.world.rooms.join(code);
      const close = () => (page.close(), net.drop(page.world.me));
      return { ...page, close, holder, game, open };
    };
    players.push(await open());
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
 * What a player of a race does with its device: looks at the game, has the page in the background, the
 * device sleeps (what is sent to it waits), or it sleeps with no signal (what is sent to it is lost).
 */
export type Gaze = 'here' | 'background' | 'asleep' | 'off';

export interface RaceOptions {
  bots?: number;
  /** The first of the players race; the others wait in the room. */
  racers?: number;
  seconds: number;
  track?: TrackData;
  seed?: number;
  match?: string;
  /** Ms more after all screens have seen it end (the results). */
  after?: number;
  gaze?: (i: number, t: number) => Gaze;
  /** Of every how many frames a page in the background runs one: 62, once a second; 1 if it is not slowed down (it plays music). */
  slowed?: number;
  /** Every frame. It may change `races` and the players (someone who closes the game and comes back). */
  each?: (t: number, races: OnlineRace[], of: { setup: RaceSetup; start: number }) => void | Promise<void>;
}

/** A race on every screen at once, the automatic runner pressing the buttons, until all screens see it end. */
export async function race(net: Net, players: Player[], o: RaceOptions) {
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
  const gazes: Gaze[] = races.map(() => 'here');
  let doneAt = Infinity;
  for (let f = 0; net.t - t0 < o.seconds * 1000; f++) {
    net.t += 16;
    const t = net.t - t0;
    races.forEach((_, i) => {
      const { world, look } = players[i]!, now = o.gaze?.(i, t) ?? 'here', was = gazes[i]!;
      if (now === was) return;
      gazes[i] = now;
      if ((now === 'here') !== (was === 'here')) look(now === 'here');
      for (const [of, set] of [['asleep', net.asleep], ['off', net.cut]] as const) {
        if (now === of) set.add(world.me);
        else set.delete(world.me);
      }
    });
    net.deliver();
    races.forEach((r, i) => {
      // (In the background only the world's own timer goes on.)
      if (gazes[i] === 'background' && f % (o.slowed ?? 62) === 0) players[i]!.world.frame();
      if (gazes[i] !== 'here') return;
      if (!r.state || r.state.phase !== 'done') r.input(r.auto());
      r.frame();
      ticks[i]!.push(players[i]!.world.tick);
    });
    await o.each?.(t, races, { setup, start });
    for (const p of players.slice(races.length)) p.world.frame(); // in the room, not in the race
    if (f % (doneAt < Infinity ? 1 : 30) === 0) await turn();
    if (races.every((r) => r.state?.phase === 'done')) doneAt = Math.min(doneAt, net.t);
    if (net.t - doneAt >= (o.after ?? 0)) break;
  }
  return { races, ticks };
}
