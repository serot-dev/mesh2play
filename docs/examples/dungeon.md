---
description: "A slice of an MMO with its own authoritative server, built with Mesh2Play packages: run it in your browser and copy its code."
---
# Dungeon MMO slice

A server-authoritative MMO slice built only with Mesh2Play packages (`examples/dungeon/server.ts`, ~300 lines):

## Try it in your browser

Press **Run it**: it is the same code as `examples/dungeon`, bundled for the browser. Nothing is installed.

<Demo src="/demos/dungeon.html" code="examples/dungeon/server.ts" title="Dungeon MMO slice" :height="560" />

- **World**: generated map, players and wolves as ECS entities, AOI grid. Wolves sleep when no player is near.
- **Rules**: classic MMORPG combat, loot tables, all-or-nothing inventory, levels, two skills (`power_strike` with training levels, `second_wind` that applies two timed effects).
- **Network**: four validated intents only — `input`, `target`, `cast`, `use` — with rate limits following the game clock.
- **Replication**: every 2 ticks, each client gets a delta packet of what it can see, with a 96-update budget.

## The intents

```ts
router
  .on('input', z.object({ t: z.literal('input'), dir: z.number().int().min(-1).max(7) }), (c, m) => { ... })
  .on('target', z.object({ t: z.literal('target'), id: z.number().int().min(0) }), (c, m) => {
    if (m.id === 0 || world.has(m.id, Mob)) hero.target = m.id;   // only monsters: PvP is a separate module
  })
  .on('cast', z.object({ t: z.literal('cast'), skill: z.string().max(32) }), (c, m) => {
    const err = skills.cast(hero.skills, caster, m.skill, ctx, world.tick);  // every check on the server
    if (!err) hero.mp -= skills.get(m.skill).cost ?? 0;
  }, 2)                                                                    // costs 2 rate-limit tokens
  .on('use', z.object({ t: z.literal('use'), slot: z.number().int().min(0).max(19) }), (c, m) => { ... });
```

## Skills and effects

```ts
const effects = new EffectBook()
  .define({ id: 'regen', duration: 100, period: 20, onPeriodic: ({ w, e }) => heal(w, e, 4) })
  .define({ id: 'fury', duration: 120, modifiers: [{ stat: 'dcMax', bp: 5000 }] });

const skills = new SkillBook<Ctx>()
  .define({ id: 'power_strike', cost: 5, cooldown: 40, range: 1, target: 'enemy', trainingTable: [20, 60],
    cast: (c, lvl) => hit(c.caster, c.target, c.tick, 15000 + lvl * 2000) })
  .define({ id: 'second_wind', cost: 8, cooldown: 200, target: 'self',
    cast: (c) => { effects.apply(hero.effects, 'regen', c.tick); effects.apply(hero.effects, 'fury', c.tick); } });
```

## Bots as clients

`examples/dungeon/run.ts` connects three bots through the in-memory transport. Each bot only knows what was replicated to it (`ReplicaStore`) and only sends intents:

```
Aria: level 2 · gold 76 · sees 27 entities · 558 delta packets · 15 skills cast
Bram: level 2 · gold 60 · sees 27 entities · 565 delta packets · 15 skills cast
Cora: level 3 · gold 139 · sees 18 entities · 560 delta packets · 15 skills cast
```

The same server is used by the [load benchmark](https://github.com/serot-dev/mesh2play/blob/main/examples/bench/README.md).

## Run it yourself

With Node 20 or newer, in a copy of the repository:

```bash
npm ci && npm run build   # once
npx tsx examples/dungeon/run.ts
```
