# @mesh2play/ecs

Entidades, componentes y sistemas deterministas y serializables.

```bash
npm i @mesh2play/ecs
```

## Conceptos

- **Entidad**: un número. Sin datos ni comportamiento.
- **Componente**: un bloque de datos simples con nombre (`position`, `health`…).
- **Sistema**: una función que se ejecuta cada tick sobre las entidades con ciertos componentes.

Un lobo es una entidad con `Position + Health + Fighter + Mob`. Para que vuele, añádele `Flying`: no hay jerarquía de clases que reescribir.

## Uso

```ts
import { World, defineComponent } from '@mesh2play/ecs';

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

## API principal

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

## Snapshots

```ts
const foto = world.snapshot();      // serializable (incluye el estado del azar)
const otro = new World().register(Position, Health);
otro.restore(foto);                 // continúa EXACTAMENTE igual
otro.hash() === world.hash();       // true
```

Los snapshots son la base del rollback (`@mesh2play/sync`), las auditorías y los checkpoints Merkle (`@mesh2play/trust`). Registra los tipos de componente antes de `restore`. Los nombres de componente forman parte del formato guardado: no los cambies una vez publicado el juego.

## Buenas prácticas

- Datos de componentes: solo enteros, textos, booleanos, listas y objetos simples.
- Un sistema, una responsabilidad (`movement`, `combat`, `loot`…).
- Comunica sistemas con `world.events` en vez de llamarse entre ellos.

[Referencia completa (inglés) →](/api/)
