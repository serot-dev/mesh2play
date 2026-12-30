# Jugabilidad: objetos, efectos, crafteo, misiones, eventos y PvP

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

Los eventos son tuyos (`kill`, `collect`, `craft`, `win`…), así que una misión puede contar cualquier cosa que haga tu juego; `canAccept` añade tus propias condiciones (una facción, la hora del día). Cuando la recompensa vale algo, cada paso es una nota que firma su comité (`gives` con `kind: 'quest'`) y la recompensa es un regalo aparte cuando se confirma el último: no depende de lo que diga una pantalla y no se puede cobrar dos veces ([lo que da una cosa](/es/guide/how-it-works#lo-que-da)).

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

## Hazlo tuyo

Cada pieza es opcional y pequeña. Añade campos con `meta`, cuenta tus propios eventos de misión, guarda el calendario donde quieras, amplía el esquema de objetos con `ItemSchema.extend`, o escribe tu propia regla en lugar de `canHarm` (karma, recompensas por cabeza, territorio): solo tiene que ser determinista. Mira [Añadir mecánicas nuevas](/es/guide/extending).
