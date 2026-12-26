// Mesh2Play — developed by Serot.Dev — MIT License
import * as z from 'zod';
import { Registry } from './registry';

/** Item schema. Extend it with `ItemSchema.extend({...})` if you need more fields. (Built in a function so that games that do not use it do not carry Zod.) */
export const ItemSchema = /* @__PURE__ */ (() => z.object({
  /** Free-form type: 'weapon', 'armor', 'potion', 'gold', 'quest', 'part', 'pickup'… */
  type: z.string(),
  /**
   * Free tags for your rules: 'quest' (cannot be sold or dropped), 'bound', 'unique', 'key',
   * 'junk', 'material'… The library gives them no meaning; your game and inventory rules do.
   */
  tags: z.array(z.string()).optional(),
  /** Equipment slot it goes into (if equippable). */
  slot: z.string().optional(),
  /** Other slots it may go into instead (a ring: `slot: 'ring1', slots: ['ring2']`). */
  slots: z.array(z.string()).optional(),
  /** Slots it keeps empty while worn (a two-handed sword: `['offhand']`). */
  blocks: z.array(z.string()).optional(),
  /** Max stack per inventory slot (1 = not stackable). */
  stack: z.number().int().min(1).default(1),
  /** Base shop price. */
  price: z.number().int().min(0).default(0),
  /** Requirements to equip/use. */
  reqLevel: z.number().int().min(1).optional(),
  reqClass: z.array(z.string()).optional(),
  /** Stats granted when equipped. */
  stats: z.record(z.string(), z.number().int()).optional(),
  /** Healing when consumed. */
  heal: z.object({ hp: z.number().int().optional(), mp: z.number().int().optional() }).optional(),
  /** Effect applied when consumed (an `EffectBook` id: 'haste', 'fire_resist'…). */
  effect: z.string().optional(),
  /** Consumed on use (potions, scrolls, food). Default: true when it heals or has an effect. */
  consumable: z.boolean().optional(),
  /** Free data for your game (icon, rarity…). */
  meta: z.record(z.string(), z.unknown()).optional(),
}))();

/** An item definition, as validated by its schema, with its id. */
export type ItemDef = z.output<typeof ItemSchema> & { id: string };

/** Creates an item registry. */
export const createItemRegistry = () => new Registry('item', ItemSchema);
/** Registry of item definitions (see `createItemRegistry`). */
export type ItemRegistry = ReturnType<typeof createItemRegistry>;

/** What `useItem` heals: your character's current and maximum values (only for items with `heal`). */
export interface Healable {
  hp: number;
  maxHp: number;
  mp?: number;
  maxMp?: number;
}

/** Why an item could not be used. */
export type UseError = 'not_owned' | 'not_consumable';

/**
 * Uses one consumable from the inventory: removes it, heals (never above the
 * maximum) and returns the effect to apply, if any. Nothing changes on error.
 *
 * @example
 * ```ts
 * const r = useItem(bag, items.get('haste_potion'), hero);
 * if (r.ok && r.effect) effects.apply(hero.effects, r.effect, tick, hero.id);
 * ```
 */
export function useItem(
  inv: { count(id: string): number; remove(id: string, qty?: number): boolean; slots?: readonly ({ id: string } | null)[]; takeAt?(slot: number, qty?: number): unknown },
  def: ItemDef,
  who?: Healable,
  o: { slot?: number } = {},
): { ok: true; effect?: string } | { ok: false; error: UseError } {
  const consumable = def.consumable ?? (!!def.heal || !!def.effect);
  if (!consumable) return { ok: false, error: 'not_consumable' };
  if (o.slot !== undefined) {
    // From that slot only (a kart's "next item" is slot 0).
    if (inv.slots?.[o.slot]?.id !== def.id || !inv.takeAt?.(o.slot, 1)) return { ok: false, error: 'not_owned' };
  } else if (inv.count(def.id) < 1 || !inv.remove(def.id, 1)) return { ok: false, error: 'not_owned' };
  if (!who) return def.effect ? { ok: true, effect: def.effect } : { ok: true };
  if (def.heal?.hp) who.hp = Math.min(who.maxHp, who.hp + def.heal.hp);
  if (def.heal?.mp && who.mp !== undefined) who.mp = Math.min(who.maxMp ?? who.mp + def.heal.mp, who.mp + def.heal.mp);
  return def.effect ? { ok: true, effect: def.effect } : { ok: true };
}
