# @mesh2play/world

Mapas de casillas, generación de terreno, direcciones, área de interés, caminos y sectores.

```bash
npm i @mesh2play/world
```

## Direcciones

8 direcciones en sentido horario desde el norte: `0=N 1=NE 2=E 3=SE 4=S 5=SO 6=O 7=NO`.

```ts
import { DIRS, dirTo, stepDir, tileDist, opposite } from '@mesh2play/world';
stepDir(5, 5, 2);        // [6, 5]
dirTo(0, 0, 3, 3);       // 3 (SE)
tileDist(0, 0, 3, 1);    // 3 (las diagonales cuentan 1)
```

## TileMap

```ts
import { TileMap } from '@mesh2play/world';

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

## generateTerrain

Terreno exterior determinista (hierba, tierra, bosquecillos, rocas, charcas, borde y pueblos):

```ts
const map = generateTerrain({ width: 160, height: 160, seed: 1337, towns: [{ x: 70, y: 70, w: 21, h: 21 }] });
```

Para mapas hechos a mano, crea un `TileMap` con lo que exporte tu editor (por ejemplo, Tiled).

## AOIGrid: área de interés

```ts
const aoi = new AOIGrid({ cellSize: 16, radius: 1 });   // ve 3x3 celdas = 48x48 casillas
aoi.set(id, x, y, 'player');                            // insertar o mover
aoi.delete(id);
[...aoi.near(x, y)];                                    // ids en celdas cercanas
[...aoi.within(x, y, 6, 'player')];                     // a 6 casillas exactas
aoi.anyNear(x, y, 'player');                            // ¿algún jugador cerca? (dormir IA)
const { enter, leave, stay } = aoi.diff(known, x, y);   // cambios de visibilidad
```

**Cómo elegir la distancia de visión.** Más visión significa más jugadores a la vista y, por tanto, más ancho de banda (unos 117 kbit/s por jugador con 14 casillas en el ejemplo del jefe de mundo). Menos visión tiene un mínimo: dos jugadores que caminan el uno hacia el otro deben verse antes de encontrarse. Si se mueven a `velocidad` casillas por segundo y actualizas lo que ve cada uno (o los sectores que escucha) cada `refresco` segundos, usa al menos `2 × 2 × velocidad × refresco` casillas. A 4 casillas/s con un refresco cada 0,5 s, son 8 casillas.

## Caminos

```ts
findPath(sx, sy, tx, ty, (x, y) => map.isBlocked(x, y), { maxNodes: 4000 });
greedyStep(x, y, tx, ty, blocked);   // un paso barato hacia el objetivo (IA)
```

`findPath` es A* con montículo binario; no corta esquinas entre dos bloqueos salvo que actives `cutCorners`.

## SectorGrid

Divide el mundo en sectores (unidades de simulación) y regiones (coordinadores). Ver [Arquitectura](/es/guide/architecture#sectores-y-regiones).

```ts
const grid = new SectorGrid({ width: 1024, height: 1024, sectorSize: 64, regionSize: 4 });
grid.sectorOf(x, y); grid.bounds(s); grid.neighbors(s);
grid.ownerOf(actual, x, y, 2); grid.ghostSectors(x, y, 8);
grid.regionOf(s); grid.sectorsInRegion(r);
```

[Referencia completa (inglés) →](/api/)

## SectorHandoff

Pasa la autoridad sobre una entidad al host del siguiente sector sin huecos ni doble simulación (reintentos, duplicados y vecinos caídos resueltos). Consulta [Sectores en la práctica](/es/guide/sectors#cruzar-un-borde-propiedad-pegajosa-y-fantasmas).

```ts
const traspaso = new SectorHandoff<Estado, Entrada>({ send, accept });
traspaso.release(id, haciaHost, tick, estado, entradasPendientes);
traspaso.receive(de, msg);    // → [{ type: 'adopt', … }] o [{ type: 'released', … }]
traspaso.tick(tick); traspaso.abandon(hostCaido); traspaso.isLeaving(id); traspaso.forget(id);
```

## Física en punto fijo

Círculos deterministas con colisión contra casillas y separación según la masa, solo con enteros (1 casilla = `FX` = 256 unidades).

```ts
const physics = new FixedPhysics({ solid: (tx, ty) => mapa.isBlocked(tx, ty) });
physics.add({ id: 1, x: toFx(3.5), y: toFx(2), vx: 40, vy: 0, r: FX / 2, mass: 1 });
const contacts = physics.step();   // [[idA, idB], …]
```

## RemoteActions

Acciones sobre entidades de otro host de sector (un golpe al otro lado de una frontera): reintentadas, reenviadas tras un traspaso, aplicadas exactamente una vez, sin suplantación. Mira [Sectores en la práctica](/es/guide/sectors#actuar-al-otro-lado-de-una-frontera).

## VoxelWorld

Mundos de bloques en trozos de 16³: `get`, `set`, `takeDirty()` (lo que ha cambiado), `encode()` / `decode()` (compacto y validado), `chunkKey`, `chunksAround`. Mira [Un mundo compartido persistente](/es/recipes/shared-world).

`AOIGrid({ layerHeight })` hace la zona de interés 3D: la altura es el último argumento de `set`, `near`, `within`, `anyNear` y `diff`. Mira [Juegos 3D](/es/guide/3d).

## Otras utilidades

| Export | Para qué sirve |
|---|---|
| `CHUNK` | Lado de un trozo de `VoxelWorld`, en bloques (16). |
| `DEFAULT_LEGEND` | Leyenda de casillas que usa `generateTerrain`; cópiala y amplíala con las tuyas. |
| `fromFx(v)` | De punto fijo a casillas, solo para dibujar (lo contrario de `toFx`). |
| `inRect(r, x, y)` | ¿Está un punto dentro de un rectángulo (salas de `generateTerrain`)? |
