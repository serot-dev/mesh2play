// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Rng } from '@mesh2play/core';
import { EffectBook, Inventory, counterUid, craft, craftable, createInventory, createItemRegistry, equipFromInventory, type EquipmentData } from '../src';

const items = createItemRegistry().load({
  ring: { type: 'ring', slot: 'ring1', slots: ['ring2'] },
  greatsword: { type: 'weapon', slot: 'weapon', blocks: ['offhand'] },
  sword: { type: 'weapon', slot: 'weapon' },
  shield: { type: 'shield', slot: 'offhand' },
  iron: { type: 'ore', stack: 50 }, wood: { type: 'wood', stack: 50 }, hammer: { type: 'tool' },
  bar: { type: 'bar', stack: 2 },
});
const who = { level: 10, cls: 'warrior' };
const bagOf = (n: number, ...ids: string[]) => { const b = new Inventory(createInventory(n), items, counterUid()); for (const id of ids) b.add(id); return b; };
const at = (b: Inventory, id: string) => b.slots.findIndex((s) => s?.id === id);

describe('equipment slots', () => {
  it('two rings go to two slots; `to` picks one', () => {
    const bag = bagOf(5, 'ring', 'ring', 'ring'); const eq: EquipmentData = {};
    equipFromInventory(items, who, bag, eq, at(bag, 'ring'));
    equipFromInventory(items, who, bag, eq, at(bag, 'ring'));
    expect(Object.keys(eq).sort()).toEqual(['ring1', 'ring2']);
    expect(equipFromInventory(items, who, bag, eq, at(bag, 'ring'), 'weapon')).toBe('not_equippable');
    expect(equipFromInventory(items, who, bag, eq, at(bag, 'ring'), 'ring2')).toBeNull();
    expect(bag.count('ring')).toBe(1);
  });
  it('a two-hander takes the shield off, and a shield takes the two-hander off', () => {
    const bag = bagOf(3, 'sword', 'shield', 'greatsword'); const eq: EquipmentData = {};
    equipFromInventory(items, who, bag, eq, at(bag, 'sword'));
    equipFromInventory(items, who, bag, eq, at(bag, 'shield'));
    expect(equipFromInventory(items, who, bag, eq, at(bag, 'greatsword'))).toBeNull();
    expect(eq.weapon?.id).toBe('greatsword'); expect(eq.offhand).toBeUndefined();
    expect(bag.count('sword') + bag.count('shield')).toBe(2);
    expect(equipFromInventory(items, who, bag, eq, at(bag, 'shield'))).toBeNull();
    expect(eq.weapon).toBeUndefined(); expect(bag.count('greatsword')).toBe(1);
  });
  it('all or nothing when the bag is full', () => {
    const bag = bagOf(1, 'sword'); const eq: EquipmentData = {};
    equipFromInventory(items, who, bag, eq, 0);
    bag.add('shield'); equipFromInventory(items, who, bag, eq, 0);
    bag.add('greatsword');
    const before = JSON.stringify([bag.slots, eq]);
    expect(equipFromInventory(items, who, bag, eq, 0)).toBe('inventory_full');
    expect(JSON.stringify([bag.slots, eq])).toBe(before);
  });
});

describe('status effects', () => {
  const fx = new EffectBook()
    .define({ id: 'stun', duration: 10, tags: ['stun', 'cc'], prevents: ['act'] })
    .define({ id: 'silence', duration: 10, tags: ['cc'], prevents: ['cast'] })
    .define({ id: 'root', duration: 10, prevents: ['move'] });
  it('prevent actions, respect immunity and are cleansed by tag', () => {
    const l: Parameters<typeof fx.apply>[0] = [];
    expect(fx.apply(l, 'stun', 0, 1, { immune: ['stun'] })).toBeNull();
    fx.apply(l, 'silence', 0); fx.apply(l, 'root', 0);
    expect([fx.prevents(l, 'cast'), fx.prevents(l, 'move'), fx.prevents(l, 'attack')]).toEqual([true, true, false]);
    fx.apply(l, 'stun', 0);
    expect(fx.prevents(l, 'attack')).toBe(true);
    expect(fx.remove(l, { tag: 'cc' })).toBe(2);
    expect(fx.prevents(l, 'attack')).toBe(false);
  });
});

describe('crafting', () => {
  const recipe = { needs: { iron: 3, wood: 1 }, gives: { sword: 1 }, tools: ['hammer'] };
  it('consumes and makes, or changes nothing', () => {
    const bag = bagOf(4); bag.add('iron', 7); bag.add('wood', 2);
    expect(craft(bag, recipe)).toBe('no_tool');
    bag.add('hammer');
    expect(craftable(bag, recipe)).toBe(2);
    expect(craft(bag, recipe)).toBeNull();
    expect([bag.count('iron'), bag.count('wood'), bag.count('sword'), bag.count('hammer')]).toEqual([4, 1, 1, 1]);
    expect(craft(bag, { ...recipe, reqLevel: 5 }, { level: 1 })).toBe('req_level');
    expect(craft(bag, { needs: { iron: 9 }, gives: { sword: 1 } })).toBe('missing');
  });
  it('no room puts everything back', () => {
    const bag = bagOf(2); bag.add('iron', 4); bag.add('hammer');
    const before = JSON.stringify(bag.slots);
    expect(craft(bag, { needs: { iron: 2 }, gives: { bar: 6 } })).toBe('no_room');
    expect(JSON.stringify(bag.slots)).toBe(before);
  });
  it('a failed chance uses the materials; chance needs an rng', () => {
    const bag = bagOf(4); bag.add('iron', 50);
    expect(craft(bag, { needs: { iron: 1 }, gives: { bar: 1 }, chanceBp: 5000 })).toBe('invalid');
    expect(bag.count('iron')).toBe(50);
    const rng = new Rng(3); let made = 0, failed = 0;
    for (let i = 0; i < 40; i++) { const r = craft(bag, { needs: { iron: 1 }, gives: { iron: 0, bar: 1 }, chanceBp: 5000 }, { rng }); if (r === 'failed') failed++; else if (!r) { made++; bag.remove('bar'); } }
    expect(made + failed).toBe(40); expect(made).toBeGreaterThan(5); expect(failed).toBeGreaterThan(5);
    expect(bag.count('iron')).toBe(10);
  });  it('a NaN or negative amount makes the recipe invalid, never free', () => {
    const bag = bagOf(4); bag.add('wood', 1);
    expect(craft(bag, { needs: { iron: Number.NaN }, gives: { sword: 1 } })).toBe('invalid');
    expect(craft(bag, { needs: { iron: -3 }, gives: { sword: 1 } })).toBe('invalid');
    expect(bag.count('sword')).toBe(0);
  });
});

describe('equipment with a bag that has its own rule', () => {
  it('never loses an item the bag refuses when it comes off', () => {
    const its = createItemRegistry().load({
      heavy_armor: { type: 'armor', slot: 'body', meta: { weight: 50 } },
      light_armor: { type: 'armor', slot: 'body', meta: { weight: 1 } },
    });
    const bag = new Inventory(createInventory(5), its, counterUid(), {
      accept: (id, qty, inv) => inv.sum((d) => Number(d.meta?.weight) || 0) + (Number(its.get(id).meta?.weight) || 0) * qty <= 20,
    });
    const eq: EquipmentData = { body: { uid: 'h', id: 'heavy_armor', qty: 1 } };
    bag.add('light_armor');
    const before = JSON.stringify([bag.slots, eq]);
    expect(equipFromInventory(its, {}, bag, eq, 0)).toBe('inventory_full'); // the heavy armor would not fit
    expect(JSON.stringify([bag.slots, eq])).toBe(before);
  });
});
