// Mesh2Play — developed by Serot.Dev — MIT License
// Rules of a room between races: what each player brings (body and palette), the bots the host
// adds, and how the next circuit is chosen. Every value here comes from other players, so each one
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

/** A bot in the room: a runner the race drives itself, added by the room's host. */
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

/**
 * Checks the bot list received from the host: at most `MAX_PLAYERS - 1` bots (a race needs a
 * person), each with a bot id matching its number, a known body and palette and a level; no id twice.
 */
export function checkBots(v: unknown): Bot[] | null {
  if (!Array.isArray(v) || v.length > MAX_PLAYERS - 1) return null;
  const out: Bot[] = [];
  for (const b of v as Partial<Bot>[]) {
    const look = checkLoadout(b);
    if (!look || !isBotId(b.id) || b.id !== `bot-${b.n}` || !isBotLevel(b.level)) return null;
    if (out.some((o) => o.id === b.id)) return null;
    out.push({ id: b.id, n: b.n as number, level: b.level, ...look });
  }
  return out;
}

/**
 * A new bot for the list: the lowest free number, and a runner that varies with it (every body, then
 * every palette), so a few bots look different from one another.
 */
export function newBot(bots: readonly Bot[], level: BotLevel): Bot {
  let n = 1;
  while (bots.some((b) => b.n === n)) n++;
  const body = BODY_IDS[(n - 1) % BODY_IDS.length]!;
  const palette = Math.floor((n - 1) / BODY_IDS.length) % FREE_PALETTES; // bots wear the free colours
  return { id: `bot-${n}`, n, level, body, palette };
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
