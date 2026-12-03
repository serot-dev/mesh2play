// Mesh2Play — developed by Serot.Dev — MIT License
// Rules of a room between races: what each player brings (body and palette) and how the next
// circuit is chosen. Every value here comes from other players, so each one is checked before use.
import { Rng, seedFrom } from '@mesh2play/core';
import { isBodyId, type BodyId } from './bodies';
import { TRACKS } from '../tracks';

/** Free palettes per body (shop palettes come later). */
export const PALETTES = 3;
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

/** Checks a loadout received from another player: a known body and one of the free palettes. */
export function checkLoadout(v: unknown): Loadout | null {
  const o = v as Partial<Loadout> | null;
  if (!o || typeof o !== 'object' || !isBodyId(o.body)) return null;
  if (!Number.isInteger(o.palette) || o.palette! < 0 || o.palette! >= PALETTES) return null;
  return { body: o.body, palette: o.palette! };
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
