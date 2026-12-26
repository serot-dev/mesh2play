// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Rng, canonicalJson } from '@mesh2play/core';
import { DropTableSchema, EffectBook, ExpTable, Inventory, MAGIC, SkillBook, applyModifiers, attack, counterUid, distributeLoot, lootGrants, createInventory, createItemRegistry, createSkillState, equipFromInventory, equipmentStats, hitChanceBp, sumStats, rollDrops, statsAtLevel, unequipToInventory, type ActiveEffect, type EquipmentData } from '@mesh2play/game';

const items = createItemRegistry().load({
  potion: { type: 'potion', stack: 10, heal: { hp: 40 } },
  sword: { type: 'weapon', slot: 'weapon', stats: { dcMin: 1, dcMax: 3 } },
  axe: { type: 'weapon', slot: 'weapon', reqLevel: 10, reqClass: ['warrior'], stats: { dcMax: 9 } },
});

describe('Registry', () => {
  it('validates and rejects bad data', () => {
    expect(() => createItemRegistry().define('x', { type: 'potion', stack: 0 })).toThrow(/stack/);
    expect(() => items.define('potion', { type: 'potion' })).toThrow(/Duplicate/);
    expect(items.get('potion').stack).toBe(10);
    expect(items.get('sword').stack).toBe(1); // default value
  });
});

describe('stats', () => {
  it('statsAtLevel uses hundredths', () => {
    expect(statsAtLevel({ hp: 40 }, { hp: 950 }, 10)).toEqual({ hp: 125 });
  });
  it('applyModifiers: flat first, then percentages', () => {
    expect(applyModifiers({ hp: 100 }, [{ stat: 'hp', bp: 1000 }, { stat: 'hp', flat: 50 }])).toEqual({ hp: 165 });
  });
});

describe('Inventory', () => {
  const make = (size = 3) => new Inventory(createInventory(size), items, counterUid());

  it('stacks and respects the maximum', () => {
    const inv = make();
    expect(inv.add('potion', 25)).toBe(true);
    expect(inv.slots.map((s) => s?.qty)).toEqual([10, 10, 5]);
    expect(inv.add('potion', 6)).toBe(false); // all or nothing
    expect(inv.count('potion')).toBe(25);
  });
  it('remove and takeAt reject invalid quantities', () => {
    const inv = make();
    inv.add('potion', 5);
    expect(inv.remove('potion', 6)).toBe(false);
    expect(inv.remove('potion', -1)).toBe(false);
    expect(inv.takeAt(0, 2)?.qty).toBe(2);
    expect(inv.count('potion')).toBe(3);
  });
  it('move merges stacks of the same item', () => {
    const inv = make();
    inv.slots[0] = { uid: 'a', id: 'potion', qty: 8 };
    inv.slots[2] = { uid: 'b', id: 'potion', qty: 3 };
    expect(inv.move(2, 0)).toBe(true);
    expect(inv.slots[0]!.qty).toBe(10);
    expect(inv.slots[2]!.qty).toBe(1);
  });
});

describe('equipment', () => {
  it('equips, swaps and checks requirements', () => {
    const inv = new Inventory(createInventory(4), items, counterUid());
    inv.add('sword');
    inv.add('axe');
    const eq: EquipmentData = {};
    expect(equipFromInventory(items, { level: 1, cls: 'warrior' }, inv, eq, 1)).toBe('req_level');
    expect(equipFromInventory(items, { level: 10, cls: 'wizard' }, inv, eq, 1)).toBe('req_class');
    expect(equipFromInventory(items, { level: 1, cls: 'warrior' }, inv, eq, 0)).toBeNull();
    expect(equipmentStats(items, eq)).toEqual({ dcMin: 1, dcMax: 3 });
    expect(equipFromInventory(items, { level: 10, cls: 'warrior' }, inv, eq, 1)).toBeNull();
    expect(inv.slots[1]?.id).toBe('sword'); // swapped
    expect(unequipToInventory(inv, eq, 'weapon')).toBeNull();
    expect(eq.weapon).toBeUndefined();
  });
});

describe('combat', () => {
  it('is deterministic', () => {
    const a = { dcMin: 5, dcMax: 10, acc: 10 }, d = { acMin: 0, acMax: 2, agi: 5 };
    const r1 = new Rng(1), r2 = new Rng(1);
    for (let i = 0; i < 200; i++) expect(attack(r1, a, d)).toEqual(attack(r2, a, d));
  });
  it('magic never misses', () => {
    const r = new Rng(2);
    for (let i = 0; i < 100; i++) expect(attack(r, { mcMin: 3, mcMax: 5 }, { agi: 999 }, { kind: MAGIC }).hit).toBe(true);
  });
  it('hitChanceBp is bounded', () => {
    expect(hitChanceBp(0, 1000)).toBe(2000);
    expect(hitChanceBp(1000, 0)).toBe(9800);
  });
});

describe('drops', () => {
  const table = DropTableSchema.parse([
    { item: 'gold', chance: 10000, min: 5, max: 9 },
    { chance: 10000, oneOf: [{ item: 'ring', weight: 1 }, { item: 'necklace', weight: 1 }] },
    { item: 'never', chance: 0 },
  ]);
  it('respects chances and quantities', () => {
    const d = rollDrops(table, new Rng(4));
    expect(d).toHaveLength(2);
    expect(d[0]!.qty).toBeGreaterThanOrEqual(5);
    expect(['ring', 'necklace']).toContain(d[1]!.item);
  });
  it('is reproducible', () => {
    expect(rollDrops(table, new Rng(8))).toEqual(rollDrops(table, new Rng(8)));
  });
});

describe('ExpTable', () => {
  const t = new ExpTable([100, 200, 400]);
  it('levels up several times at once', () => {
    expect(t.gain(1, 50, 300)).toEqual({ level: 3, exp: 50, gained: 2 });
  });
  it('stops at max level', () => {
    expect(t.gain(3, 0, 99999)).toEqual({ level: 4, exp: 0, gained: 1 });
  });
  it('curve produces increasing integers', () => {
    const c = ExpTable.curve(10);
    expect(c.maxLevel).toBe(10);
    expect(c.toNext(2)).toBeGreaterThan(c.toNext(1));
  });
});

describe('EffectBook', () => {
  type Ctx = { hp: number };
  const book = new EffectBook<Ctx>()
    .define({ id: 'poison', duration: 100, period: 20, stacking: 'stack', maxStacks: 3, tags: ['dot'],
      onPeriodic: (ctx, e) => { ctx.hp -= 2 * e.stacks; } })
    .define({ id: 'haste', duration: 50, modifiers: [{ stat: 'speed', bp: 3000 }] })
    .define({ id: 'shield', duration: 50, stacking: 'ignore' });

  it('ticks periodic effects, stacks and expires', () => {
    const list: ActiveEffect[] = [];
    const ctx = { hp: 100 };
    book.apply(list, 'poison', 0, 7);
    book.apply(list, 'poison', 0, 7);
    expect(list[0]!.stacks).toBe(2);
    for (let t = 0; t <= 100; t++) book.update(list, t, ctx);
    expect(ctx.hp).toBe(100 - 5 * 4); // ticks 20,40,60,80,100 × 2 stacks × 2
    expect(list).toHaveLength(0);
    expect(() => canonicalJson(list)).not.toThrow();
  });
  it('gives modifiers, ignores and cleanses by tag', () => {
    const list: ActiveEffect[] = [];
    book.apply(list, 'haste', 0);
    expect(applyModifiers({ speed: 100 }, book.modifiers(list))).toEqual({ speed: 130 });
    book.apply(list, 'shield', 0);
    expect(book.apply(list, 'shield', 5)).toBeNull();
    book.apply(list, 'poison', 0);
    expect(book.hasTag(list, 'dot')).toBe(true);
    expect(book.remove(list, { tag: 'dot' })).toBe(1);
    expect(() => canonicalJson(list)).not.toThrow();
  });
});

describe('SkillBook', () => {
  type Ctx = { log: string[] };
  const skills = new SkillBook<Ctx>().define({
    id: 'slash', classes: ['warrior'], reqLevel: 2, cost: 5, cooldown: 10, globalCooldown: 2, range: 1, target: 'enemy',
    trainingTable: [10, 20],
    cast: (ctx, lvl) => ctx.log.push(`slash${lvl}`),
  });

  it('learns with requirements and casts with every check', () => {
    const st = createSkillState();
    expect(skills.learn(st, { cls: 'wizard', level: 5 }, 'slash')).toBe('wrong_class');
    expect(skills.learn(st, { cls: 'warrior', level: 1 }, 'slash')).toBe('req_level');
    expect(skills.learn(st, { cls: 'warrior', level: 2 }, 'slash')).toBeNull();
    const ctx = { log: [] as string[] };
    const caster = { cls: 'warrior', level: 2, resource: 10, targetDistance: 1 };
    expect(skills.cast(st, { ...caster, resource: 1 }, 'slash', ctx, 0)).toBe('no_resource');
    expect(skills.cast(st, { ...caster, targetDistance: 3 }, 'slash', ctx, 0)).toBe('out_of_range');
    expect(skills.cast(st, caster, 'slash', ctx, 0)).toBeNull();
    expect(skills.cast(st, caster, 'slash', ctx, 5)).toBe('cooldown');
    expect(skills.cast(st, caster, 'slash', ctx, 10)).toBeNull();
    expect(ctx.log).toEqual(['slash0', 'slash0']);
  });
  it('trains through levels', () => {
    const st = createSkillState();
    skills.learn(st, { cls: 'warrior', level: 5 }, 'slash');
    expect(skills.train(st, 'slash', 35)).toBe(2);
    expect(st.known.slash).toEqual({ level: 2, exp: 0 });
  });
});

describe('distributeLoot', () => {
  const T = (t: unknown) => DropTableSchema.parse(t);
  const raid = [
    { id: 'ana', contribution: 6000, need: ['crown'] },
    { id: 'bob', contribution: 3000 },
    { id: 'cai', contribution: 900 },
    { id: 'dee', contribution: 100 }, // 1% of the damage
  ];
  const gold = T([{ item: 'gold', chance: 10000, min: 50, max: 80 }]);
  const crown = T([{ item: 'crown', chance: 10000 }]);

  it('personal: every eligible player rolls their own loot', () => {
    const r = distributeLoot({ id: 'boss:1:k1', seed: 'beacon-1', participants: raid, personal: gold });
    expect(r.awards.map((a) => a.player)).toEqual(['ana', 'bob', 'cai', 'dee']);
    expect(new Set(r.awards.map((a) => a.qty)).size).toBeGreaterThan(1); // independent rolls
    expect(r.awards.every((a) => a.from === 'personal' && a.qty >= 50 && a.qty <= 80)).toBe(true);
  });

  it('shared: one item for the whole group, one owner', () => {
    const r = distributeLoot({ id: 'boss:1:k1', seed: 'beacon-1', participants: raid, shared: crown });
    expect(r.awards).toHaveLength(1);
    expect(r.awards[0]!.uid).toBe('boss:1:k1:s:0');
  });

  it('mixed: gold for everyone, one rare item for one player, the same on every judge', () => {
    const plan = { id: 'boss:1:k2', seed: 'beacon-2', participants: raid, personal: gold, shared: crown, assign: 'contribution' as const, minShareBp: 500 };
    const a = distributeLoot(plan);
    const b = distributeLoot({ ...plan, participants: [...raid].reverse() }); // order does not matter
    expect(a).toEqual(b);
    expect(a.eligible).toEqual(['ana', 'bob', 'cai']); // dee did 1% < 5%
    expect(a.awards.filter((x) => x.from === 'personal')).toHaveLength(3);
    expect(a.awards.filter((x) => x.item === 'crown')).toHaveLength(1);
    expect(new Set(a.awards.map((x) => x.uid)).size).toBe(a.awards.length); // uids unique
  });

  it('contribution-weighted, random and need/greed assignments are fair over many kills', () => {
    const count = (assign: 'contribution' | 'random' | 'need-greed') => {
      const won: Record<string, number> = {};
      for (let k = 0; k < 4000; k++) {
        const r = distributeLoot({ id: `b:${k}`, seed: 'season-1', participants: raid, shared: crown, assign });
        won[r.awards[0]!.player] = (won[r.awards[0]!.player] ?? 0) + 1;
      }
      return won;
    };
    const c = count('contribution');
    expect(c.ana! / 4000).toBeCloseTo(0.6, 1);
    expect(c.bob! / 4000).toBeCloseTo(0.3, 1);
    const r = count('random');
    for (const p of ['ana', 'bob', 'cai', 'dee']) expect(r[p]! / 4000).toBeCloseTo(0.25, 1);
    expect(count('need-greed')).toEqual({ ana: 4000 }); // only ana needs the crown
  });

  it('round-robin, leader, free and split', () => {
    const three = T([{ item: 'gem', chance: 10000 }, { item: 'gem', chance: 10000 }, { item: 'gem', chance: 10000 }]);
    const rr = distributeLoot({ id: 'b:rr', seed: 1, participants: raid, shared: three, assign: 'round-robin', cursor: 2 });
    expect(rr.awards.map((a) => a.player)).toEqual(['cai', 'dee', 'ana']);
    expect(rr.cursor).toBe(5);
    expect(distributeLoot({ id: 'b:l', seed: 1, participants: raid, shared: three, assign: 'leader', leader: 'bob' }).awards.every((a) => a.player === 'bob')).toBe(true);
    const free = distributeLoot({ id: 'b:f', seed: 1, participants: raid, shared: three, assign: 'free' });
    expect(free.awards).toEqual([]);
    expect(free.ground.map((g) => g.uid)).toEqual(['b:f:s:0', 'b:f:s:1', 'b:f:s:2']);
    const pot = distributeLoot({ id: 'b:s', seed: 1, participants: raid, shared: T([{ item: 'gold', chance: 10000, min: 103, max: 103 }]), split: ['gold'] });
    expect(pot.awards.reduce((n, a) => n + a.qty, 0)).toBe(103);
    expect(pot.awards.map((a) => a.qty).sort()).toEqual([25, 26, 26, 26]);
  });

  it('turns awards into grant data with deterministic uids, and refuses bad input', () => {
    const r = distributeLoot({ id: 'boss:1:k3', seed: 'x', participants: raid.slice(0, 2), personal: gold, shared: T([{ item: 'potion', chance: 10000, min: 2, max: 2 }]) });
    const grants = lootGrants(r, { currencies: ['gold'], kindOf: (i) => `item.${i}` });
    expect(grants.map((g) => g.player)).toEqual(['ana', 'bob']);
    expect(grants.every((g) => (g.data.add?.gold ?? 0) >= 50)).toBe(true);
    const potions = grants.flatMap((g) => g.data.items ?? []);
    expect(potions.map((p) => p.uid)).toEqual(['boss:1:k3:s:0:0', 'boss:1:k3:s:0:1']);
    expect(potions.every((p) => p.kind === 'item.potion' && /^[\w.:-]{1,128}$/.test(p.uid))).toBe(true);
    expect(() => distributeLoot({ id: 'a', seed: 1, participants: [{ id: 'x' }, { id: 'x' }] })).toThrow(/twice/);
    expect(() => distributeLoot({ id: 'a', seed: 1, participants: [{ id: 'x', contribution: NaN }] })).toThrow(/finite/);
    expect(() => distributeLoot({ id: 'bad id', seed: 1, participants: [] })).toThrow(/id/);
    expect(distributeLoot({ id: 'a', seed: 1, participants: [], shared: crown }).awards).toEqual([]);
  });
});

describe('loot on the ground', () => {
  const raid = [{ id: 'ana', contribution: 500 }, { id: 'ben', contribution: 300 }, { id: 'cai', contribution: 200 }];
  const sure = DropTableSchema.parse([{ item: 'gem', chance: 10000 }]);
  it('personal drops on the ground are private and reserved; shared ones are visible to all, reserved for the owner', async () => {
    const { canSee, canPickUp, pickedUp } = await import('../src/rules/loot');
    const r = distributeLoot({ id: 'b:g1', seed: 's', participants: raid, personal: sure, shared: sure, assign: 'last-hit', lastHit: 'cai', onGround: true });
    expect(r.awards).toEqual([]);
    const mine = r.ground.filter((d) => d.from === 'personal');
    expect(mine.map((d) => d.owner)).toEqual(['ana', 'ben', 'cai']);
    for (const d of mine) for (const p of raid) {
      expect(canSee(d, p.id)).toBe(d.owner === p.id);
      expect(canPickUp(d, p.id)).toBe(d.owner === p.id);
    }
    const boss = r.ground.find((d) => d.from === 'shared')!;
    expect(boss.owner).toBe('cai'); // the killing blow
    expect(raid.every((p) => canSee(boss, p.id))).toBe(true);
    expect(raid.filter((p) => canPickUp(boss, p.id)).map((p) => p.id)).toEqual(['cai']);
    expect(pickedUp(boss, 'cai')).toEqual({ player: 'cai', item: 'gem', qty: 1, uid: boss.uid, from: 'shared' });
  });

  it("'top' gives the shared items to the highest contribution; 'last-hit' falls back to random if that player is not eligible", () => {
    expect(distributeLoot({ id: 'b:t', seed: 's', participants: raid, shared: sure, assign: 'top' }).awards[0]!.player).toBe('ana');
    const r = distributeLoot({ id: 'b:l', seed: 's', participants: raid, shared: sure, assign: 'last-hit', lastHit: 'cai', minShareBp: 2500 });
    expect(['ana', 'ben']).toContain(r.awards[0]!.player);
  });

  it('a 50% chance: personal drops appear for about half the players, a shared drop in about half the kills', () => {
    const half = DropTableSchema.parse([{ item: 'gem', chance: 5000 }]);
    let personal = 0, shared = 0;
    for (let k = 0; k < 2000; k++) {
      const r = distributeLoot({ id: `b:${k}`, seed: 'season', participants: raid, personal: half, shared: half, onGround: true });
      personal += r.ground.filter((d) => d.from === 'personal').length;
      shared += r.ground.some((d) => d.from === 'shared') ? 1 : 0;
    }
    expect(personal / 6000).toBeGreaterThan(0.47);
    expect(personal / 6000).toBeLessThan(0.53);
    expect(shared / 2000).toBeGreaterThan(0.46);
    expect(shared / 2000).toBeLessThan(0.54);
  });
});

describe('loot with your own conditions', () => {
  type Hero = { id: string; contribution: number; team?: string; usedKey?: boolean };
  const heroes: Hero[] = [
    { id: 'ana', contribution: 400, team: 'red' },
    { id: 'ben', contribution: 300, team: 'red', usedKey: true },
    { id: 'cai', contribution: 300 }, // playing alone
  ];
  const sure = (item: string) => DropTableSchema.parse([{ item, chance: 10000 }]);

  it('a shared item goes to whoever your rule says, and everyone sees it on the ground', async () => {
    const { canSee, canPickUp } = await import('../src/rules/loot');
    const plan = {
      id: 'vault:1', seed: 's', participants: heroes, shared: sure('relic'), onGround: true,
      assign: (_item: string, eligible: readonly Hero[]) => eligible.find((p) => p.usedKey)?.id, // whoever opened the vault
    };
    const r = distributeLoot(plan);
    const relic = r.ground[0]!;
    expect(relic.owner).toBe('ben');
    expect(heroes.every((p) => canSee(relic, p.id))).toBe(true);
    expect(heroes.filter((p) => canPickUp(relic, p.id)).map((p) => p.id)).toEqual(['ben']);
    expect(distributeLoot({ ...plan, participants: [...heroes].reverse() })).toEqual(r); // order does not matter
    // Nobody met the condition: the item is free for whoever picks it up.
    expect(distributeLoot({ ...plan, participants: heroes.map((h) => ({ ...h, usedKey: false })) }).ground[0]!.owner).toBeUndefined();
  });

  it('a personal drop only for players in a team; a rule cannot give loot to someone not eligible', () => {
    const r = distributeLoot({ id: 'boss:9', seed: 's', participants: heroes, personal: (p: Hero) => (p.team ? sure('team_badge') : undefined) });
    expect(r.awards.map((a) => a.player)).toEqual(['ana', 'ben']);
    expect(() => distributeLoot({ id: 'boss:9', seed: 's', participants: heroes, shared: sure('x'), assign: () => 'mallory' })).toThrow(/not eligible/);
  });
});

describe('names every JavaScript object already has', () => {
  it('unequipping "toString" or "constructor" puts nothing in the bag', () => {
    const inv = new Inventory(createInventory(4), items, counterUid());
    const eq = {};
    for (const slot of ['toString', 'constructor', 'hasOwnProperty', '__proto__']) expect(unequipToInventory(inv, eq, slot)).toBe('no_item');
    expect(inv.free).toBe(4);
  });

  it('stats and modifiers named like Object members stay numbers', () => {
    const s = applyModifiers(sumStats({ constructor: 5 }, { toString: 2 }), [{ stat: 'valueOf', flat: 3, bp: 1000 }, { stat: 'constructor', flat: 1 }]);
    expect(s).toEqual({ constructor: 6, toString: 2, valueOf: 3 });
  });

  it('a skill called "valueOf" can be learned and cast; "__proto__" cannot be defined', () => {
    const book = new SkillBook<null>().define({ id: 'valueOf', cast: () => {} });
    const st = createSkillState();
    expect(book.learnable(st, { cls: 'x', level: 1 }).map((d) => d.id)).toEqual(['valueOf']);
    expect(book.learn(st, { cls: 'x', level: 1 }, 'valueOf')).toBeNull();
    expect(book.cast(st, { cls: 'x', level: 1, resource: 0 }, 'valueOf', null, 0)).toBeNull();
    expect(() => new SkillBook<null>().define({ id: '__proto__', cast: () => {} })).toThrow();
    expect(() => createItemRegistry().define('__proto__', { type: 'potion' })).toThrow();
  });
});
