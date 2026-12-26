// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Rng } from '@mesh2play/core';
import { Inventory, QuestBook, SkillBook, attack, counterUid, createInventory, createItemRegistry, createQuestState, createSkillState } from '../src';

const items = createItemRegistry().load({
  gold: { type: 'currency', stack: 999_999 },
  rock: { type: 'junk', stack: 99, meta: { weight: 10 } },
  crown: { type: 'treasure', tags: ['unique'], meta: { weight: 5 } },
  letter: { type: 'paper', tags: ['quest'] },
  herb: { type: 'material', stack: 20 },
  potion: { type: 'potion', stack: 10, heal: { hp: 5 } },
});

describe('inventories shaped by the game', () => {
  it('"no limit": grows a slot at a time up to its cap', () => {
    const bag = new Inventory(createInventory(0), items, counterUid(), { maxSlots: 3 });
    expect(bag.free).toBe(3);
    expect(bag.add('herb', 45)).toBe(true);                // 20 + 20 + 5
    expect(bag.slots.length).toBe(3);
    expect(bag.add('letter')).toBe(false);
    expect(bag.add('herb', 15)).toBe(true);                 // tops up the last stack
    expect(bag.add('herb')).toBe(false);
    expect(bag.free).toBe(0);
  });
  it('your own rule: weight and unique items', () => {
    const bag = new Inventory(createInventory(10), items, counterUid(), {
      accept: (id, qty, inv) =>
        inv.sum((d) => Number(d.meta?.weight) || 0) + (Number(items.get(id).meta?.weight) || 0) * qty <= 50 &&
        !(items.get(id).tags?.includes('unique') && inv.count(id) + qty > 1),
    });
    expect(bag.add('rock', 4)).toBe(true);
    expect(bag.add('crown')).toBe(true);
    expect(bag.add('crown')).toBe(false);                   // unique
    expect(bag.add('rock')).toBe(false);                    // 45 + 10 > 50
    expect(bag.add('gold', 500_000)).toBe(true);            // weightless and stacks huge
    expect(bag.put({ uid: 'x', id: 'crown', qty: 1 })).toBe(false);
  });
  it('lists by tag and sorts deterministically, merging stacks', () => {
    const bag = new Inventory(createInventory(6), items, counterUid());
    bag.add('potion', 3); bag.add('letter'); bag.add('herb', 5);
    bag.slots[5] = { uid: 'z', id: 'potion', qty: 4 };
    expect(bag.list((_, d) => !!d.tags?.includes('quest')).map((e) => e.stack.id)).toEqual(['letter']);
    bag.sort();
    expect(bag.slots.map((s) => s && `${s.id}:${s.qty}`)).toEqual(['herb:5', 'letter:1', 'potion:7', null, null, null]);
  });
});

describe('your own conditions', () => {
  it('skills: no class or level needed, custom learn and cast checks', () => {
    const skills = new SkillBook<unknown>()
      .define({ id: 'dash', cooldown: 10, cast: () => {} })
      .define({ id: 'water_walk', canLearn: (w) => w.faction === 'tide', canCast: (c) => c.stance === 'calm', cast: () => {} });
    const st = createSkillState();
    expect(skills.learn(st, {}, 'dash')).toBeNull();
    expect(skills.cast(st, {}, 'dash', {}, 0)).toBeNull();
    expect(skills.learn(st, { faction: 'fire' }, 'water_walk')).toBe('requirement');
    expect(skills.learn(st, { faction: 'tide' }, 'water_walk')).toBeNull();
    expect(skills.cast(st, { stance: 'angry' }, 'water_walk', {}, 0)).toBe('requirement');
    expect(skills.cast(st, { stance: 'calm' }, 'water_walk', {}, 0)).toBeNull();
  });
  it('quests: custom acceptance, no level needed', () => {
    const q = new QuestBook().define({ id: 'night', canAccept: (w) => w.hour === 23, objectives: [{ event: 'see', target: 'owl' }] });
    const s = createQuestState();
    expect(q.accept(s, 'night', { hour: 12 }, 0)).toBe('requirement');
    expect(q.accept(s, 'night', { hour: 23 }, 0)).toBeNull();
  });
  it('combat: your own stat names for hitting and dodging', () => {
    const SHOT = { min: 'dmg', max: 'dmg', canMiss: true, hit: 'aim', dodge: 'evasion' };
    const hits = (evasion: number) => {
      const rng = new Rng(5);
      let n = 0;
      for (let i = 0; i < 200; i++) if (attack(rng, { dmg: 10, aim: 0 }, { evasion, agi: 0 }, { kind: SHOT, tuning: { minBp: 0 } }).hit) n++;
      return n;
    };
    expect(hits(20)).toBeLessThan(60);     // 15%: evasion counts, not agi
    expect(hits(0)).toBeGreaterThan(120);  // 75%
  });
});

describe('numbers that are not numbers', () => {
  it('NaN never corrupts experience or quest progress', async () => {
    const { ExpTable } = await import('../src');
    const t = new ExpTable([10, 20]);
    expect(t.gain(1, 5, Number.NaN)).toEqual({ level: 1, exp: 5, gained: 0 });
    const q = new QuestBook().define({ id: 'k', objectives: [{ event: 'kill', count: 2 }] });
    const s = createQuestState();
    q.accept(s, 'k', {}, 0);
    q.record(s, 'kill', undefined, Number.NaN);
    expect(s.active.k!.progress).toEqual([0]);
    expect(q.record(s, 'kill', undefined, 2)).toEqual(['k']);
  });
});
