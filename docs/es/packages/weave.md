# @mesh2play/weave

La red de los jugadores: enlaces directos y caminos a través de otros, quién está cerca en un mundo abierto, árboles que siguen muchos, señalización, chat, voz y una red simulada para las pruebas. Debajo, transportes con un carril fiable y otro no fiable (WebRTC, WebSocket, WebTransport, memoria), que también sirven a un juego con servidor propio.

[`joinWorld`](/es/packages/mesh2play) lo monta todo: usa este paquete directamente para una red a tu medida. Las ideas están en [Weave](/es/guide/weave), [La red de jugadores](/es/guide/mesh-network), [El mundo abierto](/es/guide/open-world) y [Red y UDP](/es/guide/networking).

```bash
npm i @mesh2play/weave ws   # ws solo en un servidor propio
```

| Para | Usa |
|---|---|
| Enlazar a los jugadores de una sala, directamente o a través de otros | [`PeerLinks`](#peerlinks), [`Weave`](#weave-y-la-malla-del-juego) |
| Señalizar esos enlaces | [`HubSignaler`](#hubsignaler), o [códigos pasados a mano](#senalizacion-sin-servidor) |
| Saber quién está cerca, sin salas | [`Areas`](#areas-quien-esta-cerca-en-un-mundo-abierto) |
| Enviar algo a una multitud, y contar lo que envía | [`Topic`, `DualTopic`](#topic-algo-que-siguen-muchos) |
| Hablar | [`Chat`](#chat), [`VoiceChat`](#voicechat) |
| Probar en una red que falla, igual cada vez | [`SimNet`](#simnet-una-red-simulada-igual-cada-vez) |
| Tener un jugador que siempre está | [`AnchorDoor`, `AnchorLink`](#anclas) |
| Llegar a un servidor propio | [Transportes](#transportes) |

## PeerLinks

Todas las conexiones directas de un jugador en una sala: el id menor inicia cada apretón de manos, los recién llegados se aceptan y los enlaces caídos se reconectan. `iceServers` (STUN, y TURN si hay) vienen del hub: [STUN y TURN](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn).

```ts
const { iceServers } = await hub.iceServers();
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
links.connectAll(await signaler.start());
links.onMessage((from, msg) => {}); links.broadcast(msg, { reliable: false }); links.open;
await links.stats(peer); // { path: 'local' | 'public' | 'turn' | 'anchor', rtt?: ms, relay?: 'udp' | 'tcp' | 'tls' }
links.sameNetwork(peer); // visto en la dirección pública de este jugador: tras un mismo router
```

Por TURN, `relay` dice cómo llega este jugador al servidor: `'tcp'` o `'tls'` (su red bloquea UDP) hace que cada paquete perdido retenga a los demás. Una conexión que no llega a abrirse la vuelve a intentar `connectAll` tras `retryBaseMs` (15 s), el doble tras cada fallo hasta `retryMaxMs` (5 min), y al momento si el otro llama, si cambia la red o con `retryNow(peer?)`; `retryAt(peer)` dice cuándo. Los mensajes al mismo jugador en el mismo turno van juntos (`pack`, activado por defecto; uno rápido hasta 1 KB más o menos, para que no se parta por el camino); un par de la 0.4 no los puede leer. Mientras la subida de este jugador está llena (`links.full`), un mensaje no fiable espera y otro más nuevo con la misma `key` lo sustituye: [Cuando la subida de un jugador está llena](/es/guide/weave#cuando-la-subida-de-un-jugador-esta-llena).

`probeNat({ iceServers })` averigua la red de este jugador solo con los servidores STUN (`{ mapping: 'easy' | 'hard' | 'unknown', udp, ipv6 }`, guardado 10 minutos y vuelto a preguntar si cambia la red; null sin WebRTC); `classifyNat(candidates, servers)` es la regla que aplica. `deviceKind()` distingue un móvil (`'m'`), una tablet (`'t'`) y un ordenador (`'p'`); `canCarry()` es verdadero en ordenadores (y servidores), que llevan a otros y mantienen más vecinos. `PeerLinks.has(peer)` dice si hay una conexión abierta o abriéndose; `drop(peer)` cierra una a propósito (no es un fallo: no hay espera después).

## Weave y la malla del juego

`Weave` envuelve los `PeerLinks` con la misma interfaz, para que cada jugador de una sala llegue a todos los demás: directamente, a través de otro jugador conectado a ambos (de la sala, o un vecino de la malla del juego) y a través del hub para los mensajes de la sala. Los mensajes que pasan por otro van sellados de extremo a extremo (`SealKeys`). Ver [Weave](/es/guide/weave).

```ts
const signals = new SignalerSet({ fallback: 'mesh' });
signals.add('room', roomSignaler);
signals.add('mesh', meshSignaler); // la sala m:<juego> del hub
const relay = new SignalRelay(signals); // las señales de las conexiones: por la malla cuando pueden
const links = new PeerLinks({ signaler: relay, me, rtc });
const netmap = new Netmap();
const weave = new Weave({ links, signaler: signals, relay, sign, me, netmap, nat: probeNat({ iceServers }), member: (p) => inRoom.has(p) });
const mesh = new GameMesh({ lobby: meshSignaler, links, weave, netmap, me, onPresence: (p) => signals.saw('mesh', p) });
await mesh.start();
weave.route(peer); weave.live; weave.onRoute((peer, route) => {});
```

- `Weave`: `member` dice quién es jugador de la escena (los demás conectados son vecinos de la malla: llevan y son llevados, pero nunca reciben los mensajes de la escena); `pass` deja pasar, venga de quien venga, los mensajes de una capa de encima (un recién llegado que pide su sitio en el mundo abierto). `connect(peer)` y `release(peer)` mantienen a un jugador más o dejan de mantenerlo (un vecino de zona); `tidy()` olvida a los que ya no son miembros tras un cambio de escena y los devuelve. `nat` (`probeNat`) y `netmap` se cuentan a los vecinos (`weave.nat`, `weave.reachesHard`). Con `turn: 'last'` (por defecto) a una pareja cuya conexión directa va por TURN la lleva un ordenador conectado a ambos sin él, sin saturar y como mucho 40 ms más lento; `detours` (activado por defecto) usa un ordenador mucho más rápido que el camino directo; tras `meetAfterMs` (6 s) sin camino en directo, un jugador le presenta al otro hasta dos de sus vecinos (los más cercanos a ambos en el Netmap, primero los relevos probados), que llevan a la pareja. `isMember(peer)`, `inUse(peer)` (una conexión que la sala necesita), `computer` sustituye a `canCarry()`, `placeOf` da el lugar en el Netmap de un jugador según su nota de presencia (`weave.placeOf(peer)`: eso, o lo que dijo un vecino; `weave.rttOf(peer)`: la ida y vuelta medida por última vez en su conexión; `weave.pathOf(peer)`: por dónde fue, `'local'` en la red de este jugador; `weave.computer(peer)`: si es un ordenador, como dice en cuanto se enlaza). Con `sign` (la firma de la clave del aparato; `verify` es `verifyValue` por defecto) y `relay` (un `SignalRelay` alrededor del señalizador del hub, que se da a los `PeerLinks`), una conexión con un jugador al que llega una de las conexiones de este jugador se abre a través de ese jugador: cada clave de sellado va firmada una vez por página y las señales, selladas; el hub cuando nadie está conectado a los dos o no volvió nada en 1,5 s. `carrySignals: false` no pasa las señales de ningún otro jugador (`bridge: false` solo, sí las pasa).
- `GameMesh` mantiene los vecinos: los ordenadores más cercanos en el Netmap según las notas públicas de la sala de malla (cuatro en un ordenador, dos en un móvil), uno al azar, un cambio tranquilo cada 30 s, las conexiones sin uso con jugadores de fuera de la sala cerradas al minuto, `maxLinks`. En una malla grande (más de 50 en su sala) lee la presencia cada dos minutos mientras todos los vecinos están conectados, y al momento cuando falta uno.
- `Netmap` es el lugar de este jugador (coordenadas de Vivaldi con alturas): `observe(peer, rtt, suLugar, suError)`, `coord`, `error`; `estimate(a, b)` predice una ida y vuelta; `coordText` y `parseCoord` lo escriben y lo leen en una nota, `validCoord` comprueba uno que cuenta otro.
- `SignalerSet` junta varias salas de señalización en un solo señalizador: cada señal va a la sala donde se vio a su destinatario (`saw`), si no a la `fallback`; `remove(name)` deja de usar una.
- `publicNote(note)` es la parte de una nota de presencia que los demás jugadores reciben del hub (`PUBLIC_NOTE_KEYS`: dispositivo, red, relevo probado, lugar).

## HubSignaler

`Signaler` para `RtcPeer` sobre la API HTTP del hub, con sondeo adaptativo.

```ts
const signaler = new HubSignaler({ hub, room: 'eu-12', peer: device.publicKey });
const peers = await signaler.start();
```

`size`: cuántos hay en la sala, según lo dijo el hub en el último `start()`. `greeter` puede decidir con él: `greets(me, room, size, computer)` es lo que usa `joinWorld`, todos en una sala pequeña y unos 16 de los ordenadores en una grande (los mismos durante una hora, nunca un móvil), para que un mundo grande no le cueste al hub una consulta cada pocos segundos de cada jugador.

`carry(other)`: consulta otra sala de este jugador en el mismo hub dentro de las consultas de este (`also`): una petición en lugar de dos. `joinWorld` hace que la sala de malla del juego lleve la de su escena. Mientras esas consultas la cubren y está inactiva, `other` no consulta por su cuenta; sí lo hace durante un saludo propio y siempre que el hub no aceptó las dos salas (un hub anterior a la 0.5).

## Señalización sin servidor

`ManualSignaler` intercambia el apretón de manos WebRTC como códigos cortos (copiar y pegar, QR, chat). Mira [Juegos sin servidor](/es/recipes/serverless).

```ts
const sig = new ManualSignaler('ana');
const peer = new RtcPeer({ signaler: sig, remote: 'ben', initiator: true });
await sig.settled(); mostrar(sig.export()); sig.import(codigoRespuesta);
```

## Areas: quién está cerca en un mundo abierto

`Areas` encuentra a los jugadores cercanos sin salas, sectores ni servidores: cada jugador es un punto, el mapa se reparte en celdas alrededor de los jugadores (Voronoi) y cada uno solo se conecta con aquellos cuyas celdas tocan la suya y con los que tiene a la vista. Un vecino que ve acercarse a alguien lo presenta. Un recién llegado pregunta su sitio a cualquier jugador del mundo abierto (`contacts`); la pregunta pasa a quien esté más cerca de ese sitio hasta que nadie lo está más, y ese jugador lo recibe con los jugadores de alrededor. Los sitios van con su velocidad, así que andar en línea recta cuesta un mensaje por segundo. Ver [El mundo abierto](/es/guide/open-world).

```ts
const areas = new Areas({ me, links, contacts: () => worldPlayers });
areas.onSight((peer, seen, why) => console.log(peer, seen, why)); // why: 'far' o 'left'
// en cada fotograma, y pásale cada mensaje con la etiqueta AREA_TAG:
areas.place({ x: hero.x, y: hero.y }, 300);
areas.tick();
for (const w of areas.audience()) links.send(w.id, myState); // w.full: lo está mirando
areas.focus([target]); areas.touch(attacker); areas.inSight; areas.neighbours; areas.where(peer);
```

`links` necesita `send`, `connect` y `release` (cualquier transporte; `mesh2play` usa el suyo). En una aglomeración un jugador solo ve a sus `most` más cercanos (16), más a quienes enfoca y con quienes tuvo que ver en los últimos 5 s (`touch`), y dice a sus vecinos a quién ve: `audience()` es quién ve a este jugador; `full` lo marcan quienes lo miran: sus 6 más cercanos (`nearest`), su foco y aquellos con los que tuvieron que ver. `leave()` avisa a los vecinos al momento. Un vecino presenta primero a los jugadores más cercanos al otro (a sus más cercanos, otra vez cada 2 s), y `hear(peer, place, speed)` recoge dónde ve un vecino a un jugador ahora (`mesh2play` le pasa los resúmenes de la multitud): en una aglomeración de cientos, cada uno sabe a tiempo cuáles tiene más cerca. Con `grain`, el sitio de este jugador se cuenta redondeado a él y sin velocidad; `place(at, sight, eyes)` cuenta además con qué ve, y `where(peer)` da el de los demás (para un juego que oculta jugadores). `delaunayNeighbours(points)` da los vecinos de las celdas por índice.

## Topic: algo que siguen muchos

Un árbol para algo que siguen muchos jugadores a la vez (un boss, un marcador, un documento): lo que publica su raíz baja, firmado por la raíz, y cada jugador lo pasa a unos pocos (8 en un ordenador; un móvil toma menos, y un ordenador ocupa el sitio de un móvil más cerca de la raíz); lo que envían los jugadores sube, así que la raíz recibe pocos mensajes sea cual sea la multitud. Un recién llegado pide sitio a sus vecinos del árbol, y si no a la raíz, que lo manda hacia abajo a donde hay hueco (repartido al azar según cuánto); un jugador nunca toma a un antepasado como padre, y uno cuyo padre se va pide primero a su abuelo. Ver [Algo que siguen muchos](/es/guide/open-world#algo-que-siguen-muchos-un-boss-un-marcador-un-documento).

```ts
const boss = new Topic<BossState>({ me, name: 'boss:1', root: ownerId, links, near: () => neighbours, sign, verify: verifyValue });
boss.onData((state) => draw(state));
boss.add(25); // el total de este jugador crece
boss.onTotal((all, added) => hurt(added)); // en la raíz: lo que creció cada jugador, cada golpe una vez
// cada mensaje con TOPIC_TAG: boss.receive(from, msg); una conexión cerrada: boss.gone(peer); unas veces por segundo: boss.tick()
```

Lo que sube:

| | `add(n)`: totales | `set(v)`: valores |
|---|---|---|
| Para | Golpes, puntos, votos emitidos: lo que tiene que ser exacto | Dónde están los jugadores, un voto que pueden cambiar, un nivel |
| Cómo | El total acumulado de cada jugador, firmado por él. Cada jugador pasa el más nuevo que recibió de cada uno; la raíz se queda con el más alto de cada uno | La parte de cada jugador combinada por el camino (`reduce`: `'sum'`, `'max'`, `'min'`; números, o números por clave) |
| Cuando uno se va | Sus hijos vuelven a enviar lo que pasaron en los últimos 10 s; cada jugador reenvía el suyo cada 4 s mientras cambia. Nada cuenta dos veces: exacto | Vuelve a estar bien un momento después; mientras tanto no es exacto |
| Un mentiroso por el camino | La raíz comprueba cada total antes de contarlo (como mucho `checks` por segundo; el resto espera su turno). Se avisa al hijo del que vino, y desde entonces comprueba cada total que pasa (y así cada uno honrado de debajo, hasta el que falsifica); al que vuelve a falsificar se le suelta y se le rechaza 10 minutos | Puede cambiar lo que pasa: nunca para lo que tiene que estar bien |
| En la raíz | `onTotal(fn(all, added))`, `totalOf(player)` | `onValue(fn(value))` |

Lo que baja: solo lo más nuevo (un estado), o con `ordered` cada mensaje en orden (un chat, las ediciones de un documento): cada jugador guarda los 256 últimos, y uno que falta se pide al padre (`onGap(from, to)` cuando es demasiado viejo). `cell` da la celda de este jugador, y la raíz envía a todos el recuento por celda una vez por segundo (`census`). `move()` deja al padre por otro (al que no vuelve a pedir en un minuto). `spare` deja a un jugador tomar a otros más allá de su `fanout` cuando el árbol no tiene hueco en ningún otro sitio. `depth`, `size`, `parent`, `children`, `peers` (las conexiones que necesita), `latest`, `run` y `seq`, `leave()`.

`links` necesita `send`, `connect` y `release`. Los totales y los datos son tan fiables como las claves: pasa `sign` (la clave del aparato de este jugador) y `verify`; con `verifyLater` (`verifyValueLater`) también, la raíz comprueba lo que sube fuera del hilo de la página, así los totales de una multitud nunca retienen un fotograma. `reduceValues(how, a, b)` es la combinación que hace `reduce`.

**Mensajes a la raíz** (`tell(data)`, que la raíz oye con `onTell(fn(by, data, id, signature))`): una acción sobre aquello de lo que trata el árbol, firmada por quien la envía, árbol arriba (por los dos árboles con `DualTopic`); la raíz la oye una vez. Un repetidor pasa 20 por segundo de cada jugador (ráfagas de 40), un jugador sin sitio guarda 64 durante dos segundos, y uno de más de 2 KB de JSON se rechaza. Así actúa una multitud sobre una cosa compartida.

**Una raíz que cambia** (`roots`, un `TopicRoots`: lo que da `World.shared` con `crowd`, los mandatos del comité). Quien tiene el árbol comprueba cada prueba de quién es la raíz ahora (`take(proofs)`: `root`, `kept`, `old`, `gap` o `bad`) y llama a `rerooted()` cuando ha cambiado. La prueba baja por el árbol, a cada jugador que entra y a un vecino que pregunta con una más vieja; uno que se salta un cambio pide los que le faltan (`since(run)`). El árbol se queda: la raíz nueva deja su sitio y conserva a los que tiene debajo, los que estaban justo debajo de la vieja preguntan primero a sus herederos (`heirs()`, que la raíz dice a sus hijos), cada jugador vuelve a enviar su propio total (la raíz nueva cuenta solo lo que no estaba contado), y desde entonces solo se toma lo que firma la raíz nueva. Un jugador que lleva 3 s sin oír nada de su raíz pregunta a sus vecinos si hay una más nueva; cada jugador dice a sus hijos su camino hasta la raíz cada segundo (uno que lo oyó antes de conocer la raíz nueva esperaría si no); uno sin sitio pregunta a sus vecinos cada segundo, y a uno al que ni siquiera pudo llegar lo deja en paz 5 s. `rootFanout`: a cuántos pasa las cosas mientras es la raíz. Un jugador que pasa a ser la raíz cuenta también su propio total (lo que sumó subió a la raíz vieja). Con 400 jugadores, toda la multitud siguió a una raíz nueva en menos de un segundo desde que se eligió, con cada total exacto.

**Vecinos en otro árbol** (`probeMs`, con `roots` y `near`): cada 3 s (cada segundo en sus primeros diez) cada jugador le dice a un vecino al azar qué raíz sigue. A uno que sigue otra (un cambio que se perdió, o un segundo comité de la misma cosa que empezó por separado) se le enseñan las pruebas de este jugador y enseña las suyas, así que `roots` ve las dos; `MandateRoots` avisa a su líder de una mejor (`onRival`), que le cede el paso. 0 lo apaga; `DualTopic` lo hace desde un solo árbol.

**Árboles por latencia** (`distance(a, b)`: el viaje de ida y vuelta entre dos jugadores en ms, según el Netmap; `World` lo da). Un jugador sin hueco manda a un recién llegado a sus hijos más cercanos a él. Cada 15 s más o menos, un jugador al que las cosas le llegan más tarde de lo que le llegarían directamente desde la raíz, por 20 ms y una quinta parte como mínimo, manda una búsqueda por sus propios enlaces hasta la raíz, que la manda hacia abajo, cada vez al hijo por el que las cosas le llegarían antes, hasta que uno con hueco le ofrece sitio, de vuelta por donde vino la búsqueda (entonces se enlaza con él: nadie se enlaza con nadie por lo que diga otro). Solo se mueve allí si las cosas le siguen llegando antes por ese margen, una vez por minuto como mucho, llevándose a los que tiene debajo; tras buscar en vano espera más cada vez (hasta cinco minutos). Cada jugador reenvía 10 búsquedas por segundo como mucho. Jugadores en dos continentes (10 ms de ida dentro de uno, 60 ms entre ellos), 400 en el árbol: la vigésima parte más lenta recibía lo que publica la raíz en 130 ms o más, y en 80 ms como mucho con `distance`; se movió uno de cada siete, y uno más en el minuto siguiente.

### DualTopic: por dos árboles

Lo mismo, por dos árboles a la vez: cada jugador pasa las cosas en uno solo y es una hoja en el otro. Un jugador que se va, se atasca o miente está como mucho en un camino de cada jugador, así que lo que publica la raíz sigue llegando al momento por el otro camino, el total de cada jugador sigue llegando a la raíz, y un árbol que se queda detrás del otro menos de un segundo (un padre que va lento o retiene cosas) se cambia por otro sitio en él. Un árbol que pierde tantos repetidores que se queda sin hueco lo llevan también sus hojas (`spare`: cada una toma tantos como en su propio árbol) hasta que vuelve a tenerlo. El doble de mensajes hacia abajo; los totales se firman y se comprueban una vez. `mesh2play` lo usa salvo que se le diga otra cosa.

```ts
const boss = new DualTopic<BossState>({ me, name: 'boss:1', root: ownerId, links, sign, verify: verifyValue });
```

Con `roots`, la raíz (sea quien sea) pasa las cosas en los dos árboles, y `rerooted()` mueve los dos. Con `treeRoots`, cada árbol tiene su propia raíz (el líder de un comité una, su suplente la otra: `World.shared` con `crowd`): cada una publica en el suyo (`rootOf(i)`, `messageOf(i)`: su último mensaje tal como lo firmó, para que otro lo pase), `onData` da la raíz de la que vino cada cosa, y el juego toma lo más nuevo de los dos. La raíz de un árbol es una hoja en el otro (`Topic.leafWhen`: allí no acepta a nadie nuevo y, 3 s después de pasar a raíz, cuando el otro ya se ha arreglado, deja ir de uno en uno a los que tenía debajo), así que la marcha de un jugador nunca deja sin los dos árboles a los que tiene debajo. Una raíz que sigue siéndolo en un turno nuevo (un suplente que pasa a dirigir) deja a todos donde están. A quien pregunta con la raíz que conoce se le enseña la prueba de otra raíz del mismo turno.

Con 200 jugadores que pasan a 3 cada uno, y la red de un repetidor yéndose sin avisar cada medio segundo: con un árbol el 11 % de los mensajes llega a un jugador con más de 0,4 s de retraso (los que están debajo esperan hasta notarlo); con dos, el 0,04 %.

## Probe: quién sigue ahí

Averigua como SWIM si los jugadores con los que está conectado este siguen ahí. Cualquier mensaje es señal de vida; una conexión callada un segundo recibe un ping cada 200 ms; si no contesta, se pide a dos jugadores conectados con ambos que le hagan ping también. Sin respuesta ninguna: caído. Una respuesta solo a través de ellos: el jugador está, pero esta conexión está rota. Un jugador cuya red se fue se detecta en unos dos segundos (WebRTC tarda de varios a treinta), una conexión que pierde un tercio de sus mensajes nunca se da por caída (pide más pings cuanto más pierde), y una conexión que habla no cuesta nada. `Weave` lleva uno en sus conexiones (`probe: false` para quitarlo) y cierra la conexión que encuentra caída. Sus mensajes llevan `PROBE_TAG`.

```ts
const probe = new Probe({ me, links, through: (peer) => linkedWithBoth(peer) });
links.onMessage((from, msg) => probe.receive(from, msg) || game(from, msg));
probe.onDown((peer, alive) => links.drop(peer)); // alive: llegar a él a través de otro jugador
setInterval(() => probe.tick(), 200);
```

## Anclas

Un jugador con dirección propia que siempre está: mira [Anclas](/es/guide/anchors), y [`@mesh2play/anchor`](/es/packages/anchor) para poner una en marcha. Sus enlaces no necesitan señalización: un WebSocket en el que cada lado demuestra su clave.

```ts
// un jugador: PeerLinks abre este enlace en lugar de uno WebRTC
const links = new PeerLinks({ signaler, me, direct: (p) => (p === anchor.key ? new AnchorLink({ url: anchor.url, anchor: anchor.key, me, sign }) : undefined) });
const weave = new Weave({ links, signaler, me, sign, isAnchor: (p) => p === anchor.key });
// el ancla, sobre un servidor `ws`
const door = new AnchorDoor(wss, { me: anchor.key, sign, refuse: (player) => banned.has(player), maxLinks: 2000 });
door.onLink((player, channel) => anchorLinks.adopt(player, channel));
```

`Weave` pregunta a un ancla a qué jugadores llega (y ella avisa cuando cambia), prueba primero por ella para abrir un enlace, y hace que las parejas que no pueden enlazarse se encuentren en ella. Con `anchor: {}` es el lado del ancla.

## Chat

Texto entre jugadores conectados: canales, susurros, silenciar, y cada receptor descarta las líneas demasiado largas, las inundaciones, los caracteres de control, los remitentes bloqueados y lo que rechace tu filtro. Mira [Chat](/es/recipes/chat).

```ts
const chat = new Chat({ links, blocked: (k) => clavesBloqueadas.has(k) });
chat.onLine((l) => mostrar(l.from, l.channel, l.text));
chat.say('party', 'listo');
```

Para los mensajes que guarda el hub (amigos, gremio, grupo, canales públicos), `ChatInbox` lee solo cuando hay novedades: nada mientras está cerrado (sigue el aviso `mail` de un `HubSignaler` creado con `mailHints: true`, mira `onMail`), y 3–30 s con espera creciente mientras está abierto. Mira [Un chat ligero](/es/recipes/chat#un-chat-ligero-chatinbox).

## VoiceChat

Voz de jugador a jugador con audio WebRTC y la señalización del juego: solo hablan los jugadores que se han unido entre sí, `mute()` para pulsar y hablar, `privacy: 'relay'` para ocultar direcciones, `proximityVolume(distancia)` para bajar el volumen con la distancia. Mira [Voz](/es/recipes/voice).

## SimNet: una red simulada, igual cada vez

Ejecuta jugadores en un solo proceso sobre una red simulada, igual cada vez con la misma semilla, e inyecta los fallos que encuentra un juego de verdad: un jugador cuyo juego se cierra (`crash`: sus conexiones se cierran al momento), uno cuya red se va sin avisar (`vanish`: los demás lo notan tras `detectMs`, como con WebRTC), la red partida en dos (`split`, `heal`), un jugador lento (`slow`), una racha de pérdidas (`lossBurst`), un jugador que cambia o tira lo que envía (`tamper`). Un fallo encontrado una vez se vuelve a encontrar con la misma semilla, así que se puede arreglar donde empieza.

```ts
const sim = new SimNet({ seed: 7, latency: { base: 30, jitter: 20 }, loss: 0.02, openMs: 300, detectMs: 5000 });
const links = sim.add('ana'); // send, connect, release, hold, unhold, onMessage, onStatus, peers
sim.at(2000, () => sim.vanish('ben'));
sim.run(10_000, (t) => tickEverything(t)); // cada 10 ms de tiempo simulado
```

La arena (`examples/arena/run.ts`) sale igual con la misma `ARENA_SEED`: las claves de los aparatos salen de la semilla y el hub usa el reloj simulado.

## Transportes

Los mismos mensajes sobre cualquiera de ellos: fiables y en orden, o rápidos y quizá perdidos.

### Interfaces comunes

- **`Connection`** (lado servidor): `send(msg, { reliable? })`, `onMessage`, `onClose`, `close`, `meta`, `kind`.
- **`ClientChannel`** (lado cliente): `send(msg, { reliable? })`, `onMessage`, `onStatus`, `close`, `status`, `kind`.

El código de tu juego es el mismo con cualquier transporte.

### Codecs

```ts
import { jsonCodec } from '@mesh2play/weave';
import { msgpackCodec } from '@mesh2play/weave/msgpack'; // aparte: solo lo lleva quien lo usa

jsonCodec;        // legible, para depurar
msgpackCodec();   // binario, recomendado en producción
```

### WebSocket

```ts
// servidor
const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: 4096 });
const transport = new WsServerTransport(wss, {
  codec: msgpackCodec(), allowedOrigins: ['https://mijuego.com'], maxMessageBytes: 4096, heartbeatMs: 15000,
  authenticate: async (req) => (await auth.authenticate(readCookie(req.headers.cookie, 'sid'))) ?? null,
});
// cliente
const ws = new WebSocketClient(`wss://${location.host}/ws`, { codec: msgpackCodec() });
```

Rechaza orígenes no permitidos (4003) y clientes sin autenticar (4001), descarta mensajes demasiado grandes, cierra conexiones muertas, y el cliente reconecta con espera creciente (salvo tras 4001/4003). El límite de `ws` en el servidor (`maxPayload`) se ajusta a `maxMessageBytes`, así que `ws` nunca acumula más. Los tipos de este paquete (y de `mesh2play`, que los reutiliza) nombran los tipos WebRTC del navegador (`RTCPeerConnection`, `MediaStream`): un proyecto de servidor que los importe necesita `"lib": ["ES2022", "DOM"]` o `skipLibCheck`. La parte de servidor de `ws` se tipa por forma, así que una build de navegador no necesita `@types/node`. En Node anterior a 22 (sin `WebSocket` global), pásale uno al cliente: `new WebSocketClient(url, { WebSocketImpl: WebSocket })` con `import { WebSocket } from 'ws'`.

### WebTransport (HTTP/3, UDP)

```ts
// servidor (Node: @fails-components/webtransport)
const transport = new WebTransportServerTransport({ sessions: h3.sessionStream('/game'), codec, authenticate: (t) => tickets.redeem(t) });
// cliente
const wt = new WebTransportClient('https://juego.ejemplo.com:4433/game', { codec, ticket: getTicket });
wt.send({ t: 'pos', x, y }, { reliable: false });   // datagrama
```

Los mensajes fiables van por un stream con tramas de longitud; los no fiables, por datagramas (≤ 1100 bytes; los más grandes pasan solos al canal fiable).

### WebRTC (P2P)

```ts
const relay = new SignalingRelay((from, to) => permitido(from, to));        // servidor
const peer = new RtcPeer({ signaler, remote: 'node-7', initiator, iceServers }); // pares
```

Dos canales de datos: `reliable` (ordenado) y `fast` (sin orden ni reenvíos). El relé marca el remitente real, así que nadie puede hacerse pasar por otro.

Un mensaje de más de 16 KiB va en trozos numerados por el canal fiable y se junta en el otro lado (los navegadores aceptan de 64 a 256 KiB en un mensaje), hasta 8 MiB; uno más grande no se envía. `send` nunca lanza: un mensaje que el canal no acepta (cerrándose, con el búfer lleno) se descarta, como en un enlace que se ha ido.

El estado pasa a `open` solo cuando **los dos** lados lo están: cada uno lo anuncia por su canal fiable en cuanto se abre y espera a oír al otro, así que un mensaje enviado justo cuando salta `open` nunca se pierde porque el otro lado aún se estuviera abriendo. Un par de la 0.3.0, que no lo anuncia, se da por abierto a los 1,5 s.

`Negotiator` es la mitad de señalización de una conexión WebRTC (oferta, respuesta, candidatos, privacidad de IP), compartida por `RtcPeer` y `VoiceChat`; `sameNetwork` dice si los dos lados se vieron en una misma dirección pública (tras un mismo router; nunca con `privacy: 'relay'`); las señales llevan un `ch` opcional para que varias conexiones con el mismo par no se mezclen. Un `RtcPeer` que no se ha abierto a los 3 s, y otra vez a los 8 s, vuelve a enviar lo que puede haberse perdido por el camino (`resend`: su oferta o respuesta y sus candidatos; `knock`: «estoy aquí» al lado que ofrece), y la misma oferta recibida dos veces vuelve a recibir su respuesta.

### connectBest

```ts
const net = await connectBest({ codec, webTransport: { url, ticket }, webSocket: { url }, timeoutMs: 3000 });
```

Sea cual sea, reconecta sola tras un corte. Mientras está desconectada, los mensajes fiables esperan (hasta 100) y los no fiables se descartan: una posición vieja enviada tarde solo está mal.

### Transporte en memoria

```ts
const server = new MemoryTransport<Meta>({ latencyMs: 40, unreliableLoss: 0.05 });
server.onConnection((c) => router.attach(c));
const bot = server.connect({ accountId: 'bot-1' });
```

Para tests, bots y pruebas de carga, con latencia y pérdida de paquetes simuladas en el carril no fiable.

### MessageRouter

```ts
import { z } from 'zod';

const router = new MessageRouter<Meta>({
  burst: 30, perSecond: 20, maxStrikes: 20,
  now: () => Date.now(),            // o el reloj del juego para simulaciones más rápidas que el tiempo real
  onReject: (conn, reason, detail) => log.warn({ who: conn.meta, reason }),
});
router.on('chat', z.object({ t: z.literal('chat'), text: z.string().max(200) }), (conn, msg) => chat.say(conn.meta, msg.text), 3); // cuesta 3 fichas
transport.onConnection((conn) => router.attach(conn));
```

Rechazos: `malformed`, `unknown_type`, `invalid`, `rate_limited` (suman falta) y `handler_error` (no suma: es un fallo de tu código).

Un esquema es cualquier cosa con `safeParse` (`MessageSchema`): uno de Zod vale tal cual, y el paquete no depende de Zod.

### TicketIssuer

```ts
const tickets = new TicketIssuer(process.env.TICKET_SECRET!, 30_000);
const t = await tickets.issue(accountId);     // por HTTPS, autenticado con la cookie
await tickets.redeem(t);                      // → accountId una vez; null si es falso, caducado o reutilizado
```

### FloodWatch

Avisa a un jugador de que su línea está siendo inundada (la mayoría de los pares pierden la mitad de sus paquetes durante dos segundos), para que lo denuncie. Mira [Seguridad](/es/guide/security#las-ip-de-los-jugadores-sin-coste).

### Tramas y límites

`frame(bytes)` / `FrameReader` implementan tramas `[u32 longitud][datos]` con tamaño máximo, usadas por los transportes de stream.

[Referencia completa (inglés) →](/api/)

## Otras utilidades

| Export | Para qué sirve |
|---|---|
| `BaseConnection`, `Listeners` | Piezas para escribir tu propio transporte (listas de oyentes con baja). |
| `encodeBytes(codec, msg)` | Codifica con cualquier códec y siempre devuelve bytes, para transportes binarios. |
| `DEFAULT_MAX_FRAME`, `DEFAULT_MAX_DATAGRAM` | Límites por defecto de una trama y de un datagrama (mira [Tramas y límites](#tramas-y-limites)). |

[API completa (en inglés) →](/api/)
