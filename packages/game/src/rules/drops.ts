// Mesh2Play — developed by Serot.Dev — MIT License
import * as z from 'zod';
import type { Rng } from '@mesh2play/core';

/** Loot table schema: a list of simple entries and/or groups. (Built in a function so that games that do not use it do not carry Zod.) */
export const DropTableSchema = /* @__PURE__ */ (() => {
  /** Simple entry: independent chance of dropping an item. */
  const ChanceEntry = z.object({
    item: z.string(),
    /** Chance in basis points (10000 = always). */
    chance: z.number().int().min(0).max(10000),
    min: z.number().int().min(1).default(1),
    max: z.number().int().min(1).default(1),
  });
  /** Group: drops at most ONE item of the list, by weight (e.g. "a random ring"). */
  const GroupEntry = z.object({
    /** Chance that the group drops anything. */
    chance: z.number().int().min(0).max(10000),
    oneOf: z
      .array(z.object({ item: z.string(), weight: z.number().int().min(1), qty: z.number().int().min(1).default(1) }))
      .min(1),
  });
  return z.array(z.union([ChanceEntry, GroupEntry]));
})();
/** A drop table, as validated by its schema. */
export type DropTable = z.output<typeof DropTableSchema>;

/** Item obtained from a roll. */
export interface Drop {
  item: string;
  qty: number;
}

/**
 * Rolls a loot table. Same `Rng` in the same state → same result, which is
 * why an auditor can verify any drop.
 *
 * @param luckBp extra chance relative to each entry (1000 = +10% of its chance).
 *
 * @example
 * ```ts
 * const table = DropTableSchema.parse([
 *   { item: 'gold', chance: 7000, min: 10, max: 40 },
 *   { chance: 200, oneOf: [{ item: 'jade_ring', weight: 3 }, { item: 'bone_necklace', weight: 1 }] },
 * ]);
 * rollDrops(table, rng); // [{ item: 'gold', qty: 23 }]
 * ```
 */
export function rollDrops(table: DropTable, rng: Rng, luckBp = 0): Drop[] {
  const out: Drop[] = [];
  for (const e of table) {
    const chance = Math.min(10000, e.chance + Math.floor((e.chance * luckBp) / 10000));
    if (!rng.chance(chance)) continue;
    if ('oneOf' in e) {
      const total = e.oneOf.reduce((n, o) => n + o.weight, 0);
      let roll = rng.int(1, total);
      for (const o of e.oneOf) {
        roll -= o.weight;
        if (roll <= 0) {
          out.push({ item: o.item, qty: o.qty });
          break;
        }
      }
    } else {
      out.push({ item: e.item, qty: rng.int(e.min, e.max) });
    }
  }
  return out;
}
