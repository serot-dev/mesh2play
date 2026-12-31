// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Bots that belong to nobody: the players of the match move them, a couple of players each squad,
 * and whoever leaves, they go on. The code of the guide (docs/guide/bots.md); `run.ts` plays it and
 * measures what it costs.
 */
import { own, type Action, type Position, type World, type WorldShared, type WorldSharedOptions } from 'mesh2play';

/** The map's side, in metres, and how far each player sees: all of it, so that whoever moves a bot knows who is near it. */
export const SIZE = 400, SIGHT = 600;
/** A bot walks this far in a tick, sees and shoots this far, and a shot hits whoever is this near where it lands. */
const WALK = 0.5, SEES = 60, BLAST = 3;
/** Ticks (100 ms) from when a bot aims to when its shot lands, and from there to when it may aim again. */
const AIMS = 5, RESTS = 15;

export type Hero = { x: number; y: number; hp: number };
export type Move = { dx: number; dy: number; to?: [number, number] };
export const hero = own<Hero, Move>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: SIZE / 2, y: SIZE / 2, hp: 100 }),
  step: (h, i) => ({ ...h, x: (i.to?.[0] ?? h.x) + i.dx, y: (i.to?.[1] ?? h.y) + i.dy }),
  position: (h) => h,
  far: (h) => h.hp > 0, // what those who do not see it closely know: whether it is alive
  affect: (h, a) => (a.name === 'shot' ? { ...h, hp: Math.max(0, h.hp - 5) } : h),
});

// #region rules
export type Bot = {
  x: number; y: number; hp: number;
  to: [x: number, y: number]; // where it walks
  aim: [x: number, y: number, lands: number] | null; // where it shoots, and the tick the shot lands
};
export type Hit = { bot: number; x: number; y: number }; // which bot, and where the shooter saw it

export const far = (a: Position, b: Position) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
const cm = (n: number) => Math.round(n * 100) / 100;

function stepBot(b: Bot, hits: readonly Hit[], near: readonly Position[], tick: number, random: () => number): Bot {
  if (b.hp <= 0) return b;
  let { x, y, hp, to, aim } = b;
  for (const h of hits) if (far(h, b) < BLAST) hp = Math.max(0, hp - 4); // the rules say what a hit takes, not the shooter
  if (aim && tick >= aim[2] + RESTS) aim = null;
  if (!aim) {
    const foe = near.filter((p) => far(p, b) < SEES).sort((p, q) => far(p, b) - far(q, b))[0];
    // Each takes its own time to react (were all to shoot at once, the frame it lands in would have all the work).
    if (foe && random() < 0.2) aim = [cm(foe.x), cm(foe.y), tick + AIMS]; // half a second to get out of the way
  }
  if (!aim) {
    const left = far({ x: to[0], y: to[1] }, b);
    if (left < WALK) to = [Math.floor(random() * SIZE), Math.floor(random() * SIZE)];
    else [x, y] = [cm(x + ((to[0] - x) / left) * WALK), cm(y + ((to[1] - y) / left) * WALK)];
  }
  return { x, y, hp, to, aim };
}

/** A squad of `size` bots: one shared thing. */
export const squadRules = (size: number): WorldSharedOptions<Bot[], Hit> => ({
  spawn: (_id, ctx) =>
    Array.from({ length: size }, () => {
      const x = Math.floor(ctx.random() * SIZE), y = Math.floor(ctx.random() * SIZE);
      return { x, y, hp: 100, to: [x, y], aim: null };
    }),
  step: (squad, acts: readonly Action<Hit>[], near, ctx) =>
    squad.map((b, i) => stepBot(b, acts.filter((a) => a.data.bot === i).map((a) => a.data), near, ctx.tick, () => ctx.random())),
});
// #endregion rules

// #region play
export type Squad = WorldShared<Bot[], Hit>;

/** The match's bots, `count` of them in squads of four, on this screen. Every player calls it with the same number. */
export function playBots(world: World, count: number): Squad[] {
  const squads: Squad[] = [];
  // Everyone alive: those seen closely (the nearest 16), and the rest as the neighbours tell.
  const heroes = (): Position[] => [
    ...[...world.view<Hero>('hero').values()].map((v) => v.state).filter((h) => h.hp > 0),
    ...[...world.crowd().values()].filter((c) => c.look === true).map((c) => c.place),
  ];
  const alive = (s: Squad) => s.state.filter((b) => b.hp > 0);
  for (let i = 0; i * 4 < count; i++) {
    // Whom it may shoot: the players and the other squads, only those near enough.
    const near = () => {
      const mine = squads.slice(i, i + 1).flatMap(alive);
      const others = squads.filter((_, j) => j !== i).flatMap(alive);
      return [...heroes(), ...others].filter((p) => mine.some((b) => far(p, b) < SEES + 10)).map(({ x, y }) => ({ x, y }));
    };
    const squad = world.shared<Bot[], Hit>(`squad:${i}`, { ...squadRules(Math.min(4, count - i * 4)), near });
    squads.push(squad);
    const landed: number[] = [];
    squad.onState((bots, tick) => {
      for (const [k, { aim }] of bots.entries()) {
        if (!aim || tick < aim[2] || aim[2] <= (landed[k] ?? 0)) continue;
        landed[k] = aim[2];
        land(squad, { x: aim[0], y: aim[1] });
      }
    });
  }
  // A shot lands. Each player says whether it was hit, as with any shot, and so it does for the bots it leads.
  function land(from: Squad, at: Position): void {
    const me = world.view<Hero>('hero').get(world.me)?.state;
    if (me && far(me, at) < BLAST) world.affect(world.me, 'shot', null);
    for (const s of squads) {
      if (s === from || s.leader !== world.me) continue;
      for (const [bot, b] of s.state.entries()) if (b.hp > 0 && far(b, at) < BLAST) s.act('hit', { bot, x: at.x, y: at.y });
    }
  }
  return squads;
}
// #endregion play

// #region fill
/** The match with its empty places filled with bots. `free` is this player's count of them; the first to say it is right for all. */
export function fillWithBots(world: World, free: number, ready: (squads: Squad[]) => void): void {
  const setup = world.shared<{ bots: number | null }, number>('setup', {
    spawn: () => ({ bots: null }),
    step: (s, acts) => (s.bots === null && acts[0] ? { bots: Math.min(100, Math.max(0, Math.floor(acts[0].data))) } : s),
  });
  setup.act('bots', free);
  let said: number | null = null, since = 0;
  const off = setup.onState((s, tick) => {
    if (s.bots !== said) [said, since] = [s.bots, tick];
    if (said === null || setup.confirmed < since) return; // still a guess of this screen
    off();
    ready(playBots(world, said));
  });
}
// #endregion fill
