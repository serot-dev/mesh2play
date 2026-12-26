// Mesh2Play — developed by Serot.Dev — MIT License
/** Position sample received from the network. */
interface Sample {
  t: number;
  x: number;
  y: number;
  z: number;
}

/** Options of {@link InterpolationBuffer}. */
export interface InterpolationOptions {
  /** Samples kept (default 20). */
  maxSamples?: number;
  /**
   * When the next sample is late or lost, keep the entity moving at its last speed for up to this
   * many ms instead of freezing it (default 0: freeze). Engines do this to hide a lost packet; keep
   * it short (100–250 ms), since a long guess is a wrong guess.
   */
  extrapolateMs?: number;
}

/**
 * Smooths remote entities: draws slightly in the past (`delayMs`) and
 * interpolates between the two samples around that moment, so a late packet
 * never causes a visible jump. This is entity interpolation, the way shooters and MMOs show other
 * players; with `extrapolateMs` a lost packet does not freeze them either.
 *
 * @example
 * ```ts
 * const buf = new InterpolationBuffer(100, { extrapolateMs: 150 });
 * buf.push(performance.now(), serverX, serverY);   // on network data
 * const p = buf.sample(performance.now());          // every frame
 * sprite.position.set(...iso.toScreen(p.x, p.y));
 *
 * // 3D: pass z too, and turn rotations with lerpAngle
 * buf.push(performance.now(), s.x, s.y, s.z);
 * const q = buf.sample(performance.now());         // { x, y, z }
 * ```
 */
export class InterpolationBuffer {
  private samples: Sample[] = [];
  private readonly maxSamples: number;
  private readonly extrapolateMs: number;

  constructor(
    /** Render delay in ms (≈ 2 network updates: at 15 updates a second, about 130 ms). */
    readonly delayMs = 100,
    /** Options, or (as before) the number of samples kept. */
    opts: number | InterpolationOptions = {},
  ) {
    const o = typeof opts === 'number' ? { maxSamples: opts } : opts;
    this.maxSamples = o.maxSamples ?? 20;
    this.extrapolateMs = Math.max(0, o.extrapolateMs ?? 0);
  }

  /** Adds a known position at time `t` (ms). */
  push(t: number, x: number, y: number, z = 0): void {
    if (![t, x, y, z].every(Number.isFinite)) return; // one NaN would make every later frame NaN
    const last = this.samples.at(-1);
    if (last && t < last.t) return; // out of order
    this.samples.push({ t, x, y, z });
    if (this.samples.length > this.maxSamples) this.samples.shift();
  }

  /** Places the entity directly (teleport, spawn). */
  reset(t: number, x: number, y: number, z = 0): void {
    if (![t, x, y, z].every(Number.isFinite)) return;
    this.samples = [{ t, x, y, z }];
  }

  /** Position to draw at time `now`. */
  sample(now: number): { x: number; y: number; z: number } {
    const s = this.samples;
    if (!s.length) return { x: 0, y: 0, z: 0 };
    const at = (p: Sample) => ({ x: p.x, y: p.y, z: p.z });
    const t = now - this.delayMs;
    if (t <= s[0]!.t) return at(s[0]!);
    for (let i = s.length - 1; i > 0; i--) {
      const a = s[i - 1]!, b = s[i]!;
      if (t >= a.t) {
        if (t >= b.t) break; // past the newest sample: see below
        const k = (t - a.t) / (b.t - a.t);
        return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
      }
    }
    // Past the newest sample: the next one is late. Keep going at the last speed for a while.
    const b = s.at(-1)!;
    const a = s.at(-2);
    if (!a || this.extrapolateMs <= 0 || b.t <= a.t) return at(b);
    const k = Math.min(t - b.t, this.extrapolateMs) / (b.t - a.t);
    return { x: b.x + (b.x - a.x) * k, y: b.y + (b.y - a.y) * k, z: b.z + (b.z - a.z) * k };
  }
}

/**
 * Turns from angle `a` to angle `b` (radians) by the short way: from 350° to 10° it goes
 * through 0°, not back through 180°. `k` from 0 to 1.
 */
export function lerpAngle(a: number, b: number, k: number): number {
  const d = ((((b - a) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
  return a + d * k;
}
