---
description: "Un trozo de MMO con su propio servidor autoritativo, hecho con los paquetes de Mesh2Play: ejecútalo en el navegador y copia su código."
---
# Mazmorra MMO

Un trozo de MMO con servidor autoritativo hecho solo con paquetes de Mesh2Play (`examples/dungeon/server.ts`, ~300 líneas):

## Pruébalo en tu navegador

Pulsa **Ejecutar**: es el mismo código que `examples/dungeon`, empaquetado para el navegador. No se instala nada.

<Demo src="/demos/dungeon.html" code="examples/dungeon/server.ts" title="Porción de MMO de mazmorra" :height="560" />

- **Mundo**: mapa generado, jugadores y lobos como entidades ECS, rejilla AOI. Los lobos duermen si no hay jugadores cerca.
- **Reglas**: combate clásico de MMORPG, tablas de botín, inventario «todo o nada», niveles y dos habilidades (`power_strike` con niveles de entrenamiento y `second_wind`, que aplica dos efectos temporales).
- **Red**: solo cuatro intenciones validadas (`input`, `target`, `cast`, `use`) con límites de ritmo que siguen el reloj del juego.
- **Replicación**: cada 2 ticks, cada cliente recibe un paquete delta de lo que ve, con un presupuesto de 96 actualizaciones.

## Las intenciones

```ts
router
  .on('input', z.object({ t: z.literal('input'), dir: z.number().int().min(-1).max(7) }), (c, m) => { ... })
  .on('target', z.object({ t: z.literal('target'), id: z.number().int().min(0) }), (c, m) => {
    if (m.id === 0 || world.has(m.id, Mob)) hero.target = m.id;   // solo monstruos: el PvP es otro módulo
  })
  .on('cast', z.object({ t: z.literal('cast'), skill: z.string().max(32) }), (c, m) => {
    const err = skills.cast(hero.skills, caster, m.skill, ctx, world.tick);  // todas las comprobaciones en el servidor
    if (!err) hero.mp -= skills.get(m.skill).cost ?? 0;
  }, 2)                                                                    // cuesta 2 fichas del límite
  .on('use', z.object({ t: z.literal('use'), slot: z.number().int().min(0).max(19) }), (c, m) => { ... });
```

## Habilidades y efectos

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

## Bots como clientes

`examples/dungeon/run.ts` conecta tres bots por el transporte en memoria. Cada bot solo conoce lo que se le ha replicado (`ReplicaStore`) y solo envía intenciones:

```
Aria: level 2 · gold 76 · sees 27 entities · 558 delta packets · 15 skills cast
Bram: level 2 · gold 60 · sees 27 entities · 565 delta packets · 15 skills cast
Cora: level 3 · gold 139 · sees 18 entities · 560 delta packets · 15 skills cast
```

El mismo servidor se usa en la [prueba de carga](https://github.com/serot-dev/mesh2play/blob/main/examples/bench/README.es.md).

## Ejecútalo en tu ordenador

Con Node 20 o posterior, en una copia del repositorio:

```bash
npm ci && npm run build   # una vez
npx tsx examples/dungeon/run.ts
```
