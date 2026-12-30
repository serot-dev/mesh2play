---
description: "Mochilas, equipo, efectos, fabricación, misiones, eventos, habilidades, monturas y mascotas: código del kit de juego para copiar y hacer tuyo."
---
# Objetos, misiones, eventos y fabricación

Piezas pequeñas del [kit de juego](/es/examples/game-kit), código para copiar en tu juego, para las reglas que acaban escribiendo la mayoría de juegos. Son funciones y estado JSON: deterministas, así que todos los dispositivos las ejecutan igual, y opcionales, así que usas una, varias o ninguna, y cambias cualquiera por la tuya.

Nada de esto da por hecho un RPG. Los huecos son nombres que eliges (`weapon` y `ring1`, o `driver`, `body`, `wheels` y `wing`), las estadísticas son los números que nombres (`speed`, `accel`, `handling`), un inventario tiene los huecos que digas (40, o 2), y requisitos como el nivel o la clase solo se aplican si tus objetos los usan. [Un juego de karts](#ejemplo-un-juego-de-karts), más abajo, está hecho con las mismas piezas que los ejemplos de RPG.

| Necesitas | Pieza |
|---|---|
| Bolsas de cualquier tamaño, pilas, dos huecos de anillo, armas a dos manos | `Inventory`, `equipFromInventory` (`slots`, `blocks`) |
| Una configuración elegida de lo que tienes (un kart, una nave, una skin), comprobada cuando un par la anuncia | `equipItem`, `checkLoadout` |
| Aturdimientos, silencios, inmovilizaciones, veneno, inmunidades, limpiezas | `EffectBook` (`prevents`, `immune`, `remove`) |
| Crafteo: materiales, herramientas, probabilidad de éxito | `craft`, `craftable` |
| Misiones: mata 5 lobos, trae 3 de hierro, habla con el herrero; cadenas, diarias, con tiempo | `QuestBook` |
| Eventos del mundo: fines de semana de experiencia doble, un jefe cada dos horas, un festival | `EventCalendar` |
| Pociones, pergaminos, comida | `useItem` + objetos con `heal` / `effect` |
| Habilidades activas y pasivas | `SkillBook` (`cast` o `passive`) |
| Tipos de daño: fuego, hielo, veneno, con resistencias y debilidades | `damageType` + `attack` |
| Ciudades seguras, campos PvE, zonas PvP, guerras de gremios, duelos, arenas | `canHarm` |

Estas piezas son **código para copiar**, no un paquete: `examples/game-kit` ([el kit de juego](/es/examples/game-kit)). Copia las que necesites y cambia lo que quieras. Lo que tiene valor pasa por la [economía](/es/guide/economy); una app puede usar las misiones y el calendario para un curso o un programa de actos.

<Drawing name="extend" />

## Inventario y equipo

```ts
import { Inventory, counterUid, createInventory, createItemRegistry, equipFromInventory, equipmentStats, unequipToInventory, type EquipmentData } from './game-kit';

const items = createItemRegistry().load({
  ring: { type: 'ring', slot: 'ring1', slots: ['ring2'], stats: { luck: 2 } },   // dos huecos de anillo
  greatsword: { type: 'weapon', slot: 'weapon', blocks: ['offhand'], stats: { dcMax: 20 } }, // a dos manos
  shield: { type: 'shield', slot: 'offhand', stats: { acMax: 6 } },
});
const bag = new Inventory(createInventory(30), items, counterUid('p1-'));
const worn: EquipmentData = {};
bag.add('ring', 2); bag.add('greatsword'); bag.add('shield');

equipFromInventory(items, { level: 10, cls: 'warrior' }, bag, worn, bag.slots.findIndex((s) => s?.id === 'ring'));          // ring1
equipFromInventory(items, { level: 10, cls: 'warrior' }, bag, worn, bag.slots.findIndex((s) => s?.id === 'ring'), 'ring2'); // eliges el hueco
equipFromInventory(items, { level: 10, cls: 'warrior' }, bag, worn, bag.slots.findIndex((s) => s?.id === 'greatsword'));    // el escudo vuelve a la bolsa
const gearStats = equipmentStats(items, worn);
unequipToInventory(bag, worn, 'weapon');
```

Cada operación es todo o nada: una bolsa llena devuelve `'inventory_full'` y no cambia nada, los objetos nunca se duplican ni se pierden a medias, y las pilas, intercambios y fusiones vienen hechos. Los requisitos (`reqLevel`, `reqClass`) se comprueban al equipar. En un mundo compartido, los objetos con valor son objetos del hub (propiedad, intercambio, mercado), y la bolsa es cómo los ordena tu juego.

### Tu propia bolsa

Un inventario es lo que tu juego diga:

| Tu juego quiere | Cómo |
|---|---|
| Una cuadrícula fija (40 huecos, 2 huecos de kart) | `createInventory(40)` |
| "Sin límite" (en realidad uno grande) | `new Inventory(createInventory(0), items, uid, { maxSlots: 5000 })`: crece de hueco en hueco |
| Un límite de peso, uno de cada objeto único, una pestaña solo de objetos de misión | `accept: (id, qty, inv) => …` con `inv.sum(…)` e `inv.count(…)` |
| Oro que se apila a millones, pociones a 20, espadas nada | `stack` en cada objeto |
| Consumibles, materiales, objetos sin uso, objetos de misión, llaves | `consumable`, `heal`, `effect`, `slot`, y `tags` libres (`'quest'`, `'junk'`, `'unique'`, `'bound'`) que leen tus reglas |
| Pestañas y un botón de "ordenar" | `inv.list((stack, def) => def.tags?.includes('quest'))`, `inv.sort()` (determinista, junta pilas) |

```ts
import { Inventory, counterUid, createInventory, createItemRegistry } from './game-kit';

const items = createItemRegistry().load({
  gold: { type: 'currency', stack: 9_999_999 },
  herb: { type: 'material', stack: 50, meta: { weight: 1 } },
  old_letter: { type: 'paper', tags: ['quest'] },             // sin uso, no se vende: tu tienda lee la etiqueta
  crown: { type: 'treasure', tags: ['unique'], meta: { weight: 8 } },
});
const weight = (inv: Inventory) => inv.sum((d) => Number(d.meta?.weight) || 0);
const bag = new Inventory(createInventory(0), items, counterUid('p1-'), {
  maxSlots: 2000,
  accept: (id, qty, inv) => {
    const d = items.get(id);
    if (d.tags?.includes('unique') && inv.count(id) + qty > 1) return false;
    return weight(inv) + (Number(d.meta?.weight) || 0) * qty <= 300;
  },
});
const questTab = bag.list((_, d) => !!d.tags?.includes('quest'));
```

El hub tiene su propio límite por cuenta, mucho mayor, para los objetos que guarda (`maxItems`, 100.000 por defecto): comprar e intercambiar por encima falla con `limit_reached`, mientras que lo que un jugador ganó, recibió o pagó con dinero real nunca se rechaza.

## Estados alterados

```ts
import { EffectBook, type ActiveEffect } from './game-kit';

const fx = new EffectBook<{ hp: number }>()
  .define({ id: 'stun', duration: 40, tags: ['cc'], prevents: ['act'] })            // nada de nada
  .define({ id: 'silence', duration: 100, tags: ['cc', 'magic'], prevents: ['cast'] })
  .define({ id: 'root', duration: 60, tags: ['cc'], prevents: ['move'] })
  .define({ id: 'poison', duration: 100, period: 20, stacking: 'stack', maxStacks: 5, tags: ['poison'], onPeriodic: (ctx, e) => { ctx.hp -= 2 * e.stacks; } })
  .define({ id: 'slow', duration: 80, modifiers: [{ stat: 'speed', bp: -3000 }] });

const on: ActiveEffect[] = [];
fx.apply(on, 'stun', tick, casterId, { immune: ['cc'] });   // un jefe inmune al control: se ignora
fx.apply(on, 'poison', tick, casterId);
if (fx.prevents(on, 'cast')) ui.toast('Silenciado');
fx.remove(on, { tag: 'poison' });                           // un antídoto limpia por etiqueta
fx.update(on, tick, { hp: 100 });                           // cada tick: daño en el tiempo, caducidad
```

Mejoras, penalizaciones, daño y curación en el tiempo, escudos, acumulaciones, refrescar o reemplazar, inmunidades, limpiezas y las acciones que impide un efecto: todo son datos más pequeñas funciones, serializables con el personaje.

## Crafteo

```ts
import { craft, craftable, type CraftRecipe } from './game-kit';

const ironSword: CraftRecipe = { needs: { iron: 3, wood: 1 }, gives: { iron_sword: 1 }, tools: ['hammer'], reqLevel: 5 };
const enchant: CraftRecipe = { needs: { iron_sword: 1, rune: 1 }, gives: { fire_sword: 1 }, chanceBp: 7000 }; // 70 %

const max = craftable(bag, ironSword);                    // cuántas podrías hacer
const err = craft(bag, ironSword, { level: hero.level }); // null, o 'missing', 'no_tool', 'req_level', 'no_room'
const r = craft(bag, enchant, { rng: world.rng });        // 'failed' gasta los materiales y no hace nada
```

`craft` es todo o nada: si el resultado no cabe, la bolsa queda exactamente como estaba. Las recetas son datos (cárgalas con `Registry` para que los diseñadores las añadan sin código). Cuando los materiales y el resultado son objetos que guarda el hub, el crafteo es un recibo `transact` (quitar los materiales, añadir el resultado) firmado por una máquina tuya, para que no se pueda falsear ni hacer dos veces ([Añadir mecánicas nuevas](/es/guide/extending#_3-mecanicas-que-mueven-valor-transact)).

## Misiones

```ts
import { QuestBook, createQuestState } from './game-kit';

const quests = new QuestBook()
  .define({ id: 'wolves', objectives: [{ event: 'kill', target: 'wolf', count: 5 }, { event: 'talk', target: 'smith' }], meta: { gold: 50 } })
  .define({ id: 'cave', requires: ['wolves'], reqLevel: 5, objectives: [{ event: 'reach', target: 'cave' }] })
  .define({ id: 'daily_arena', repeatable: true, timeLimit: 72_000, objectives: [{ event: 'win', count: 3 }] });

const state = createQuestState();                       // guárdalo con el personaje
quests.accept(state, 'wolves', { level: 3 }, tick);
const finished = quests.record(state, 'kill', 'wolf', 1, tick); // desde tu sistema de combate
if (finished.length) ui.toast('Misión lista para entregar');
if (!quests.complete(state, 'wolves', tick)) ui.toast('Recompensa en camino');
```

Los eventos son tuyos (`kill`, `collect`, `craft`, `win`…), así que una misión puede contar cualquier cosa que haga tu juego; `canAccept` añade tus propias condiciones (una facción, la hora del día). Cuando la recompensa vale algo, cada paso es una nota que firma su comité (`gives` con `kind: 'quest'`) y la recompensa es un regalo aparte cuando se confirma el último: no depende de lo que diga una pantalla y no se puede cobrar dos veces ([lo que da una cosa](/es/guide/things#lo-que-da)).

## Eventos del mundo

```ts
import { EventCalendar } from './game-kit';

const HOUR = 3_600_000, DAY = 24 * HOUR;
const calendar = new EventCalendar([
  { id: 'double_xp', start: Date.UTC(2026, 11, 5), duration: 2 * DAY, every: 7 * DAY, meta: { expBp: 20000 } },
  { id: 'world_boss', start: Date.UTC(2026, 0, 1), duration: HOUR / 2, every: 2 * HOUR },
  { id: 'winter_fest', start: Date.UTC(2026, 11, 20), duration: 14 * DAY },
]);

const now = matchStartMs + tick * 50;                  // una hora en la que coinciden todas las máquinas
const exp = calendar.isOn('double_xp', now) ? 2 * baseExp : baseExp;
const nextBoss = calendar.next('world_boss', now);     // para la cuenta atrás
```

El calendario son datos: publícalo con el juego o guárdalo en los datos compartidos del hub para cambiarlo sin actualizar. Usa la hora de la partida (su inicio más el tick), no el reloj de cada jugador, para que todas las pantallas vean los mismos eventos en el mismo tick. Fuera de una partida, usa la hora del hub (`HubClock`): el reloj de un jugador puede estar mal. Pruébalo en [Eventos de mundo con la hora del hub](/es/examples/concepts/events).

## Consumibles

```ts
import { Inventory, counterUid, createInventory, createItemRegistry, useItem } from './game-kit';

const items = createItemRegistry().load({
  potion: { type: 'potion', stack: 20, heal: { hp: 50 } },
  haste_scroll: { type: 'scroll', stack: 10, effect: 'haste' },
});
const bag = new Inventory(createInventory(20), items, counterUid('p1-'));
bag.add('potion', 5);
const hero = { hp: 40, maxHp: 120 };

const r = useItem(bag, items.get('potion'), hero);     // quita una y cura hasta el máximo
if (r.ok && r.effect) ui.toast(`aplica ${r.effect}`);  // effects.apply(list, r.effect, tick)
```

Cuando la poción es un objeto del hub (comprada en la tienda, intercambiada), usarla es un recibo `destroy`, así que no se puede beber dos veces en dos dispositivos.

## Habilidades activas y pasivas

```ts
import { SkillBook, applyModifiers, createSkillState } from './game-kit';

const skills = new SkillBook<{ target: { hp: number } }>()
  .define({ id: 'fireball', cost: 10, cooldown: 40, range: 6, target: 'enemy', cast: (ctx, lvl) => { ctx.target.hp -= 30 + lvl * 5; } })
  .define({ id: 'toughness', passive: (lvl) => [{ stat: 'hp', bp: 500 + lvl * 250 }], trainingTable: [100, 300] }); // +5 %, +7,5 %, +10 %

const known = createSkillState();
skills.learn(known, { cls: 'mage', level: 10 }, 'toughness');
const stats = applyModifiers({ hp: 120 }, skills.passives(known)); // añade también effects.modifiers(list)
```

Una habilidad pasiva no se lanza (`'passive'`): cuenta mientras se conoce, y su nivel puede escalarla.

La clase, el nivel y un recurso solo cuentan si tu juego los tiene: `learn(state, {}, 'dash')` funciona en un juego sin ninguno. Tus propias condiciones van en `canLearn` (una misión hecha, una facción) y `canCast` (un tipo de arma, una postura, estar sobre el agua); las dos fallan con `'requirement'`.

## Tipos de daño

```ts
import { Rng } from '@mesh2play/core';
import { attack, damageType } from './game-kit';

const FIRE = damageType('fire');                        // fireMin, fireMax contra fireRes
const ICE = damageType('ice', { canMiss: true });
const rng = new Rng(7);
const r = attack(rng, { fireMin: 20, fireMax: 30 }, { fireRes: 2500 }, { kind: FIRE }); // un 25 % menos
```

La resistencia va en puntos básicos (2500 = 25 %), con un máximo del 100 %; un valor negativo es una debilidad, como mucho el doble de daño. Las resistencias salen del equipo, las pasivas y los efectos como cualquier otra estadística. Los `PHYSICAL`, `MAGIC` y `SPIRIT` incluidos mantienen la defensa plana (estilo MMORPG clásico); cualquier `AttackKind` puede tener las dos, y nombra sus propias estadísticas, también las que deciden un fallo (`hit: 'aim', dodge: 'evasion'`).

## Zonas PvP

```ts
import { canHarm, type ZoneRule } from './game-kit';

const zoneAt = (x: number, y: number): ZoneRule => (map.isSafe(x, y) ? 'safe' : pvpAreas.has(areaOf(x, y)) ? 'pvp' : 'pve');
const ok = canHarm(
  { id: 'a', kind: 'player', guild: 'red', level: 30 },
  { id: 'b', kind: 'player', guild: 'blue', level: 28 },
  zoneAt(10, 4),
  { wars: [['red', 'blue']], duels: [], protectBelow: 10 },
);
```

| Zona | Jugadores contra monstruos | Jugadores contra jugadores |
|---|---|---|
| `safe` (ciudades) | no | no |
| `pve` (campos) | sí | solo duelos y gremios en guerra |
| `pvp` | sí | sí (o solo jugadores marcados, con `pvpNeedsFlag`) |
| `arena` | sí | sí, sin protección de nivel bajo |

Los miembros del mismo grupo o gremio no se hacen daño salvo con `friendlyFire` (o en un duelo). Todas las pantallas ejecutan el mismo `canHarm`, así que un golpe en una ciudad simplemente se descarta, y una muerte en una zona PvP que sigue las reglas nunca se toma por trampa.

## Ejemplo: un juego de karts

Las mismas piezas con otra forma: el "equipo" es el kart, que se elige una vez antes de la carrera, y el "inventario" son dos huecos de objeto siempre visibles.

```ts
import { Rng } from '@mesh2play/core';
import { rollDrops, type DropTable } from '@mesh2play/core';
import { Inventory, checkLoadout, counterUid, createInventory, createItemRegistry, equipItem, equipmentStats, useItem, type EquipmentData } from './game-kit';

// Piezas: cada una con sus estadísticas; los nombres de los huecos son tuyos.
const parts = createItemRegistry().load({
  rookie: { type: 'driver', slot: 'driver', stats: { speed: 3, accel: 3, weight: 3 } },
  tube_frame: { type: 'body', slot: 'body', stats: { speed: 1, accel: 3, handling: 2 } },
  slick: { type: 'wheels', slot: 'wheels', stats: { speed: 2, handling: -1 } },
  sail: { type: 'wing', slot: 'wing', stats: { air: 2 } },
});

// Antes de la carrera: elige las piezas (de lo que el jugador tiene o ha desbloqueado) y bloquéalas.
const kart: EquipmentData = {};
for (const id of ['rookie', 'tube_frame', 'slick', 'sail']) equipItem(parts, {}, kart, { uid: `me-${id}`, id, qty: 1 });
const stats = equipmentStats(parts, kart);                 // { speed: 6, accel: 6, handling: 1, weight: 3, air: 2 }

// Cada par comprueba el kart que anuncia cada corredor: huecos correctos, nada vacío, y que sea suyo.
const problems = checkLoadout(parts, {}, kart, { required: ['driver', 'body', 'wheels', 'wing'], owns: (id) => unlocked.has(id) });

// Durante la carrera: dos huecos de objeto, que se llenan en cajas que dependen de tu posición.
const pickups = createItemRegistry().load({
  oil: { type: 'pickup', consumable: true },
  turbo: { type: 'pickup', consumable: true, effect: 'boost' },
  triple_bolt: { type: 'pickup', consumable: true, stack: 3 },   // tres usos en un hueco
});
const box = (place: number): DropTable => [{ chance: 10000, oneOf: place <= 2
  ? [{ item: 'oil', weight: 5 }, { item: 'triple_bolt', weight: 1, qty: 3 }]
  : [{ item: 'turbo', weight: 4 }, { item: 'triple_bolt', weight: 2, qty: 3 }] }];

const rng = new Rng(raceSeed);                                     // la semilla compartida de la partida
const held = new Inventory(createInventory(2), pickups, counterUid('me-'));
function onItemBox(place: number) {
  if (held.free === 0) return;                                     // los dos huecos llenos: la atraviesas
  const [got] = rollDrops(box(place), rng);
  if (got) held.add(got.item, got.qty);
}
function onUseButton() {
  const front = held.slots[0];
  if (!front) return;
  const r = useItem(held, pickups.get(front.id), undefined, { slot: 0 });
  if (r.ok && r.effect) ui.toast(`aplica ${r.effect}`);            // un acelerón; el aceite lo derramas tú
  held.compact();                                                  // el segundo objeto pasa delante
}
```

Lo que decides tú, no la librería: cuántos huecos, qué piezas existen y sus estadísticas, si se pueden cambiar a mitad de carrera (aquí no: simplemente dejas de llamar a `equipItem` cuando empieza), qué hace cada objeto y cómo dependen las probabilidades de la posición. El resultado de una carrera es un recibo `score` (firmado por [jueces](/es/guide/proof-of-play#jueces)), y desbloquear una pieza es un objeto en el hub, como en cualquier otro juego.

## Monturas, mascotas y habilidades

Las monturas, mascotas y habilidades son distintas en cada juego: un caballo en un MMO, un aerodeslizador en uno de carreras, una criatura que combate, un gato que solo te sigue. Por eso Mesh2Play no trae un "sistema de mascotas" que serviría para un solo juego. Trae las piezas de las que está hecho cualquiera de ellos, y ya funcionan juntas en multijugador:

| Necesitas | Pieza | Lo que ya resuelve |
|---|---|---|
| Una montura o mascota que es de alguien, se puede intercambiar y no se puede falsificar | un objeto del hub (`kind: 'mount.horse'`, `'pet.wolf'`) | propiedad, intercambio con custodia, el mercado (`category: 'mount'`), el libro mayor |
| Ir más rápido montado | un objeto con ranura de equipo + un efecto | estadísticas del equipo, mejoras que se acumulan o se renuevan, quitarlas por etiqueta |
| Una mascota que sigue y combate | una entidad con dueño, `greedyStep`, `attack` | movimiento y combate deterministas, replicados como cualquier entidad |
| Domar, eclosionar, probabilidad de captura | botín sellado + un recibo | no se puede repetir la captura; el hub crea la mascota una vez |
| Habilidades, tiempos de recarga, entrenamiento | `SkillBook` | reglas de aprendizaje, recargas, recarga global, entrenamiento clásico de MMORPG |

### Monturas

Una montura es un objeto con la ranura `mount`. Al equiparlo el caballo va a esa ranura; ir montado es un efecto, así que un golpe puede tirarte:

```ts
import { EffectBook, Inventory, applyModifiers, counterUid, createInventory, createItemRegistry, equipFromInventory, equipmentStats, type ActiveEffect } from './game-kit';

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

En multijugador el jinete es la entidad: su posición y una marca `mounted` llegan a los demás como cualquier otro campo, y la ejecuta su propio jugador (`own`), que comprueba la velocidad contra `stats.speed` en su `step`, igual que cada pantalla que la predice. Vender un caballo es vender el objeto del hub: `hub.sell(uid, { currency: 'gold', amount: 900 })`, y los demás lo encuentran con `hub.market({ category: 'mount' })`.

### Mascotas

Una mascota es una entidad con dueño. En cada tick da un paso hacia su dueño (o su objetivo) y combate con las mismas reglas que los jugadores:

```ts
import { Rng } from '@mesh2play/core';
import { attack, greedyStep } from './game-kit';

const mascota = { owner: 'p1', x: 4, y: 4, stats: { dcMin: 2, dcMax: 5, acc: 10 } };
const dueno = { x: 9, y: 4 };
const rng = new Rng(semilla);                                 // un RNG con semilla: todos los pares obtienen lo mismo

const dir = greedyStep(mascota.x, mascota.y, dueno.x, dueno.y, (x, y) => mapa.bloqueado(x, y));
if (dir >= 0) darUnPaso(mascota, dir);                        // seguir
const golpe = attack(rng, mascota.stats, lobo.stats);         // combatir como un jugador
```

Quién ejecuta la mascota: el jugador de su dueño, como otra de sus cosas (`world.spawn('pet', 'wolf')`), y la ve quien ve al jugador. Su nivel y sus habilidades viven en los atributos del objeto (`attrs: { level: 7, skills: ['bite'] }`), que solo cambian con recibos, así que el nivel de una mascota no se puede editar a mano.

### Domar y eclosionar

La probabilidad de domar o eclosionar sale del botín sellado, así que reintentar el mismo huevo da la misma mascota:

```ts
const tirada = await game.loot(`egg:${uidDelHuevo}`); // mismo resultado en cada intento hasta reclamarlo
const lobo = tirada.chance(2500);                    // 25 %
// Un recibo que concede `pet.wolf`, comprobado como cualquier valor; el hub crea el objeto.
```

### Habilidades

`SkillBook` guarda las reglas: quién puede aprender una habilidad, recargas, recarga global y entrenamiento por uso, como en los MMORPG clásicos. Lo que hace una habilidad es tu código, ejecutado de forma determinista por todos los pares:

```ts
import { SkillBook, createSkillState } from './game-kit';

const habilidades = new SkillBook<{ target: { hp: number } }>()
  .define({ id: 'firebolt', classes: ['mage'], reqLevel: 7, cooldown: 30, cost: 10, trainingTable: [100, 300, 900], cast: (ctx, nivel) => { ctx.target.hp -= 20 + 10 * nivel; } });

const estado = createSkillState();
habilidades.learn(estado, { cls: 'mage', level: 9 }, 'firebolt');
habilidades.cast(estado, { cls: 'mage', level: 9, resource: 50 }, 'firebolt', { target: monstruo }, tick); // null = lanzada, o por qué no
habilidades.train(estado, 'firebolt', 40);                    // sube de nivel con el uso
```

Las monturas y mascotas también pueden tener habilidades: dale a la mascota su propio `SkillState`.

### Por qué no un sistema de mascotas ya hecho

Todo juego que trae uno acaba peleándose con él. Lo difícil (una propiedad que no se puede falsificar, el comercio, el combate determinista, una mascota que ejecuta el dispositivo de su dueño y ven todos) está en la librería; lo que hace que tus mascotas sean tuyas (cómo son, qué hacen, cómo suben de nivel) se queda en tu código, en unas pocas decenas de líneas.

## Hazlo tuyo

Cada pieza es opcional y pequeña. Añade campos con `meta`, cuenta tus propios eventos de misión, guarda el calendario donde quieras, amplía el esquema de objetos con `ItemSchema.extend`, o escribe tu propia regla en lugar de `canHarm` (karma, recompensas por cabeza, territorio): solo tiene que ser determinista. Mira [Añadir lo tuyo](/es/guide/extending).

## Pruébalo

Fabricar, habilidades y eventos, cada uno por separado:

<Demo src="/demos/concepts/craft.html" title="Fabricar" code="examples/concepts/craft/main.ts" />

<Demo src="/demos/concepts/skills.html" title="Habilidades y efectos" code="examples/concepts/skills/main.ts" />

<Demo src="/demos/concepts/events.html" title="Eventos con un mismo reloj" code="examples/concepts/events/main.ts" />

## Si algo falla, y qué sigue

- Un objeto aparece y luego desaparece: lo dio la pantalla, no un recibo.
- Sigue con [el botín](/es/guide/drops) y [añadir lo tuyo](/es/guide/extending).
