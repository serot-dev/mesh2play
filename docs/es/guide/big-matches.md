---
description: "Cuántos jugadores caben en una sala o un mundo de Mesh2Play, y cómo hacer carreras, arenas y battle royale con decenas o cientos de jugadores: rollback, salas, el mundo abierto, cosas compartidas que llevan comités y límites por sala."
---
# Partidas grandes: muchos jugadores en una carrera o una arena

Cuántos jugadores pueden jugar juntos depende de **quién ejecuta qué**, no del hub. Esta página dice dónde se queda cada modelo y cómo hacer un juego que pase de ahí (una carrera con 64 corredores, un battle royale con 100 jugadores) con piezas que Mesh2Play ya tiene y prueba. No hace falta ningún paquete nuevo: es una forma de combinarlas.

## Cuántos jugadores, con cada modelo

| Modelo | Jugadores en una partida | Por qué se queda ahí |
|---|---|---|
| **Rollback** ([`Netplay`](/es/recipes/netplay)): cada pantalla ejecuta toda la partida con las entradas de todos | hasta **~8** | Cada jugador envía sus entradas a todos los demás, y una entrada tardía hace que cada pantalla vuelva a ejecutar a todos. Juegos de lucha, carreras pequeñas, juegos de fiesta |
| **Una sala** ([`joinWorld`](/es/packages/mesh2play) con una sala): cada jugador ejecuta lo que controla y se lo envía a los demás; lo que comparten lo lleva un comité de ellos | **hasta 16** enlazados con todos | Cada jugador envía su estado a todos los demás |
| **El mundo abierto, o una sala de más de 16** (por áreas): cada jugador se enlaza con los que tiene cerca | **de cientos a miles** en un mundo | Nada crece con la multitud: en una aglomeración cada jugador ve de cerca a sus 16 más cercanos y al resto a través de sus vecinos, y su trabajo es el mismo con 80 o con 1.000 alrededor |
| **Una cosa compartida que sigue una multitud** (un jefe de mundo, la tormenta de un battle royale) | **1.000 alrededor de una cosa** (medido) | Su estado baja por dos árboles desde el líder de su comité, y los golpes de cada jugador suben por ellos |

El navegador pone un límite más: mantiene unas pocas decenas de conexiones WebRTC como mucho, así que "todos enlazados con todos" deja de funcionar a partir de unos 20–30 jugadores. Por áreas, cada jugador mantiene de 40 a 50 enlaces haya la multitud que haya.

## El límite del hub por sala

Sea cual sea el modelo, el propio hub limita cada sala de señalización: el mundo abierto y la malla del juego admiten 1.000 jugadores, una sala tantos como el mayor de tus `roomTypes`, y `roomLimits` pone otros números por prefijo del nombre de la sala. Quien llega a una sala llena recibe `409 room_full`; a los que ya están dentro nunca se les rechaza, y en PHP las peticiones en paralelo nunca llenan una sala de más. Pon ahí los tamaños reales de tu juego, para que un cliente modificado no pueda meter más jugadores:

```ts
const hub = createHub({
  secret,
  roomTypes: { race: { max: 8, visibility: ['public', 'private'] } }, // una sala: 8
  roomLimits: { 'm:': 5000, 'w:': 5000 }, // un mundo abierto mayor, y su malla
});
```

Ver [Salas de señalización](/es/guide/hub#salas-de-senalizacion).

## Una carrera con 64 corredores

1. **Cada corredor es de su jugador** (`own`): corre en su pantalla al momento, sin retraso al pulsar saltar, y llega a los corredores que lo ven. Los primeros y los últimos están lejos y nunca se enlazan; el pelotón del medio se ve entre sí.
2. **A los demás se les dibuja un poco en el pasado** con lo que envían sus dueños, suavizado, y predicho exactamente entre sus cambios de entrada.
3. **Un empujón o un objeto que golpea** va al corredor golpeado (`affect`), con el tick que vio quien empuja; su dueño lo aplica con las reglas del juego, comprobado contra dónde estaba entonces ([disparos justos para los dos](/es/guide/open-world#disparos-justos-para-los-dos)).
4. **Lo que comparte toda la carrera** (las cajas, un atajo que se abre) es una cosa compartida que lleva un comité de los corredores que tiene cerca (`world.shared`).
5. **Los resultados** que tienen valor (una clasificación, un premio) van al hub como recibos, comprobados como lo hará Proof-of-Play.

```ts
const runner = own<Runner, Input>({ idle, spawn, step: stepRunner, position: (r) => r, affect: pushed });
const world = await joinWorld({ hub: session, game, things: { runner }, sight: 200, room: { join: code } });
world.move(input); // cada fotograma
world.affect(target, 'push', { dx: 1 }); // llega a su dueño, que decide
```

El rollback sigue siendo lo mejor hasta 8: todos ven a todos exactamente, sin ningún comité. A partir de ahí, el modelo de arriba es el que escala.

## Un battle royale con 100 jugadores

1. **Una sala de 100 plazas juega por áreas** (tiene `position` y `sight`): cada jugador sentado solo se enlaza con los que tiene cerca, y `players` sigue a la vista ([las salas, encima](/es/guide/open-world#las-salas-encima)).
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

Lo que paga el hub no crece con los combates: cuentas, partidas guardadas, recibos y señalización (un jugador en reposo consulta cada 25 s más o menos). Un millón de jugadores necesitan unos veinte servidores pequeños y una base de datos, con el juego todavía en las máquinas de los jugadores ([escalado](/es/guide/scaling)). Lo que sí cuesta dinero al crecer: un relay TURN si ocultas las direcciones de los jugadores, y la moderación y la operación.

## Antes de lanzar: demuéstralo

Pruébalo como se prueba la propia librería, no con una promesa:

- `SimNet` con las cosas de tu juego y más de 100 jugadores, con caídas, jugadores cuya red se va sin decir nada, particiones, jugadores lentos y mentirosos: cada golpe aplicado una vez, nadie esperando a uno lento.
- Un líder que se va en mitad de un combate, un combate en el último círculo con todos los jugadores dentro, un jugador que miente sobre su propio estado.
- Después, dispositivos reales: la [prueba de carga](/es/guide/scaling#prueba-de-carga-con-procesos-reales) desde varias máquinas contra tu hub de pruebas.
