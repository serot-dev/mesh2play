// Mesh2Play — developed by Serot.Dev — MIT License
/** Position sample received from the network. */
interface Sample {
  t: number;
  x: number;
  y: number;
  z: number;
}

/**
 * Smooths remote entities: draws slightly in the past (`delayMs`) and
 * interpolates between the two samples around that moment, so a late packet
 * never causes a visible jump.
 *
 * @example
 * ```ts
 * const buf = new InterpolationBuffer(100);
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

  constructor(
    /** Render delay in ms (≈ 2 server ticks). */
    readonly delayMs = 100,
    private readonly maxSamples = 20,
  ) {}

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
        if (t >= b.t) return at(b);
        const k = (t - a.t) / (b.t - a.t);
        return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
      }
    }
    return at(s.at(-1)!);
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
