# La red de jugadores

`@mesh2play/mesh` conecta a los jugadores entre sí, y el mundo de `mesh2play` mantiene en marcha lo que comparten cuando algunos se van. En los navegadores funciona sobre canales de datos WebRTC; en las pruebas, sobre `SimNet`, una red simulada que mete los fallos de una real igual cada vez.

```bash
npm i mesh2play
```

## Cómo se entra

1. El jugador inicia sesión en el [hub](/es/guide/hub) y registra una clave de dispositivo.
2. `HubSignaler` lo anuncia en la sala de la malla del juego (`m:<juego>`) y en su sala, si está en una, y recibe una muestra de los jugadores que ya están.
3. Los saludos WebRTC pasan por la API HTTP del hub: consulta rápido mientras hay uno en marcha, cada 25 s en reposo, cada 5 s en los ordenadores (reciben a los que llegan).
4. Una vez enlazado un jugador, **las nuevas presentaciones viajan por la malla**: un jugador enlazado con los dos pasa las señales, selladas (`SignalRelay`). Solo se pregunta al hub cuando nadie está enlazado con ambos o no volvió nada en 1,5 s.

```ts
import { joinWorld } from 'mesh2play';

const world = await joinWorld({ hub: session, game: { id: 'my-game', version: '1' }, things: { hero }, sight: 300 });
```

`joinWorld` hace todo esto. Las piezas de debajo (`PeerLinks`, `Weave`, `Areas`, `DualTopic`) están en [@mesh2play/mesh](/es/packages/mesh), para un juego que quiera las suyas.

## Enlaces, porteadores y quién sigue ahí

- **Cada jugador llega a todos los demás de su sala** (`Weave`): directamente, a través de un jugador enlazado con los dos (de la sala, o un vecino de la malla del juego), o por el hub para los mensajes de la sala. Lo que pasa por otro va sellado de extremo a extremo. Ver [Weave](/es/guide/weave).
- **A un jugador que se va sin decir nada se le nota en unos dos segundos** (`Probe`, como hace SWIM): a un enlace callado un segundo se le envían pings, y sin respuesta se pide a dos jugadores enlazados con ambos que también le hagan ping. WebRTC solo tarda de varios segundos a treinta. Un enlace que pierde un tercio de sus mensajes nunca se da por caído.
- **Los ordenadores llevan, los móviles son llevados**: un ordenador mantiene más vecinos y pasa más; una pareja cuyo enlace directo va por TURN la lleva un ordenador enlazado con los dos, si hay uno cerca.
- **Resistencia al eclipse**: `PeerLinks` guarda una cuarta parte de sus plazas para los enlaces que abre el propio jugador, así que unos desconocidos que llaman no pueden quedarse con todos.
- **Los viajes de ida y vuelta los mide la pila WebRTC del propio jugador**, nunca se toman de lo que un par dice de sí mismo.

## Muchos jugadores en un mundo

No hay anfitriones ni sectores: cada jugador ejecuta solo sus propias cosas, y lo que comparten todos lo llevan unos pocos.

- **Quién está cerca** ([El mundo abierto](/es/guide/open-world)): cada jugador se enlaza con aquellos cuyas celdas tocan la suya y con los que tiene a la vista; en una multitud, con sus 16 más cercanos (10 en móviles), y ve al resto a través de sus vecinos. El trabajo de un jugador es el mismo con 80 o con 1.000 alrededor.
- **Algo que siguen muchos** ([árboles](/es/guide/open-world#algo-que-siguen-muchos-un-boss-un-marcador-un-documento)): lo que publica un jugador baja por dos árboles, cada jugador se lo pasa a unos pocos, y lo que suma cada jugador sube por ellos y cuenta una vez. Su raíz oye decenas de mensajes por segundo, no uno por jugador.
- **Una cosa compartida** ([la llevan unos pocos](/es/guide/open-world#una-cosa-que-llevan-unos-pocos-un-boss-la-pelota-una-puerta)): un jefe, la pelota, una puerta la lleva un comité de los jugadores cercanos. Uno dirige; los demás también ejecutan cada tick y lo confirman. Que se vaya su líder no detiene a nadie mucho tiempo, y ninguna acción se pierde ni se ejecuta dos veces. Con `crowd`, su líder es también la raíz de los árboles que la llevan a todos.

## La latencia en la práctica: una banda hasta el final

`examples/raid` (`npx tsx examples/raid/run.ts`, y un test en CI) enfrenta a un jefe con seis jugadores con conexiones distintas. El combate lo lleva un comité de dos jugadores ([`Committee`](/es/packages/verified#committee)): lo dirige el jugador que los demás midieron más cerca (`rankHosts`, dado como el `rank` de cada candidato), el otro también ejecuta cada tick y lo confirma, y tres jueces del operador lo auditan desde fuera. El combate va a 20 Hz y el estado sale del líder con `Replicator` (acks) y `DeltaCodec` por el canal no fiable.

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
- **El líder:** `rankHosts` pone primero al jugador más cercano; el otro miembro toma el relevo cuando se cae, así una caída cuesta un parón de unos 0,5–1 s y no el combate (`leaseMs: 500` con un tick cada 50 ms; medido en `examples/raid`, sin perder ninguna acción).

## Miles en un mismo sitio: un jefe de mundo

[`examples/worldboss`](/es/examples/worldboss) enfrenta a cientos de jugadores con un jefe en un mundo abierto: cada uno es dueño de su héroe, un comité de tres de los jugadores que guardan la guarida lleva al jefe, su estado llega a todos bajando por dos árboles, uno con raíz en el líder del comité y otro en su suplente, y cada golpe y cada cofre recogido suben por ellos. A mitad del combate, el líder se cae.

<Shot src="/examples/worldboss-fight.png" alt="300 jugadores contra el jefe: la verdad a la izquierda, junto a lo que ven tres de ellos">

**Qué ves:** 300 jugadores, a los 12 s de combate: la verdad a la izquierda, junto a lo que ven tres de ellos. Anillos verdes: el comité; dorado: su líder. Puntos grises: los jugadores que una pantalla ve a través de sus vecinos; cuadrados grises: el mapa de toda la multitud.

**Fíjate en:** cada pantalla dibuja a los jugadores que tiene cerca donde están, y al jefe igual en todas.

</Shot>

Con 60 a 300 jugadores, ninguna pantalla esperó al jefe más de 0,20 a 0,23 s tras la caída (mientras tanto cada una lo corría por sí sola, y el suplente enviaba lo que predecía; antes del suplente, todas las pantallas esperaban unos 3 s), y toda la multitud vio el estado del siguiente líder entre 1,4 y 1,8 s después; cada golpe contó una vez (salvo el último que el líder caído aún no había enviado), ningún cofre fue para dos jugadores, y la raíz de los árboles recibió entre 41 y 49 mensajes por segundo. En la arena, 1.000 jugadores apiñados alrededor de un jefe dieron lo mismo: la multitud con el siguiente líder 2,8 s después de la caída, cada golpe contado ([cifras](/es/guide/open-world#la-sigue-una-multitud-un-boss-de-mundo)).

Lo que aún no muestra: jugadores reales en redes reales.

## Cómo se compara

Mesh2Play toma ideas probadas en vez de inventar otras nuevas:

| Idea | De dónde viene | Dónde está en Mesh2Play |
|---|---|---|
| Un líder con turnos; un tick cuenta cuando lo confirma la mayoría del comité | Raft | `Committee` |
| Sondeos indirectos antes de dar a un jugador por ido | SWIM | `Probe` |
| Un bosque de árboles en el que cada jugador repite en uno solo | SplitStream | `DualTopic` |
| Totales acumulados que cuentan una vez lleguen en el orden que lleguen (un contador que solo crece) | CRDT | `Topic.add`, totales del comité |
| Vecinos por celdas de Voronoi | VON | `Areas` |
| Coordenadas de red para estimar un viaje de ida y vuelta | Vivaldi | `Netmap` |
| Acumulador de prioridad: las entidades lejanas se envían menos pero nunca se quedan sin turno | Unreal (Iris), Netcode for Entities | `Replicator({ maxUpdates })` |
| Rollback con retraso de entrada | GGPO | `Netplay`, `RollbackSession` |
| Enlaces salientes reservados contra ataques de eclipse | gossipsub | `PeerLinks({ reserveOutbound })` |

Lo que añade Mesh2Play: una multitud que solo sigue a un líder con un mandato firmado por la mayoría de su comité, totales firmados por cada jugador, auditores fuera del comité y recibos que guarda el hub para lo que tiene valor.

## Desde la 0.4

La 0.4 llevaba el mundo en anfitriones jugadores: sectores (`ElasticSectors`, `SectorGrid`, `SectorHandoff`), tribunales con relevo (`TribunalSession`), fragmentos para las multitudes (`CrowdShards`), dilatación del tiempo y una malla de cotilleo (`MeshNode`). La 0.5 los quita: ningún jugador simula las cosas de otro, así que no hay nada que traspasar en una frontera ni anfitrión que sobrecargar. Lo que sustituye a cada uno está en la [hoja de ruta](https://github.com/serot-dev/mesh2play/blob/main/design/roadmap.es.md#lo-que-cambia-la-05-respecto-a-la-04).
