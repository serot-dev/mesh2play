# Arquitectura y escalado

## Modelo recomendado: servidor autoritativo

```
 Navegador / móvil                   Servidor de juego                     Datos
┌──────────────────┐ intenciones  ┌───────────────────────────┐        ┌──────────┐
│ @mesh2play/client    │ ───────────▶ │ @mesh2play/net (validación)   │        │ Postgres │
│ render + input   │              │ @mesh2play/ecs + rules        │ ─────▶ │ cuentas  │
│ @mesh2play/sync      │ ◀─────────── │ @mesh2play/world (AOI)        │        │ objetos  │
└──────────────────┘ deltas, solo │ @mesh2play/sync (replicador)  │        └──────────┘
                     lo cercano   └───────────────────────────┘
```

El cliente nunca decide nada importante: *speedhack*, duplicación de objetos y edición de memoria quedan descartados por diseño.

## Servidores virtuales por región

Un **servidor virtual** agrupa a los jugadores de una zona geográfica (EU, NA, ASIA…) para tener menos ping. Técnicamente es el mismo servidor desplegado en otra región, con su propio mundo o compartiendo la base de datos de cuentas.

## Sectores y regiones

Cuando un proceso no basta, `SectorGrid` divide el mapa:

```ts
import { SectorGrid } from '@mesh2play/world';
const grid = new SectorGrid({ width: 1024, height: 1024, sectorSize: 64, regionSize: 4 });

grid.sectorOf(x, y);               // qué sector simula esta casilla
grid.ownerOf(dueno, x, y, 2);      // nuevo dueño solo cuando está claramente dentro → traspasar la entidad
grid.ghostSectors(x, y, 8);        // vecinos que deben «ver» esta entidad
grid.regionOf(sector);             // región = grupo de sectores (coordinador)
```

- **Sector**: unidad de simulación; asígnalo a un proceso, una máquina o un tribunal de modo Mesh.
- **Fantasmas**: las entidades a menos de `margin` casillas de un borde se replican en solo lectura en el sector vecino, para verse y luchar a través de la frontera.
- **Región** («host de hosts»): coordina los traspasos entre sus sectores y mueve los sectores con más carga a otras máquinas.

### Protocolo de traspaso

1. El sector A detecta el cruce (`crossing`).
2. A envía a B el estado de la entidad y deja de simularla.
3. B confirma; si no lo hace a tiempo, A la recupera.
4. Los clientes cercanos no notan nada: la entidad ya existía en B como fantasma.

Mesh2Play aporta las piezas (`crossing`, `ghostSectors`, snapshots, transportes). En modo Mesh, [`ElasticSectors`](/es/packages/mesh#sectores-elasticos) divide y une sectores según la carga y [`TribunalSession`](/es/packages/mesh#relevo) los mueve entre nodos de jugadores. Mira [Escalar a millones](/es/guide/scaling) para la visión completa.

## Capacidad medida

La [prueba de carga](/es/examples/benchmark) ejecuta el servidor de la mazmorra (movimiento, IA de monstruos, combate, AOI, replicación por deltas y codificación MessagePack) en **un solo proceso de Node**:

| Jugadores | Tick medio | Tick p99 | Presupuesto |
|---|---|---|---|
| 250 | ~1,8 ms | ~14 ms | 50 ms |
| 1000 | ~9 ms | ~28 ms | 50 ms |
| 2000 | ~21 ms | ~44 ms | 50 ms |

Es decir, un proceso aguanta aproximadamente entre 1000 y 2000 jugadores simultáneos a 20 Hz con esa carga; a partir de ahí, reparte sectores entre procesos. Los números dependen de tu lógica y de tu hardware: ejecuta `npm run bench` en el tuyo.

Consejos:

- Red a 10 Hz aunque la simulación vaya a 20 Hz.
- `msgpackCodec()` en producción; carril no fiable para posiciones.
- Duerme a los monstruos sin jugadores cerca (`aoi.anyNear(x, y, 'player')`).
- Usa `Replicator({ maxUpdates })` para limitar el ancho de banda por cliente.

## Persistencia

Guarda los personajes al desconectar y cada 30–60 s. Las operaciones de valor (comercio, subastas) deben ser **transacciones** de base de datos, nunca dos escrituras separadas.
