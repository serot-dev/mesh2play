# @mesh2play/rules

Reglas de rol deterministas basadas en datos: atributos, contenido validado, inventario, equipo, combate, botín, habilidades, efectos temporales y experiencia.

```bash
npm i @mesh2play/rules
```

## Atributos

Un `Stats` asocia nombres a enteros; tú eliges los nombres. Los tipos de ataque incluidos usan los nombres clásicos de los MMORPG: `dcMin/dcMax` (físico), `mcMin/mcMax` (magia), `scMin/scMax` (espíritu), `acMin/acMax`, `macMin/macMax`, `acc`, `agi`.

```ts
statsAtLevel({ hp: 40 }, { hp: 950 }, 10);   // +9,5/nivel en centésimas → { hp: 125 }
sumStats(base, equipo, buffs);
applyModifiers(stats, [{ stat: 'hp', flat: 50 }, { stat: 'hp', bp: 1000 }]); // primero fijos, luego %
```

## Contenido validado

```ts
import { createItemRegistry, Registry, DropTableSchema } from '@mesh2play/rules';
import { z } from 'zod';

const items = createItemRegistry().load(itemsJson);   // lanza un error claro si algo está mal
items.get('bronze_sword').stats;

const Monster = z.object({ hp: z.number().int().min(1), exp: z.number().int(), drops: DropTableSchema });
const monsters = new Registry('monster', Monster).load(monstersJson);
```

Campos de un objeto (`ItemSchema`): `type`, `slot?`, `stack` (1), `price` (0), `reqLevel?`, `reqClass?`, `stats?`, `heal?`, `meta?`. Amplíalo con `ItemSchema.extend({...})`.

## Inventario

```ts
const inv = new Inventory(createInventory(40), items, counterUid('p1-'));
inv.add('potion', 25);    // apila; false si no cabe (y no cambia nada)
inv.count('potion');
inv.remove('potion', 3);
inv.takeAt(slot, 2);
inv.move(a, b);           // intercambia o fusiona
```

Todas las operaciones son **todo o nada**. Cada pila lleva un `uid` para rastrear duplicados; usa un `UidSource` determinista cuando simulen nodos.

## Equipo

```ts
const err = equipFromInventory(items, { level, cls }, inv, equipment, slot);
// null | 'req_level' | 'req_class' | 'not_equippable' | 'no_item'
unequipToInventory(inv, equipment, 'weapon');
equipmentStats(items, equipment);
```

## Combate

```ts
import { attack, PHYSICAL, MAGIC, SPIRIT } from '@mesh2play/rules';

const r = attack(world.rng, atacante, defensor);                               // físico
const m = attack(world.rng, mago, objetivo, { kind: MAGIC, powerBp: 15000 });  // bola de fuego x1,5
if (r.hit) hp -= r.damage;                                                     // r.critical
```

Daño = `aleatorio(min..max) × poder − aleatorio(defMin..defMax)`, mínimo 0. Probabilidad de impacto (`hitChanceBp`): 75 % ± 3 % por punto de precisión − agilidad, acotada al 20–98 %. Todo es ajustable (`tuning`) y puedes definir tus propios `AttackKind`.

## Botín

```ts
const table = DropTableSchema.parse([
  { item: 'gold', chance: 7000, min: 10, max: 40 },
  { chance: 200, oneOf: [{ item: 'ring', weight: 3 }, { item: 'necklace', weight: 1 }] },
]);
rollDrops(table, rng, suerteBp);   // [{ item, qty }]
```

## Habilidades

```ts
const skills = new SkillBook<Ctx>().define({
  id: 'power_strike', classes: ['warrior'], reqLevel: 7, cost: 5, cooldown: 40, globalCooldown: 10,
  range: 1, target: 'enemy', trainingTable: [50, 150, 400],     // niveles de entrenamiento clásicos de MMORPG
  cast: (ctx, level) => hit(ctx, 15000 + level * 2000),
});

skills.learn(state, { cls, level }, 'power_strike');
const err = skills.cast(state, { cls, level, resource: mp, targetDistance: 1 }, 'power_strike', ctx, tick);
// null | 'cooldown' | 'no_resource' | 'out_of_range' | 'invalid_target' | 'not_learned' | ...
skills.train(state, 'power_strike', 3);
```

Datos (costes, recargas, requisitos) y comportamiento (`cast`) van juntos; todas las comprobaciones se hacen en la autoridad. El estado (`SkillState`) es serializable.

## Efectos temporales (buffs, debuffs, daño en el tiempo)

```ts
const effects = new EffectBook<Ctx>()
  .define({ id: 'poison', duration: 100, period: 20, stacking: 'stack', maxStacks: 5, tags: ['dot'],
    onPeriodic: (ctx, e) => (ctx.hp -= 2 * e.stacks) })
  .define({ id: 'haste', duration: 200, modifiers: [{ stat: 'speed', bp: 3000 }] });

effects.apply(list, 'poison', tick, casterId);
effects.update(list, tick, ctx);                // cada tick: periódicos + caducidad
applyModifiers(stats, effects.modifiers(list)); // atributos finales
effects.remove(list, { tag: 'dot' });           // limpiar
```

Modos de acumulación: `refresh`, `stack`, `replace`, `ignore`.

## Experiencia

```ts
const exp = new ExpTable(tablaDelJson);    // o ExpTable.curve(60) una vez y guárdala
exp.gain(level, expActual, 350);           // { level, exp, gained }
```

[Referencia completa (inglés) →](/api/)

`distributeLoot` también deja el botín en el suelo reservado a su dueño (`onGround`; el botín personal es privado), acepta tu propia regla de asignación (`assign: (item, eligible, rng) => id`) y tablas por jugador (`personal: (jugador) => tabla`), y la autoridad comprueba las recogidas con `canSee`, `canPickUp` y `pickUpError`. Mira [Botín](/es/recipes/drops).

## Otras utilidades

| Export | Para qué sirve |
|---|---|
| `canEquip(items, who, stack)` | Por qué no se puede equipar un objeto (`req_level`, `req_class`, `not_equippable`…) o `null`; compruébalo antes de mostrar el botón. |
| `slotsOf(items, id)` | Ranuras en las que puede ir un objeto, la principal primero. |
| `splitMoney(amount, units)` | Reparte una cantidad en monedas (oro, plata, bronce…) para dibujarlas. |
