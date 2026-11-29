// Mesh2Play — developed by Serot.Dev — MIT License
import type { Rng } from '@mesh2play/core';
import type { Inventory } from './inventory';

/** A crafting recipe: what it consumes, what it needs at hand, what it makes. */
export interface CraftRecipe {
  /** Item id → quantity consumed. */
  needs: Record<string, number>;
  /** Item id → quantity made. */
  gives: Record<string, number>;
  /** Items that must be in the bag but are not consumed (a hammer, a mould). */
  tools?: string[];
  /** Level (or crafting skill) required. */
  reqLevel?: number;
  /** Chance to succeed in basis points (default 10000). On failure the materials are still used. */
  chanceBp?: number;
}

/** Why a craft failed. */
export type CraftError = 'missing' | 'no_tool' | 'req_level' | 'no_room' | 'failed' | 'invalid';

const entries = (r: Record<string, number>) => Object.entries(r).filter(([, n]) => n > 0);

/**
 * Crafts once, all or nothing: either the materials are consumed and the result
 * is in the bag, or the bag is exactly as before (also when the result would not fit).
 * `'failed'` (chance) consumes the materials and makes nothing.
 *
 * In a shared world, the craft that creates value is one `transact` receipt
 * (remove the materials, add the result), so a tribunal confirms it.
 *
 * @example
 * ```ts
 * const sword: CraftRecipe = { needs: { iron: 3, wood: 1 }, gives: { iron_sword: 1 }, tools: ['hammer'] };
 * const err = craft(bag, sword, { level: hero.level, rng: world.rng });
 * ```
 */
export function craft(inv: Inventory, recipe: CraftRecipe, o: { level?: number; rng?: Rng } = {}): CraftError | null {
  const needs = entries(recipe.needs), gives = entries(recipe.gives);
  // Checked on every value given: a NaN or negative amount used to be dropped, so `needs: { iron: NaN }` crafted for free.
  const all = [...Object.values(recipe.needs), ...Object.values(recipe.gives)];
  if (!gives.length || all.some((n) => !Number.isInteger(n) || n < 0)) return 'invalid';
  if (recipe.reqLevel !== undefined && (o.level ?? 0) < recipe.reqLevel) return 'req_level';
  if (recipe.tools?.some((t) => inv.count(t) < 1)) return 'no_tool';
  if (needs.some(([id, n]) => inv.count(id) < n)) return 'missing';
  const before = inv.slots.map((s) => (s ? { ...s } : null));
  const restore = () => inv.slots.splice(0, inv.slots.length, ...before);
  for (const [id, n] of needs) inv.remove(id, n);
  if (recipe.chanceBp !== undefined && recipe.chanceBp < 10_000) {
    if (!o.rng) { restore(); return 'invalid'; }
    if (!o.rng.chance(recipe.chanceBp)) return 'failed';
  }
  for (const [id, n] of gives) {
    if (!inv.add(id, n)) { restore(); return 'no_room'; }
  }
  return null;
}

/** How many times the recipe could be crafted with what is in the bag (ignoring room). */
export function craftable(inv: Inventory, recipe: CraftRecipe): number {
  if (recipe.tools?.some((t) => inv.count(t) < 1)) return 0;
  const needs = entries(recipe.needs);
  return needs.length ? Math.min(...needs.map(([id, n]) => Math.floor(inv.count(id) / n))) : 0;
}
