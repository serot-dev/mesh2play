# Weave Relays: los jugadores llevan el juego

Dos jugadores que no pueden llegar el uno al otro directamente son el caso más difícil de cualquier juego entre jugadores. Un router de casa que bloquea las conexiones entrantes, un móvil con datos detrás de la dirección compartida de su operadora: la conexión directa falla, y la respuesta habitual es un servidor TURN que pasa el tráfico, pagado por quien mantiene el juego.

**Weave Relays** es la respuesta de Mesh2Play: los propios jugadores llevan el tráfico de los pocos que no pueden conectarse, mediante **puentes** pequeños que van y vienen mientras la gente juega y se sustituyen entre ellos. El hub solo los presenta, y TURN pasa a ser un último recurso en vez de un requisito.

## Cómo se abre una conexión

Cada enlace entre dos jugadores prueba estas vías en orden, y pasa a la siguiente solo si la anterior falló:

| | Vía | Qué cuesta | Se usa cuando |
|---|---|---|---|
| 1 | **Directa** (WebRTC, con servidores STUN públicos y gratuitos para que cada jugador sepa su dirección pública) | Nada | Casi siempre |
| 2 | **Puente en la sala**: un tercer jugador ya conectado a los dos les pasa los mensajes | Nada; el tercero envía unos pocos KB/s más | Salas de tres o más |
| 3 | **Puente de la red**: un jugador de otra parte del juego, presentado por el hub | Nada; el puente envía unos pocos KB/s más | Hay ordenadores conectados que se ofrecen como puente |
| 4 | **El hub**: los mensajes de la sala siempre; también el juego en directo como relay de emergencia, en un hub de Node que pueda con ello | Las peticiones al hub | No funcionó nada de lo anterior |
| 5 | **TURN** (opcional, de un proveedor o propio) | Lo que cobre el proveedor, solo por esas parejas | Si lo has configurado |
| 6 | **Un aviso claro** | — | No fue posible nada de lo anterior |

Algunas cosas a tener en cuenta sobre el orden:

- **Cada paso solo se usa si falló el anterior**, así que la mayoría de jugadores nunca pasa del paso 1 o 2.
- **Los mensajes de la sala** (quién está, quién está listo, corredor, votos, chat) **llegan siempre**, por el hub si no hay otra cosa, así que dos jugadores que no pueden conectarse se siguen viendo en la sala y el juego les dice por qué no pueden jugar juntos, en vez de parecer que cada uno está en una sala distinta.
- **El juego en directo por el hub necesita un hub de Node, y basta con uno**: el mismo hub inicia sesión a los jugadores y hace de relay. Con un hub PHP (hosting compartido) el hub solo lleva los mensajes de la sala.
- **Los pasos 4 (en directo) y 5 hacen el mismo trabajo**: para conectar a todos los jugadores en cualquier red basta con uno de los dos. Un juego con hub de Node puede prescindir de TURN; un juego con hub PHP mantiene un TURN con TLS en el puerto 443.
- **Después de TURN no hay nada más** que el aviso.

STUN no es un relay: solo le dice a un jugador su dirección pública, no cuesta nada y sigue siendo parte del paso 1. Lo que Weave Relays hace opcional es TURN.

**Lo que ningún puente puede hacer.** Algunas redes (algunas oficinas, institutos y wifis públicas) solo dejan salir tráfico web, por el puerto TCP 443. Las conexiones entre navegadores necesitan UDP, así que ahí ningún jugador puede hacer de puente: solo funciona un relay al que se llegue por el puerto 443, el hub (al hub siempre se llega: es de donde se carga el juego) o un TURN con TLS en el 443 (`turns:…:443`). Lo mismo cuando no hay ningún puente conectado.

| Configuración | Quién se conecta para jugar en directo |
|---|---|
| Directo + puentes | La gran mayoría |
| + un hub de Node como relay en directo | Prácticamente todos |
| + un TURN con TLS en el 443 | Prácticamente todos, también con un hub PHP |
| Hub PHP, sin TURN | Todos menos las redes que bloquean UDP y las parejas sin ningún puente conectado, que siguen compartiendo la sala y saben por qué no pueden correr |

Una carrera envía unos 15 KB/s por pareja de jugadores (los mandos, no vídeo), así que un puente lleva una docena de parejas sin que su jugador lo note.

## El TURN el último, y la red de cada jugador

- **El TURN solo lleva lo que ningún jugador puede.** Con un TURN configurado, una conexión directa puede ir por él. Cada 3 s cada jugador mira cómo van sus conexiones; mientras un ordenador de la sala llegue a los dos jugadores sin TURN, lleve menos de cuatro parejas y no sea más de 40 ms más lento, lleva él a la pareja (y la sigue llevando mientras no sea más de 80 ms más lento, para que el camino no cambie a cada momento), y la conexión por TURN queda de reserva. `turn: 'direct'` usa siempre la conexión directa.
- **La red de cada jugador.** `probeNat` pregunta una vez a los STUN del hub, sin enviar nada a nadie más: un NAT **fácil** mantiene un solo puerto público para todos los destinos (la mayoría de routers de casa), uno **difícil** abre un puerto nuevo para cada uno (habitual con datos móviles), y también dice si el UDP está bloqueado y si hay IPv6. Los jugadores se lo cuentan a sus vecinos; `reachesHard` marca a un ordenador que ya conecta sin TURN con un jugador de red difícil, prueba de que puede llevar a quien nadie más alcanza. La lectura `?net` y el panel de staff lo muestran.
- **Menos reintentos.** Una pareja que no consigue conectar lo vuelve a intentar a los 15 s, luego el doble cada vez, hasta 5 minutos, y al momento si el otro llama, si cambia la red o con `retryNow()`. Antes lo intentaba cada 20 s, cada vez a través del hub.
- **Lo que un navegador no puede hacer.** Los navegadores no pueden abrir puertos propios, así que los trucos nativos (muchos puertos a la vez, adivinar el siguiente puerto) no están a su alcance. Dos jugadores solos en redes difíciles, o en una red que bloquea UDP, necesitan el hub (rápido con Node) o un TURN.

## Cómo usarlo

`Weave` toma los `PeerLinks` de una sala y ofrece los mismos `send`, `broadcast`, `onMessage`, `onStatus` y `open`, así que `Netplay`, `Chat` y tus propios mensajes funcionan encima sin cambios:

```ts
import { HubSignaler, PeerLinks, Weave, WeaveBridge, WeaveNetwork, weaveCanBridge, Netplay } from '@mesh2play/mesh';

const { iceServers } = await game.hub!.iceServers();
const rtc = { iceServers };
const signaler = new HubSignaler({ hub: game.hub!, room, peer: me, greeter: true, greeterPoll: 2000 });
const weave = new Weave({
  links: new PeerLinks({ signaler, me, rtc }),
  signaler,
  me,
  network: new WeaveNetwork({ hub: game.hub!, me, rtc }), // paso 3; sin él, solo los pasos 1, 2 y 4
});
weave.connectAll(await signaler.start());
weave.onRoute((peer, route) => console.log(peer, route)); // 'direct', 'bridge', 'network', 'hub', 'none'

const play = new Netplay({ links: weave, me, players: weave.live, sim, emptyInput: 0 });

// En un ordenador cuyo jugador lo permita, ofrecerse a llevar a otros mientras juega:
if (weaveCanBridge()) void new WeaveBridge({ hub: game.hub!, me, rtc }).start();
```

- `weave.route(peer)` dice cómo llegan ahora los mensajes a un jugador: `connecting` (todavía probando), `direct`, `bridge` (a través de un jugador de la sala), `network` (a través de un puente de otra parte), `hub` (solo mensajes de la sala) o `none`.
- `weave.open` lista a todos los jugadores a los que se llega por alguna vía; `weave.live`, a los que se llega para jugar en directo: corre con esos.
- `weave.ping(peer)` mide el viaje de ida y vuelta por la vía que llega (para elegir anfitriones con `rankHosts`). En un mundo de sectores, [`WorldLinks`](/es/guide/sectors#conectar-a-los-jugadores-a-un-mundo) usa un solo Weave bajo todas las salas de un jugador.
- `onStatus` dice `open` cuando se llega a un jugador y `closed` solo cuando ya no se llega por ninguna vía: un enlace directo que falla mientras un puente sigue llevando no es una salida.
- Opciones: `bridge: false` (este jugador no lleva a otros de su sala), `bridgeBytesPerSecond` (64.000 por defecto por pareja), `hubLane: false` (sin carril por el hub) o `hubLane: { live: true }` (juego en directo por el hub: solo en un hub de Node con espera larga y un límite de peticiones que permita unas 20 señales por segundo por jugador), `failAfterMs` (20 s: cuánto prueba una pareja antes de quedar en `hub` o `none`), `networkAfterMs` (6 s: cuándo pedir un puente a la red), `rank` (qué puente de la sala preferir, por ejemplo un jugador que no está corriendo).

[Carrera de plataformas](/es/games/platform-race) lo usa todo, con un ajuste para que su ordenador deje de hacer de puente.

## Alojamiento y capacidad

**No hay nada nuevo que alojar.** Los puentes se ejecutan en los navegadores de los jugadores; en el servidor solo está el hub. Los pasos 1 a 3 y los mensajes de la sala por el hub funcionan con el hub PHP en un hosting web compartido normal: los puentes se anuncian como salas públicas, que ya lista. Solo el juego en directo por el hub (paso 4) necesita un hub de Node, que necesita un hosting que ejecute programas Node (muchos hostings web lo permiten; si no, un VPS pequeño). Un TURN propio (coturn) necesita UDP, así que va en un VPS, o se usa un proveedor.

**Cuántos jugadores a la vez.** Estimado a partir de las cifras medidas del hub ([En un hosting de 5 €](/es/guide/hub#en-un-hosting-de-5-€-o-una-raspberry-pi)), todavía sin medir con Weave Relays. Lo que le cuesta a un hub son las peticiones:

| Un jugador… | Hub de Node (espera larga) | Hub PHP (sin espera larga) |
|---|---|---|
| En una sala (esperando o jugando), como en Carrera de plataformas | ~8 peticiones por minuto | ~34 por minuto (una consulta cada 2 s, para que los saludos lleguen a tiempo) |
| Haciendo además de puente | +~3 | +~30 |
| Jugando a través de un puente de la red, mientras dura | +~3 | +~30 |

- **PHP en un hosting compartido** (unas 150 peticiones por segundo de margen): unos **250 jugadores a la vez en salas**. De sobra para una demo; las consultas cada 2 s son el límite.
- **Node en un servidor pequeño** (unos 5 €, 2 vCPU; unas 2.000 peticiones por segundo de margen de las ~7.000 medidas): unos **10.000 jugadores a la vez**, contando salas, puentes y mensajes de la sala. Como relay de emergencia para el juego en directo, cada pareja cuesta unas 40 peticiones por segundo y 30 KB/s, así que unas pocas decenas de parejas a la vez, no miles.
- **coturn en ese servidor**: manda el ancho de banda; unos 20 TB al mes llevan unas 250 parejas continuamente, y solo lo usan las parejas que no encuentran puente.

Para tener cifras reales de tu juego, ejecuta `examples/bench/hub-load.ts` contra tu hub. Con hubs edge, ver [Salas públicas y Weave Relays en los edges](/es/guide/hub#hubs-edge-senalizacion-cerca-de-los-jugadores).

## No solo juegos

Nada de Weave Relays es exclusivo de los juegos: lleva mensajes entre navegadores. Chats, pizarras y editores colaborativos, o cualquier app web cuyos usuarios compartan estado en directo pueden usarlo igual. Ten en cuenta que está hecho para mensajes pequeños (64 KB/s por pareja por puente por defecto: no para vídeo, llamadas ni archivos grandes), que los puentes son otros usuarios, así que una app con poca gente conectada a la vez dependerá más del hub o de un TURN, y que un puente no puede leer los mensajes pero sí ve quién habla con quién, cuándo y cuánto: una app con datos sensibles debería decirlo, o dejar que cada usuario desactive hacer de puente, como hace Carrera de plataformas.

## Los puentes

**Quién es puente.** Un ordenador cuyo jugador lo permite: `weaveCanBridge()` es falso en móviles y tabletas (se duermen, cambian de red y pagan los datos), y el juego decide si lo pregunta. Un `WeaveBridge` espera en una sala pública propia, `pub:w1:` seguido del principio de su clave, así que el hub lista los puentes con lo llenos que están sin necesitar nada nuevo.

**Cómo se elige.** Cuando una pareja no encuentra vía en su sala en `networkAfterMs`, el jugador con el id más bajo pide puentes al hub, toma los dos menos cargados y se lo dice al otro por el hub, así que los dos usan los mismos. Los dos se conectan a ambos: el primero que responde lleva sus mensajes y el otro queda de reserva.

**Qué hace un puente.** Reenvía bytes entre dos jugadores solo cuando **los dos** se lo han pedido el uno para el otro, así que nadie puede hacer que un puente mande tráfico a quien no lo ha pedido. Nunca los lee: los mensajes que pasan por otro van sellados de extremo a extremo (`SealKeys`: ECDH sobre P-256 y AES-GCM, con el remitente y el destinatario atados a cada mensaje, así que un puente no puede leerlos, cambiarlos, repetirlos ni falsificarlos). Las claves públicas viajan por el hub, que ya presenta a los jugadores y responde de quién envía cada señal. Un mensaje fiable que pasa por otro llega en orden, se confirma de extremo a extremo y se reenvía hasta que lo está: un puente que se va, o el cambio a otra vía, no pierde nada (también va por el puente de reserva, y el receptor se queda con una copia). Cada puente lleva como mucho 64.000 bytes por segundo por pareja, como mucho ocho parejas para un mismo jugador, y 16 parejas en total (`maxPairs`): un jugador que lo encuentra lleno no consigue enlace, y su pareja pasa a otro puente. Los jugadores eligen los puentes menos cargados, así que rara vez se elige uno lleno.

**Qué hace el hub.** Presenta. Ni un solo mensaje de una partida pasa por él, salvo en el paso 4.

## Se cura solo

1. **Aparecen**: un ordenador que se ofrece como puente espera en su sala, y el hub lo lista.
2. **Trabajan**: cada pareja por puente usa un puente y mantiene otro conectado de reserva.
3. **Se van**: cuando se cierra el puente que lleva a una pareja, el de reserva la lleva al momento, sin un saludo nuevo.
4. **Se reemplazan**: mientras una pareja no tiene vía en directo, el id más bajo vuelve a pedir puentes al hub, como mucho cada 15 s. Si no hay ninguno conectado, la pareja usa el hub (y TURN, si lo hay) y vuelve a un puente cuando aparece uno.

Los enlaces directos se curan igual. Un enlace que se da por perdido (un móvil que cambió de red o se durmió) cierra su conexión, así que el otro lado también lo ve irse; y cuando un lado empieza de nuevo, el otro suelta el enlace que aún tenía y contesta al nuevo (`PeerLinks`).

Aunque desaparezcan todos los puentes a la vez, las partidas siguen un paso más abajo y los puentes vuelven en cuanto hay ordenadores jugando otra vez. Nadie tiene que reiniciar nada: el hub no guarda ninguna lista de puentes propia, solo las salas en las que esperan, que caducan como cualquier sala.

## Lo aprendido de otras redes entre usuarios

El primer Skype funcionaba con «supernodos», ordenadores de usuarios que mantenían la red en marcha. En diciembre de 2010, un fallo en una versión del cliente hizo que muchos se cayeran a la vez; los que quedaban recibieron su carga y cayeron también, y el servicio estuvo parado cerca de un día, hasta que la empresa levantó miles de supernodos propios. Después la mayoría de usuarios pasó al móvil, que no puede ser supernodo, y en 2012 los supernodos pasaron a los servidores de la empresa. libp2p, la pila de red de IPFS, limita mucho a sus relays por otro motivo: un relay lleva tráfico ajeno, así que sus conexiones tienen límites y son solo un paso hacia una conexión directa.

| Riesgo | Cómo lo evita Weave Relays |
|---|---|
| Una versión con un fallo tumba los nodos a la vez | Un puente solo reenvía bytes sellados entre dos jugadores que se han pedido el uno al otro, así que nada de lo que lleve un mensaje puede tumbarlo. El protocolo lleva su versión en el nombre de sus salas (`w1`): uno nuevo empieza con salas nuevas, nunca mezclado con el anterior |
| La sobrecarga pasa de un nodo a otro | Un puente admite un número fijo de parejas y no enlaza a nadie más, cada pareja tiene un presupuesto de bytes, y lo que pasa de él se descarta en vez de acumularse. Las parejas que no encuentran sitio bajan un paso. Peor servicio, nunca un derrumbe |
| Todos se reconectan a la vez tras un fallo | Las consultas esperan cada vez más, con un margen aleatorio, tras un error; una pareja pide puentes nuevos como mucho cada 15 s |
| La red no funciona sin ellos | Los puentes son una capa extra: las conexiones directas, el hub y TURN funcionan sin ellos |
| Recuperarse exige que alguien intervenga | Las partidas en marcha siguen sin el hub (probado), los puentes de una sala funcionan solo entre sus jugadores, y el único rastro de los puentes en el hub son sus salas, que se vuelven a llenar con los ordenadores que siguen conectados |
| Los móviles no pueden ser nodos | No son puentes. Con pocos ordenadores conectados, los pasos 4 y 5 cubren el hueco |
| Un nodo usado como proxy gratis | Un puente solo lleva entre dos jugadores que se lo han pedido los dos, solo este protocolo, dentro de un presupuesto de bytes |
| Un nodo que lee, falsea o retrasa | Sellado de extremo a extremo, así que no puede leer ni falsificar; uno que se va se sustituye por el de reserva. Un puente que solo retrasa todavía no se mide |

## El registro y los interruptores

`onRoute` avisa de cada cambio de vía con cada jugador: mándalo a tus registros para ver cómo se abren los enlaces (directo, puente, red, hub, fallido). Un `WeaveBridge` cuenta las parejas que ha unido y los bytes que ha llevado (`bridge.stats`), y el registro de peticiones del hub muestra quién entró en la sala de qué puente (`pub:w1:…`) y cuándo. Un juego puede mostrarle a un jugador cuánto ha hecho de puente; premiarlo es cosa del juego. Para ver desde el hub las vías de cada jugador, envía `describeConnections` con `HubSignaler.setInfo`: mira [Quién está conectado](/es/guide/operations#quien-esta-conectado).

Para apagar los puentes de la red sin publicar nada, en el hub (o edge) donde están sus salas, limita sus salas a un jugador: `roomLimits: { 'pub:w1:': 1 }` en Node, `'room_limits' => ['pub:w1:' => 1]` en PHP. Un puente solo en su sala no lleva a nadie, y las parejas usan los otros pasos. `WEAVE_QUEUE` es la cola a la que pertenecen estas salas.
