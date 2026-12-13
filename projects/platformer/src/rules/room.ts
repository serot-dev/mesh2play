// Mesh2Play — developed by Serot.Dev — MIT License
// Rules of a room between races: what each player brings (body and palette), the bots anyone in
// the room adds or takes out, and how the next circuit is chosen. Every value here comes from other players, so each one
// is checked before use.
import { Rng, seedFrom } from '@mesh2play/core';
import { BODY_IDS, isBodyId, type BodyId } from './bodies';
import { isBotLevel, type BotLevel } from './bots';
import { FREE_PALETTES, PALETTE_COUNT } from './skins';
import { TRACKS } from '../tracks';

/** Colours per body that a player may send (free, shop and medal ones; see skins.ts). */
export const PALETTES = PALETTE_COUNT;
/** Longest runner name shown (the hub allows 3–24 characters). */
export const NAME_MAX = 24;
/** How long the vote for the next circuit lasts, in ms of the hub's clock. */
export const VOTE_MS = 15_000;
/** Most players in a race. */
export const MAX_PLAYERS = 8;

/** What a player races with. */
export interface Loadout {
  body: BodyId;
  palette: number;
}

/**
 * Checks a loadout received from another player: a known body and one of the colours. Whether that
 * player owns the colour is its own screen's business (a colour changes nothing in the race).
 */
export function checkLoadout(v: unknown): Loadout | null {
  const o = v as Partial<Loadout> | null;
  if (!o || typeof o !== 'object' || !isBodyId(o.body)) return null;
  if (!Number.isInteger(o.palette) || o.palette! < 0 || o.palette! >= PALETTES) return null;
  return { body: o.body, palette: o.palette! };
}

/** A bot in the room: a runner the race drives itself. */
export interface Bot extends Loadout {
  /** `bot-1`, `bot-2`…: never a player's id (players' ids come from the hub). */
  id: string;
  /** Its number, shown as its name ("Bot 1"). */
  n: number;
  level: BotLevel;
}

const BOT_ID = /^bot-([1-9]\d?)$/;

/** Whether `id` is a bot's id (players never get one of these). */
export const isBotId = (id: unknown): id is string => typeof id === 'string' && BOT_ID.test(id);

/** A bot's number from its id (`bot-3` → 3), or 0 for any other id. */
export const botNumber = (id: string): number => Number(BOT_ID.exec(id)?.[1] ?? 0);

/**
 * Bot number `n`: its runner varies with the number (every body, then every free palette), so a few
 * bots look different from one another, and every screen draws a bot alike from its number alone.
 */
export function botOf(n: number, level: BotLevel): Bot {
  const body = BODY_IDS[(n - 1) % BODY_IDS.length]!;
  const palette = Math.floor((n - 1) / BODY_IDS.length) % FREE_PALETTES; // bots wear the free colours
  return { id: `bot-${n}`, n, level, body, palette };
}

/** A new bot for the list: the lowest free number. */
export function newBot(bots: readonly Bot[], level: BotLevel): Bot {
  let n = 1;
  while (bots.some((b) => b.n === n)) n++;
  return botOf(n, level);
}

/**
 * One bot as the room keeps it. Anyone in the room adds one, changes its level or takes it out; the
 * latest change wins (`at`, then `by`), so every screen ends with the same bots whatever order the
 * changes reach it in, and nobody's leaving takes the bots with them.
 */
export interface BotEntry {
  /** Its number (1 to `MAX_PLAYERS`): the room's bots are the numbers that are `on`. */
  n: number;
  level: BotLevel;
  /** In the room (false: taken out, kept so an older "add" arriving late does not bring it back). */
  on: boolean;
  /** The hub's time of the change, in ms. */
  at: number;
  /** Who changed it (a player's id). */
  by: string;
}

/** How far ahead of the hub's clock a change may be dated (more: it is ignored, or it could never be undone). */
export const BOT_CLOCK_SLACK_MS = 10_000;

/** The later of two changes to the same bot: the later time, then the higher player id. */
const later = (a: BotEntry, b: BotEntry): boolean => a.at > b.at || (a.at === b.at && a.by > b.by);

/**
 * Checks the room's bots received from another player: at most one entry per number (1 to
 * `MAX_PLAYERS`), each with a level, a time and an author. A change dated more than
 * `BOT_CLOCK_SLACK_MS` after `now` is left out.
 */
export function checkBotBook(v: unknown, now: number): BotEntry[] | null {
  if (!Array.isArray(v) || v.length > MAX_PLAYERS) return null;
  const out: BotEntry[] = [];
  for (const e of v as Partial<BotEntry>[]) {
    if (!e || typeof e !== 'object') return null;
    const { n, level, on, at, by } = e;
    if (!Number.isInteger(n) || n! < 1 || n! > MAX_PLAYERS || !isBotLevel(level) || typeof on !== 'boolean') return null;
    if (!Number.isSafeInteger(at) || at! < 0 || typeof by !== 'string' || !by || by.length > 128) return null;
    if (out.some((o) => o.n === n)) return null;
    if (at! <= now + BOT_CLOCK_SLACK_MS) out.push({ n: n!, level, on, at: at!, by });
  }
  return out;
}

/** Both lists of changes together, the later change of each bot kept, by number. */
export function mergeBots(a: readonly BotEntry[], b: readonly BotEntry[]): BotEntry[] {
  const by = new Map<number, BotEntry>();
  for (const e of [...a, ...b]) {
    const had = by.get(e.n);
    if (!had || later(e, had)) by.set(e.n, e);
  }
  return [...by.values()].sort((x, y) => x.n - y.n);
}

/**
 * A change to bot `n` by player `by`: dated `now`, or just after the bot's last change if that one
 * is dated later (a clock a little behind still changes it).
 */
export function changeBot(book: readonly BotEntry[], n: number, change: { level: BotLevel; on: boolean }, by: string, now: number): BotEntry[] {
  const had = book.find((e) => e.n === n);
  const at = Math.max(Math.round(now), had ? had.at + 1 : 0);
  return mergeBots(book, [{ n, ...change, at, by }]);
}

/** The bots in the room, by number. */
export const liveBots = (book: readonly BotEntry[]): Bot[] => book.filter((e) => e.on).map((e) => botOf(e.n, e.level));

/**
 * Makes room for people: with `room` places left for bots, the bots past it are taken out (the
 * highest numbers first). Every screen that sees the room full takes out the same ones.
 */
export function fitBots(book: readonly BotEntry[], room: number, by: string, now: number): BotEntry[] {
  let out = [...book];
  for (const b of liveBots(book).slice(Math.max(0, room))) out = changeBot(out, b.n, { level: b.level, on: false }, by, now);
  return out;
}

/** Whether `id` names one of the circuits. */
export const isTrackId = (id: unknown): id is string => TRACKS.some((t) => t.id === id);

/**
 * Draws the next circuit from the votes: each vote is one ticket, so the most voted circuit is the
 * most likely but not certain. With no votes every circuit has the same chance. The draw depends only
 * on the votes and the seed: every screen that knows both gets the same circuit.
 * @param votes the circuit each player voted for (players who did not vote are left out).
 * @param seed the round's seed (for example its match id).
 */
export function drawTrack(votes: Record<string, string>, seed: string): string {
  const tickets = Object.keys(votes)
    .sort()
    .map((p) => votes[p]!)
    .filter(isTrackId);
  const pool = tickets.length ? tickets : TRACKS.map((t) => t.id);
  return pool[new Rng(seedFrom(seed, 'vote')).int(0, pool.length - 1)]!;
}

/**
 * The room's host, from everyone who can race (sorted): a computer before a phone or a tablet (they
 * sleep when locked and change networks), then the lowest id. The same answer on every screen.
 */
export function pickHost(roster: readonly string[], isPc: (id: string) => boolean): string | undefined {
  return roster.find(isPc) ?? roster[0];
}
