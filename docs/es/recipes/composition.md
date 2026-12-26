# Construcción, casas y mejoras

Un único modelo genérico cubre cualquier mecánica de «meter o montar cosas en otras cosas»: **un objeto puede contener otros objetos**. Mesh2Play no decide qué es una casa, un coche o una base; eso lo decide tu juego. El hub solo garantiza la propiedad, los bloqueos y la atomicidad.

| Tu juego | Contenedor | Contenido |
|---|---|---|
| Casas / decoración | `house.plot` | muebles con `x`, `y`, `rot` |
| Construcción de bases, túneles, vóxeles | `base.claim` | bloques/tramos con `x`, `y`, `z` |
| Tuneo de coches / equipo de monturas / mejoras de armas | `vehicle.car`, `mount.horse` | piezas en `slot` con nombre (`engine`, `saddle`) |
| Almacenamiento | `chest` | objetos, sin coordenadas |
| Escaparate, vitrina de trofeos, acuario… | cualquiera | cualquiera |

## Meter objetos en un contenedor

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

## Mejoras: cambiar los atributos de un objeto

Subir de nivel una montura, tunear un motor, reparar un arma o encantar una armadura es un recibo `modify` firmado por una máquina tuya (un [juez](/es/guide/proof-of-play#jueces)): cambia lo que tiene un jugador, así que los propios jugadores no pueden firmarlo.

```ts
{ kind: 'modify', player: accountId, data: { items: [{ uid: engineUid, attrs: { level: 3, tuned: true, broken: null } }] }, … }
// fusión: se añaden claves nuevas, se sustituyen las existentes, null borra una clave; todo o nada
```

Las piezas montadas (`in:<contenedor>`) se pueden mejorar; los objetos en un intercambio o en el mercado no (la otra parte aceptó lo que vio). Cobra la mejora en el mismo lote con un recibo `consume` (`remove: { gold: 300 }`).

## Visitar y construir juntos

Cada contenedor puede ser su propia sala en la red (`house:<uid>`, `base:<uid>`). Para construir juntos, lleva la casa como una [cosa compartida](/es/guide/how-it-works#_4-cosas-compartidas-un-comite) a la que va lo que coloca cada uno (`act`), y que su dueño la guarde con `setContents`.
