// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Rng } from '@mesh2play/core';
import {
  attack, damageType, PHYSICAL, SkillBook, createSkillState, applyModifiers, useItem, createInventory, Inventory, counterUid,
  createItemRegistry, QuestBook, createQuestState, EventCalendar, canHarm, type Combatant,
} from '../src';

describe('damage types', () => {
  it('resistance in basis points, capped; weakness at most double', () => {
    const FIRE = damageType('fire');
    const hit = (res: number) => attack(new Rng(1), { fireMin: 100, fireMax: 100 }, { fireRes: res }, { kind: FIRE });
    expect(hit(0)).toEqual({ hit: true, damage: 100, critical: false });
    expect(hit(2500)).toMatchObject({ damage: 75 });
    expect(hit(50000)).toMatchObject({ damage: 0 });
    expect(hit(-50000)).toMatchObject({ damage: 200 });
  });
  it('reads own stats only', () => {
    const r = attack(new Rng(2), { dcMin: 9, dcMax: 9, acc: 1000 }, { constructor: 5 } as never, { kind: PHYSICAL });
    expect(r).toEqual({ hit: true, damage: 9, critical: false });
  });
});

describe('passive skills', () => {
  it('give modifiers while known, scale with level, cannot be cast', () => {
    const skills = new SkillBook<unknown>().define({ id: 'tough', passive: (l) => [{ stat: 'hp', bp: 1000 * (l + 1) }], trainingTable: [10] });
    const st = createSkillState();
    expect(skills.passives(st)).toEqual([]);
    skills.learn(st, { cls: 'any', level: 1 }, 'tough');
    expect(applyModifiers({ hp: 100 }, skills.passives(st)).hp).toBe(110);
    skills.train(st, 'tough', 10);
    expect(applyModifiers({ hp: 100 }, skills.passives(st)).hp).toBe(120);
    expect(skills.cast(st, { cls: 'any', level: 1, resource: 9 }, 'tough', {}, 0)).toBe('passive');
    expect(() => new SkillBook().define({ id: 'nothing' })).toThrow();
  });
});

describe('consumables', () => {
  it('removes one, heals to the maximum, returns the effect; nothing on error', () => {
    const items = createItemRegistry();
    items.load({ potion: { type: 'potion', stack: 10, heal: { hp: 50 }, effect: 'regen' }, sword: { type: 'weapon', slot: 'weapon' } });
    const bag = new Inventory(createInventory(4), items, counterUid());
    bag.add('potion', 2); bag.add('sword');
    const hero = { hp: 80, maxHp: 100 };
    expect(useItem(bag, items.get('potion'), hero)).toEqual({ ok: true, effect: 'regen' });
    expect(hero.hp).toBe(100);
    expect(bag.count('potion')).toBe(1);
    expect(useItem(bag, items.get('sword'), hero)).toEqual({ ok: false, error: 'not_consumable' });
    useItem(bag, items.get('potion'), hero);
    expect(useItem(bag, items.get('potion'), hero)).toEqual({ ok: false, error: 'not_owned' });
  });
});

describe('quests', () => {
  const book = new QuestBook()
    .define({ id: 'wolves', objectives: [{ event: 'kill', target: 'wolf', count: 3 }, { event: 'talk', target: 'smith' }] })
    .define({ id: 'next', requires: ['wolves'], reqLevel: 5, objectives: [{ event: 'reach', target: 'cave' }] })
    .define({ id: 'daily', repeatable: true, timeLimit: 100, objectives: [{ event: 'win' }] });
  it('counts, caps, finishes once, checks requirements and repeats', () => {
    const s = createQuestState();
    expect(book.accept(s, 'next', { level: 9 }, 0)).toBe('requires');
    expect(book.accept(s, 'wolves', { level: 1 }, 0)).toBeNull();
    expect(book.accept(s, 'wolves', { level: 1 }, 0)).toBe('already_active');
    expect(book.record(s, 'kill', 'boar', 9)).toEqual([]);
    expect(book.record(s, 'kill', 'wolf', 9)).toEqual([]);
    expect(book.complete(s, 'wolves', 1)).toBe('not_finished');
    expect(book.record(s, 'talk', 'smith')).toEqual(['wolves']);
    expect(s.active.wolves!.progress).toEqual([3, 1]);
    expect(book.complete(s, 'wolves', 2)).toBeNull();
    expect(book.complete(s, 'wolves', 2)).toBe('not_active');
    expect(book.accept(s, 'wolves', { level: 1 }, 3)).toBe('already_done');
    expect(book.accept(s, 'next', { level: 4 }, 3)).toBe('req_level');
    expect(book.accept(s, 'next', { level: 5 }, 3)).toBeNull();
  });
  it('timed quests expire', () => {
    const s = createQuestState();
    book.accept(s, 'daily', { level: 1 }, 0);
    expect(book.record(s, 'win', undefined, 1, 101)).toEqual([]);
    book.record(s, 'win', undefined, 1, 50);
    expect(book.complete(s, 'daily', 101)).toBe('expired');
    expect(book.complete(s, 'daily', 100)).toBeNull();
    expect(book.accept(s, 'daily', { level: 1 }, 200)).toBeNull();
    expect(Object.hasOwn(s.done, 'toString')).toBe(false);
    expect(book.accept(s, 'toString', { level: 1 }, 0)).toBe('unknown_quest');
  });
});

describe('event calendar', () => {
  const H = 3_600_000;
  const cal = new EventCalendar([
    { id: 'boss', start: 10 * H, duration: H / 2, every: 2 * H, until: 20 * H },
    { id: 'fest', start: 100 * H, duration: 48 * H },
  ]);
  it('one-offs, repeats, ends and next', () => {
    expect(cal.isOn('boss', 9 * H)).toBe(false);
    expect(cal.occurrence('boss', 12 * H + 1)).toMatchObject({ startedAt: 12 * H, endsAt: 12.5 * H });
    expect(cal.isOn('boss', 12.5 * H)).toBe(false);
    expect(cal.isOn('boss', 20 * H)).toBe(false);
    expect(cal.next('boss', 12.2 * H)).toBe(14 * H);
    expect(cal.next('boss', 18.5 * H)).toBeUndefined();
    expect(cal.active(101 * H).map((e) => e.def.id)).toEqual(['fest']);
    expect(cal.next('fest', 0)).toBe(100 * H);
    expect(cal.next('fest', 101 * H)).toBeUndefined();
  });
});

describe('PvP zones', () => {
  const p = (id: string, x: Partial<Combatant> = {}): Combatant => ({ id, kind: 'player', level: 30, ...x });
  const wolf: Combatant = { id: 'w', kind: 'npc' };
  it('safe, pve, pvp, arena, parties, wars, duels, flags and protection', () => {
    expect(canHarm(p('a'), wolf, 'safe')).toBe(false);
    expect(canHarm(p('a'), wolf, 'pve')).toBe(true);
    expect(canHarm(wolf, p('a'), 'pve')).toBe(true);
    expect(canHarm(p('a'), p('b'), 'pve')).toBe(false);
    expect(canHarm(p('a'), p('b'), 'pvp')).toBe(true);
    expect(canHarm(p('a'), p('a'), 'arena')).toBe(false);
    expect(canHarm(p('a', { party: 'x' }), p('b', { party: 'x' }), 'pvp')).toBe(false);
    expect(canHarm(p('a', { party: 'x' }), p('b', { party: 'x' }), 'pvp', { friendlyFire: true })).toBe(true);
    expect(canHarm(p('a', { guild: 'red' }), p('b', { guild: 'blue' }), 'pve', { wars: [['blue', 'red']] })).toBe(true);
    expect(canHarm(p('a'), p('b'), 'pve', { duels: [['b', 'a']] })).toBe(true);
    expect(canHarm(p('a'), p('b'), 'safe', { duels: [['b', 'a']] })).toBe(false);
    expect(canHarm(p('a', { pvpFlag: true }), p('b'), 'pvp', { pvpNeedsFlag: true })).toBe(false);
    expect(canHarm(p('a', { pvpFlag: true }), p('b', { pvpFlag: true }), 'pvp', { pvpNeedsFlag: true })).toBe(true);
    expect(canHarm(p('a'), p('b', { level: 5 }), 'pvp', { protectBelow: 10 })).toBe(false);
    expect(canHarm(p('a'), p('b', { level: 5 }), 'arena', { protectBelow: 10 })).toBe(true);
  });
});

describe('EventCalendar definitions', () => {
  it('refuses a start or end that is not a number, instead of an event that never happens', () => {
    expect(() => new EventCalendar([{ id: 'x', start: Number.NaN, duration: 10 }])).toThrow(/start/);
    expect(() => new EventCalendar([{ id: 'y', start: 0, duration: 10, until: Number.NaN }])).toThrow(/until/);
  });
});
