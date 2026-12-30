// Mesh2Play — developed by Serot.Dev — MIT License
import type { Modifier } from './stats';

/** How a re-applied effect behaves. */
export type StackMode = 'refresh' | 'stack' | 'ignore' | 'replace';

/**
 * Definition of a timed effect: buff, debuff, poison, shield, stun…
 * Behaviour stays in code (`onPeriodic`), state stays serializable.
 */
export interface EffectDef<Ctx = unknown> {
  id: string;
  /** Duration in ticks. */
  duration: number;
  /** Default 'refresh'. */
  stacking?: StackMode;
  /** Max stacks for 'stack' mode (default 1). */
  maxStacks?: number;
  /** Stat modifiers granted PER STACK while active. */
  modifiers?: Modifier[];
  /** Free tags ('stun', 'poison', 'magic'…) for cleanses and immunities. */
  tags?: string[];
  /** Actions it stops while active: 'move' (root), 'cast' (silence), 'attack' (disarm), 'act' (stun)… yours to name. */
  prevents?: string[];
  /** Run `onPeriodic` every N ticks (damage/heal over time). */
  period?: number;
  onPeriodic?: (ctx: Ctx, effect: ActiveEffect) => void;
}

/** Serializable state of an effect on an entity. */
export interface ActiveEffect {
  id: string;
  stacks: number;
  /** Tick at which it expires. */
  endsAt: number;
  /** Next periodic tick (-1 if not periodic). */
  nextAt: number;
  /** Who applied it (entity id), for kill credit and similar. */
  source: number;
}

/**
 * Registry and runtime for timed effects.
 *
 * @example
 * ```ts
 * const effects = new EffectBook<{ hp: { hp: number } }>();
 * effects.define({ id: 'poison', duration: 100, period: 20, stacking: 'stack', maxStacks: 5,
 *   onPeriodic: (ctx, e) => { ctx.hp.hp -= 2 * e.stacks; } });
 * effects.define({ id: 'haste', duration: 200, modifiers: [{ stat: 'speed', bp: 3000 }] });
 *
 * effects.apply(list, 'poison', tick, casterId);
 * effects.update(list, tick, ctx);                // every tick
 * applyModifiers(stats, effects.modifiers(list)); // final stats
 * ```
 */
export class EffectBook<Ctx = unknown> {
  private defs = new Map<string, EffectDef<Ctx>>();

  define(def: EffectDef<Ctx>): this {
    if (this.defs.has(def.id)) throw new Error(`Duplicate effect: "${def.id}"`);
    if (def.duration <= 0 || (def.period !== undefined && def.period <= 0)) throw new Error(`Effect "${def.id}": durations must be > 0`);
    this.defs.set(def.id, def);
    return this;
  }

  get(id: string): EffectDef<Ctx> {
    const d = this.defs.get(id);
    if (!d) throw new Error(`Unknown effect: "${id}"`);
    return d;
  }

  /**
   * Applies an effect to a list, following its stacking mode. Returns the active entry,
   * or null when ignored or when the target is immune to one of its tags (`immune: ['stun']`).
   */
  apply(list: ActiveEffect[], id: string, tick: number, source = 0, opts: { immune?: readonly string[] } = {}): ActiveEffect | null {
    const def = this.get(id);
    if (opts.immune?.length && def.tags?.some((t) => opts.immune!.includes(t))) return null;
    const current = list.find((e) => e.id === id);
    const endsAt = tick + def.duration;
    const nextAt = def.period ? tick + def.period : -1; // -1 = not periodic (keeps it JSON-safe)
    if (!current) {
      const e: ActiveEffect = { id, stacks: 1, endsAt, nextAt, source };
      list.push(e);
      return e;
    }
    switch (def.stacking ?? 'refresh') {
      case 'ignore':
        return null;
      case 'replace':
        Object.assign(current, { stacks: 1, endsAt, nextAt, source });
        return current;
      case 'stack':
        current.stacks = Math.min(def.maxStacks ?? 1, current.stacks + 1);
        current.endsAt = endsAt;
        return current;
      default:
        current.endsAt = endsAt;
        return current;
    }
  }

  /** Removes effects by id or tag. Returns how many were removed. */
  remove(list: ActiveEffect[], match: { id?: string; tag?: string }): number {
    let n = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const def = this.get(list[i]!.id);
      if ((match.id && def.id === match.id) || (match.tag && def.tags?.includes(match.tag))) {
        list.splice(i, 1);
        n++;
      }
    }
    return n;
  }

  /**
   * Is this action stopped by an active effect? `prevents(list, 'cast')` for a silence.
   * An effect that prevents `'act'` stops every action.
   */
  prevents(list: readonly ActiveEffect[], action: string): boolean {
    return list.some((e) => {
      const p = this.get(e.id).prevents;
      return !!p && (p.includes(action) || p.includes('act'));
    });
  }

  /** Does the list contain an effect with this tag? (e.g. `has(list, 'stun')`) */
  hasTag(list: readonly ActiveEffect[], tag: string): boolean {
    return list.some((e) => this.get(e.id).tags?.includes(tag));
  }

  /**
   * Runs periodic callbacks and removes expired effects. Call once per tick.
   * @returns ids of effects that expired this tick.
   */
  update(list: ActiveEffect[], tick: number, ctx: Ctx): string[] {
    const expired: string[] = [];
    for (const e of list.slice()) {
      const def = this.get(e.id);
      while (def.period && def.onPeriodic && e.nextAt <= tick && e.nextAt <= e.endsAt) {
        def.onPeriodic(ctx, e);
        e.nextAt += def.period;
      }
      if (tick >= e.endsAt) {
        list.splice(list.indexOf(e), 1);
        expired.push(e.id);
      }
    }
    return expired;
  }

  /** All stat modifiers granted by active effects (multiplied by stacks). */
  modifiers(list: readonly ActiveEffect[]): Modifier[] {
    const out: Modifier[] = [];
    for (const e of list) {
      for (const m of this.get(e.id).modifiers ?? []) {
        out.push({ stat: m.stat, flat: m.flat ? m.flat * e.stacks : undefined, bp: m.bp ? m.bp * e.stacks : undefined });
      }
    }
    return out;
  }
}
