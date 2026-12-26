// Mesh2Play — developed by Serot.Dev — MIT License
// A race's result, for the rankings: a shared thing that those who raced keep. Each screen says
// in it what it confirmed of the others (`RunCheck`): their times, and who won. What two of them say
// alike, never the runner itself, is a score that those who raced sign and the hub puts on its boards
// (`committeeBoards`). So a race counts with three people or more; a guest's word and time do not.
import { shared, type SharedKind } from 'mesh2play';
import { isTrackId } from './room';

/** The hub's boards: the best time of each circuit (the lowest, in ticks), and the races won. */
export const TIME_BOARD = 'race.time.';
export const WINS_BOARD = 'race.wins';
/** The hub's options for them (`createHub`, or `config.php` with underscores). */
export const BOARDS = { committeeBoards: ['race.*'], lowerIsBetter: [`${TIME_BOARD}*`], sumBoards: [WINS_BOARD] };

/** People, besides the runner, that have to say the same. */
export const WITNESSES = 2;

/** What a screen confirmed of another runner: its time on a circuit, or (with no time) that it won. */
export interface Claim {
  who: string;
  track: string;
  time?: number;
}

/** What was said, and by whom. */
export interface ResultState {
  said: Record<string, string[]>;
}

function readClaim(v: unknown): Claim | null {
  const c = v as Claim;
  if (!c || typeof c !== 'object' || typeof c.who !== 'string' || !/^[0-9a-f]{64}$/.test(c.who) || !isTrackId(c.track)) return null;
  if (c.time === undefined) return { who: c.who, track: c.track };
  return Number.isInteger(c.time) && c.time > 0 && c.time < 1e6 ? { who: c.who, track: c.track, time: c.time } : null;
}

const keyOf = (c: Claim): string => JSON.stringify([c.who, c.track, c.time ?? 0]);
const agreed = (s: ResultState, key: string): boolean => (s.said[key]?.length ?? 0) >= WITNESSES;
/** Whether enough people said it. */
export const confirmed = (s: ResultState, c: Claim): boolean => agreed(s, keyOf(c));

/** The result kind of the world. `raced`: whether a player is in the race that this screen is in (who only waits in the room, or left the race, has no result to keep). */
export const resultKind = (raced: (player: string) => boolean): SharedKind => shared<ResultState, Claim>({
  spawn: () => ({ said: {} }),
  step: (s, actions) => {
    let said = s.said;
    for (const a of actions) {
      const c = a.name === 'saw' ? readClaim(a.data) : null;
      if (!c || c.who === a.by) continue;
      const key = keyOf(c), by = said[key] ?? [];
      // (Eight race: nobody has more to say than two things of each of the others.)
      if (by.includes(a.by) || Object.values(said).filter((x) => x.includes(a.by)).length >= 16) continue;
      said = { ...said, [key]: [...by, a.by] };
    }
    return said === s.said ? s : { said };
  },
  // Everyone who raced keeps it: each one's signature may be one of the two that the hub asks for.
  size: 8,
  keep: raced,
  tickMs: 250,
  gives: (before, after) =>
    Object.keys(after.said)
      .filter((key) => agreed(after, key) && !agreed(before, key))
      .map((key) => {
        const [player, track, time] = JSON.parse(key) as [string, string, number];
        // (One time and one win for each player in a race, whatever else is said.)
        return time
          ? { id: `time/${player}`, player, kind: 'score', data: { board: TIME_BOARD + track, score: time } }
          : { id: `won/${player}`, player, kind: 'score', data: { board: WINS_BOARD, score: 1 } };
      }),
  fresh: (s) => !Object.keys(s.said).length,
});
