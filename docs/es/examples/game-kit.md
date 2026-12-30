---
description: "Reglas, mapas, y entidades, componentes y sistemas para juegos en TypeScript: código determinista para copiar en el tuyo y cambiarlo."
---
# Kit de juego

Reglas, mapas, y entidades, componentes y sistemas para juegos, deterministas y sin red dentro, así que también valen para un juego de un jugador. No es un paquete: es código para copiar en tu juego y cambiarlo como quieras.

Copia la carpeta [`examples/game-kit`](https://github.com/serot-dev/mesh2play/tree/main/examples/game-kit) en tu código, o solo los archivos que necesites, e instala aquello en lo que se apoya:

```bash
npm i @mesh2play/core zod
```

## Reglas

A partir de datos: atributos, contenido validado, inventario, equipo, combate, botín, habilidades, efectos temporales y experiencia. Hay más en [Objetos, misiones, eventos y fabricación](/es/guide/gameplay) y [Botín](/es/guide/drops).

### Atributos

Un `Stats` asocia nombres a enteros; tú eliges los nombres. Los tipos de ataque incluidos usan los nombres clásicos de los MMORPG: `dcMin/dcMax` (físico), `mcMin/mcMax` (magia), `scMin/scMax` (espíritu), `acMin/acMax`, `macMin/macMax`, `acc`, `agi`.

```ts
statsAtLevel({ hp: 40 }, { hp: 950 }, 10);   // +9,5/nivel en centésimas → { hp: 125 }
sumStats(base, equipo, buffs);
applyModifiers(stats, [{ stat: 'hp', flat: 50 }, { stat: 'hp', bp: 1000 }]); // primero fijos, luego %
```

### Contenido validado

```ts
import { createItemRegistry, Registry } from './game-kit';
import { z } from 'zod';

const items = createItemRegistry().load(itemsJson);   // lanza un error claro si algo está mal
items.get('bronze_sword').stats;

const Monster = z.object({ hp: z.number().int().min(1), exp: z.number().int(), drops: z.array(z.string()) });
const monsters = new Registry('monster', Monster).load(monstersJson);
```

Campos de un objeto (`ItemSchema`): `type`, `slot?`, `stack` (1), `price` (0), `reqLevel?`, `reqClass?`, `stats?`, `heal?`, `meta?`. Amplíalo con `ItemSchema.extend({...})`.

### Inventario

```ts
const inv = new Inventory(createInventory(40), items, counterUid('p1-'));
inv.add('potion', 25);    // apila; false si no cabe (y no cambia nada)
inv.count('potion');
inv.remove('potion', 3);
inv.takeAt(slot, 2);
inv.move(a, b);           // intercambia o fusiona
```

Todas las operaciones son **todo o nada**. Cada pila lleva un `uid` para rastrear duplicados; usa un `UidSource` determinista cuando simulen nodos.

### Equipo

```ts
const err = equipFromInventory(items, { level, cls }, inv, equipment, slot);
// null | 'req_level' | 'req_class' | 'not_equippable' | 'no_item'
unequipToInventory(inv, equipment, 'weapon');
equipmentStats(items, equipment);
```

### Combate

```ts
import { attack, PHYSICAL, MAGIC, SPIRIT } from './game-kit';

const r = attack(world.rng, atacante, defensor);                               // físico
const m = attack(world.rng, mago, objetivo, { kind: MAGIC, powerBp: 15000 });  // bola de fuego x1,5
if (r.hit) hp -= r.damage;                                                     // r.critical
```

Daño = `aleatorio(min..max) × poder − aleatorio(defMin..defMax)`, mínimo 0. Probabilidad de impacto (`hitChanceBp`): 75 % ± 3 % por punto de precisión − agilidad, acotada al 20–98 %. Todo es ajustable (`tuning`) y puedes definir tus propios `AttackKind`.

### Botín

```ts
const table: DropTable = [
  { item: 'gold', chance: 7000, min: 10, max: 40 },
  { chance: 200, oneOf: [{ item: 'ring', weight: 3 }, { item: 'necklace', weight: 1 }] },
];
rollDrops(table, rng, suerteBp);   // [{ item, qty }]
```

`distributeLoot` también deja el botín en el suelo reservado a su dueño (`onGround`; el botín personal es privado), acepta tu propia regla de asignación (`assign: (item, eligible, rng) => id`) y tablas por jugador (`personal: (jugador) => tabla`), y la autoridad comprueba las recogidas con `canSee`, `canPickUp` y `pickUpError`. Mira [Botín](/es/guide/drops).

### Habilidades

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

### Efectos temporales (buffs, debuffs, daño en el tiempo)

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

### Experiencia

```ts
const exp = new ExpTable(tablaDelJson);    // o ExpTable.curve(60) una vez y guárdala
exp.gain(level, expActual, 350);           // { level, exp, gained }
```

[Referencia completa (inglés) →](/api/)

## Mapas

Casillas, terreno, quién está cerca, caminos, física y bloques.

### Direcciones

8 direcciones en sentido horario desde el norte: `0=N 1=NE 2=E 3=SE 4=S 5=SO 6=O 7=NO`.

```ts
import { DIRS, dirTo, stepDir, tileDist, opposite } from './game-kit';
stepDir(5, 5, 2);        // [6, 5]
dirTo(0, 0, 3, 3);       // 3 (SE)
tileDist(0, 0, 3, 1);    // 3 (las diagonales cuentan 1)
```

### TileMap

```ts
import { TileMap } from './game-kit';

const map = TileMap.fromRows([
  '#######',
  '#..=..#',
  '#..T..#',
  '#######',
], {
  '.': {}, '=': { safe: true }, T: { blocking: true }, '#': { blocking: true },
  '^': { slow: 2 },                       // cualquier propiedad propia
});
map.isBlocked(3, 2); // true
map.isSafe(3, 1);    // true
map.def(x, y).slow;  // tus datos
map.toString();      // texto compacto para enviar al cliente
```

### generateTerrain

Terreno exterior determinista (hierba, tierra, bosquecillos, rocas, charcas, borde y pueblos):

```ts
const map = generateTerrain({ width: 160, height: 160, seed: 1337, towns: [{ x: 70, y: 70, w: 21, h: 21 }] });
```

Para mapas hechos a mano, crea un `TileMap` con lo que exporte tu editor (por ejemplo, Tiled).

### AOIGrid: área de interés

```ts
const aoi = new AOIGrid({ cellSize: 16, radius: 1 });   // ve 3x3 celdas = 48x48 casillas
aoi.set(id, x, y, 'player');                            // insertar o mover
aoi.delete(id);
[...aoi.near(x, y)];                                    // ids en celdas cercanas
[...aoi.within(x, y, 6, 'player')];                     // a 6 casillas exactas
aoi.anyNear(x, y, 'player');                            // ¿algún jugador cerca? (dormir IA)
const { enter, leave, stay } = aoi.diff(known, x, y);   // cambios de visibilidad
```

**Cómo elegir la distancia de visión.** Más visión significa más jugadores a la vista y, por tanto, más ancho de banda. Menos visión tiene un mínimo: dos jugadores que caminan el uno hacia el otro deben verse antes de encontrarse. Si se mueven a `velocidad` casillas por segundo y actualizas lo que ve cada uno cada `refresco` segundos, usa al menos `2 × 2 × velocidad × refresco` casillas. A 4 casillas/s con un refresco cada 0,5 s, son 8 casillas.

### Caminos

```ts
findPath(sx, sy, tx, ty, (x, y) => map.isBlocked(x, y), { maxNodes: 4000 });
greedyStep(x, y, tx, ty, blocked);   // un paso barato hacia el objetivo (IA)
```

`findPath` es A* con montículo binario; no corta esquinas entre dos bloqueos salvo que actives `cutCorners`.

### Física en punto fijo

Círculos deterministas con colisión contra casillas y separación según la masa, solo con enteros (1 casilla = `FX` = 256 unidades).

```ts
const physics = new FixedPhysics({ solid: (tx, ty) => mapa.isBlocked(tx, ty) });
physics.add({ id: 1, x: toFx(3.5), y: toFx(2), vx: 40, vy: 0, r: FX / 2, mass: 1 });
const contacts = physics.step();   // [[idA, idB], …]
```

### VoxelWorld

Mundos de bloques en trozos de 16³: `get`, `set`, `takeDirty()` (lo que ha cambiado), `encode()` / `decode()` (compacto y validado), `chunkKey`, `chunksAround`. Mira [Guardar y compartir un espacio](/es/guide/shared-world).

`AOIGrid({ layerHeight })` hace la zona de interés 3D: la altura es el último argumento de `set`, `near`, `within`, `anyNear` y `diff`. Mira [3D y motores](/es/guide/3d).

## Entidades, componentes y sistemas

Un mundo determinista que se puede guardar y restaurar exactamente.

### Conceptos

- **Entidad**: un número. Sin datos ni comportamiento.
- **Componente**: un bloque de datos simples con nombre (`position`, `health`…).
- **Sistema**: una función que se ejecuta cada tick sobre las entidades con ciertos componentes.

Un lobo es una entidad con `Position + Health + Fighter + Mob`. Para que vuele, añádele `Flying`: no hay jerarquía de clases que reescribir.

### Uso

```ts
import { World, defineComponent } from './game-kit';

const Position = defineComponent('position', { x: 0, y: 0 });
const Health = defineComponent('health', { hp: 10, max: 10 });

const world = new World({ seed: 7 });
const lobo = world.spawn();
world.add(lobo, Position, { x: 5, y: 5 });
world.add(lobo, Health, { hp: 45, max: 45 });

world.addSystem({
  name: 'regeneracion',
  order: 10,
  run: (w, tick) => {
    if (tick % 100) return;
    for (const [e, h] of w.query(Health)) h.hp = Math.min(h.max, h.hp + 1);
  },
});

world.step(); // ejecuta los sistemas y avanza el tick
```

### API principal

| Método | Descripción |
|---|---|
| `spawn()` / `despawn(e)` / `exists(e)` / `entities()` | ciclo de vida de entidades |
| `add(e, C, valores?)` | añade o reemplaza un componente |
| `get(e, C)` / `require(e, C)` | leer (`require` lanza si falta) |
| `has(e, C)` / `remove(e, C)` | comprobar y quitar |
| `query(A, B, …)` | recorre `[entidad, a, b, …]` con todos los componentes |
| `first(A, …)` | primera coincidencia |
| `addSystem(s)` / `removeSystem(nombre)` | sistemas ordenados por `order` |
| `step()` | un tick |
| `rng` / `events` / `tick` | azar, eventos y tick del mundo |
| `snapshot()` / `restore(s)` / `hash()` | estado completo y su huella |

### Snapshots

```ts
import { World } from './game-kit';

const foto = world.snapshot();      // serializable (incluye el estado del azar)
const otro = new World().register(Position, Health);
otro.restore(foto);                 // continúa EXACTAMENTE igual
otro.hash() === world.hash();       // true
```

Los snapshots son la base del [rollback](/es/packages/verified#rollback), las auditorías y los checkpoints Merkle ([`@mesh2play/proof`](/es/packages/proof)). Registra los tipos de componente antes de `restore`. Los nombres de componente forman parte del formato guardado: no los cambies una vez publicado el juego.

### Buenas prácticas

- Datos de componentes: solo enteros, textos, booleanos, listas y objetos simples.
- Un sistema, una responsabilidad (`movement`, `combat`, `loot`…).
- Comunica sistemas con `world.events` en vez de llamarse entre ellos.

[Referencia completa (inglés) →](/api/)

## Otras utilidades

| Export | Para qué sirve |
|---|---|
| `canEquip(items, who, stack)` | Por qué no se puede equipar un objeto (`req_level`, `req_class`, `not_equippable`…) o `null`; compruébalo antes de mostrar el botón. |
| `slotsOf(items, id)` | Ranuras en las que puede ir un objeto, la principal primero. |
| `splitMoney(amount, units)` | Reparte una cantidad en monedas (oro, plata, bronce…) para dibujarlas. |
| `CHUNK` | Lado de un trozo de `VoxelWorld`, en bloques (16). |
| `DEFAULT_LEGEND` | Leyenda de casillas que usa `generateTerrain`; cópiala y amplíala con las tuyas. |
| `fromFx(v)` | De punto fijo a casillas, solo para dibujar (lo contrario de `toFx`). |
| `inRect(r, x, y)` | ¿Está un punto dentro de un rectángulo (salas de `generateTerrain`)? |

