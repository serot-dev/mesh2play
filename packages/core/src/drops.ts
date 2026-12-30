// Mesh2Play — developed by Serot.Dev — MIT License
import { assertInt } from './math';
import type { Rng } from './rng';

/**
 * A drop table, as plain data: every entry has its own chance, in basis points (10000 = always). An
 * entry gives `min` to `max` of one item (1 if left out), or, with `oneOf`, one item of a list, by weight.
 */
export type DropTable = readonly (
  | { readonly item: string; readonly chance: number; readonly min?: number; readonly max?: number }
  | { readonly chance: number; readonly oneOf: readonly { readonly item: string; readonly weight: number; readonly qty?: number }[] }
)[];

/** What a roll gives. */
export interface Drop {
  item: string;
  qty: number;
}

/**
 * Rolls a drop table. The same table and an `Rng` in the same state give the same drops on every
 * machine, so anybody can check a roll.
 *
 * @param luckBp more chance for every entry, relative to its own (1000 = +10% of it).
 *
 * @example
 * ```ts
 * const wolf: DropTable = [
 *   { item: 'gold', chance: 7000, min: 10, max: 40 },
 *   { chance: 200, oneOf: [{ item: 'ring', weight: 3 }, { item: 'necklace', weight: 1 }] },
 * ];
 * rollDrops(wolf, rng); // [{ item: 'gold', qty: 23 }]
 * ```
 */
export function rollDrops(table: DropTable, rng: Rng, luckBp = 0): Drop[] {
  const out: Drop[] = [];
  for (const e of table) {
    // (0.5 meant as "half" would be never: a chance in another unit is told at once.)
    const chance = assertInt(e.chance, 'chance (basis points)');
    if (!rng.chance(Math.min(10000, chance + Math.floor((chance * luckBp) / 10000)))) continue;
    if ('oneOf' in e) {
      let roll = rng.int(1, e.oneOf.reduce((n, o) => n + o.weight, 0));
      const won = e.oneOf.find((o) => (roll -= o.weight) <= 0);
      if (won) out.push({ item: won.item, qty: won.qty ?? 1 });
    } else {
      const min = e.min ?? 1;
      out.push({ item: e.item, qty: rng.int(min, Math.max(min, e.max ?? min)) });
    }
  }
  return out;
}
