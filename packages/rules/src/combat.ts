// Mesh2Play — developed by Serot.Dev — MIT License
import { BP, clamp, type Rng } from '@mesh2play/core';
import type { Stats } from './stats';

/** Result of an attack. */
export type HitResult = { hit: false } | { hit: true; damage: number; critical: boolean };

/** Hit formula tuning (all in basis points). */
export interface HitTuning {
  /** Base chance to hit. Default 7500 (75%). */
  baseBp?: number;
  /** How much each point of accuracy-agility difference adds/subtracts. Default 300 (3%). */
  perPointBp?: number;
  /** Bounds. Default 2000..9800. */
  minBp?: number;
  maxBp?: number;
}

/** Chance to hit (basis points) from accuracy vs agility. */
export function hitChanceBp(acc: number, agi: number, t: HitTuning = {}): number {
  const v = (t.baseBp ?? 7500) + (acc - agi) * (t.perPointBp ?? 300);
  return clamp(v, t.minBp ?? 2000, t.maxBp ?? 9800);
}

/** Stat names used by an attack type (adapt them to your game). */
export interface AttackKind {
  /** Attacker min/max damage stats. */
  min: string;
  max: string;
  /** Defender min/max flat defence stats (leave out for none). */
  defMin?: string;
  defMax?: string;
  /** Can it miss because of agility? (magic never misses, as in classic MMORPGs). */
  canMiss: boolean;
  /** Stats compared for a miss (default `acc` against `agi`): `aim` vs `evasion`, `skill` vs `dodge`… */
  hit?: string;
  dodge?: string;
  /**
   * Defender stat with a percentage resistance in basis points (`fireRes: 2500` = 25% less).
   * Capped at 100%; a negative value is a weakness (at most double damage).
   */
  resist?: string;
}

/** Classic MMORPG physical attack: DC vs AC, with accuracy/agility. */
export const PHYSICAL: AttackKind = { min: 'dcMin', max: 'dcMax', defMin: 'acMin', defMax: 'acMax', canMiss: true };
/** Classic MMORPG magic attack: MC vs MAC, never misses. */
export const MAGIC: AttackKind = { min: 'mcMin', max: 'mcMax', defMin: 'macMin', defMax: 'macMax', canMiss: false };
/** Spirit attack (Taoist): SC vs MAC. */
export const SPIRIT: AttackKind = { min: 'scMin', max: 'scMax', defMin: 'macMin', defMax: 'macMax', canMiss: false };

/** Options for one attack. */
export interface AttackOptions {
  kind?: AttackKind;
  /** Damage multiplier in basis points (skills). Default 10000 (x1). */
  powerBp?: number;
  /** Critical chance (bp) and its multiplier (bp). Defaults 0 and 15000. */
  critBp?: number;
  critPowerBp?: number;
  tuning?: HitTuning;
}

/**
 * Resolves an attack. Deterministic: uses the `Rng` you pass.
 *
 * Damage = random(min..max) × power − random(defMin..defMax), at least 0.
 *
 * @example
 * ```ts
 * const r = attack(world.rng, heroStats, wolfStats);
 * if (r.hit) wolf.hp -= r.damage;
 * ```
 */
export function attack(rng: Rng, att: Stats, def: Stats, o: AttackOptions = {}): HitResult {
  const k = o.kind ?? PHYSICAL;
  if (k.canMiss && !rng.chance(hitChanceBp(stat(att, k.hit ?? 'acc'), stat(def, k.dodge ?? 'agi'), o.tuning))) return { hit: false };
  let raw = rng.int(stat(att, k.min), stat(att, k.max));
  raw = Math.floor((raw * (o.powerBp ?? BP)) / BP);
  const critical = !!o.critBp && rng.chance(o.critBp);
  if (critical) raw = Math.floor((raw * (o.critPowerBp ?? 15000)) / BP);
  let damage = Math.max(0, raw - rng.int(stat(def, k.defMin), stat(def, k.defMax)));
  if (k.resist) damage = Math.floor((damage * (BP - clamp(stat(def, k.resist), -BP, BP))) / BP);
  return { hit: true, damage, critical };
}

/** A stat's value, or 0 (own keys only, so a stat named `constructor` reads 0). */
const stat = (s: Stats, k: string | undefined): number => (k !== undefined && Object.hasOwn(s, k) ? (s[k] ?? 0) : 0);

/**
 * An elemental damage type: the attacker's `<name>Min`/`<name>Max`, reduced by the
 * defender's `<name>Res` (basis points). Add flat defence or misses with the options.
 *
 * @example
 * ```ts
 * const FIRE = damageType('fire');                       // fireMin, fireMax, fireRes
 * attack(rng, { fireMin: 20, fireMax: 30 }, { fireRes: 2500 }, { kind: FIRE }); // 25% less
 * ```
 */
export function damageType(name: string, o: Partial<AttackKind> = {}): AttackKind {
  return { min: `${name}Min`, max: `${name}Max`, resist: `${name}Res`, canMiss: false, ...o };
}
