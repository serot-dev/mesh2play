// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Rng } from '@mesh2play/core';
import { Inventory, checkLoadout, counterUid, createInventory, createItemRegistry, equipItem, equipmentStats, useItem, type EquipmentData } from '..';
import { rollDrops, type DropTable } from '@mesh2play/core';

// The same pieces as an RPG, shaped as a kart racer: the "equipment" is the kart, the "bag" is two item slots.
const parts = createItemRegistry().load({
  rookie: { type: 'driver', slot: 'driver', stats: { speed: 3, accel: 3, weight: 3 } },
  bowser: { type: 'driver', slot: 'driver', stats: { speed: 5, accel: 1, weight: 5 } },
  tube_frame: { type: 'body', slot: 'body', stats: { speed: 1, accel: 3, handling: 2 } },
  slick: { type: 'wheels', slot: 'wheels', stats: { speed: 2, handling: -1 } },
  glider: { type: 'glider', slot: 'glider', stats: { air: 2 } },
});
const pickups = createItemRegistry().load({
  banana: { type: 'pickup', consumable: true },
  mushroom: { type: 'pickup', consumable: true, effect: 'boost' },
  triple_shell: { type: 'pickup', consumable: true, stack: 3 },
});
const boxByPlace = (place: number): DropTable => [
  { chance: 10000, oneOf: place <= 2
    ? [{ item: 'banana', weight: 5 }, { item: 'triple_shell', weight: 1, qty: 3 }]
    : [{ item: 'mushroom', weight: 4 }, { item: 'triple_shell', weight: 2, qty: 3 }] },
];

describe('a kart racer from the same pieces', () => {
  it('builds a kart from parts, sums its stats and checks a peer’s kart', () => {
    const kart: EquipmentData = {};
    for (const id of ['rookie', 'tube_frame', 'slick', 'glider']) equipItem(parts, {}, kart, { uid: `p1-${id}`, id, qty: 1 });
    expect(equipmentStats(parts, kart)).toEqual({ speed: 6, accel: 6, weight: 3, handling: 1, air: 2 });
    const swap = equipItem(parts, {}, kart, { uid: 'p1-bowser', id: 'bowser', qty: 1 });
    expect(swap.ok && swap.removed.map((r) => r.id)).toEqual(['rookie']);
    const required = ['driver', 'body', 'wheels', 'glider'];
    expect(checkLoadout(parts, {}, kart, { required, owns: () => true })).toEqual([]);
    // What a cheating peer might announce: wheels in the glider slot, a part they do not own, no body.
    const bad: EquipmentData = { driver: { uid: 'x', id: 'rookie', qty: 1 }, glider: { uid: 'y', id: 'slick', qty: 1 } };
    expect(checkLoadout(parts, {}, bad, { required, owns: (id) => id !== 'rookie' })).toEqual([
      'driver: rookie not owned', 'glider: slick does not go there', 'body: empty', 'wheels: empty',
    ]);
  });

  it('two item slots: pick up while there is room, use the front one, the next moves up', () => {
    const rng = new Rng(42);
    const held = new Inventory(createInventory(2), pickups, counterUid('p1-'));
    const pick = (place: number) => {
      if (held.free === 0) return false;                     // full: drive through the box
      const [d] = rollDrops(boxByPlace(place), rng);
      return held.add(d!.item, d!.qty);
    };
    expect(pick(1)).toBe(true);
    expect(pick(8)).toBe(true);
    expect(pick(3)).toBe(false);
    const first = held.slots[0]!.id;
    const r = useItem(held, pickups.get(first), undefined, { slot: 0 });
    expect(r.ok).toBe(true);
    if (held.slots[0] === null) held.compact();
    expect(held.slots[0]).not.toBeNull();
    // A triple shell is three uses of one slot.
    const shells = new Inventory(createInventory(2), pickups, counterUid('p2-'));
    shells.add('triple_shell', 3);
    for (let i = 0; i < 3; i++) expect(useItem(shells, pickups.get('triple_shell'), undefined, { slot: 0 }).ok).toBe(true);
    expect(shells.slots).toEqual([null, null]);
    expect(useItem(shells, pickups.get('triple_shell'), undefined, { slot: 0 })).toEqual({ ok: false, error: 'not_owned' });
    const one = new Inventory(createInventory(2), pickups, counterUid('p3-'));
    one.add('mushroom');
    expect(useItem(one, pickups.get('mushroom'), undefined, { slot: 1 })).toEqual({ ok: false, error: 'not_owned' }); // only that slot
    expect(useItem(one, pickups.get('mushroom'), undefined, { slot: 0 })).toEqual({ ok: true, effect: 'boost' });
  });
});
