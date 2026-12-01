// Mesh2Play — developed by Serot.Dev — MIT License

/** What `HubClock` needs from a hub: its `/health`, which carries the hub's time. */
export interface HubTimeSource {
  health(): Promise<{ time: number }>;
}

/**
 * The hub's time on this device: one clock every player agrees on, whatever each device's own
 * clock says (players do set them wrong, by seconds or by days). Use it for anything that must
 * happen at the same time on every screen: world events (`EventCalendar`), a daily reset, a
 * countdown to a match.
 *
 * `sync()` asks the hub for its time a few times and keeps the answer that came back fastest
 * (the least uncertain); from then on the clock moves with this device's monotonic clock
 * (`performance.now()`), which changing the date and time does not touch.
 *
 * @example
 * ```ts
 * const clock = new HubClock(game.hub!);
 * await clock.sync();                         // once when the game starts (and now and then)
 * if (calendar.isOn('double_xp', clock.now())) exp *= 2;
 * ```
 */
export class HubClock {
  private base = NaN;
  private at = 0;
  private best = Infinity;

  /**
   * @param hub a `HubClient` (or anything with `health()`).
   * @param monotonic a clock that only moves forward, in ms (default `performance.now()`).
   */
  constructor(
    private readonly hub: HubTimeSource,
    private readonly monotonic: () => number = () => globalThis.performance?.now() ?? Date.now(),
  ) {}

  /**
   * Measures the hub's time `samples` times (default 3) and keeps the fastest answer. Call it when
   * the game starts; calling it again later (every few minutes) follows a hub whose own clock was
   * corrected. A failed request leaves the last measurement as it was.
   * @returns the hub's time now.
   */
  async sync(samples = 3): Promise<number> {
    let best = Infinity, base = NaN, at = 0;
    for (let i = 0; i < Math.max(1, samples); i++) {
      const sent = this.monotonic();
      const { time } = await this.hub.health();
      const back = this.monotonic();
      const rtt = back - sent;
      if (Number.isFinite(time) && rtt < best) {
        best = rtt;
        base = time + rtt / 2; // the hub read its clock about halfway through the round trip
        at = back;
      }
    }
    if (Number.isFinite(base)) [this.base, this.at, this.best] = [base, at, best];
    return this.now();
  }

  /** True once `sync()` has measured the hub's time. */
  get synced(): boolean {
    return Number.isFinite(this.base);
  }

  /** How far off `now()` can be, in ms: half the fastest round trip measured (`Infinity` before `sync()`). */
  get uncertainty(): number {
    return this.best / 2;
  }

  /** The hub's time now, in ms since 1970 (as `Date.now()`). Throws before the first `sync()`. */
  now(): number {
    if (!this.synced) throw new Error('Mesh2Play: call HubClock.sync() before now()');
    return this.base + (this.monotonic() - this.at);
  }
}
