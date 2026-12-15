# @mesh2play/mesh

El runtime de la red de jugadores. Lee [La red de jugadores](/es/guide/mesh-network) y [Pocos jugadores, solo y offline](/es/guide/offline) para los conceptos.

```bash
npm i @mesh2play/mesh
```

## MeshNode

Nodo de la red independiente del transporte: gossip, enrutado/relés, RTT, detección de caídos.

El gossip se repara: en cada periodo de ping cada nodo lista los mensajes que recibió hace poco (`ihave`) y los vecinos piden los que les faltan (`iwant`). Con un 30 % de pérdida de paquetes todos los nodos siguen recibiendo cada mensaje (probado). La ventana se ajusta con `repairMs`, o `0` para desactivarla. Los mensajes mal formados de otros pares se descartan y cuentan como falta; `isMeshWire()` es la misma comprobación para tus propios adaptadores.

```ts
const node = new MeshNode({ id, transport, now: () => performance.now(), maxPeers: 12 });
node.addPeer(otro); node.publish('tema', data); node.sendTo(idLejano, data); node.tick();
// gossip firmado (recomendado): cada nodo publica con su clave y descarta lo no firmado o falsificado
new MeshNode({ id: keys.publicKey, identity: keys, requireSigned: true, transport, now });
```

## PeerLinks

Todas las conexiones directas de un jugador en una sala: el id menor inicia cada apretón de manos, los recién llegados se aceptan y los enlaces caídos se reconectan. `iceServers` (STUN, y TURN si hay) vienen del hub: [STUN y TURN](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn).

```ts
const { iceServers } = await hub.iceServers();
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
links.connectAll(await signaler.start());
links.onMessage((from, msg) => {}); links.broadcast(msg, { reliable: false }); links.open;
await links.stats(peer); // { path: 'local' | 'public' | 'turn', rtt?: ms, relay?: 'udp' | 'tcp' | 'tls' }
```

Por TURN, `relay` dice cómo llega este jugador al servidor: `'tcp'` o `'tls'` (su red bloquea UDP) hace que cada paquete perdido retenga a los demás. Una conexión que no llega a abrirse la vuelve a intentar `connectAll` tras `retryBaseMs` (15 s), el doble tras cada fallo hasta `retryMaxMs` (5 min), y al momento si el otro llama, si cambia la red o con `retryNow(peer?)`; `retryAt(peer)` dice cuándo. Los mensajes al mismo jugador en el mismo turno van juntos (`pack`, activado por defecto; uno rápido hasta 1 KB más o menos, para que no se parta por el camino); un par de la 0.4 no los puede leer.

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

- `Weave`: `member` dice quién es jugador de la escena (los demás conectados son vecinos de la malla: llevan y son llevados, pero nunca reciben los mensajes de la escena); `pass` deja pasar, venga de quien venga, los mensajes de una capa de encima (un recién llegado que pide su sitio en el mundo abierto). `connect(peer)` y `release(peer)` mantienen a un jugador más o dejan de mantenerlo (un vecino de zona); `tidy()` olvida a los que ya no son miembros tras un cambio de escena y los devuelve. `nat` (`probeNat`) y `netmap` se cuentan a los vecinos (`weave.nat`, `weave.reachesHard`). Con `turn: 'last'` (por defecto) a una pareja cuya conexión directa va por TURN la lleva un ordenador conectado a ambos sin él, sin saturar y como mucho 40 ms más lento; `detours` (activado por defecto) usa un ordenador mucho más rápido que el camino directo; tras `meetAfterMs` (6 s) sin camino en directo, un jugador le presenta al otro hasta dos de sus vecinos (los más cercanos a ambos en el Netmap, primero los relevos probados), que llevan a la pareja. `isMember(peer)`, `inUse(peer)` (una conexión que la sala necesita), `computer` sustituye a `canCarry()`, `placeOf` da el lugar en el Netmap de un jugador según su nota de presencia. Con `sign` (la firma de la clave del aparato; `verify` es `verifyValue` por defecto) y `relay` (un `SignalRelay` alrededor del señalizador del hub, que se da a los `PeerLinks`), una conexión con un jugador al que llega una de las conexiones de este jugador se abre a través de ese jugador: cada clave de sellado va firmada una vez por página y las señales, selladas; el hub cuando nadie está conectado a los dos o no volvió nada en 1,5 s. `carrySignals: false` no pasa las señales de ningún otro jugador (`bridge: false` solo, sí las pasa).
- `GameMesh` mantiene los vecinos: los ordenadores más cercanos en el Netmap según las notas públicas de la sala de malla (cuatro en un ordenador, dos en un móvil), uno al azar, un cambio tranquilo cada 30 s, las conexiones sin uso con jugadores de fuera de la sala cerradas al minuto, `maxLinks`.
- `Netmap` es el lugar de este jugador (coordenadas de Vivaldi con alturas): `observe(peer, rtt, suLugar, suError)`, `coord`, `error`; `estimate(a, b)` predice una ida y vuelta; `coordText` y `parseCoord` lo escriben y lo leen en una nota, `validCoord` comprueba uno que cuenta otro.
- `SignalerSet` junta varias salas de señalización en un solo señalizador: cada señal va a la sala donde se vio a su destinatario (`saw`), si no a la `fallback`; `remove(name)` deja de usar una.
- `publicNote(note)` es la parte de una nota de presencia que los demás jugadores reciben del hub (`PUBLIC_NOTE_KEYS`: dispositivo, red, relevo probado, lugar).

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

Un árbol para algo que siguen muchos jugadores a la vez (un boss, un marcador, un documento): lo que publica su raíz baja, firmado por la raíz, y cada jugador lo pasa a unos pocos (8 en un ordenador; un móvil toma menos, y un ordenador ocupa el sitio de un móvil más cerca de la raíz); lo que añaden los jugadores sube combinado, así que la raíz recibe pocos mensajes sea cual sea la multitud. Un recién llegado pide sitio a sus vecinos del árbol, y si no a la raíz, que lo manda hacia abajo a donde hay hueco (repartido al azar según cuánto); un jugador nunca toma a un antepasado como padre, y uno cuyo padre se va encuentra un sitio nuevo en segundos. Ver [Algo que siguen muchos](/es/guide/open-world#algo-que-siguen-muchos-un-boss-un-marcador-un-documento).

```ts
const boss = new Topic<BossState, number>({ me, name: 'boss:1', root: ownerId, links, near: () => neighbours, sign, verify: verifyValue });
boss.onData((state) => draw(state)); boss.add(25); boss.onTotal((damage) => hurt(damage));
// cada mensaje con TOPIC_TAG: boss.receive(from, msg); una conexión cerrada: boss.gone(peer); unas veces por segundo: boss.tick()
```

`links` necesita `send`, `connect` y `release`. `merge` dice cómo se combina lo que se añade (por defecto, los números se suman); `latest` envía en cambio la parte entera de cada jugador (un recuento, un voto); `cell` da la celda de este jugador, y la raíz envía a todos el recuento por celda una vez por segundo (`census`). `depth`, `size`, `parent`, `children`, `latest`, `leave()`.

## SimNet: una red simulada, igual cada vez

Ejecuta jugadores en un solo proceso sobre una red simulada, igual cada vez con la misma semilla, e inyecta los fallos que encuentra un juego de verdad: un jugador cuyo juego se cierra (`crash`: sus conexiones se cierran al momento), uno cuya red se va sin avisar (`vanish`: los demás lo notan tras `detectMs`, como con WebRTC), la red partida en dos (`split`, `heal`), un jugador lento (`slow`), una racha de pérdidas (`lossBurst`), un jugador que cambia o tira lo que envía (`tamper`). Un fallo encontrado una vez se vuelve a encontrar con la misma semilla, así que se puede arreglar donde empieza.

```ts
const sim = new SimNet({ seed: 7, latency: { base: 30, jitter: 20 }, loss: 0.02, openMs: 300, detectMs: 5000 });
const links = sim.add('ana'); // send, connect, release, hold, unhold, onMessage, onStatus, peers
sim.at(2000, () => sim.vanish('ben'));
sim.run(10_000, (t) => tickEverything(t)); // cada 10 ms de tiempo simulado
```

La arena (`examples/arena/run.ts`) sale igual con la misma `ARENA_SEED`: las claves de los aparatos salen de la semilla y el hub usa el reloj simulado.

## WorldLinks

Las conexiones de un jugador en un mundo de sectores: las salas de su sector y de los que tiene cerca, para que el siguiente anfitrión esté conectado antes de cruzar; un único `Weave` por debajo de todas; las entradas, repartidas en una breve espera aleatoria para las multitudes. Ver [Conectar a los jugadores a un mundo](/es/guide/sectors#conectar-a-los-jugadores-a-un-mundo).

```ts
const world = new WorldLinks({ hub, me, rtc, targets: (room, present) => hostsOf(room, present) });
world.want(['eu-sector-12', 'eu-sector-13']); world.send(host, input, { reliable: false }); world.ping(host);
```

## Netplay

Rollback netcode over `PeerLinks`: online play that feels local. See [Online tan fácil como en local](/es/recipes/netplay).

```ts
const play = new Netplay({ links, me, players, sim, emptyInput, inputDelay: 2 });
play.tick(localInput); play.stats; play.currentTick;
```

## HubSignaler

`Signaler` para `RtcPeer` sobre la API HTTP del hub, con sondeo adaptativo.

```ts
const signaler = new HubSignaler({ hub, room: 'eu-12', peer: device.publicKey });
const peers = await signaler.start();
```

## Escalera de modos

```ts
chooseMode({ players, eligibleHosts, hubReachable });   // → ModePolicy
new ModeController(inicial, 5000).update(entrada, now); // con histéresis
```

## Relevo

```ts
const s = new TribunalSession({ sector, beacon, candidates, size: 3, standby: 2 });
s.heartbeat(node, now); s.commit(tick, root); s.check(now); // → FailoverEvent[]
```

## Sectores elásticos

```ts
const e = new ElasticSectors({ width, height, maxLoad: 64, minSize: 16 });
e.pin('boss:dragon', arena); e.unpin('boss:dragon');
e.update(posiciones); e.toJSON(); e.load(distribucion); // la autoridad actualiza y publica; los demás cargan
e.ownerOf(dueno, x, y, 2); e.sectorAt(x, y); e.sectors(); ElasticSectors.numericId(ruta);
```

## Fragmentos de multitud

Miles en un mismo punto (un jefe de mundo, un asedio): un host por cada `perShard` jugadores, que crece y decrece con la multitud; el jefe en el ancla. Mira [Sectores](/es/guide/sectors#miles-en-un-mismo-punto-fragmentos-de-multitud).

```ts
const multitud = new CrowdShards({ perShard: 60, hysteresis: 0.25, maxShards: 64 });
multitud.update(jugadores, candidatos); multitud.toJSON(); multitud.load(distribucion); // la autoridad actualiza y publica; los demás cargan
multitud.ownerOf(idJugador); multitud.anchor(); multitud.peersOf(host); multitud.moves(distribucionAnterior, ids);
```

## Dilatación del tiempo

```ts
const d = new TimeDilation({ budgetMs: 50, minBp: 1000, window: 5 });
d.record(costeMs); d.speedBp; d.intervalMs;
```

## SimNetwork y buildSimMesh

Red de eventos discretos determinista (latencia por región, pérdidas, caídas, particiones) para tests y benchmarks con decenas de miles de nodos.

```ts
const mesh = buildSimMesh({ nodes: 10_000, regions: 6, seed: 'test' });
mesh.run(2000); mesh.net.setDown('n42'); mesh.heal();
```

## ReceiptBatcher

```ts
const batcher = new ReceiptBatcher({ members, maxSize: 200, maxWaitMs: 10_000 });
batcher.add(receipt, now);
const sealed = batcher.seal(now);                        // misma raíz en todos los miembros
node.publish('batch-sig', { root: sealed.header.root, sig: signBatch(sk, pk, sealed.receipts) });
const ready = batcher.addSignature(root, sig);           // → quórum: hub.submitBatch(ready)
```

## Chat

Texto entre jugadores conectados: canales, susurros, silenciar, y cada receptor descarta las líneas demasiado largas, las inundaciones, los caracteres de control, los remitentes bloqueados y lo que rechace tu filtro. Mira [Chat](/es/recipes/chat).

```ts
const chat = new Chat({ links, blocked: (k) => clavesBloqueadas.has(k) });
chat.onLine((l) => mostrar(l.from, l.channel, l.text));
chat.say('party', 'listo');
```

Para los mensajes que guarda el hub (amigos, gremio, grupo, canales públicos), `ChatInbox` lee solo cuando hay novedades: nada mientras está cerrado (sigue el aviso `mail` de un `HubSignaler` creado con `mailHints: true`, mira `onMail`), y 3–30 s con espera creciente mientras está abierto. Mira [Un chat ligero](/es/recipes/chat#un-chat-ligero-chatinbox).

`Netplay` además expulsa a un jugador que se ha ido (`dropAfter`, `onDrop`), vuelve a pedir las entradas perdidas en un corte y devuelve al paso a una pantalla que se ha separado (`onDesync`, `onResync`): mira [Online tan fácil como en local](/es/recipes/netplay).
