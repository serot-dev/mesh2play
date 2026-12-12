// Mesh2Play — developed by Serot.Dev — MIT License
import { BP, floorDiv } from '@mesh2play/core';

/**
 * Stat block: name → integer value. You choose the names; classic MMORPG ones for example:
 * `hp, mp, dcMin, dcMax, mcMin, mcMax, scMin, scMax, acMin, acMax, macMin, macMax, acc, agi`.
 */
export type Stats = Record<string, number>;

/**
 * A stat's value, or 0: only the block's own keys count. A stat named like something every
 * JavaScript object has (`constructor`, `toString`…) would otherwise read that instead.
 */
const stat = (o: Partial<Stats>, k: string): number => (Object.hasOwn(o, k) ? (o[k] ?? 0) : 0);

/** Adds several blocks together (missing stats count as 0). */
export function sumStats(...blocks: (Partial<Stats> | undefined)[]): Stats {
  const out: Stats = {};
  for (const b of blocks) {
    if (!b) continue;
    for (const [k, v] of Object.entries(b)) out[k] = stat(out, k) + (v ?? 0);
  }
  return out;
}

/**
 * Stats of a class at a level.
 * `perLevel` is in HUNDREDTHS to avoid floats: `{ hp: 950 }` = +9.5 HP per level.
 *
 * @example
 * ```ts
 * statsAtLevel({ hp: 40 }, { hp: 950 }, 10); // { hp: 125 }
 * ```
 */
export function statsAtLevel(base: Stats, perLevel: Partial<Stats>, level: number): Stats {
  const out: Stats = { ...base };
  for (const [k, v] of Object.entries(perLevel)) {
    out[k] = stat(out, k) + floorDiv((v ?? 0) * (level - 1), 100);
  }
  return out;
}

/** Stat modifier: flat amount and/or percentage in basis points. */
export interface Modifier {
  stat: string;
  flat?: number;
  /** Percentage in basis points: 1000 = +10%. */
  bp?: number;
}

/**
 * Applies modifiers (buffs, set bonuses, gems…): all flat amounts first,
 * then all percentages, the usual order in action RPGs and MMOs.
 */
export function applyModifiers(base: Stats, mods: readonly Modifier[]): Stats {
  const out: Stats = { ...base };
  const pct: Record<string, number> = {};
  for (const m of mods) {
    if (m.flat) out[m.stat] = stat(out, m.stat) + m.flat;
    if (m.bp) pct[m.stat] = stat(pct, m.stat) + m.bp;
  }
  for (const [k, bp] of Object.entries(pct)) out[k] = floorDiv(stat(out, k) * (BP + bp), BP);
  return out;
}
