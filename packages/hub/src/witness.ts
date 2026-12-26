// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Witnesses: players the hub draws, among those online, to watch a shared thing from outside its
 * committee. They run each of its ticks, and sign what it gives if it came out right. The players
 * near a thing choose nothing: two friends that agree on a lie do not know who will watch them. The
 * PHP hub draws the same way (checked by the conformance suite).
 */
import { verifyValue } from '@mesh2play/trust';
import type { WitnessDraw } from './types';

/** Limits shared with the PHP hub. */
export const WITNESS_RULES = {
  /** Players drawn each time: the first that can, watches. */
  each: 3,
  /**
   * Whom an account gets changes this often, and a draw is good for the rest of this period and the
   * next. It goes by who asks and when, never by the thing: asking again, for other things, gets
   * the same players.
   */
  everyMs: 600_000,
  /** What a thing gave may reach the hub this long after its draw ended. */
  lateMs: 900_000,
  /** A thing's name in a draw. */
  thing: /^[\x21-\x7e]{1,64}$/,
} as const;

/** What the hub signs. */
export const drawSigned = ({ thing, by, at, until }: WitnessDraw): unknown => ({ t: 'm2p.witness', thing, by, at, until });

/** Whether the hub drew these witnesses (`HubClient.drawWitnesses`), for `thing`, and they still count at `now` (the hub's time); `late`: ms more. */
export function verifyDraw(hubKey: string, draw: unknown, thing: string, now: number, late = 0): boolean {
  const d = draw as Partial<WitnessDraw> | null;
  if (!d || typeof d !== 'object' || d.thing !== thing || typeof d.sig !== 'string' || typeof d.at !== 'number' || typeof d.until !== 'number' || !Array.isArray(d.by)) return false;
  if (d.by.length > WITNESS_RULES.each || !d.by.every((k) => typeof k === 'string' && /^[0-9a-f]{64}$/.test(k)) || now < d.at - 60_000 || now > d.until + late) return false;
  return verifyValue(hubKey, drawSigned(d as WitnessDraw), d.sig);
}
