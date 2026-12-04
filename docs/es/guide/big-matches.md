---
description: "Cuántos jugadores caben en una sala o un mundo de Mesh2Play, y cómo hacer carreras, arenas y battle royale con decenas o cientos de jugadores con las piezas que ya existen: sectores, traspasos, crowd shards, predicción y límites por sala."
---
# Partidas grandes: muchos jugadores en una carrera o una arena

Cuántos jugadores pueden jugar juntos depende de **quién simula qué**, no del hub. Esta página dice dónde se queda cada modelo y cómo hacer un juego que pase de ahí (una carrera con 64 corredores, un battle royale con 100 jugadores) con piezas que Mesh2Play ya tiene y prueba. No hace falta ningún paquete nuevo: es una forma de combinarlas.

## Cuántos jugadores, con cada modelo

| Modelo | Jugadores en una partida | Por qué se queda ahí |
|---|---|---|
| **Rollback** ([`Netplay`](/es/recipes/netplay)): cada pantalla simula la partida entera con las entradas de todos | hasta **~8** | Cada jugador manda sus entradas a todos los demás, y una entrada que llega tarde hace que cada pantalla vuelva a simular a todos. Lucha, carreras pequeñas, juegos de fiesta |
| **Un anfitrión por sala** ([`Replicator`](/es/recipes/rooms), interpolación): un jugador lleva la partida y los demás le mandan entradas y reciben su estado | **~16–64** | La subida y la CPU del anfitrión. Deportes, cooperativos, shooters de 2 a 16 |
| **Sectores**: cada zona tiene su anfitrión y los jugadores pasan de una a otra | **cientos o miles** en un mismo mundo | Cada anfitrión solo lleva su zona. Un sector de 64 jugadores cuesta a su anfitrión menos de 1 ms por tick |
| **Crowd shards** en un mismo sitio (un jefe de mundo, el último círculo de un battle royale) | **más de 150 en un sitio** | Un sitio tiene tantos anfitriones como pide su multitud, cada uno con unos 60 jugadores |

El navegador pone un límite más: aguanta unas decenas de conexiones WebRTC como mucho, así que «todos conectados con todos» deja de funcionar a partir de unos 20–30 jugadores. Con sectores y crowd shards cada cliente se conecta **solo con su anfitrión**.

## El límite del hub por sala

Sea cual sea el modelo, el propio hub limita cada sala de señalización: `maxRoomPeers` (64 por defecto) y `roomLimits` por el principio del nombre de la sala. Quien llega a una sala llena recibe `409 room_full`; a los que ya están dentro nunca se les rechaza, y en PHP las peticiones en paralelo nunca la llenan de más. Pon ahí los tamaños reales de tu juego, para que un cliente modificado no pueda meter más jugadores:

```ts
const hub = createHub({
  secret,
  roomLimits: { 'pub:mygame:duel:': 2, 'pub:mygame:race:': 8, 'mygame-br-': 100 },
});
```

Con sectores, el anfitrión de cada sector y sus jugadores se encuentran en una sala propia (por ejemplo `mygame-br-<partida>-<sector>`), así que el límite protege cada una. Mira [Salas públicas](/es/guide/hub#salas-publicas).

## Una carrera con 64 corredores

Un circuito es una tira larga, así que sus sectores son **tramos**. Los primeros y los últimos están lejos y nunca se tocan; el pelotón del medio es donde un tramo tiene muchos corredores.

1. **Sectores a lo largo del circuito.** Un `SectorGrid` tan alto como el circuito tiene una sola fila de sectores: cada uno es un tramo. Que un tramo mida al menos el doble del alcance más largo (un empujón, un objeto) más el margen de propiedad ([¿de qué tamaño es un sector?](/es/guide/sectors)).
2. **Cada tramo tiene un anfitrión**, un corredor con buena conexión, mejor si es uno de los que van por ese tramo. Lleva a los corredores, las cajas y las criaturas de su tramo.
3. **Tu corredor se predice** en tu pantalla (`Reconciler`): no hay retraso al pulsar saltar. Los demás se dibujan un poco en el pasado con lo que manda el anfitrión (`InterpolationBuffer`).
4. **Pasar al tramo siguiente** no se nota: los corredores cerca de una frontera ya son fantasmas en el tramo de al lado, y `SectorHandoff` entrega al corredor en un tick concreto. La propiedad pegajosa evita que un corredor vaya y venga sobre la línea ([sectores en la práctica](/es/guide/sectors)).
5. **Un empujón o un objeto que golpea al otro lado de una frontera** llega al dueño del corredor golpeado, una sola vez, con `RemoteActions`.
6. **Los resultados** los firma el anfitrión de cada tramo y los comprueban auditores que vuelven a simularlo, como en cualquier sector ([tribunales](/es/guide/mesh-mode)).

```ts
// El circuito como tira de sectores: una fila, cada sector un tramo de 96 casillas.
const grid = new SectorGrid({ width: track.width, height: track.height, sectorSize: 96 });
// El anfitrión de un tramo, en cada tick, por cada corredor que lleva:
const next = grid.ownerOf(mine, runner.x, runner.y, 4);
if (next !== mine) handoff.release(runner.id, hostOf(next), tick, snapshot(runner), pendingInputs(runner));
// Tu pantalla: tu corredor predicho, los demás interpolados.
const me = new Reconciler(start, stepRunner);
const seq = me.predict(input);          // manda { seq, input } al anfitrión de tu tramo
me.reconcile(fromHost.state, fromHost.ack);
const other = new InterpolationBuffer(100);
other.push(performance.now(), fromHost.x, fromHost.y);
```

Hasta 8 jugadores, el rollback sigue siendo lo mejor: todos ven a todos exactamente y no hace falta anfitrión. A partir de ahí, el modelo de arriba es el que escala.

## Un battle royale con 100 jugadores

1. **El mapa** lo divide `ElasticSectors`: las zonas llenas se parten, las vacías se juntan, y solo la autoridad de la partida (su tribunal, o el hub) publica la distribución, una vez por época ([sectores en la práctica](/es/guide/sectors)).
2. **Las peleas cerca de una frontera** se llevan como en la carrera: fantasmas, `SectorHandoff`, `RemoteActions`. Los disparos se juzgan en el tick que veía quien disparó, con un rebobinado limitado ([compensación de latencia](/es/guide/latency#compensacion-de-latencia-shooters)).
3. **El último círculo** junta a todos en un sitio. Dale `CrowdShards`: un anfitrión por cada unos 60 jugadores, cada jugador hablando solo con el suyo, y lo compartido (la tormenta, un suministro) con un único dueño.
4. **Lo que recibe cada jugador** tiene un tope: `Replicator({ maxUpdates })` manda primero lo más cercano y nunca deja sin datos a lo lejano; `DeltaCodec` hace cada actualización unas 3,5 veces más pequeña que JSON.
5. **Un anfitrión que se cae** lo sustituye uno de reserva en medio segundo ([la red de jugadores](/es/guide/mesh-network)); uno que hace trampas lo pillan los auditores que vuelven a simular su sector.
6. **Un sitio sobrecargado** va un poco más lento en vez de romperse (`TimeDilation`), y los sectores vecinos que comparten la pelea lo siguen.

```ts
const sectors = new ElasticSectors({ width: 2048, height: 2048, maxLoad: 48, minSize: 96 });
const crowd = new CrowdShards({ perShard: 60 });
// La autoridad de la partida, una vez por época:
sectors.update(alivePlayers);
publish(sectors.toJSON());
crowd.update(playersInCircle.length, rankedCandidates);
publish(crowd.toJSON());
// Cada anfitrión, en cada tick:
const speed = dilation.record(tickCostMs, slowestNeighbourBp);
```

Para un juego comercial, ten preparada una alternativa: si en el último círculo ningún jugador tiene subida suficiente para hacer de anfitrión, el hub puede mandar ese sector a un servidor tuyo. Es un sector durante los últimos minutos, no un servidor por partida.

## Un MMO: más jugadores sin más hub

En un MMO el mundo se divide en sectores, y las mazmorras, arenas y partidas son salas con su propio anfitrión ([qué piezas para cada juego](/es/guide/game-types)). Un sector lleva unos 64 jugadores por anfitrión y un crowd shard unos 60, así que el mundo crece añadiendo anfitriones, y **los anfitriones son las máquinas de los propios jugadores**. Medido: 600 jugadores en un asedio repartidos en 15 sectores, el más lleno con 55; una difusión que llega a 50.000 nodos simulados en 10 saltos como mucho.

Lo que paga el hub no crece con las peleas: cuentas, guardado, recibos y señalización (un jugador parado consulta cada unos 25 s). Un millón de jugadores necesita unos veinte servidores pequeños y una base de datos, con la simulación en las máquinas de los jugadores ([escalar](/es/guide/scaling)). Lo que sí cuesta dinero al crecer: un relé TURN si ocultas las direcciones de los jugadores, y la moderación y la operación.

## Antes de lanzar: demuéstralo

Pruébalo como la librería se prueba a sí misma, no con una promesa:

- `SimNetwork` con más de 100 jugadores, pérdida de paquetes y duplicados: ninguna entidad simulada por dos anfitriones a la vez, cada golpe aplicado una vez.
- Un anfitrión que se cae a mitad de carrera, una pelea justo en una frontera, un anfitrión que miente sobre un resultado, el último círculo con todos los jugadores dentro.
- Después, dispositivos reales: la [prueba de carga](/es/guide/scaling) desde varias máquinas contra tu hub de pruebas.
