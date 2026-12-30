---
description: "Anchored Mesh, la arquitectura de Mesh2Play: personas enlazadas entre sí, lo que ganan firmado por quienes lo vieron, y un hub pequeño que guarda lo que dura. Los problemas clásicos del P2P, resueltos."
---
# Anchored Mesh

**Anchored Mesh es cómo está hecha Mesh2Play.** Lo que pasa en vivo corre en los dispositivos de la gente, enlazados entre sí. Lo que debe durar y ser neutral lo guarda un servidor pequeño: el hub ancla.

<Drawing name="mesh" />

| Pieza | Qué hace | Dónde corre |
|---|---|---|
| **La malla** ([conexión](/es/guide/connection)) | Cada dispositivo ejecuta lo que es de su dueño, muestra lo de los demás y lleva, con unos pocos más, lo que es de todos | El navegador, una app nativa, un bot |
| **Proof-of-Play** ([cómo](/es/guide/proof-of-play)) | Lo que alguien gana lo firman quienes lo vieron, hasta un límite; por encima, alguien que ellos no eligieron | Entre los dispositivos y el hub |
| **El hub ancla** ([instálalo](/es/guide/hub)) | Cuentas, partidas guardadas, objetos, saldos, salas y la última palabra sobre lo que cuenta. Presenta a la gente entre sí y nunca ejecuta el juego | PHP en un hosting normal, o Node, Bun, Deno, Cloudflare Workers |

Así la parte rápida no te cuesta nada, y la parte de la que hay que fiarse es pequeña. Si el hub se cae, quienes ya están enlazados siguen.

Un juego online, una sala virtual y el tablero de un equipo son lo mismo aquí: solo cambia qué son las cosas.

## Los problemas clásicos del P2P, resueltos

| Problema del P2P clásico | Cómo lo resuelve Anchored Mesh | Más información |
|---|---|---|
| **Trampas**: el anfitrión, o cualquier cliente, puede cambiar el resultado | Varios jugadores ejecutan lo que comparten y se comprueban entre sí; con **Proof-of-Play**, varios firman cada recibo, y el hub los comprueba antes de que nada cuente | [Proof-of-Play](/es/guide/proof-of-play), [Seguridad y buenas prácticas](/es/guide/security) |
| **El anfitrión se va** y la partida termina para todos | No hay anfitrión: cada jugador ejecuta sus cosas, y lo que comparten lo lleva un comité cuyo siguiente miembro toma el relevo desde el último tick confirmado (0,5–1 s en el ejemplo de la banda) | [Conexión](/es/guide/connection) |
| **Se pierde el progreso**: nada sobrevive a la partida | Cuentas, guardados, inventarios y economía viven en el hub ancla | [Instalar el hub](/es/guide/hub) |
| **Encontrar jugadores** necesita un servidor igualmente | El hub ancla empareja a los jugadores y los presenta; el juego nunca pasa por él | [Salas y emparejamiento](/es/guide/rooms) |
| **NAT y firewalls** bloquean la conexión directa | STUN (servidores públicos gratuitos, que reparte el hub); otros jugadores como relevos ([Weave](/es/guide/connection)); un relé TURN como última opción | [STUN y TURN](/es/guide/turn#que-hace-cada-uno-y-como-ponerlo) |
| **Todos ven tu IP** | Solo la conocen los jugadores con sesión iniciada de tu propia sala, y atacarla sirve de poco: el siguiente miembro de un comité toma el relevo y el hub ancla encuentra al atacante. Para ocultarla del todo, `privacy: 'relay'` | [Las IP de los jugadores](/es/guide/security#las-ip-de-los-jugadores-sin-coste) |
| **Lag y desincronizaciones** | Netcode de rollback con predicción, probado con un 80 % de pérdida de paquetes sin ninguna desincronización; se detectan y se reparan | [Rollback: online tan fácil como local](/es/guide/netplay) |
| **No escala** más allá de unos pocos jugadores | Cada jugador ejecuta solo sus cosas y se enlaza con los que tiene cerca; lo que comparten todos lo llevan unos pocos y se sigue por árboles | [El mundo abierto](/es/guide/open-world) |

## ¿Y sin hub?

El P2P verificado también funciona sin ningún hub, para juegos en los que nada tiene que sobrevivir a la partida:

- **Funciona sin hub:** conectar a dos o más jugadores (con un código que se pasan por copiar y pegar, QR o chat), netcode de rollback y lockstep, simulación determinista, azar sellado que nadie puede trucar, mensajes firmados, detección de desincronización, cosas compartidas que siguen aunque alguien se vaya, y juego offline con su propio registro de intentos.
- **Necesita el hub ancla:** encontrar desconocidos con quien jugar, cuentas y progreso que perduren, una economía y dinero real, el veredicto final anti-trampas y los baneos, y saber quién ataca a un jugador.

En resumen: sin hub, una partida entre jugadores es segura (nadie puede cambiar el juego compartido sin que se note), pero nada se guarda al acabar, porque no hay nadie neutral que lo guarde. Añadir el hub ancla más tarde no exige cambiar el código del juego. Consulta [Sin conexión y con poca gente](/es/guide/offline).

## En una mala noche, medido

`examples/storm` juega un mundo abierto entero mientras todo sale mal, y comprueba lo que ve cada jugador honesto. Dos pueblos en dos continentes (30 ms dentro de uno, 110 entre los dos, un 2 % de los mensajes rápidos perdidos), cada uno con un monstruo al que pegan todos, cofres a por los que van muchos a la vez, y puertas. Por turnos: se caen los líderes de los dos monstruos, la red de un pueblo se parte en dos durante 6 s, uno de cada diez jugadores se queda en un fotograma cada 0,9 s, uno de cada diez cierra la página. Uno de cada diez hace trampas todo el rato: su monstruo muere diez veces más rápido, sus cofres son siempre suyos.

| | 40 jugadores, 45 s | 120 jugadores, 60 s | 300 jugadores, 60 s |
|---|---|---|---|
| Lo máximo que un monstruo estuvo quieto en una pantalla (cambia cada 100 ms) | 0,27 s | 0,25 s | 0,27 s |
| Lo mismo en las pantallas que la partición dejó aisladas | 0,2 s | 0,22 s | 0,15 s |
| Un cambio está en las demás pantallas a los: la mitad, el 99 %, la última | 0,1, 0,2, 0,8 s | 0,08, 0,2, 0,8 s | 0,15, 0,4, 1,1 s |
| Golpes contados, de los dados | 3.095 de 3.095 | 13.911 de 13.911 | 35.070 de 35.070 |
| Cofres abiertos; por dos a la vez | 22; ninguno | 92; ninguno | 438; ninguno |
| Jugadores honestos señalados al hub como raros | ninguno | ninguno | ninguno |
| Mensajes que envía cada jugador por segundo | 180 | 270 | 380 |

Con 300, a cada cosa la siguen 150 jugadores y su líder aún envía a cada uno por separado; para eso está `crowd`, y [mil alrededor de un boss](/es/guide/big-matches) ven cada cambio en medio segundo. Pruébalo: `npx tsx examples/storm/run.ts 120 60` (`STORM_SEED=7`: otra noche, la misma cada vez).

## Lo que todavía no hace

- Dónde están los jugadores cerca de una cosa compartida, tal como lo ve su paso (`near`), viene del líder; sus miembros lo comprueban, pero una mentira sobre un jugador entre muchos no se descubre.
- Cuando se encuentran dos comités, lo antigua que es la cosa de cada uno y si leyó con qué se durmió es la palabra de su líder: un tramposo cerca puede decir que la suya es más antigua y quedarse con ella. Lo que dé entonces no tiene testigo (el suyo no vio ese estado) hasta que la cosa vuelva a estar como nueva.
- Dos cuentas que se ponen de acuerdo pueden escribir lo que guardó al dormirse una cosa, sin estar cerca (30 escrituras por minuto cada una como mucho).
- A dos de tres que mienten juntos (el líder y un miembro) no los descubre su comité. Lo que ganan es lo que puede dar un comité sin testigo, o lo deciden jueces con reputación ([Proof-of-Play](/es/guide/proof-of-play)).
- Un jugador que aún no conoce ningún mandato de una cosa toma el primero correcto que le enseñan: uno rodeado solo de tramposos puede recibir uno falso (ve un estado falso; nada falso llega a los demás).
- Cada jugador dice dónde está: un tramposo puede decir que está en otro sitio para ver allí.

La [hoja de ruta](https://github.com/serot-dev/mesh2play/blob/main/ROADMAP.es.md) dice lo que viene.

## Ideas probadas que toma prestadas

Mesh2Play toma ideas probadas en vez de inventar otras nuevas:

| Idea | De dónde viene | Dónde está en Mesh2Play |
|---|---|---|
| Un líder con turnos; un tick cuenta cuando lo confirma la mayoría del comité | Raft | `Committee` |
| Sondeos indirectos antes de dar a un jugador por ido | SWIM | `Weave` |
| Un bosque de árboles en el que cada jugador repite en uno solo | SplitStream | `DualTopic` |
| Totales acumulados que cuentan una vez lleguen en el orden que lleguen (un contador que solo crece) | CRDT | `Topic.add`, totales del comité |
| Vecinos por celdas de Voronoi | VON | `Areas` |
| Coordenadas de red para estimar un viaje de ida y vuelta | Vivaldi | `Netmap` |
| Acumulador de prioridad: las entidades lejanas se envían menos pero nunca se quedan sin turno | Juegos de tiros en red | `Replicator({ maxUpdates })` |
| Rollback con retraso de entrada | Juegos de lucha | `Netplay`, `RollbackSession` |
| Enlaces salientes reservados contra ataques de eclipse | Redes de rumores (*gossip*) | `PeerLinks({ reserveOutbound })` |

Lo que añade Mesh2Play: una multitud que solo sigue a un líder con un mandato firmado por la mayoría de su comité, totales firmados por cada jugador, auditores fuera del comité y recibos que guarda el hub para lo que tiene valor.

## Sigue

[Tipos de cosas](/es/guide/things): de quién es cada cosa, la única decisión que tiene que tomar tu código.
