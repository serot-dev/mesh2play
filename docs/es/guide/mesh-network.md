# La red de jugadores

`@mesh2play/mesh` conecta a los jugadores entre sí y mantiene el mundo funcionando cuando algunos se van. No depende del transporte: en navegadores va sobre canales de datos WebRTC; en tests y benchmarks sobre `SimNetwork`, una red simulada determinista.

```bash
npm i @mesh2play/mesh
```

## Entrar en la red

1. El jugador inicia sesión en el [hub](/es/guide/hub) y registra una clave de dispositivo.
2. `HubSignaler` anuncia al jugador en una sala (región, sector o partida) y recibe una muestra de jugadores que ya están.
3. Los apretones de manos WebRTC pasan por la API HTTP del hub (sondeo rápido mientras se conecta, cada 25 s en reposo, cada 5 s los anfitriones de bienvenida).
4. Una vez conectado, **las nuevas presentaciones viajan por la propia red** (`MeshNode.sendTo`), no por el hub.

```ts
import { HubSignaler, MeshNode } from '@mesh2play/mesh';
import { RtcPeer } from '@mesh2play/net';

const signaler = new HubSignaler({ hub, room: 'eu-sector-12', peer: device.publicKey });
const peers = await signaler.start();
const { iceServers } = await hub.iceServers(); // STUN/TURN, configurados en el hub
const link = new RtcPeer({ signaler, remote: peers[0], initiator: device.publicKey < peers[0], iceServers });
```

## Qué hace un MeshNode

```ts
const node = new MeshNode({ id: device.publicKey, transport, now: () => performance.now() });
node.addPeer(remoteKey);                       // cuando se abre el canal de datos

node.subscribe('checkpoint', (data, { origin, hops }) => { /* … */ });
node.publish('checkpoint', { sector: 12, tick, root });  // llega a toda la red

node.onDirect((from, data) => { /* … */ });
node.sendTo(farKey, offer);                    // reenviado por un vecino si hace falta

setInterval(() => node.tick(), 250);           // pings, RTT, detección de caídos
node.rtt(remoteKey);                           // ms suavizados → latencyWeight()
```

- **Gossip** con deduplicación y TTL: presencia, checkpoints, valores del faro, denuncias.
- **Relés**: si dos jugadores no pueden conectarse directamente (NAT estricto), el tráfico pasa por un vecino común; una alternativa gratuita a TURN para mensajes ligeros. Las salas hacen lo mismo, y más, con [Weave](/es/guide/weave).
- **Penalizaciones**: un vecino que envía gossip falsificado, o mensajes que tu manejador rechaza (`subscribe(tema, (d) => esValido(d))` devolviendo `false`), recibe una falta. Los mensajes rechazados no se reenvían, y con 3 faltas el vecino se desconecta y no puede volver en 10 minutos.
- **Resistencia al aislamiento (eclipse)**: `PeerLinks` reserva una cuarta parte de sus huecos para las conexiones que abres tú, así que los desconocidos que llaman no pueden ocuparlas todas.
- **RTT** por vecino, cronometrado con el reloj del propio nodo contra el ping que envió (un par no puede parecer más cerca de lo que está). Para los pesos de los tribunales usa `measuredRtt()` con lo que midieron los jugadores, nunca lo que un nodo dice de sí mismo.
- **Consciente de pausas**: un móvil que se durmió no tira a todos sus vecinos al despertar.

## Medido a escala

`npx tsx examples/bench/mesh-scale.ts 1000 5000 10000 20000` (8 vecinos por nodo, 6 regiones, enlaces de 10 a 135 ms):

| Nodos | Alcance | Saltos máx. | Saltos medios | Difusión completa | Copias por nodo | Tras caer el 20 % |
|---|---|---|---|---|---|---|
| 1.000 | 100 % | 7 | 4,4 | 172 ms | 7 | 100 % en 203 ms |
| 5.000 | 100 % | 8 | 5,4 | 156 ms | 7 | 99,97 % en 171 ms |
| 10.000 | 100 % | 9 | 6,0 | 193 ms | 7 | 99,96 % en 200 ms |
| 20.000 | 100 % | 9 | 6,5 | 230 ms | 7 | 99,97 % en 226 ms |
| 50.000 | 100 % | 10 | 7,0 | 206 ms | 7 | 99,96 % en 207 ms |

Los saltos crecen con log N y el coste por nodo es constante: duplicar los jugadores añade medio salto.

## Relevo

`TribunalSession` mantiene vivo el tribunal de un sector. Miembros y suplentes en caliente salen de un mismo sorteo verificable, así que cualquiera puede comprobar que el sustituto era el legítimo; retoma desde el último checkpoint firmado por el quórum.

```ts
const s = new TribunalSession({ sector, beacon, candidates, size: 3, standby: 2 });
s.heartbeat(node, now);         // cualquier mensaje cuenta
s.commit(tick, checkpointRoot); // tras cada checkpoint cofirmado
for (const ev of s.check(now)) migrate(ev.failed, ev.replacement, ev.resumeFrom);
```

La rapidez la marca `timeoutMs`: con un latido en cada tick, 500 ms son diez latidos perdidos, y los jugadores notan un parón de unos 0,5 s (0,65 s medido, 1 s para un jugador de otro continente). Más bajo es más rápido, pero se arriesga a relevar a un host que solo va lento.

Lo que debe hacer `migrate`, las tres cosas encontradas al tirar el host de `examples/raid`:

1. **Todos retoman en el tick del nuevo host.** Los seguidores que llegaron más lejos que él (recibieron frames que él nunca recibió) restauran su snapshot de ese tick; si no, divergen.
2. **Cada jugador empieza una sesión nueva** (`rep.welcome` → `mirror.reset` → `rep.ready`, ver [sync](/es/packages/sync)), o se queda con entidades que murieron mientras tanto.
3. **Cualquier mensaje del host cuenta como señal de vida** en el cliente, no solo los paquetes de estado: un cliente que espera su reenvío completo seguiría pidiendo reconectar.

## Sectores elásticos

Un asedio con 500 jugadores en una plaza no debe saturar a un solo tribunal. `ElasticSectors` divide las zonas llenas (cada parte con su tribunal) y une las vacías. La autoridad de la región calcula la distribución una vez por época y la publica; los demás la cargan. Las arenas de jefes y los asedios se fijan para que ningún borde parta un combate.

```ts
const sectors = new ElasticSectors({ width: 4096, height: 4096, maxLoad: 64 });
sectors.pin('boss:dragon', arena);                 // nunca cortar esta zona
sectors.update(posicionesJugadores);               // solo la autoridad, una vez por época
publish('layout', sectors.toJSON());               // los demás: sectors.load(layout)
sectors.ownerOf(dueno, x, y, 2);                   // propiedad pegajosa en los bordes
```

Tamaños, traspasos, asedios y su coste medido: [Sectores en la práctica](/es/guide/sectors).

## Dilatación del tiempo

Si incluso un sector pequeño va demasiado cargado, `TimeDilation` ralentiza ese sector para todos (como hacen algunos grandes MMO espaciales) en lugar de dar lag o desincronizar. Los ticks siguen siendo enteros y deterministas; solo crece el tiempo real entre ellos, hasta el 10 % de velocidad, y se recupera poco a poco. Sigue la mediana de los últimos 5 ticks, así que una sola pausa del recolector de basura no ralentiza un combate. Los vecinos que comparten un combate pasan la velocidad del más lento (`record(coste, velocidadVecino)`) para que todo el campo de batalla vaya al mismo ritmo.

```ts
const dilation = new TimeDilation({ budgetMs: 50 });
dilation.record(lastTickCostMs);
setTimeout(nextTick, dilation.intervalMs);
```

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

`examples/worldboss` (`npx tsx examples/worldboss/run.ts 2000`; en CI corre una versión con 150 jugadores) enfrenta a un jefe de mundo con 2.000 jugadores. Llegan por todos los lados, esquivan ataques avisados, mueren, vuelven y recogen cofres. Lo que una conexión doméstica no puede cargar se reparte:

- **Los sectores siguen a la multitud** (`ElasticSectors`): unos 40 sectores, recortados cada 5 s, cada uno alojado por el jugador más cercano con subida suficiente (`rankHosts`). Los jugadores cruzan fronteras todo el rato (12.000 traspasos con `SectorHandoff`), y ningún héroe tiene nunca dos dueños ni ninguno.
- **La zona caliente alrededor del jefe la alojan nodos del operador.** Hay cientos de jugadores a pocas casillas de él, y ninguna subida doméstica puede atender eso.
- **El jefe tiene un solo dueño**, y solo hablan con él los hosts de sector. Le envían el daño de sus jugadores una vez por tick y reenvían su estado (jefe, ataques de área, cofres) a sus jugadores. Con 2.000 jugadores, el dueño del jefe recibe unos 5 mensajes por tick, no 2.000.
- **Cada jugador escucha a los pocos hosts que tiene cerca** y reparte su presupuesto entre ellos (`Replicator.build(…, maxUpdates)`). Todos los hosts que escucha usan el mismo radio de visión, que elige el jugador (más pequeño en una multitud densa), así que una frontera nunca oculta a nadie. Su presupuesto se reparte según dónde están los héroes que ve, así que un sector que se acaba de dividir se llena al momento, y un sector retirado sigue mostrando 1 s los héroes que ha entregado. Héroes a menos de 6 casillas a la vista: el 99,98 % con 150 jugadores y el 99,4 % con 400, a cualquier lado de una frontera y mientras se recortan los sectores.

Medido con 2.000 jugadores: la misma latencia de pulsar → verlo que en una banda de 6 (fibra 64 ms, cable 70 ms, Wi-Fi 79 ms, 4G 155 ms, otro continente 188 ms). Cada golpe cuenta una vez, y cada cofre y cada premio llega al hub una vez. Cada jugador descarga unos 150–185 kbit/s (300–600 jugadores; la prueba con 2.000 se midió antes de que las apariciones compartieran el presupuesto, con 624 kbit/s, y tarda dos horas en repetirse).

Lo que cuesta, y lo que esto no demuestra:

- **Las multitudes tienen un precio.** Los héroes lejanos se actualizan con menos frecuencia (lo que ves está a unas 0,2 casillas de la realidad cerca de ti, más en el borde), y el host jugador más cargado sube unos 7 Mbit/s.
- **Es una simulación.** Todavía no se ha medido con jugadores reales en redes reales.


### Lo que ven los jugadores, captura a captura

Cada captura muestra la realidad a la izquierda (todos los héroes, los sectores y el área de interés de tres jugadores) y lo que ven esos tres jugadores. Las genera `examples/worldboss/run.ts`, y la misma herramienta puede dibujar cualquier mecánica que construyas.

<Shot src="/frames/worldboss-2000.png" alt="2.000 jugadores: el héroe de cada jugador (círculo blanco) está donde está de verdad, y la multitud tiene la misma forma">

**Qué ves:** 2.000 héroes luchando contra un jefe, y lo que ven tres de ellos (p3, p7 y p11) en sus pantallas.

**Leyenda:** el panel de la izquierda, *Truth* (la verdad), es el estado real del mundo; cada uno de los otros es lo que muestra la pantalla de ese jugador. Líneas continuas: bordes de los sectores (cada sector lo simula el dispositivo de un jugador). Puntos de colores: héroes (un color por héroe, solo para distinguirlos). Disco rojo con barra: el jefe y su vida. Círculo naranja: el ataque de área del jefe. Cuadrados amarillos: cofres. Anillo blanco: el jugador observado; en su pantalla, un anillo blanco discontinuo es otro jugador observado. Cuadrado discontinuo (solo en *Truth*): el área de interés de un jugador observado, la parte del mundo que recibe su pantalla.

**Fíjate en:** cada anillo blanco está en el mismo sitio en la verdad y en su propia pantalla, y la multitud tiene la misma forma: cada jugador ve el mundo bien, aunque solo recibe la parte que tiene cerca.

</Shot>

<Shot src="/frames/worldboss-chests.png" alt="Justo después de la muerte del jefe: 16 cofres en el suelo, en el mismo sitio para todos">

**Qué ves:** el momento justo después de la muerte del jefe: ha soltado 16 cofres (cuadrados amarillos).

**Fíjate en:** los cofres están exactamente en el mismo sitio en la verdad y en las tres pantallas: el botín se decide una vez y todos los jugadores ven el mismo.

</Shot>

<Shot src="/frames/worldboss-picked.png" alt="1,5 s después: recogidos, y desaparecidos para todos">

**Qué ves:** la misma escena 1,5 s después.

**Fíjate en:** los cofres han desaparecido de la verdad y de todas las pantallas a la vez: cada uno lo recogió un solo jugador, y nadie ve un cofre que otro ya se llevó.

</Shot>

<Shot src="/frames/worldboss-crossing.png" alt="Dos jugadores que caminan el uno hacia el otro cruzando una frontera de sector, 1 s antes, al cruzar y 1 s después: cada uno ve al otro (anillo discontinuo) todo el tiempo">

**Qué ves:** tres filas separadas 1 s: antes, durante y después de que el jugador p130 cruce el borde de un sector mientras p143 camina en sentido contrario cerca de él.

**Leyenda:** el panel de la izquierda, *Truth* (la verdad), es el estado real del mundo; cada uno de los otros es lo que muestra la pantalla de ese jugador. Líneas continuas: bordes de los sectores (cada sector lo simula el dispositivo de un jugador). Puntos de colores: héroes (un color por héroe, solo para distinguirlos). Disco rojo con barra: el jefe y su vida. Círculo naranja: el ataque de área del jefe. Cuadrados amarillos: cofres. Anillo blanco: el jugador observado; en su pantalla, un anillo blanco discontinuo es otro jugador observado. Cuadrado discontinuo (solo en *Truth*): el área de interés de un jugador observado, la parte del mundo que recibe su pantalla.

**Fíjate en:** en cada pantalla el otro jugador (anillo discontinuo) está en las tres filas: cambiar de sector, que pasa al héroe a otro dispositivo, es invisible para los jugadores.

</Shot>

<Shot src="/frames/worldboss-respawn.png" alt="Una muerte y la reaparición 8 s después en el borde, donde no hay nadie a la vista: el jugador solo ve al jefe y sus ataques hasta que vuelve a entrar">

**Qué ves:** el jugador p227 muere (arriba), la escena un momento después (en medio) y p227 reaparecido 8 s después en el borde del mapa (abajo), junto a lo que ve p228.

**Leyenda:** el panel de la izquierda, *Truth* (la verdad), es el estado real del mundo; cada uno de los otros es lo que muestra la pantalla de ese jugador. Líneas continuas: bordes de los sectores (cada sector lo simula el dispositivo de un jugador). Puntos de colores: héroes (un color por héroe, solo para distinguirlos). Disco rojo con barra: el jefe y su vida. Círculo naranja: el ataque de área del jefe. Cuadrados amarillos: cofres. Anillo blanco: el jugador observado; en su pantalla, un anillo blanco discontinuo es otro jugador observado. Cuadrado discontinuo (solo en *Truth*): el área de interés de un jugador observado, la parte del mundo que recibe su pantalla.

**Fíjate en:** en la fila de abajo la pantalla de p227 solo tiene 3 entidades: él mismo, el jefe y su ataque. Lejos de todos, no recibe nada más, y la multitud reaparece cuando vuelve.

</Shot>

`examples/worldboss/moments.ts` encuentra momentos como estos en una ejecución y los repite con capturas de antes, durante y después (la simulación es determinista).

**Una caída de host.** El test de CI tira el nodo del operador más cargado (126 héroes) y un host jugador a media vida del jefe. Cada host envía en cada tick una instantánea a su reserva en caliente: los héroes, los traspasos en curso (`SectorHandoff.save()`/`load()`) y quién lo está mirando. Tras 500 ms de silencio, la reserva toma el relevo y da la bienvenida ella misma a cada espectador. Mientras tanto, los jugadores siguen viendo a los héroes congelados en lugar de perderlos. Los héroes del sector caído pasan 0,5 s sin dueño, y sus jugadores notan un parón de unos 0,6–0,9 s. No se pierde ni se duplica ningún héroe, y el daño sigue cuadrando exactamente.

<Shot src="/frames/worldboss-crash.png" alt="Justo después de la caída: la realidad ha perdido los héroes del sector caído (izquierda); los jugadores aún los ven, congelados">

**Qué ves:** el momento en que se cae un host: el dispositivo que simulaba un sector se desconecta.

**Leyenda:** el panel de la izquierda, *Truth* (la verdad), es el estado real del mundo; cada uno de los otros es lo que muestra la pantalla de ese jugador. Líneas continuas: bordes de los sectores (cada sector lo simula el dispositivo de un jugador). Puntos de colores: héroes (un color por héroe, solo para distinguirlos). Disco rojo con barra: el jefe y su vida. Círculo naranja: el ataque de área del jefe. Cuadrados amarillos: cofres. Anillo blanco: el jugador observado; en su pantalla, un anillo blanco discontinuo es otro jugador observado. Cuadrado discontinuo (solo en *Truth*): el área de interés de un jugador observado, la parte del mundo que recibe su pantalla.

**Fíjate en:** en la verdad (izquierda) faltan los héroes del sector caído; los jugadores aún los dibujan, congelados, en vez de verlos desaparecer.

</Shot>

<Shot src="/frames/worldboss-takeover.png" alt="2 s después: la reserva lleva el sector y todas las vistas vuelven a coincidir con la realidad">

**Qué ves:** la misma escena 2 s después.

**Fíjate en:** el host de reserva ha tomado el sector: los héroes vuelven a estar en la verdad y todas las pantallas coinciden otra vez. Los jugadores vieron una pausa breve, no una desconexión.

</Shot>

## Cómo se compara

Mesh2Play toma ideas probadas en lugar de inventar otras nuevas:

| Idea | De dónde viene | Dónde está en Mesh2Play |
|---|---|---|
| Reparación perezosa del gossip perdido (`ihave`/`iwant`) | Plumtree, libp2p gossipsub | `MeshNode` (`repairMs`) |
| Penalizaciones a pares, validar antes de reenviar, espera tras un baneo | libp2p gossipsub v1.1 | `MeshNode` (`maxStrikes`, `banMs`, manejadores que devuelven `false`) |
| Conexiones salientes reservadas contra ataques de aislamiento (eclipse) | gossipsub (cuotas salientes) | `PeerLinks({ reserveOutbound })` |
| Acumulador de prioridad: lo lejano se envía menos pero nunca se queda sin enviar | Unreal (Iris), Netcode for Entities (escalado de importancia) | `Replicator({ maxUpdates })` |
| Traspaso de autoridad con fantasmas e histéresis | fronteras entre workers al estilo SpatialOS | `ownerOf`, `ghostSectors` |
| Dilatación del tiempo en lugar de lag | Grandes MMO espaciales | `TimeDilation` |
| Rollback con retardo de entrada | GGPO | `Netplay`, `RollbackSession` |

Lo que Mesh2Play añade encima: tribunales verificables (sorteo VRF), recibos auditados por un hub mínimo y una escalera de modos que sigue funcionando con un jugador o con ninguno conectado.
