// Mesh2Play — developed by Serot.Dev — MIT License

/**
 * A place on the Netmap: two plane coordinates and a height, in milliseconds. The round trip
 * between two players is about the distance between their places (`estimate`): the plane stands
 * for where they are on the internet, the height for their own access link (Wi-Fi, mobile data).
 */
export interface Coord {
  x: number;
  y: number;
  /** The access link's share of every round trip (≥ 0.1 ms). */
  h: number;
}

/** How long a round trip between two places should take, in ms. */
export function estimate(a: Coord, b: Coord): number {
  return Math.hypot(a.x - b.x, a.y - b.y) + a.h + b.h;
}

/** Options for a `Netmap`. */
export interface NetmapOptions {
  /** How far each sample moves this player (Vivaldi's c_c, default 0.25). */
  step?: number;
  /** How fast the error follows the samples (Vivaldi's c_e, default 0.25). */
  errorStep?: number;
  /** Samples kept per player; the median is used, so one late packet moves nothing (default 5). */
  window?: number;
}

const MIN_H = 0.1;

/**
 * This player's place on the Netmap (Vivaldi network coordinates, with heights): every round trip
 * measured to a player whose place is known moves this one a little, like a spring pulled to the
 * right length, until the distance between any two places predicts their round trip without ever
 * measuring it. A player in Madrid ends up near the others in Madrid, and a phone on mobile data
 * stands taller than a computer on fibre.
 *
 * Each sample moves this place by `step · w · (rtt − distance)` along the line to the other place,
 * where `w = e / (e + e_other)` trusts the surer of the two more; `error` follows how wrong the
 * predictions are (1 at first, towards 0). Samples go through a median of the last few per player.
 *
 * @example
 * ```ts
 * const map = new Netmap();
 * map.observe('ana', 42, anaCoord, anaError); // a measured round trip and where she is
 * estimate(map.coord, benCoord); // ms to Ben, never measured
 * ```
 */
export class Netmap {
  private c: Coord = { x: 0, y: 0, h: MIN_H };
  private e = 1;
  private readonly samples = new Map<string, number[]>();

  constructor(private readonly o: NetmapOptions = {}) {}

  /** This player's place. */
  get coord(): Coord {
    return { ...this.c };
  }

  /** How wrong this place's predictions have been lately (1: nothing known yet; 0.1: good). */
  get error(): number {
    return this.e;
  }

  /**
   * A round trip to `peer` (ms), with its place and error as it told them. Ignored when the round
   * trip or the place make no sense.
   */
  observe(peer: string, rttMs: number, theirs: Coord, theirError = 1): void {
    if (!(rttMs > 0 && rttMs < 10_000) || !validCoord(theirs)) return;
    const list = this.samples.get(peer) ?? [];
    list.push(rttMs);
    if (list.length > (this.o.window ?? 5)) list.shift();
    this.samples.set(peer, list);
    const rtt = [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;
    const eo = Math.min(1.5, Math.max(0.01, Number.isFinite(theirError) ? theirError : 1));
    const w = this.e / (this.e + eo);
    const dist = estimate(this.c, theirs);
    // The error follows how far off this prediction was.
    const rel = Math.abs(dist - rtt) / rtt;
    const ce = this.o.errorStep ?? 0.25;
    this.e = Math.min(1.5, Math.max(0.01, rel * ce * w + this.e * (1 - ce * w)));
    // Pull (or push) along the line between the places: plane and heights together.
    let dx = this.c.x - theirs.x;
    let dy = this.c.y - theirs.y;
    if (Math.hypot(dx, dy) < 1e-6) {
      // Same spot: a direction of its own for this pair, so two new players move apart.
      const a = angle(peer);
      dx = Math.cos(a);
      dy = Math.sin(a);
    }
    const len = Math.hypot(dx, dy) + this.c.h + theirs.h;
    const force = (this.o.step ?? 0.25) * w * (rtt - dist);
    this.c = {
      x: this.c.x + (force * dx) / len,
      y: this.c.y + (force * dy) / len,
      h: Math.max(MIN_H, this.c.h + (force * (this.c.h + theirs.h)) / len),
    };
  }

  /** Forgets the samples of a player that left. */
  forget(peer: string): void {
    this.samples.delete(peer);
  }
}

/** Whether a place someone told is usable (finite, heights not negative, within the planet). */
export function validCoord(c: unknown): c is Coord {
  const v = c as Coord | null;
  return !!v && [v.x, v.y, v.h].every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 100_000) && v.h >= 0;
}

/** A place as a short text for presence notes (`g=x,y,h`, one decimal). */
export function coordText(c: Coord): string {
  return `${c.x.toFixed(1)},${c.y.toFixed(1)},${c.h.toFixed(1)}`;
}

/** The place in a `coordText`, or null. */
export function parseCoord(s: string | undefined): Coord | null {
  const p = (s ?? '').split(',').map(Number);
  const c = { x: p[0]!, y: p[1]!, h: p[2]! };
  return p.length === 3 && validCoord(c) ? c : null;
}

/** A direction from a player's id: the same on every screen. */
function angle(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  return ((h % 3600) / 3600) * 2 * Math.PI;
}
