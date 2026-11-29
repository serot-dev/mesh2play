# @mesh2play/ecs

Deterministic, serializable entities–components–systems.

```bash
npm i @mesh2play/ecs
```

## Concepts

- **Entity**: a number. No data, no behaviour.
- **Component**: a named block of plain data (`position`, `health`…).
- **System**: a function that runs every tick over entities with certain components.

A wolf is an entity with `Position + Health + Fighter + Mob`. To make it fly, add `Flying` — no class hierarchy to rewrite.

## Usage

```ts
import { World, defineComponent } from '@mesh2play/ecs';

const Position = defineComponent('position', { x: 0, y: 0 });
const Health = defineComponent('health', { hp: 10, max: 10 });

const world = new World({ seed: 7 });
const wolf = world.spawn();
world.add(wolf, Position, { x: 5, y: 5 });
world.add(wolf, Health, { hp: 45, max: 45 });

world.addSystem({
  name: 'regeneration',
  order: 10,
  run: (w, tick) => {
    if (tick % 100) return;
    for (const [e, h] of w.query(Health)) h.hp = Math.min(h.max, h.hp + 1);
  },
});

world.step(); // runs the systems and advances the tick
```

## Main API

| Method | Description |
|---|---|
| `spawn()` / `despawn(e)` / `exists(e)` / `entities()` | entity lifecycle |
| `add(e, C, values?)` | adds or replaces a component |
| `get(e, C)` / `require(e, C)` | read (`require` throws if missing) |
| `has(e, C)` / `remove(e, C)` | check and remove |
| `query(A, B, …)` | iterates `[entity, a, b, …]` having all components |
| `first(A, …)` | first match |
| `addSystem(s)` / `removeSystem(name)` | systems sorted by `order` |
| `step()` | one tick |
| `rng` / `events` / `tick` | world randomness, events and tick |
| `snapshot()` / `restore(s)` / `hash()` | full state and its fingerprint |

## Snapshots

```ts
const snap = world.snapshot();      // serializable (includes the RNG state)
const other = new World().register(Position, Health);
other.restore(snap);                // continues EXACTLY the same
other.hash() === world.hash();      // true
```

Snapshots power rollback (`@mesh2play/sync`), audits and Merkle checkpoints (`@mesh2play/trust`). Register component types before `restore`. Component names are part of the saved format: do not rename them once shipped.

## Good practices

- Component data: integers, strings, booleans, arrays and plain objects only.
- One system, one responsibility (`movement`, `combat`, `loot`…).
- Let systems talk through `world.events` instead of calling each other.

[Full API →](/api/)
