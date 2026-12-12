# Monturas, mascotas y habilidades

Las monturas, mascotas y habilidades son distintas en cada juego: un caballo en un MMO, un aerodeslizador en uno de carreras, un Pokémon que combate, un gato que solo te sigue. Por eso Mesh2Play no trae un "sistema de mascotas" que serviría para un solo juego. Trae las piezas de las que está hecho cualquiera de ellos, y ya funcionan juntas en multijugador:

| Necesitas | Pieza | Lo que ya resuelve |
|---|---|---|
| Una montura o mascota que es de alguien, se puede intercambiar y no se puede falsificar | un objeto del hub (`kind: 'mount.horse'`, `'pet.wolf'`) | propiedad, intercambio con custodia, el mercado (`category: 'mount'`), el libro mayor |
| Ir más rápido montado | un objeto con ranura de equipo + un efecto | estadísticas del equipo, mejoras que se acumulan o se renuevan, quitarlas por etiqueta |
| Una mascota que sigue y combate | una entidad con dueño, `greedyStep`, `attack` | movimiento y combate deterministas, replicados como cualquier entidad |
| Domar, eclosionar, probabilidad de captura | botín sellado + un recibo | no se puede repetir la captura; un tribunal confirma la mascota nueva |
| Habilidades, tiempos de recarga, entrenamiento | `SkillBook` | reglas de aprendizaje, recargas, recarga global, entrenamiento clásico de MMORPG |

## Monturas

Una montura es un objeto con la ranura `mount`. Al equiparlo el caballo va a esa ranura; ir montado es un efecto, así que un golpe puede tirarte:

```ts
import { EffectBook, Inventory, applyModifiers, counterUid, createInventory, createItemRegistry, equipFromInventory, equipmentStats, type ActiveEffect } from '@mesh2play/rules';

const items = createItemRegistry().load({
  horse: { type: 'mount', slot: 'mount', meta: { icon: 'horse.png' } },
});
const effects = new EffectBook().define({ id: 'riding', duration: 1_000_000, tags: ['mounted'], modifiers: [{ stat: 'speed', bp: 4000 }] }); // +40 %

const bolsa = new Inventory(createInventory(20), items, counterUid('p1-'));
bolsa.add('horse');
const equipo = {};
equipFromInventory(items, { level: 10, cls: 'warrior' }, bolsa, equipo, bolsa.slots.findIndex((s) => s?.id === 'horse'));

const activos: ActiveEffect[] = [];
effects.apply(activos, 'riding', tick);                       // montar
const stats = applyModifiers({ speed: 100, ...equipmentStats(items, equipo) }, effects.modifiers(activos));
// stats.speed === 140 mientras va montado
effects.remove(activos, { tag: 'mounted' });                  // golpeado montado: al suelo
```

En multijugador el jinete es la entidad: su posición y una marca `mounted` se replican como cualquier otro campo, y el host del sector (o del fragmento de multitud) comprueba la velocidad contra `stats.speed`, igual que comprueba cada entrada. Vender un caballo es vender el objeto del hub: `hub.sell(uid, { currency: 'gold', amount: 900 })`, y los demás lo encuentran con `hub.market({ category: 'mount' })`.

## Mascotas

Una mascota es una entidad con dueño. En cada tick da un paso hacia su dueño (o su objetivo) y combate con las mismas reglas que los jugadores:

```ts
import { Rng } from '@mesh2play/core';
import { attack } from '@mesh2play/rules';
import { greedyStep } from '@mesh2play/world';

const mascota = { owner: 'p1', x: 4, y: 4, stats: { dcMin: 2, dcMax: 5, acc: 10 } };
const dueno = { x: 9, y: 4 };
const rng = new Rng(semilla);                                 // el RNG con semilla del sector: todos los pares obtienen lo mismo

const dir = greedyStep(mascota.x, mascota.y, dueno.x, dueno.y, (x, y) => mapa.bloqueado(x, y));
if (dir >= 0) darUnPaso(mascota, dir);                        // seguir
const golpe = attack(rng, mascota.stats, lobo.stats);         // combatir como un jugador
```

Quién simula la mascota: el host que simula a su dueño (`multitud.ownerOf(mascota.owner)` en una multitud, el sector del dueño si no), así que la mascota cambia de host con su dueño al cruzar fronteras. Su nivel y sus habilidades viven en los atributos del objeto (`attrs: { level: 7, skills: ['bite'] }`), que solo cambian con recibos, así que el nivel de una mascota no se puede editar a mano.

## Domar y eclosionar

La probabilidad de domar o eclosionar sale del botín sellado, así que reintentar el mismo huevo da la misma mascota:

```ts
const tirada = await game.loot(`egg:${uidDelHuevo}`); // mismo resultado en cada intento hasta reclamarlo
const lobo = tirada.chance(2500);                    // 25 %
// El tribunal del sector firma un recibo que concede `pet.wolf`; el hub crea el objeto.
```

## Habilidades

`SkillBook` guarda las reglas: quién puede aprender una habilidad, recargas, recarga global y entrenamiento por uso, como en los MMORPG clásicos. Lo que hace una habilidad es tu código, ejecutado de forma determinista por todos los pares:

```ts
import { SkillBook, createSkillState } from '@mesh2play/rules';

const habilidades = new SkillBook<{ target: { hp: number } }>()
  .define({ id: 'firebolt', classes: ['mage'], reqLevel: 7, cooldown: 30, cost: 10, trainingTable: [100, 300, 900], cast: (ctx, nivel) => { ctx.target.hp -= 20 + 10 * nivel; } });

const estado = createSkillState();
habilidades.learn(estado, { cls: 'mage', level: 9 }, 'firebolt');
habilidades.cast(estado, { cls: 'mage', level: 9, resource: 50 }, 'firebolt', { target: monstruo }, tick); // null = lanzada, o por qué no
habilidades.train(estado, 'firebolt', 40);                    // sube de nivel con el uso
```

Las monturas y mascotas también pueden tener habilidades: dale a la mascota su propio `SkillState`.

## Por qué no un sistema de mascotas ya hecho

Todo juego que trae uno acaba peleándose con él. Lo difícil (una propiedad que no se puede falsificar, el comercio, el combate determinista, una simulación que sigue a su dueño entre hosts) está en la librería; lo que hace que tus mascotas sean tuyas (cómo son, qué hacen, cómo suben de nivel) se queda en tu código, en unas pocas decenas de líneas.
