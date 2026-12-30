---
description: "Lo que perdura y se comparte con Mesh2Play: un mapa hecho entre todos, un documento, una casa con sus muebles, mejoras."
---
# Guardar y compartir un espacio

Lo que el mundo guarda entre sesiones y comparte entre jugadores: los bloques de un mapa de vóxeles, los edificios de una ciudad, las propiedades de una ciudad de mundo abierto, el estado de un asedio. El hub lo guarda como **datos compartidos**: valores pequeños (≤ 64 KB) por `space` y `key`, cada uno con su versión.

<Drawing name="kept" />

En una app es donde se guarda el documento, el tablero o la disposición de la sala: [el tablero de tareas](/es/guide/board) lo hace en diez líneas.

## Quién puede escribir

| Espacio | Quién escribe | Ejemplo |
|---|---|---|
| `player:<id de tu cuenta>` (y `player:<id>:…`) | ese jugador, y los servidores en los que confías (`/admin/trust`); nunca otro jugador, por mucha reputación que tenga | tu parcela, tu base, la distribución de tu casa |
| cualquier otro | cuentas con reputación: tus propios servidores, jueces | la ciudad, el mundo exterior, el estado de una mazmorra |

Cualquiera con sesión puede leer. Cada escritura lleva la versión que sustituye, así que dos escritores nunca se pisan: con `409 conflict`, vuelve a leer y reintenta. Los espacios propios de un jugador guardan como mucho 1.000 claves y 4 MiB en total (`409 limit_reached` por encima), escriba quien escriba en ellos; los demás espacios guardan hasta 100.000 claves de 64 KB cada una y solo los escriben cuentas con reputación, así que elige `judgeMinReputation` teniéndolo en cuenta y banea a quien abuse.

```ts
const cur = await game.hub!.sharedGet('town:oakvale', 'gate');            // { version: 0, data: null } si es nuevo
await game.hub!.sharedPut('town:oakvale', 'gate', cur.version, { open: true });

let after = '';                                                           // carga un espacio entero, 100 claves cada vez
for (;;) {
  const page = await game.hub!.sharedList('town:oakvale', after);
  for (const e of page.entries) aplicar(e.key, (await game.hub!.sharedGet('town:oakvale', e.key)).data);
  if (page.entries.length < 100) break;
  after = page.cursor;
}
```

Las claves se ordenan byte a byte en los dos hubs (`A` antes que `a`), así que el mismo listado sale igual en todas partes.

## Bloques: VoxelWorld

Para un mundo de bloques, `VoxelWorld` (del [kit de juego](/es/examples/game-kit)) guarda los bloques en trozos (chunks) de 16³, te dice qué trozos han cambiado y empaqueta un trozo en unos cientos de bytes para los datos compartidos:

```ts
import { VoxelWorld, chunksAround } from './game-kit';

const world = new VoxelWorld();
world.set(10, 64, -3, PIEDRA);                        // los bloques son números 0–65535 (0 = aire)
for (const key of world.takeDirty()) {                // solo lo que ha cambiado
  const cur = await game.hub!.sharedGet('world:overworld', key);
  await game.hub!.sharedPut('world:overworld', key, cur.version, world.encode(key));
}
for (const key of chunksAround(me.x, me.y, me.z, 4)) { /* carga primero los trozos más cercanos */ }
```

`decode()` rechaza un trozo que no llene exactamente 4096 bloques válidos. Mientras los jugadores están juntos, lleva los cambios de cada zona como una [cosa compartida](/es/guide/things#cosas-compartidas-de-todos) (sus reglas comprueban quién puede colocar qué); los datos compartidos son lo que queda cuando todos se han ido.

`examples/voxels` construye un pueblo pequeño: una jugadora construye una casa en su parcela, tu servidor coloca la muralla del pueblo, y un jugador que llega después carga las dos cosas y ve exactamente lo mismo. Al jugador sin reputación se le rechaza cuando intenta escribir en el pueblo o en la parcela de ella:

<Shot src="/frames/voxels-build.png" alt="Vista desde arriba de cada pantalla: la casa (tejado en rojo) en la parcela de ana y la muralla del pueblo (gris). Lo que ben carga después es idéntico">

**Qué ves:** un pequeño pueblo de vóxeles visto desde arriba, en tres pantallas.

**Leyenda:** bloques rojos, el tejado de la casa que ana construyó en su parcela; bloques grises, la muralla del pueblo que puso el servidor.

**Fíjate en:** el tercer panel, lo que carga ben cuando llega más tarde, es idéntico a lo construido: los datos compartidos guardaron el pueblo cuando todos se fueron.

</Shot>

## Construcción, casas y mejoras

Un único modelo genérico cubre cualquier mecánica de «meter o montar cosas en otras cosas»: **un objeto puede contener otros objetos**. Mesh2Play no decide qué es una casa, un coche o una base; eso lo decide tu juego. El hub solo garantiza la propiedad, los bloqueos y la atomicidad.

| Tu juego | Contenedor | Contenido |
|---|---|---|
| Casas / decoración | `house.plot` | muebles con `x`, `y`, `rot` |
| Construcción de bases, túneles, vóxeles | `base.claim` | bloques/tramos con `x`, `y`, `z` |
| Tuneo de coches / equipo de monturas / mejoras de armas | `vehicle.car`, `mount.horse` | piezas en `slot` con nombre (`engine`, `saddle`) |
| Almacenamiento | `chest` | objetos, sin coordenadas |
| Escaparate, vitrina de trofeos, acuario… | cualquiera | cualquiera |

### Meter objetos en un contenedor

```ts
const v = await hub.contents(carUid);                       // { version: 0, entries: [] }
await hub.setContents(carUid, v.version, [
  { uid: engineUid, slot: 'engine' },
  { uid: wheelsUid, slot: 'wheels' },
]);
await hub.setContents(houseUid, 0, [{ uid: sofaUid, x: 2, y: 3, rot: 90 }]);
await hub.setContents(baseUid, 0, [{ uid: tunel1, x: 10, y: -2, z: -1 }, { uid: tunel2, x: 11, y: -2, z: -1 }]);
```

Reglas que aplica el hub:

- Solo el dueño cambia un contenedor, y solo con objetos suyos; `version` impide que dos dispositivos se pisen.
- Los objetos contenidos quedan bloqueados (`in:<contenedor>`): no se pueden vender ni intercambiar mientras están montados. Quítalos para liberarlos.
- Un contenedor con contenido no se puede vender ni intercambiar hasta vaciarlo (nada de «vender una casa con el sofá de otro dentro»).
- Los nombres de `slot` son únicos en cada contenedor; qué slots existen (`engine`, `wheels`…) es una regla de tu juego.
- Hasta 500 entradas; coordenadas enteras en tus unidades; `rot` de 0 a 359.

Cualquiera puede leer un contenedor (`hub.contents(uid)`), así que visitar una casa o mirar el coche de un rival no necesita nada más.

### Mejoras: cambiar los atributos de un objeto

Subir de nivel una montura, tunear un motor, reparar un arma o encantar una armadura es un recibo `modify` firmado por una máquina tuya (un [juez](/es/guide/proof-of-play#jueces)): cambia lo que tiene un jugador, así que los propios jugadores no pueden firmarlo.

```ts
{ kind: 'modify', player: accountId, data: { items: [{ uid: engineUid, attrs: { level: 3, tuned: true, broken: null } }] }, … }
// fusión: se añaden claves nuevas, se sustituyen las existentes, null borra una clave; todo o nada
```

Las piezas montadas (`in:<contenedor>`) se pueden mejorar; los objetos en un intercambio o en el mercado no (la otra parte aceptó lo que vio). Cobra la mejora en el mismo lote con un recibo `consume` (`remove: { gold: 300 }`).

### Visitar y construir juntos

Cada contenedor puede ser su propia sala en la red (`house:<uid>`, `base:<uid>`). Para construir juntos, lleva la casa como una [cosa compartida](/es/guide/things#cosas-compartidas-de-todos) a la que va lo que coloca cada uno (`act`), y que su dueño la guarde con `setContents`.

## Pruébalo

<Demo src="/demos/concepts/space.html" title="Un espacio que construyen todos" code="examples/concepts/space/main.ts" />

## Si algo falla, y qué sigue

- `409 conflict`: alguien escribió antes. Vuelve a leer y repite tu cambio.
- Sigue con [la economía](/es/guide/economy) y [sin conexión](/es/guide/offline).
