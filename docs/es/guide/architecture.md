# Un juego con servidor propio

La mayoría de los juegos no lo necesita: con [`joinWorld`](/es/guide/how-it-works) los jugadores ejecutan el juego, y [escala](/es/guide/scaling) sin él. Esta página es para quien quiere aun así un servidor propio: uno que lo decide todo, para un mundo que tiene que seguir solo o cuyas reglas no puede ver ningún jugador.

## Un servidor autoritativo

```
 Navegador / móvil                    Servidor de juego                       Datos
┌─────────────────────┐ intenciones  ┌─────────────────────────────┐        ┌──────────┐
│ controles, dibujo   │ ───────────▶ │ @mesh2play/weave (valida)   │        │ Postgres │
│ (mesh2play)         │              │ @mesh2play/game  (reglas,   │ ─────▶ │ cuentas  │
│ @mesh2play/verified │ ◀─────────── │   entidades, quién está     │        │ objetos  │
└─────────────────────┘ cambios de   │   cerca)                    │        └──────────┘
                        lo cercano   │ @mesh2play/verified         │
                                     │   (Replicator)              │
                                     └─────────────────────────────┘
```

El cliente nunca decide nada importante: *speedhack*, duplicación de objetos y edición de memoria quedan descartados por diseño.

## Servidores virtuales por región

Un **servidor virtual** agrupa a los jugadores de una zona geográfica (EU, NA, ASIA…) para tener menos ping. Técnicamente es el mismo servidor desplegado en otra región, con su propio mundo o compartiendo la base de datos de cuentas.

## Cuando un proceso no basta

Divide por lo que no habla con el resto, lo más barato primero:

- **Instancias**: cada mazmorra, arena o partida en su propio proceso (o máquina), con los jugadores que tiene. Entre ellas no cruza nada salvo la base de datos de cuentas.
- **Regiones**: un [servidor virtual](#servidores-virtuales-por-region) por zona, cada uno con su propio mundo.
- **El mundo en las máquinas de los jugadores**: el mundo abierto de [`joinWorld`](/es/guide/open-world), donde cada jugador ejecuta lo que controla y unos pocos llevan lo que comparten todos. Ahí nada crece con la multitud, así que ningún proceso hay que dividirlo. Ver [Escalar a millones](/es/guide/scaling).

## Capacidad medida

La [prueba de carga](/es/examples/benchmark) ejecuta el servidor de la mazmorra (movimiento, IA de monstruos, combate, AOI, replicación por deltas y codificación MessagePack) en **un solo proceso de Node**:

| Jugadores | Tick medio | Tick p99 | Presupuesto |
|---|---|---|---|
| 250 | ~1,8 ms | ~14 ms | 50 ms |
| 1000 | ~9 ms | ~28 ms | 50 ms |
| 2000 | ~21 ms | ~44 ms | 50 ms |

Es decir, un proceso aguanta aproximadamente entre 1000 y 2000 jugadores simultáneos a 20 Hz con esa carga; a partir de ahí, divídelo como arriba. Los números dependen de tu lógica y de tu hardware: ejecuta `npm run bench` en el tuyo.

Consejos:

- Red a 10 Hz aunque la simulación vaya a 20 Hz.
- `msgpackCodec()` en producción; carril no fiable para posiciones.
- Duerme a los monstruos sin jugadores cerca (`aoi.anyNear(x, y, 'player')`).
- Usa `Replicator({ maxUpdates })` para limitar el ancho de banda por cliente.

## Persistencia

Guarda los personajes al desconectar y cada 30–60 s. Las operaciones de valor (comercio, subastas) deben ser **transacciones** de base de datos, nunca dos escrituras separadas.
