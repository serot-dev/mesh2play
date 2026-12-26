// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A match every screen runs whole, from everybody's inputs: with rollback (fighting games, sports
 * between a few) or waiting for them (`maxPrediction: 0`: strategy with thousands of units, of
 * which only the orders travel).
 */
import { Netplay, type NetplayOptions } from '@mesh2play/verified';
import type { World } from './world';

/** After a hitch of its own, a screen runs up to this much of what it missed (the others go on meanwhile), a few ticks at a time. */
const CATCH_UP_MS = 500;
const CATCH_UP_TICKS = 4;

/** Options of `lockstep`: those of `Netplay`, and when it starts. */
export interface LockstepOptions<I> extends Omit<NetplayOptions<I>, 'links' | 'me' | 'match' | 'now'> {
  /** The match's id, the same on every screen (`round-3`): two never mix. */
  match: string;
  /** What this player does now (the buttons it holds, the orders it gave since): read once a tick. */
  input(): I;
  /** When tick 0 is, in the hub's time (`world.now()`), the same on every screen (default: now). */
  start?: number;
  /** Milliseconds per tick (default 1000 / 60). */
  tickMs?: number;
  /** Runs on a timer (default true). With false, call `frame()` from the game's loop. */
  run?: boolean;
}

/** A match in lockstep: see `lockstep`. */
export interface Lockstep<I> {
  /** What is underneath: who was dropped, `stats`, the settled states. */
  readonly play: Netplay<I>;
  readonly tick: number;
  /** How far between the last tick and the next, 0 to 1: to draw between two. */
  readonly alpha: number;
  /** Runs the ticks that are due, and says how many. */
  frame(): number;
  /** Leaves on purpose: the others drop this player at once, all at the same tick. */
  leave(): void;
}

/**
 * Starts a match in lockstep in the room this player is in. Every player calls it with the same
 * `match`, `players` and `start` (say them in the message that begins it). A player that leaves the
 * room or whose link goes is dropped in about a second, at the same tick on every screen.
 *
 * @example
 * ```ts
 * // The room's owner begins: `world.send({ go: { match: 'round-1', players: world.room.players, start: world.now() + 3000 } })`
 * const fight = lockstep<Buttons>(world, { match, players, start, sim: arena, emptyInput: 0, input: () => pad.buttons });
 * requestAnimationFrame(function draw() { render(arena.state, fight.alpha); requestAnimationFrame(draw); });
 * ```
 */
export function lockstep<I>(world: World, o: LockstepOptions<I>): Lockstep<I> {
  const links = world.channel;
  if (!links) throw new Error('lockstep: enter a room first (one whose players all link with each other: 16 seats at most)');
  const { input, start = world.now(), tickMs = 1000 / 60, run = true, ...rest } = o;
  const play = new Netplay<I>({ ...rest, links, me: world.me });
  /** When the next tick is due, by the hub's clock. */
  let due = start, over = false;
  const look = Math.min(tickMs, 1000 / 60);
  const frame = (): number => {
    const now = world.now();
    // A hitch longer than that is not run again: the others waited, or dropped it.
    due = Math.max(due, now - CATCH_UP_MS);
    let n = 0;
    while (!over && now >= due && n < CATCH_UP_TICKS) {
      if (!play.tick(input())) {
        due = now + look; // it waits for somebody's inputs, as everybody does
        break;
      }
      n++;
      // Ahead of the others: a little slower until it is not, or it would reach the end of what it may guess, and wait.
      due += play.advantage >= 2 ? tickMs * 1.1 : tickMs;
    }
    return n;
  };
  const timer = run ? setInterval(frame, look) : undefined;
  const stop = () => {
    over = true;
    clearInterval(timer);
    for (const off of offs) off();
  };
  const offs = [
    world.on('leave', (p) => play.suspect(p)),
    world.on('room', () => {
      stop();
      play.dispose();
    }),
  ];
  return {
    play,
    get tick() {
      return play.currentTick;
    },
    get alpha() {
      return Math.min(1, Math.max(0, 1 - (due - world.now()) / tickMs));
    },
    frame,
    leave: () => {
      if (over) return;
      stop();
      play.leave();
    },
  };
}
