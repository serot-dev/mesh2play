// Mesh2Play — developed by Serot.Dev — MIT License
import type { Inventory, ItemStack } from './inventory';
import type { ItemRegistry } from './items';
import { sumStats, type Stats } from './stats';

/**
 * Worn equipment: slot → item. Serializable. Slots are just names you choose:
 * `weapon`, `ring1`… for an RPG; `driver`, `body`, `wheels`, `glider` for a kart racer;
 * `barrel`, `scope`, `skin` for a shooter.
 */
export type EquipmentData = Record<string, ItemStack | undefined>;

/** What requirements are checked against. Leave out what your game does not have. */
export interface Wearer {
  level?: number;
  cls?: string;
}

/** Why an item could not be equipped. */
export type EquipError = 'no_item' | 'not_equippable' | 'req_level' | 'req_class' | 'inventory_full';

/**
 * Checks whether an item can be equipped.
 * @returns `null` if allowed, or the reason.
 */
export function canEquip(items: ItemRegistry, who: Wearer, stack: ItemStack | null | undefined): EquipError | null {
  if (!stack) return 'no_item';
  const def = items.get(stack.id);
  if (!def.slot) return 'not_equippable';
  if (def.reqLevel && (who.level ?? 0) < def.reqLevel) return 'req_level';
  if (def.reqClass && (who.cls === undefined || !def.reqClass.includes(who.cls))) return 'req_class';
  return null;
}

const worn = (eq: EquipmentData, slot: string) => (Object.hasOwn(eq, slot) ? eq[slot] : undefined);

/** Slots an item may go into: its `slot` first, then `slots`. */
export const slotsOf = (items: ItemRegistry, id: string): string[] => {
  const d = items.get(id);
  return d.slot ? [d.slot, ...(d.slots ?? [])] : [];
};

/** Slot the item would go into, and the slots that would come off with it. */
function plan(items: ItemRegistry, equipment: EquipmentData, id: string, to?: string): { target: string; off: string[] } | null {
  const options = slotsOf(items, id);
  if (to !== undefined && !options.includes(to)) return null;
  const target = to ?? options.find((s) => !worn(equipment, s)) ?? options[0]!;
  // Everything that has to come off: the target, the slots it blocks, and worn items blocking the target.
  const off = new Set<string>([target, ...(items.get(id).blocks ?? [])]);
  for (const [s, it] of Object.entries(equipment)) if (it && items.get(it.id).blocks?.includes(target)) off.add(s);
  return { target, off: [...off].filter((s) => worn(equipment, s)) };
}

/**
 * Equips an item that is not in a bag: a part picked from what the player owns or
 * has unlocked (a kart body, a skin, a loadout). Returns what came off, for you to
 * keep or drop.
 *
 * @example
 * ```ts
 * const kart: EquipmentData = {};
 * equipItem(parts, {}, kart, { uid: 'p1-body', id: 'pipe_frame', qty: 1 });
 * ```
 */
export function equipItem(
  items: ItemRegistry,
  who: Wearer,
  equipment: EquipmentData,
  stack: ItemStack,
  to?: string,
): { ok: true; removed: ItemStack[] } | { ok: false; error: EquipError } {
  const err = canEquip(items, who, stack);
  if (err) return { ok: false, error: err };
  const p = plan(items, equipment, stack.id, to);
  if (!p) return { ok: false, error: 'not_equippable' };
  const removed = p.off.map((s) => worn(equipment, s)!);
  for (const s of p.off) delete equipment[s];
  equipment[p.target] = stack;
  return { ok: true, removed };
}

/**
 * Checks a whole set of equipment someone claims to wear, such as the kart a peer
 * announces at the start of a race: every item fits its slot and its requirements,
 * nothing sits in a slot another item blocks, every `required` slot is filled and
 * (if you pass `owns`) every item is theirs. Returns the problems, empty when fine.
 */
export function checkLoadout(
  items: ItemRegistry,
  who: Wearer,
  equipment: EquipmentData,
  o: { required?: readonly string[]; owns?: (id: string) => boolean } = {},
): string[] {
  const problems: string[] = [];
  for (const [slot, it] of Object.entries(equipment)) {
    if (!it) continue;
    if (!items.has(it.id)) { problems.push(`${slot}: unknown item ${it.id}`); continue; }
    const err = canEquip(items, who, it);
    if (err) problems.push(`${slot}: ${err}`);
    else if (!slotsOf(items, it.id).includes(slot)) problems.push(`${slot}: ${it.id} does not go there`);
    for (const b of items.get(it.id).blocks ?? []) if (worn(equipment, b)) problems.push(`${b}: blocked by ${it.id}`);
    if (o.owns && !o.owns(it.id)) problems.push(`${slot}: ${it.id} not owned`);
  }
  for (const r of o.required ?? []) if (!worn(equipment, r)) problems.push(`${r}: empty`);
  return problems;
}

/**
 * Equips from an inventory slot. `to` picks one of the item's slots (a ring into
 * `ring2`); by default the first empty one, else the first. Whatever was in that
 * slot, in the slots the new item blocks, and any worn item that blocks that slot
 * go back to the bag. All or nothing: `'inventory_full'` changes nothing.
 */
export function equipFromInventory(
  items: ItemRegistry,
  who: Wearer,
  inv: Inventory,
  equipment: EquipmentData,
  slot: number,
  to?: string,
): EquipError | null {
  const stack = inv.slots[slot];
  const err = canEquip(items, who, stack);
  if (err) return err;
  const p = plan(items, equipment, stack!.id, to);
  if (!p) return 'not_equippable';
  // The equipped stack frees its bag slot; every other removed item needs a free one.
  if (p.off.length > inv.free + 1) return 'inventory_full';
  const bagBefore = inv.slots.slice(), worn0 = { ...equipment };
  inv.slots[slot] = null;
  const back = p.off.map((s) => worn(equipment, s)!);
  for (const s of p.off) delete equipment[s];
  equipment[p.target] = stack!;
  // Everything taken off goes back to the bag, or nothing changes: a bag with its own rule
  // (weight, unique items) could refuse one, and an item must never vanish.
  for (const [n, b] of back.entries()) {
    if (!inv.put(b, n === 0 ? slot : undefined)) { // a swap lands where the new item was
      inv.slots.splice(0, inv.slots.length, ...bagBefore);
      for (const k of Object.keys(equipment)) delete equipment[k];
      Object.assign(equipment, worn0);
      return 'inventory_full';
    }
  }
  return null;
}

/** Unequips an item into the inventory. */
export function unequipToInventory(inv: Inventory, equipment: EquipmentData, slot: string): EquipError | null {
  // Own keys only: a client asking to unequip "toString" or "constructor" used to put a function in the bag.
  const item = Object.hasOwn(equipment, slot) ? equipment[slot] : undefined;
  if (!item) return 'no_item';
  if (!inv.put(item)) return 'inventory_full';
  delete equipment[slot];
  return null;
}

/** Sum of the stats granted by everything worn. */
export function equipmentStats(items: ItemRegistry, equipment: EquipmentData): Stats {
  return sumStats(...Object.values(equipment).map((s) => (s ? items.get(s.id).stats : undefined)));
}
