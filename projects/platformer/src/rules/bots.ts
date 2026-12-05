// Mesh2Play — developed by Serot.Dev — MIT License
// Bots: runners the race drives itself. A bot's buttons are worked out inside the simulation from
// the race's state, the same way on every screen, so a bot needs no network and no host: every
// screen runs it identically, through rollbacks too. Five levels, all going for coins and item boxes
// and using their items: the automatic runner flat out, hopping across mud (hard); the same but
// cruising a little slower on open ground and using items later (normal); slower still, with pauses,
// the odd missed jump and items used late (easy); and two clumsier ones, slower, stopping and
// missing jumps more often (very easy, beginner). The "mistakes" come from the race's seed, never
// from Math.random.
import { autopilot } from './autopilot';
import { BODIES } from './bodies';
import { ACTION, JUMP, RIGHT, type RaceSim } from './race';
import { TILE } from './track';
import { Rng, seedFrom } from '@mesh2play/core';

/** How well a bot runs. */
export type BotLevel = 'beginner' | 'veryEasy' | 'easy' | 'normal' | 'hard';
export const BOT_LEVELS: readonly BotLevel[] = ['beginner', 'veryEasy', 'easy', 'normal', 'hard'];
export const isBotLevel = (v: unknown): v is BotLevel => BOT_LEVELS.includes(v as BotLevel);

/**
 * How each level errs. On firm ground it cruises at `cruise` percent of its top speed (near holes
 * and hurdles it runs flat out, so it always clears them). Per window of `window` ticks: in `stall`
 * percent of windows it stops for `stallTicks`; in `missJump` percent it does not jump. It holds an
 * item `itemDelay` ticks before using it.
 */
const LEVELS: Record<
  BotLevel,
  { cruise: number; window: number; stall: number; stallTicks: number; missJump: number; itemDelay: number }
> = {
  beginner: { cruise: 55, window: 60, stall: 35, stallTicks: 35, missJump: 5, itemDelay: 7 * 60 },
  veryEasy: { cruise: 65, window: 60, stall: 22, stallTicks: 25, missJump: 3, itemDelay: 5 * 60 },
  easy: { cruise: 75, window: 60, stall: 12, stallTicks: 20, missJump: 2, itemDelay: 4 * 60 },
  normal: { cruise: 85, window: 60, stall: 0, stallTicks: 0, missJump: 0, itemDelay: 2 * 60 },
  hard: { cruise: 100, window: 60, stall: 0, stallTicks: 0, missJump: 0, itemDelay: 0 },
};

/** A roll from 0 to 99 for this bot and window: the same on every screen. */
const roll = (seed: number, id: string, what: string, window: number): number =>
  new Rng(seedFrom(seed, `bot:${id}:${what}:${window}`)).int(0, 99);

/**
 * The buttons bot `id` presses this tick, at its level. `seed` is the race's: the same race makes
 * the same mistakes on every screen.
 */
export function botInput(sim: RaceSim, id: string, level: BotLevel, seed: number): number {
  const s = sim.state;
  const r = s.runners[id];
  if (!r || s.phase !== 'race' || r.finish >= 0) return 0;
  const l = LEVELS[level];
  // Every level goes for coins and boxes; only the better ones hop across mud.
  const keen = level === 'normal' || level === 'hard';
  let input = autopilot(sim, id, { items: true, collect: true, hop: keen });
  if (level === 'hard') return input;
  const w = Math.floor(s.tick / l.window);
  const into = s.tick % l.window;
  // Hesitating only on firm ground with more of it ahead and no jump wanted: never in mid-air or at
  // the edge of a hole, where stopping would be a fall rather than a slower run.
  const { w: bw, h: bh } = BODIES[r.body];
  const feet = Math.floor((r.y + bh) / TILE);
  const front = Math.floor((r.x + bw) / TILE);
  // (Eight tiles of ground ahead: it reaches every hole and hurdle at full speed again.)
  const firm =
    r.ground &&
    !(input & JUMP) &&
    Array.from({ length: 8 }, (_, k) => k).every(
      (k) =>
        [0, 1, 2].some((d) => sim.solidAt(front + k, feet + d)) &&
        // and nothing in the way at body height (a wall to climb, a crate to break at speed)
        ![1, 2].some((d) => sim.solidAt(front + k, feet - d)),
    ) &&
    // and no crusher about: under one, slowing down is how a runner gets caught by its spikes.
    !sim.track.movers.some((m) => m.spikes && m.x + m.w + 2 > Math.floor(r.x / TILE) && m.x < front + 10);
  if (firm && r.vx * 100 >= BODIES[r.body].maxSpeed * l.cruise) input &= ~RIGHT;
  if (firm && into < l.stallTicks && roll(seed, id, 'stall', w) < l.stall) input &= ~RIGHT;
  if (roll(seed, id, 'jump', w) < l.missJump) input &= ~JUMP;
  // Items: held a while before using them (the first one picked up counts).
  if (input & ACTION && (r.itemSince ?? 0) + l.itemDelay > s.tick) input &= ~ACTION;
  return input;
}
