// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * World events on a calendar: double experience weekends, a boss every two hours,
 * a Halloween festival. Pure data and a pure function of time, so every peer and
 * every tribunal agrees on what is on without asking a server.
 */

export interface EventDef {
  id: string;
  /** Start of the first occurrence (ms since epoch, UTC). */
  start: number;
  /** How long each occurrence lasts (ms). */
  duration: number;
  /** Repeat every N ms (leave out for a one-off). */
  every?: number;
  /** Stop repeating after this time (ms); leave out for never. */
  until?: number;
  /** Free data: multipliers, spawn tables, texts… */
  meta?: Record<string, unknown>;
}

/** An event that is on, with when the current occurrence started and ends. */
export interface ActiveEvent {
  def: EventDef;
  startedAt: number;
  endsAt: number;
}

/**
 * Calendar of world events.
 *
 * Use a time every machine agrees on: the match's start time plus its tick
 * (`startMs + tick * stepMs`), not each player's clock, so a tribunal replaying a
 * receipt sees the same events as the players did.
 *
 * @example
 * ```ts
 * const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
 * const cal = new EventCalendar([
 *   { id: 'double_xp', start: Date.UTC(2026, 11, 5), duration: 2 * DAY, every: 7 * DAY, meta: { expBp: 20000 } },
 *   { id: 'world_boss', start: Date.UTC(2026, 0, 1), duration: 30 * MIN, every: 2 * HOUR },
 * ]);
 * const now = match.startMs + tick * 50;
 * if (cal.isOn('double_xp', now)) exp *= 2;
 * cal.next('world_boss', now); // when to show the countdown
 * ```
 */
export class EventCalendar {
  private readonly defs = new Map<string, EventDef>();

  constructor(defs: readonly EventDef[] = []) {
    for (const d of defs) this.define(d);
  }

  define(def: EventDef): this {
    if (this.defs.has(def.id)) throw new Error(`Duplicate event: "${def.id}"`);
    if (!(def.duration > 0) || (def.every !== undefined && !(def.every > 0))) throw new Error(`Event "${def.id}": durations must be > 0`);
    // A NaN start or end made the event silently never happen.
    if (!Number.isFinite(def.start) || (def.until !== undefined && !Number.isFinite(def.until))) throw new Error(`Event "${def.id}": start and until must be numbers (ms)`);
    this.defs.set(def.id, def);
    return this;
  }

  /** The occurrence on at `now`, if any. */
  occurrence(id: string, now: number): ActiveEvent | undefined {
    const d = this.defs.get(id);
    if (!d || now < d.start) return undefined;
    const startedAt = d.every ? d.start + Math.floor((now - d.start) / d.every) * d.every : d.start;
    if (d.until !== undefined && startedAt >= d.until) return undefined;
    const endsAt = startedAt + d.duration;
    return now < endsAt ? { def: d, startedAt, endsAt } : undefined;
  }

  isOn(id: string, now: number): boolean {
    return this.occurrence(id, now) !== undefined;
  }

  /** Every event on at `now`. */
  active(now: number): ActiveEvent[] {
    const out: ActiveEvent[] = [];
    for (const id of this.defs.keys()) {
      const o = this.occurrence(id, now);
      if (o) out.push(o);
    }
    return out;
  }

  /** Start of the next occurrence after `now` (undefined if there is none). */
  next(id: string, now: number): number | undefined {
    const d = this.defs.get(id);
    if (!d) return undefined;
    let t = d.start;
    if (now >= d.start) {
      if (!d.every) return undefined;
      t = d.start + (Math.floor((now - d.start) / d.every) + 1) * d.every;
    }
    return d.until !== undefined && t >= d.until ? undefined : t;
  }
}
