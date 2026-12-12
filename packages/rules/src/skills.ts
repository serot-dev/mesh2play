// Mesh2Play — developed by Serot.Dev — MIT License
import type { Modifier } from './stats';
/** Who or what a skill targets. */
export type SkillTarget = 'self' | 'enemy' | 'ally' | 'point' | 'none';

/**
 * Skill definition: data (costs, cooldowns, requirements) + behaviour (`cast`).
 * `Ctx` is your game's context (world, caster, target…), so skills can do anything.
 */
export interface SkillDef<Ctx> {
  id: string;
  /** Classes allowed to learn it (empty/undefined = any). */
  classes?: string[];
  /** Level required to learn it. */
  reqLevel?: number;
  /** Your own condition to learn it (a quest done, another skill known…). False → `'requirement'`. */
  canLearn?: (who: Learner) => boolean;
  /** Your own condition to cast it now (a weapon type, a stance, standing on water…). False → `'requirement'`. */
  canCast?: (caster: Caster) => boolean;
  /** Mana (or any resource) cost. */
  cost?: number;
  /** Cooldown in ticks. */
  cooldown?: number;
  /** Global cooldown triggered on every skill in ticks (default 0). */
  globalCooldown?: number;
  /** Max distance in tiles to the target (ignored for 'self'/'none'). */
  range?: number;
  target?: SkillTarget;
  /**
   * Training levels (classic MMORPG style): experience needed for levels 1, 2, 3…
   * Leave empty for skills without training.
   */
  trainingTable?: number[];
  /**
   * Passive skill: stat modifiers while it is known (a function to scale them with the
   * trained level). A passive skill cannot be cast; `cast` may be left out.
   */
  passive?: Modifier[] | ((level: number) => Modifier[]);
  /** Behaviour. `level` is the trained level (0..n). Required unless the skill is passive. */
  cast?: (ctx: Ctx, level: number) => void;
}

/** Serializable skill state of a character. */
export interface SkillState {
  /** Known skills → trained level and training experience. */
  known: Record<string, { level: number; exp: number }>;
  /** Tick at which each skill is ready again. */
  readyAt: Record<string, number>;
  /** Tick at which any skill is ready again (global cooldown). */
  globalReadyAt: number;
}

/** Empty skill state for a new character. */
export const createSkillState = (): SkillState => ({ known: {}, readyAt: {}, globalReadyAt: 0 });

/** Own keys only: a skill with an id like `valueOf` or `toString` must not look already learned. */
const own = <T>(o: Record<string, T>, k: string): T | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);

/** Why a skill could not be learned or cast. */
export type SkillError =
  | 'unknown_skill'
  | 'not_learned'
  | 'already_learned'
  | 'wrong_class'
  | 'req_level'
  | 'cooldown'
  | 'no_resource'
  | 'out_of_range'
  | 'invalid_target'
  | 'passive'
  | 'requirement';

/** What learning checks. Leave out what your game does not have; add anything for `canLearn`. */
export interface Learner {
  cls?: string;
  level?: number;
  [extra: string]: unknown;
}

/** What the caster must expose so the book can check a cast. */
export interface Caster extends Learner {
  /** Current resource (mana, energy, rage, ammo…); leave out if skills cost nothing. */
  resource?: number;
  /** Distance in tiles to the current target, if any. */
  targetDistance?: number;
  /** Is the current target valid for this skill type? (you decide: alive, hostile…) */
  targetValid?: (target: SkillTarget) => boolean;
}

/**
 * Skill book: registry + learning + casting with every server-side check.
 *
 * @example
 * ```ts
 * const skills = new SkillBook<Ctx>();
 * skills.define({ id: 'double_slash', classes: ['warrior'], cost: 5, cooldown: 60, range: 1, target: 'enemy',
 *   cast: (ctx, lvl) => { hit(ctx, 1.0); hit(ctx, 0.6 + lvl * 0.1); } });
 *
 * skills.learn(state, caster, 'double_slash');
 * const err = skills.cast(state, caster, 'double_slash', ctx, tick); // null on success
 * if (!err) caster.mp -= skills.get('double_slash').cost ?? 0;
 * ```
 */
export class SkillBook<Ctx> {
  private defs = new Map<string, SkillDef<Ctx>>();

  define(def: SkillDef<Ctx>): this {
    if (this.defs.has(def.id)) throw new Error(`Duplicate skill: "${def.id}"`);
    if (def.id === '__proto__') throw new Error('Invalid skill id: "__proto__"'); // a key of the saved state
    if (!def.cast && !def.passive) throw new Error(`Skill "${def.id}" needs cast or passive`);
    this.defs.set(def.id, def);
    return this;
  }

  get(id: string): SkillDef<Ctx> {
    const d = this.defs.get(id);
    if (!d) throw new Error(`Unknown skill: "${id}"`);
    return d;
  }

  all(): SkillDef<Ctx>[] {
    return [...this.defs.values()];
  }

  /** Skills a character could learn right now. */
  learnable(state: SkillState, who: Learner): SkillDef<Ctx>[] {
    return this.all().filter((d) => !own(state.known, d.id) && !this.checkLearn(d, who));
  }

  private checkLearn(def: SkillDef<Ctx>, who: Learner): SkillError | null {
    if (def.classes?.length && (who.cls === undefined || !def.classes.includes(who.cls))) return 'wrong_class';
    if (def.reqLevel && (who.level ?? 0) < def.reqLevel) return 'req_level';
    if (def.canLearn && !def.canLearn(who)) return 'requirement';
    return null;
  }

  /** Learns a skill (level 0). */
  learn(state: SkillState, who: Learner, id: string): SkillError | null {
    const def = this.defs.get(id);
    if (!def) return 'unknown_skill';
    if (own(state.known, id)) return 'already_learned';
    const err = this.checkLearn(def, who);
    if (err) return err;
    state.known[id] = { level: 0, exp: 0 };
    return null;
  }

  /** Checks every condition without casting. */
  canCast(state: SkillState, caster: Caster, id: string, tick: number): SkillError | null {
    const def = this.defs.get(id);
    if (!def) return 'unknown_skill';
    if (!own(state.known, id)) return 'not_learned';
    if (!def.cast) return 'passive';
    if (tick < state.globalReadyAt || tick < (own(state.readyAt, id) ?? 0)) return 'cooldown';
    if ((def.cost ?? 0) > (caster.resource ?? 0)) return 'no_resource';
    const target = def.target ?? 'none';
    if (target !== 'self' && target !== 'none') {
      if (caster.targetValid && !caster.targetValid(target)) return 'invalid_target';
      if (def.range !== undefined && (caster.targetDistance ?? Infinity) > def.range) return 'out_of_range';
    }
    if (def.canCast && !def.canCast(caster)) return 'requirement';
    return null;
  }

  /**
   * Validates and casts. On success starts cooldowns and runs `cast`.
   * Paying the cost is up to you (so you decide which resource).
   */
  cast(state: SkillState, caster: Caster, id: string, ctx: Ctx, tick: number): SkillError | null {
    const err = this.canCast(state, caster, id, tick);
    if (err) return err;
    const def = this.defs.get(id)!;
    state.readyAt[id] = tick + (def.cooldown ?? 0);
    state.globalReadyAt = tick + (def.globalCooldown ?? 0);
    def.cast!(ctx, own(state.known, id)!.level);
    return null;
  }

  /**
   * Modifiers of every passive skill the character knows, for `applyModifiers`.
   *
   * @example
   * ```ts
   * skills.define({ id: 'toughness', passive: (lvl) => [{ stat: 'hp', bp: 500 + lvl * 250 }] });
   * const stats = applyModifiers(base, [...skills.passives(state), ...effects.modifiers(list)]);
   * ```
   */
  passives(state: SkillState): Modifier[] {
    const out: Modifier[] = [];
    for (const def of this.defs.values()) {
      const k = own(state.known, def.id);
      if (!k || !def.passive) continue;
      out.push(...(typeof def.passive === 'function' ? def.passive(k.level) : def.passive));
    }
    return out;
  }

  /**
   * Adds training experience (classic MMORPG style). Returns levels gained.
   * Training also respects `reqLevel` steps if you check them in your game.
   */
  train(state: SkillState, id: string, points: number): number {
    const k = own(state.known, id);
    const table = this.get(id).trainingTable;
    if (!k || !table?.length) return 0;
    let gained = 0;
    k.exp += Math.max(0, Math.floor(points));
    while (k.level < table.length && k.exp >= table[k.level]!) {
      k.exp -= table[k.level]!;
      k.level++;
      gained++;
    }
    if (k.level >= table.length) k.exp = 0;
    return gained;
  }
}
