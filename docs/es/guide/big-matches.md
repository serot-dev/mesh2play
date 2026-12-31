---
description: "Cuánta gente cabe en una sala o un mundo de Mesh2Play, y cómo hacer carreras, arenas, battle royales y eventos con decenas o cientos."
---
# Partidas grandes

Cuántos jugadores pueden jugar juntos depende de **quién ejecuta qué**, no del hub. Esta página dice dónde se queda cada modelo y cómo hacer un juego que pase de ahí (una carrera con 64 corredores, un battle royale con 100 jugadores) con piezas que Mesh2Play ya tiene y prueba. No hace falta ningún paquete nuevo: es una forma de combinarlas.

<Drawing name="models" />

## Cuántos jugadores, con cada modelo

| Modelo | Jugadores en una partida | Por qué se queda ahí |
|---|---|---|
| **Rollback** ([`Netplay`](/es/guide/netplay)): cada pantalla ejecuta toda la partida con las entradas de todos | hasta **~8** | Cada jugador envía sus entradas a todos los demás, y una entrada tardía hace que cada pantalla vuelva a ejecutar a todos. Juegos de lucha, carreras pequeñas, juegos de fiesta |
| **Una sala** ([`joinWorld`](/es/packages/mesh2play) con una sala): cada jugador ejecuta lo que controla y se lo envía a los demás; lo que comparten lo lleva un comité de ellos | **hasta 16** enlazados con todos | Cada jugador envía su estado a todos los demás |
| **El mundo abierto, o una sala de más de 16** (por áreas): cada jugador se enlaza con los que tiene cerca | **de cientos a miles** en un mundo | Nada crece con la multitud: en una aglomeración cada jugador ve de cerca a sus 16 más cercanos y al resto a través de sus vecinos, y su trabajo es el mismo con 80 o con 3.000 alrededor |
| **Una cosa compartida que sigue una multitud** (un jefe de mundo, la tormenta de un battle royale) | **3.000 alrededor de una cosa** (medido en simulación) | Su estado baja por dos árboles desde el líder de su comité, y los golpes de cada jugador suben por ellos |

El navegador pone un límite más: mantiene unas pocas decenas de conexiones WebRTC como mucho, así que "todos enlazados con todos" deja de funcionar a partir de unos 20–30 jugadores. Por áreas, cada jugador mantiene de 40 a 50 enlaces haya la multitud que haya.

## Que todos lo vean todo

Una incursión, un espectáculo, una batalla que otros vienen a mirar: lo que ve cada uno llega de su dueño, así que es lo que pasó, un momento después.

| Cuántos juntos | Qué hacer | Qué ve cada uno |
|---|---|---|
| Hasta 16 | Una sala de hasta 16 plazas; quien solo mira entra con `as: 'spectator'` | A todos, uno a uno |
| Hasta unos 30 | `crowd: 30` en `joinWorld`, y un `sight` que abarque el sitio | A todos, uno a uno. En la arena simulada, 30 jugadores vieron a los otros 29, con 269 mensajes por jugador y segundo en vez de 209 |
| Cientos | El jefe, o lo que todos miran, compartido con [`crowd: true`](/es/guide/open-world#la-sigue-una-multitud-un-boss-de-mundo) | Eso, exacto, estén donde estén. De la gente, a los más cercanos uno a uno, unas decenas más con [`world.crowd()`](/es/guide/open-world#ver-toda-la-multitud), y al resto como un mapa de cuántos hay en cada sitio |

A un móvil le va mejor con menos: dale un `crowd` más pequeño. Lo que una persona cambia en una cosa compartida (una puerta, la vida del jefe) cambia para todos los que la siguen, en ese mundo o sala y en ningún otro.

## El límite del hub por sala

Sea cual sea el modelo, el propio hub limita cada sala de señalización: el mundo abierto y la malla del juego admiten 1.000 jugadores, una sala tantos como el mayor de tus `roomTypes`, y `roomLimits` pone otros números por prefijo del nombre de la sala. Quien llega a una sala llena recibe `409 room_full`; a los que ya están dentro nunca se les rechaza, y en PHP las peticiones en paralelo nunca llenan una sala de más. Pon ahí los tamaños reales de tu juego, para que un cliente modificado no pueda meter más jugadores:

```ts
const hub = createHub({
  secret,
  roomTypes: { race: { max: 8, visibility: ['public', 'private'] } }, // una sala: 8
  roomLimits: { 'm:': 5000, 'w:': 5000 }, // un mundo abierto mayor, y su malla
});
```

Ver [Salas de señalización](/es/guide/rooms#salas-de-senalizacion).

## Una carrera con 64 corredores

1. **Cada corredor es de su jugador** (`own`): corre en su pantalla al momento, sin retraso al pulsar saltar, y llega a los corredores que lo ven. Los primeros y los últimos están lejos y nunca se enlazan; el pelotón del medio se ve entre sí.
2. **A los demás se les dibuja un poco en el pasado** con lo que envían sus dueños, suavizado, y predicho exactamente entre sus cambios de entrada.
3. **Un empujón o un objeto que golpea** va al corredor golpeado (`affect`), con el tick que vio quien empuja; su dueño lo aplica con las reglas del juego, comprobado contra dónde estaba entonces ([disparos justos para los dos](/es/guide/open-world#disparos-justos-para-los-dos)).
4. **Lo que comparte toda la carrera** (las cajas, un atajo que se abre) es una cosa compartida que lleva un comité de los corredores que tiene cerca (`world.shared`).
5. **Los resultados** que tienen valor (una clasificación, un premio) van al hub como recibos, firmados por quienes los vieron ([Proof-of-Play](/es/guide/proof-of-play)).

```ts
const runner = own<Runner, Input>({ idle, spawn, step: stepRunner, position: (r) => r, affect: pushed });
const world = await joinWorld({ hub: session, app, things: { runner }, sight: 200, room: { join: code } });
world.move(input); // cada fotograma
world.affect(target, 'push', { dx: 1 }); // llega a su dueño, que decide
```

El rollback sigue siendo lo mejor hasta 8: todos ven a todos exactamente, sin ningún comité. A partir de ahí, el modelo de arriba es el que escala.

## Un battle royale con 100 jugadores

1. **Una sala de 100 plazas juega por áreas** (tiene `position` y `sight`): cada jugador sentado solo se enlaza con los que tiene cerca, y `players` sigue a la vista ([las salas, encima](/es/guide/open-world#las-salas-encima)). Para llenarla, `rooms.match` con un `min`: empieza aunque [no haya gente suficiente](/es/guide/rooms#_2-cuando-no-hay-gente-suficiente), y los huecos los ocupan [bots que mueven los jugadores](/es/guide/bots).
2. **Los disparos** los juzga el objetivo en el tick que vio quien dispara, con un rebobinado limitado ([disparos justos para los dos](/es/guide/open-world#disparos-justos-para-los-dos)).
3. **La tormenta y los suministros** son cosas compartidas: cada una la lleva un comité de los jugadores cercanos y, con `crowd`, la siguen todos por dos árboles. Que se vaya un líder no detiene a nadie mucho tiempo, y cada golpe cuenta una vez.
4. **El último círculo** lleva a todos a un mismo sitio: cada jugador sigue viendo de cerca a sus más cercanos y al resto a través de sus vecinos, y el `map` de un árbol muestra la forma de toda la multitud.
5. **Lo que recibe cada jugador** sigue acotado: los más cercanos a ritmo completo, los que mira también, el resto menos a menudo.

```ts
const storm = world.shared('storm', { importance: 'high', crowd: { map: 50 }, spawn, step: shrink });
storm.onState((s) => drawStorm(s)); // todas las pantallas
```

## Un MMO: más jugadores sin más hub

En un MMO el mundo es abierto, y las mazmorras, arenas y partidas son salas ([qué piezas para qué juego](/es/guide/game-types)). Ningún jugador ejecuta las cosas de otro, así que el mundo crece con sus jugadores: cada uno paga lo suyo y las pocas cosas que ayuda a llevar. Medido: 1.000 jugadores apiñados en un cuadrado, cada uno enviando unos 200 mensajes por segundo haya la multitud que haya; un jefe de mundo con 300 jugadores alrededor, cuyo líder de comité recibe unos 80 mensajes por segundo.

Lo que paga el hub no crece con los combates: cuentas, partidas guardadas, recibos y señalización (un jugador en reposo consulta cada 25 s más o menos). Un millón de jugadores necesitarían unos cien edge hubs, y 250 núcleos para el hub y su base de datos, con el juego todavía en las máquinas de los jugadores ([escalado](/es/guide/scaling)). Lo que sí cuesta dinero al crecer: un relay TURN si ocultas las direcciones de los jugadores, y la moderación y la operación.

## Miles en un mismo sitio: un jefe de mundo

[`examples/worldboss`](/es/examples/worldboss) enfrenta a cientos de jugadores con un jefe en un mundo abierto: cada uno es dueño de su héroe, un comité de tres de los jugadores que guardan la guarida lleva al jefe, su estado llega a todos bajando por dos árboles, uno con raíz en el líder del comité y otro en su suplente, y cada golpe y cada cofre recogido suben por ellos. A mitad del combate, el líder se cae.

<Shot src="/examples/worldboss-fight.png" alt="300 jugadores contra el jefe: la verdad a la izquierda, junto a lo que ven tres de ellos">

**Qué ves:** 300 jugadores, a los 12 s de combate: la verdad a la izquierda, junto a lo que ven tres de ellos. Anillos verdes: el comité; dorado: su líder. Puntos grises: los jugadores que una pantalla ve a través de sus vecinos; cuadrados grises: el mapa de toda la multitud.

**Fíjate en:** cada pantalla dibuja a los jugadores que tiene cerca donde están, y al jefe igual en todas.

</Shot>

Con 60 a 300 jugadores, ninguna pantalla esperó al jefe más de 0,20 a 0,23 s tras la caída (mientras tanto cada una lo corría por sí sola, y el suplente enviaba lo que predecía; antes del suplente, todas las pantallas esperaban unos 3 s), y toda la multitud vio el estado del siguiente líder entre 1,3 y 1,5 s después; cada golpe contó una vez (salvo el último que el líder caído aún no había enviado), ningún cofre fue para dos jugadores, y la raíz de los árboles recibió entre 38 y 46 mensajes por segundo. En la arena, 1.000 jugadores apiñados alrededor de un jefe dieron lo mismo: la multitud con el siguiente líder 2,8 s después de la caída, cada golpe contado ([cifras](/es/guide/open-world#la-sigue-una-multitud-un-boss-de-mundo)).

Lo que aún no muestra: jugadores reales en redes reales.

## La latencia en la práctica: una banda hasta el final

`examples/raid` (`npx tsx examples/raid/run.ts`, y un test en CI) enfrenta a un jefe con seis jugadores con conexiones distintas. El combate lo lleva un comité de dos jugadores ([`Committee`](/es/packages/verified#committee-una-cosa-compartida-que-llevan-unos-pocos)): lo dirige el jugador que los demás midieron más cerca (`rankByRtt`, dado como el `rank` de cada candidato), el otro también ejecuta cada tick y lo confirma, y tres jueces del operador lo auditan desde fuera. El combate va a 20 Hz y el estado sale del líder con `Replicator` (acks) y `DeltaCodec` por el canal no fiable.

| Jugador | RTT al líder | Pulsar → verlo (mediana) | Bajada |
|---|---|---|---|
| fibra (el líder) | 0 ms | 64 ms (uno o dos ticks) | — |
| cable (el otro miembro) | 28 ms | 50 ms | 3 kbit/s |
| Wi-Fi, 1,5 % de pérdida | 36 ms | 78 ms | 8 kbit/s |
| ADSL | 52 ms | 84 ms | 8 kbit/s |
| 4G, 5 % de pérdida, corte de 4,5 s | 78 ms | 155 ms | 10 kbit/s |
| otro continente | 158 ms | 188 ms | 10 kbit/s |

Pulsar → verlo es el viaje de ida y vuelta al líder, más la espera hasta el siguiente tick, más el jitter de la conexión; la librería no añade nada más (el otro miembro confirma aparte, sin retrasar a nadie), y un jugador lento, con pérdidas o tramposo no cambia las cifras de nadie (probado). Las cifras del jugador de cable son de después de caerse el líder: desde entonces dirigió él. Para bajar más:

- **Tus propias acciones:** predícelas en el cliente (`Reconciler`) para que el jugador las vea al instante; la respuesta del líder solo corrige.
- **La espera del tick:** pon el combate a 30 o 60 Hz (la espera media es medio tick).
- **El líder:** `rankByRtt` pone primero al jugador más cercano; el otro miembro toma el relevo cuando se cae, y hasta entonces enseña lo que viene, así que una caída no cuesta ni un parón ni una acción ([cómo](/es/guide/committees#cuando-se-va-el-lider); `examples/raid` lo mide).

## Antes de lanzar: demuéstralo

Pruébalo como se prueba la propia librería, no con una promesa:

- `SimNet` con las cosas de tu juego y más de 100 jugadores, con caídas, jugadores cuya red se va sin decir nada, particiones, jugadores lentos y mentirosos: cada golpe aplicado una vez, nadie esperando a uno lento.
- Un líder que se va en mitad de un combate, un combate en el último círculo con todos los jugadores dentro, un jugador que miente sobre su propio estado.
- Después, dispositivos reales: la [prueba de carga](/es/guide/scaling#prueba-de-carga-con-procesos-reales) desde varias máquinas contra tu hub de pruebas.

## Si algo falla, y qué sigue

- A alguien se le rechaza con `room_full`: sube el tipo de sala o `roomLimits`.
- Sigue con [crecer](/es/guide/scaling) y [el jefe de mundo, en marcha](/es/examples/worldboss).
