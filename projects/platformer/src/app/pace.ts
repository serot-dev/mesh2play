// Mesh2Play — developed by Serot.Dev — MIT License
/** The race clock: which ticks run in this animation frame. */
import { HZ } from '../rules/race';

const TICK_MS = 1000 / HZ;

/** What the clock keeps of a race. */
export interface Pace {
  /** When tick 0 was due (ms, the frame clock). */
  startedAt: number;
  /** Ticks that really ran. */
  ticks: number;
  /** The tick of the last time sync. */
  synced: number;
}

/**
 * Runs the ticks due by `now`, at most 4 a frame. `tick` runs one and says whether it moved: one
 * that waited for someone's inputs is not counted, so it is caught up when they arrive, instead of
 * leaving this screen behind the others for good (it then reached the end of what it may guess
 * sooner, and waited again: the stutter). `ahead` is how many ticks this screen runs ahead of the
 * others (`Netplay.advantage`): twice a second it gives back a tick for every two ahead, up to 3.
 */
export function runDue(p: Pace, now: number, tick: () => boolean, ahead: () => number): number {
  if (p.ticks % 30 === 0 && p.ticks !== p.synced) {
    p.synced = p.ticks;
    const back = Math.min(3, Math.floor(ahead() / 2));
    if (back > 0) p.startedAt += back * TICK_MS;
  }
  const due = Math.floor((now - p.startedAt) / TICK_MS);
  if (due - p.ticks > 30) p.startedAt = now - p.ticks * TICK_MS; // the tab slept: do not rush to catch up
  let ran = 0;
  while (p.ticks < due && ran < 4) {
    if (!tick()) break;
    p.ticks++;
    ran++;
  }
  return ran;
}
