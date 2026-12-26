// Mesh2Play — developed by Serot.Dev — MIT License
import type { ItemRegistry } from './items';

/** Stack of items in a slot. `uid` identifies the item to trace duplicates. */
export interface ItemStack {
  uid: string;
  id: string;
  qty: number;
}

/** Inventory data: fixed slots (null = empty). Serializable. */
export type InventoryData = (ItemStack | null)[];

/**
 * Generates unique item ids. In a verifiable simulation it must be
 * deterministic (e.g. `tick-counter`), never truly random.
 */
export type UidSource = () => string;

/** Deterministic uid generator from a prefix and a counter. */
export function counterUid(prefix = 'i'): UidSource {
  let n = 0;
  return () => `${prefix}${(n++).toString(36)}`;
}

/**
 * Your own limits on an inventory. All optional: by default a bag is a fixed number of slots.
 *
 * @example
 * ```ts
 * // A "no limit" bag: starts with 0 slots and grows up to 5000.
 * const bag = new Inventory(createInventory(0), items, counterUid(), { maxSlots: 5000 });
 * // A weight limit, and only one of each unique item.
 * const carry = new Inventory(createInventory(40), items, counterUid(), {
 *   accept: (id, qty, inv) =>
 *     inv.sum((d) => Number(d.meta?.weight) || 0) + (Number(items.get(id).meta?.weight) || 0) * qty <= 100 &&
 *     !(items.get(id).tags?.includes('unique') && inv.count(id) + qty > 1),
 * });
 * ```
 */
export interface InventoryOptions {
  /** Grow, one slot at a time, up to this many slots when the bag is full (a bag "without a limit"). */
  maxSlots?: number;
  /** Your rule for what may go in (weight, unique items, a quest-items-only tab…). Return false to refuse. */
  accept?: (id: string, qty: number, inv: Inventory) => boolean;
}

/** Creates an empty inventory with `size` slots. */
export const createInventory = (size: number): InventoryData => new Array<ItemStack | null>(size).fill(null);

/**
 * Inventory operations. All are all-or-nothing: if they cannot complete they
 * change nothing and return `false`. Items can never be duplicated or lost halfway.
 *
 * @example
 * ```ts
 * const inv = new Inventory(createInventory(40), items, counterUid());
 * inv.add('red_potion', 5);
 * inv.count('red_potion'); // 5
 * ```
 */
export class Inventory {
  constructor(
    readonly slots: InventoryData,
    private readonly items: ItemRegistry,
    private readonly uid: UidSource,
    private readonly o: InventoryOptions = {},
  ) {}

  private max(id: string) {
    return this.items.get(id).stack;
  }

  /** Slots it may still grow by (0 for a fixed bag). */
  private get growth(): number {
    return Math.max(0, (this.o.maxSlots ?? 0) - this.slots.length);
  }

  /** Free slots, counting the ones a growing bag may still add. */
  get free(): number {
    return this.slots.reduce((n, s) => n + (s ? 0 : 1), 0) + this.growth;
  }

  /** Total quantity of an item. */
  count(id: string): number {
    return this.slots.reduce((n, s) => n + (s?.id === id ? s.qty : 0), 0);
  }

  /** Does `qty` of this item fit? */
  canAdd(id: string, qty = 1): boolean {
    if (!Number.isInteger(qty) || qty <= 0) return false;
    const max = this.max(id);
    let room = this.growth * max;
    for (const s of this.slots) room += s ? (s.id === id ? max - s.qty : 0) : max;
    return room >= qty && (!this.o.accept || this.o.accept(id, qty, this));
  }

  /** Adds items, topping up existing stacks first. */
  add(id: string, qty = 1): boolean {
    if (!this.canAdd(id, qty)) return false;
    const max = this.max(id);
    let left = qty;
    for (const s of this.slots) {
      if (!left) break;
      if (s && s.id === id && s.qty < max) {
        const n = Math.min(max - s.qty, left);
        s.qty += n;
        left -= n;
      }
    }
    for (let i = 0; i < this.slots.length && left; i++) {
      if (!this.slots[i]) {
        const n = Math.min(max, left);
        this.slots[i] = { uid: this.uid(), id, qty: n };
        left -= n;
      }
    }
    while (left) {
      const n = Math.min(max, left);
      this.slots.push({ uid: this.uid(), id, qty: n });
      left -= n;
    }
    return true;
  }

  /** Adds up a number per unit over the bag: total weight, total value… */
  sum(per: (def: ReturnType<ItemRegistry['get']>) => number): number {
    return this.slots.reduce((n, s) => n + (s ? per(this.items.get(s.id)) * s.qty : 0), 0);
  }

  /** Every stack (with its slot) that passes `keep`: a tab of quest items, all consumables… */
  list(keep: (stack: ItemStack, def: ReturnType<ItemRegistry['get']>) => boolean = () => true): { slot: number; stack: ItemStack }[] {
    const out: { slot: number; stack: ItemStack }[] = [];
    this.slots.forEach((s, slot) => {
      if (s && keep(s, this.items.get(s.id))) out.push({ slot, stack: s });
    });
    return out;
  }

  /**
   * Sorts the bag (by type, then id, by default), merging stacks of the same item and
   * moving everything to the front. Deterministic, so every peer gets the same order.
   */
  sort(compare?: (a: ItemStack, b: ItemStack) => number): void {
    const by = compare ?? ((a: ItemStack, b: ItemStack) => {
      const ta = this.items.get(a.id).type, tb = this.items.get(b.id).type;
      return ta < tb ? -1 : ta > tb ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    const merged: ItemStack[] = [];
    for (const s of this.slots.filter((x): x is ItemStack => x !== null).sort(by)) {
      let left = s.qty;
      const last = merged.at(-1);
      if (last && last.id === s.id) {
        const n = Math.min(this.max(s.id) - last.qty, left);
        last.qty += n;
        left -= n;
      }
      if (left) merged.push(left === s.qty ? s : { ...s, qty: left });
    }
    for (let i = 0; i < this.slots.length; i++) this.slots[i] = merged[i] ?? null;
  }

  /** Takes `qty` units from a specific slot. Returns what was taken or `null`. */
  takeAt(slot: number, qty = 1): ItemStack | null {
    const s = this.slots[slot];
    if (!s || !Number.isInteger(qty) || qty <= 0 || qty > s.qty) return null;
    if (qty === s.qty) {
      this.slots[slot] = null;
      return s;
    }
    s.qty -= qty;
    return { uid: this.uid(), id: s.id, qty };
  }

  /**
   * Moves every item to the front, keeping their order: after using the item in
   * slot 0 of a two-slot kart inventory, the one in slot 1 becomes the next.
   */
  compact(): void {
    const kept = this.slots.filter((s): s is ItemStack => s !== null);
    for (let i = 0; i < this.slots.length; i++) this.slots[i] = kept[i] ?? null;
  }

  /** Removes `qty` units of an item from wherever they are. */
  remove(id: string, qty = 1): boolean {
    if (!Number.isInteger(qty) || qty <= 0 || this.count(id) < qty) return false;
    let left = qty;
    for (let i = this.slots.length - 1; i >= 0 && left; i--) {
      const s = this.slots[i];
      if (s?.id !== id) continue;
      const n = Math.min(s.qty, left);
      s.qty -= n;
      left -= n;
      if (!s.qty) this.slots[i] = null;
    }
    return true;
  }

  /** Moves a slot onto another: swaps, or merges if both hold the same stackable item. */
  move(from: number, to: number): boolean {
    const a = this.slots[from], b = this.slots[to];
    if (from === to || a === undefined || b === undefined || !a) return false;
    if (b && b.id === a.id) {
      const n = Math.min(this.max(a.id) - b.qty, a.qty);
      if (n > 0) {
        b.qty += n;
        a.qty -= n;
        if (!a.qty) this.slots[from] = null;
        return true;
      }
    }
    this.slots[from] = b;
    this.slots[to] = a;
    return true;
  }

  /** Puts a whole stack in slot `at` if it is free, else in the first free slot (e.g. when unequipping). */
  put(stack: ItemStack, at?: number): boolean {
    if (this.o.accept && !this.o.accept(stack.id, stack.qty, this)) return false;
    const i = at !== undefined && at >= 0 && at < this.slots.length && this.slots[at] === null ? at : this.slots.indexOf(null);
    if (i < 0) {
      if (!this.growth) return false;
      this.slots.push(stack);
      return true;
    }
    this.slots[i] = stack;
    return true;
  }
}
