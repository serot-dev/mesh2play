// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Dungeon: a server-authoritative MMO slice built only with Mesh2Play packages.
 *
 * - ECS world with players and monsters on a generated map   (@mesh2play/ecs, @mesh2play/world)
 * - Combat, loot, inventory, levels, skills and timed effects (@mesh2play/rules)
 * - Area of interest + delta replication per client          (@mesh2play/world, @mesh2play/sync)
 * - Validated, rate-limited intents only                      (@mesh2play/net)
 *
 * The client never sends results, only intentions. Used by `run.ts` and the
 * load benchmark.
 */
import { z } from 'zod';
import { World, defineComponent, type Entity } from '@mesh2play/ecs';
import { AOIGrid, generateTerrain, greedyStep, stepDir, tileDist, type TileMap } from '@mesh2play/world';
import {
  DropTableSchema, EffectBook, ExpTable, Inventory, SkillBook, applyModifiers, attack, createInventory,
  createItemRegistry, createSkillState, rollDrops, statsAtLevel, type ActiveEffect, type SkillState, type Stats,
} from '@mesh2play/rules';
import { MessageRouter, type Connection, type ServerTransport } from '@mesh2play/net';
import { Replicator, type EntityState } from '@mesh2play/sync';

// ---------- Content (normally JSON files) ----------
export const items = createItemRegistry().load({
  gold: { type: 'gold' },
  potion: { type: 'potion', stack: 20, heal: { hp: 30 } },
  bronze_sword: { type: 'weapon', slot: 'weapon', stats: { dcMin: 2, dcMax: 5 } },
});
const WOLF = { hp: 30, stats: { dcMin: 2, dcMax: 5, acMin: 0, acMax: 1, acc: 6, agi: 5 }, exp: 25 };
const wolfDrops = DropTableSchema.parse([
  { item: 'gold', chance: 8000, min: 5, max: 20 },
  { item: 'potion', chance: 1500 },
  { item: 'bronze_sword', chance: 200 },
]);
const WARRIOR = { base: { hp: 60, mp: 20, dcMin: 2, dcMax: 6, acMin: 1, acMax: 2, acc: 8, agi: 6 }, perLevel: { hp: 900, mp: 150, dcMax: 60 } };
const levels = ExpTable.curve(50, 60, 200);

// ---------- Components ----------
const Pos = defineComponent('pos', { x: 0, y: 0, d: 4 });
const Move = defineComponent('move', { dir: -1, next: 0 });
const Health = defineComponent('health', { hp: 1, max: 1 });
const Hero = defineComponent('hero', {
  name: '', level: 1, exp: 0, gold: 0, mp: 20, target: 0, nextAttack: 0, uid: 0, conn: 0,
  bag: createInventory(20), skills: createSkillState() as SkillState, effects: [] as ActiveEffect[],
});
const Mob = defineComponent('mob', { homeX: 0, homeY: 0, target: 0, next: 0, respawn: 0 });

type Ctx = { w: World; caster: Entity; target: Entity; tick: number; log: (s: string) => void };

export interface DungeonOptions {
  transport: ServerTransport<{ name: string }>;
  seed?: number;
  size?: number;
  wolves?: number;
  /** Where players appear: the town (default) or a random walkable tile (benchmarks). */
  spawn?: 'town' | 'random';
  /** Network rate divider: replicate every N ticks (default 2 → 10 Hz). */
  netEvery?: number;
  log?: (line: string) => void;
}

export function createDungeon(o: DungeonOptions) {
  const size = o.size ?? 128;
  const log = o.log ?? (() => {});
  const map: TileMap = generateTerrain({ width: size, height: size, seed: o.seed ?? 7, towns: [{ x: size / 2 - 5, y: size / 2 - 5, w: 10, h: 10 }] });
  const world = new World({ seed: o.seed ?? 7 });
  const aoi = new AOIGrid({ cellSize: 16 });
  const rep = new Replicator({ maxUpdates: 96 });
  const conns = new Map<Entity, Connection<{ name: string }>>();
  const occupied = (x: number, y: number) => map.isBlocked(x, y);

  // ---------- Effects and skills ----------
  const effects = new EffectBook<{ w: World; e: Entity }>().define({
    id: 'regen', duration: 100, period: 20, stacking: 'refresh',
    onPeriodic: ({ w, e }) => {
      const h = w.get(e, Health);
      if (h) h.hp = Math.min(h.max, h.hp + 4);
    },
  }).define({ id: 'fury', duration: 120, modifiers: [{ stat: 'dcMax', bp: 5000 }] });

  const skills = new SkillBook<Ctx>()
    .define({
      id: 'power_strike', cost: 5, cooldown: 40, range: 1, target: 'enemy', trainingTable: [20, 60],
      cast: (c, lvl) => hit(c.caster, c.target, c.tick, 15000 + lvl * 2000),
    })
    .define({
      id: 'second_wind', cost: 8, cooldown: 200, target: 'self',
      cast: (c) => {
        const h = c.w.require(c.caster, Hero);
        effects.apply(h.effects, 'regen', c.tick, c.caster);
        effects.apply(h.effects, 'fury', c.tick, c.caster);
      },
    });

  function statsOf(e: Entity): Stats {
    const h = world.get(e, Hero);
    if (!h) return WOLF.stats;
    // Level stats + active buffs (equipment would be added with equipmentStats()).
    return applyModifiers(statsAtLevel(WARRIOR.base, WARRIOR.perLevel, h.level), effects.modifiers(h.effects));
  }

  function hit(att: Entity, def: Entity, tick: number, powerBp = 10000) {
    const r = attack(world.rng, statsOf(att), statsOf(def), { powerBp });
    const hp = world.get(def, Health);
    if (!r.hit || !hp) return;
    hp.hp -= r.damage;
    if (hp.hp > 0) return;
    const mob = world.get(def, Mob);
    const hero = world.get(att, Hero);
    if (mob && hero) {
      // Loot and experience go straight to the killer (all-or-nothing inventory).
      const inv = new Inventory(hero.bag, items, () => `${att}-${hero.uid++}`);
      for (const d of rollDrops(wolfDrops, world.rng)) {
        if (d.item === 'gold') hero.gold += d.qty;
        else if (inv.add(d.item, d.qty)) log(`${hero.name} looted ${d.item}`);
      }
      const g = levels.gain(hero.level, hero.exp, WOLF.exp);
      if (g.gained) log(`${hero.name} reached level ${g.level}`);
      Object.assign(hero, { level: g.level, exp: g.exp, target: 0 });
      skills.train(hero.skills, 'power_strike', 3);
      mob.respawn = tick + 200;
      aoi.delete(def);
      world.remove(def, Pos);
    } else if (hero === undefined && world.get(def, Hero)) {
      // A player died: back to town with full health.
      Object.assign(world.require(def, Pos), { x: size / 2, y: size / 2 });
      hp.hp = hp.max;
      aoi.set(def, size / 2, size / 2, 'player');
    }
  }

  // ---------- Systems ----------
  world.addSystem({
    name: 'movement', order: 1,
    run: (w, tick) => {
      for (const [e, pos, mv] of w.query(Pos, Move)) {
        let dir = mv.dir;
        const hero = w.get(e, Hero);
        if (dir < 0 && hero?.target) {
          const tp = w.get(hero.target, Pos);
          if (tp && tileDist(pos.x, pos.y, tp.x, tp.y) > 1) dir = greedyStep(pos.x, pos.y, tp.x, tp.y, occupied);
        }
        if (dir < 0 || tick < mv.next) continue;
        const [nx, ny] = stepDir(pos.x, pos.y, dir);
        pos.d = dir;
        if (occupied(nx, ny)) continue;
        pos.x = nx;
        pos.y = ny;
        mv.next = tick + 8; // one tile every 400 ms, decided by the server
        aoi.set(e, nx, ny, 'player');
      }
    },
  });

  world.addSystem({
    name: 'monsters', order: 2,
    run: (w, tick) => {
      for (const [e, mob, hp] of w.query(Mob, Health)) {
        const pos = w.get(e, Pos);
        if (!pos) {
          if (tick >= mob.respawn) {
            w.add(e, Pos, { x: mob.homeX, y: mob.homeY });
            hp.hp = hp.max;
            aoi.set(e, mob.homeX, mob.homeY, 'mob');
          }
          continue;
        }
        if (tick < mob.next || !aoi.anyNear(pos.x, pos.y, 'player')) continue; // asleep without players
        mob.next = tick + 12;
        let target = 0, best = 7;
        for (const id of aoi.within(pos.x, pos.y, 6, 'player')) {
          const p = w.get(id, Pos)!;
          const d = tileDist(pos.x, pos.y, p.x, p.y);
          if (d < best && !map.isSafe(p.x, p.y)) [target, best] = [id, d];
        }
        mob.target = target;
        if (!target) continue;
        const tp = w.get(target, Pos)!;
        if (best <= 1) hit(e, target, tick);
        else {
          const d = greedyStep(pos.x, pos.y, tp.x, tp.y, occupied);
          if (d >= 0) [pos.x, pos.y] = stepDir(pos.x, pos.y, d);
          aoi.set(e, pos.x, pos.y, 'mob');
        }
      }
    },
  });

  world.addSystem({
    name: 'combat', order: 3,
    run: (w, tick) => {
      for (const [e, hero, pos] of w.query(Hero, Pos)) {
        const tp = hero.target ? w.get(hero.target, Pos) : undefined;
        if (!tp) {
          hero.target = 0;
          continue;
        }
        if (tick >= hero.nextAttack && tileDist(pos.x, pos.y, tp.x, tp.y) <= 1) {
          hero.nextAttack = tick + 18;
          hit(e, hero.target, tick);
        }
      }
    },
  });

  world.addSystem({
    name: 'effects', order: 4,
    run: (w, tick) => {
      for (const [e, hero] of w.query(Hero)) {
        effects.update(hero.effects, tick, { w, e });
        if (tick % 40 === 0) hero.mp = Math.min(statsOf(e).mp!, hero.mp + 1);
      }
    },
  });

  // ---------- Spawning ----------
  for (let i = 0; i < (o.wolves ?? 120); i++) {
    let x: number, y: number;
    do [x, y] = [world.rng.int(1, size - 2), world.rng.int(1, size - 2)];
    while (map.isBlocked(x, y) || map.isSafe(x, y));
    const e = world.spawn();
    world.add(e, Pos, { x, y });
    world.add(e, Health, { hp: WOLF.hp, max: WOLF.hp });
    world.add(e, Mob, { homeX: x, homeY: y });
    aoi.set(e, x, y, 'mob');
  }

  // ---------- Network: intents only, validated ----------
  type Meta = { name: string; entity?: Entity };
  // Rate limits follow the game clock (50 ms per tick), so bots running faster than real time are treated fairly.
  const router = new MessageRouter<Meta>({ burst: 20, perSecond: 15, now: () => world.tick * 50 });
  const entityOf = (c: Connection<Meta>) => c.meta.entity ?? 0;
  router
    .on('input', z.object({ t: z.literal('input'), dir: z.number().int().min(-1).max(7) }), (c, m) => {
      const mv = world.get(entityOf(c), Move);
      if (mv) mv.dir = m.dir;
    })
    .on('target', z.object({ t: z.literal('target'), id: z.number().int().min(0) }), (c, m) => {
      const hero = world.get(entityOf(c), Hero);
      if (hero && (m.id === 0 || world.has(m.id, Mob))) hero.target = m.id; // only monsters (PvP is a separate module)
    })
    .on('cast', z.object({ t: z.literal('cast'), skill: z.string().max(32) }), (c, m) => {
      const e = entityOf(c), hero = world.get(e, Hero), pos = world.get(e, Pos);
      if (!hero || !pos) return;
      const tp = hero.target ? world.get(hero.target, Pos) : undefined;
      const def = skills.all().find((s) => s.id === m.skill);
      const caster = { cls: 'warrior', level: hero.level, resource: hero.mp, targetDistance: tp ? tileDist(pos.x, pos.y, tp.x, tp.y) : undefined };
      const err = skills.cast(hero.skills, caster, m.skill, { w: world, caster: e, target: hero.target, tick: world.tick, log }, world.tick);
      if (!err && def) hero.mp -= def.cost ?? 0;
      c.send({ t: 'cast_result', skill: m.skill, error: err });
    }, 2)
    .on('use', z.object({ t: z.literal('use'), slot: z.number().int().min(0).max(19) }), (c, m) => {
      const e = entityOf(c), hero = world.get(e, Hero), hp = world.get(e, Health);
      const stack = hero?.bag[m.slot];
      if (!hero || !hp || stack?.id !== 'potion') return;
      new Inventory(hero.bag, items, () => '').takeAt(m.slot, 1);
      hp.hp = Math.min(hp.max, hp.hp + (items.get('potion').heal?.hp ?? 0));
    });

  o.transport.onConnection((conn) => {
    const c = conn as Connection<Meta>;
    const e = world.spawn();
    const st = statsAtLevel(WARRIOR.base, WARRIOR.perLevel, 1);
    let [sx, sy] = [size / 2, size / 2];
    if (o.spawn === 'random') {
      do [sx, sy] = [world.rng.int(1, size - 2), world.rng.int(1, size - 2)];
      while (map.isBlocked(sx, sy));
    }
    world.add(e, Pos, { x: sx, y: sy });
    world.add(e, Move);
    world.add(e, Health, { hp: st.hp!, max: st.hp! });
    const hero = world.add(e, Hero, { name: c.meta.name, conn: c.id });
    for (const s of ['power_strike', 'second_wind']) skills.learn(hero.skills, { cls: 'warrior', level: 1 }, s);
    aoi.set(e, sx, sy, 'player');
    c.meta.entity = e;
    conns.set(e, c);
    c.send({ t: 'welcome', you: e, map: { w: map.width, h: map.height, seed: o.seed ?? 7 } });
    router.attach(c);
    c.onClose(() => {
      conns.delete(e);
      rep.drop(c.id);
      aoi.delete(e);
      world.despawn(e);
    });
  });

  // ---------- Per-tick: simulate, then replicate what each player can see ----------
  const view = (id: Entity): EntityState | null => {
    const p = world.get(id, Pos), h = world.get(id, Health);
    if (!p || !h) return null;
    const hero = world.get(id, Hero);
    return { k: hero ? 'p' : 'm', x: p.x, y: p.y, d: p.d, hp: h.hp, max: h.max, n: hero?.name ?? 'wolf' };
  };
  let bytes = 0;
  function tick() {
    world.step();
    if (world.tick % (o.netEvery ?? 2)) return;
    for (const [e, c] of conns) {
      const pos = world.get(e, Pos);
      if (!pos) continue;
      const visible: [number, EntityState, number][] = [];
      for (const id of aoi.near(pos.x, pos.y)) {
        const v = view(id);
        if (v) visible.push([id, v, tileDist(pos.x, pos.y, v.x as number, v.y as number)]);
      }
      const packet = rep.build(c.id, world.tick, visible);
      if (packet) c.send({ t: 'delta', ...packet });
      const hero = world.require(e, Hero);
      c.send({ t: 'me', hp: world.require(e, Health).hp, mp: hero.mp, gold: hero.gold, level: hero.level, exp: hero.exp });
    }
  }

  return {
    world, map, tick,
    get players() {
      return conns.size;
    },
    addBytes: (n: number) => (bytes += n),
    get bytes() {
      return bytes;
    },
    heroes: () => [...world.query(Hero)].map(([, h]) => h),
  };
}
