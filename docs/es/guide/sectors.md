# Sectores en la práctica

::: tip 0.5
En la 0.5, [el mundo abierto](/es/guide/open-world) sustituye a los sectores: cada jugador se conecta con los jugadores cercanos y nadie hace de anfitrión de una zona.
:::

Un **sector** es la zona del mundo que simula un host (o un tribunal). Es lo que permite que un mundo crezca: un bosque tranquilo y una ciudad llena no le cuestan nada el uno al otro. Esta página cuenta qué puede fallar con los sectores y cómo lo resuelve Mesh2Play. Todas las cifras salen de `npx tsx examples/bench/stress-sectors.ts`.

## ¿De qué tamaño es un sector?

Un sector debe medir **al menos el doble del mayor alcance de interacción** (alcance de un hechizo, radio de visión, alcance de una flecha), más el margen de propiedad. Así, lo que pase cerca de un borde solo toca al sector vecino, nunca a uno más lejano.

| Juego | Alcance de interacción | Cuadrícula fija (`SectorGrid`) | Elástica (`ElasticSectors`) |
|---|---|---|---|
| RPG cenital, casillas | 8–12 casillas | `sectorSize: 64` | `minSize: 32` |
| MMO de acción, metros | 40 m | 128 m | `minSize: 96` |
| Supervivencia / construcción | 20 m | 64 m | `minSize: 48` |

Usa `SectorGrid` si el mundo es pequeño o la carga es uniforme. Usa `ElasticSectors` si las multitudes se mueven (ciudades, eventos, asedios).

## Cruzar un borde: propiedad pegajosa y fantasmas

Dos cosas hacen que cruzar un borde sea invisible para el jugador:

1. **Fantasmas.** Las entidades a menos de `margin` casillas de un borde se replican al vecino en solo lectura (`grid.ghostSectors(x, y, margin)`), así que el vecino ya las ve.
2. **Propiedad pegajosa.** `ownerOf(actual, x, y, margin)` mantiene la entidad con su dueño hasta que está `margin` casillas dentro de otro sector. Moverse de lado sobre un borde ya no pasa al jugador de un sector a otro sin parar: en la prueba de estrés los traspasos bajaron de **603 por minuto a 0**.

El margen de los fantasmas debe ser ≥ el margen de propiedad. Cuando cambia el dueño, el nuevo ya tenía la entidad como fantasma, y `SectorHandoff` cambia la autoridad:

```ts
import { SectorHandoff } from '@mesh2play/world';

const traspaso = new SectorHandoff<EstadoUnidad, Entrada>({
  send: (a, msg) => links.send(a, msg),
  accept: (id, de, estado) => esVecino(de) && cercaDelBorde(estado),   // nunca aceptar entidades de desconocidos
});

// dueño anterior, en cada tick, por cada entidad que simula:
const siguiente = grid.ownerOf(miSector, unidad.x, unidad.y, 2);
if (siguiente !== miSector) traspaso.release(unidad.id, hostDe(siguiente), tick, snapshot(unidad), entradasPendientes(unidad));

// los dos hosts, con cada mensaje de traspaso:
for (const e of traspaso.receive(de, msg)) {
  if (e.type === 'adopt') adoptar(e.id, e.state, e.inputs);  // simúlala desde tu siguiente tick
  else hacerFantasma(e.id);                                 // 'released': guárdala en solo lectura
}
traspaso.tick(tick);   // reenvía los traspasos sin confirmar (paquetes perdidos)
```

Por qué es seguro:
- El dueño anterior deja de simularla en `release()`, así que el daño o el botín nunca se aplican dos veces.
- Cada traspaso de una entidad lleva un número de secuencia mayor, así que los duplicados y los paquetes tardíos se ignoran.
- Si el vecino cae, `abandon(vecino)` te devuelve las entidades para seguir simulándolas.

El protocolo está probado en una red que pierde el 30 % de los paquetes y duplica el 20 %: nunca hay dos hosts simulando la misma entidad a la vez, y su estado sobrevive a cada salto.

El cliente del jugador sigue prediciendo todo el tiempo. Solo cambia a qué host envía sus entradas, así que el jugador no nota nada.

## Actuar al otro lado de una frontera

Un jugador de un sector golpea a un monstruo que es del host del sector vecino (lo ve como fantasma). El golpe tiene que llegar a ese dueño, aplicarse exactamente una vez y no perderse si el monstruo cambia de manos por el camino. `RemoteActions` lo hace:

```ts
import { RemoteActions } from '@mesh2play/world';

const actions = new RemoteActions<Golpe>({
  me: miHost, send: (to, m) => links.send(to, m),
  ownerOf: (id) => (owned.has(id) && !handoff.isLeaving(id) ? 'me' : handedTo.get(id) ?? (ghosts.has(id) ? ghosts.get(id)!.host : undefined)),
});

// tu jugador ataca a un fantasma: pregunta a su dueño
actions.send(ghost.host, ghost.id, { dmg, from: player.id }, tick);

// con cada mensaje de acción
for (const e of actions.receive(from, msg)) {
  if (e.type === 'apply' && aAlcance(e.action.from, e.target)) aplicarGolpe(e.target, e.action); // decide el dueño
}
actions.tick(tick);

// la memoria de acciones aplicadas viaja con la entidad
handoff.release(mob.id, next, tick, { ...snapshot(mob), applied: actions.carry(mob.id) });
// en 'adopt': actions.adopt(e.id, e.state.applied)
```

- **Paquetes perdidos:** las acciones sin respuesta se reenvían.
- **El objetivo se ha movido:** un host que ya lo entregó reenvía la acción al nuevo dueño.
- **Duplicados:** el dueño recuerda lo que aplicó a cada entidad, y esa memoria viaja con ella, así que un reintento que sigue a la entidad nunca se aplica dos veces.
- **Suplantación:** el primer salto tiene que venir del host que la envió, así que nadie puede actuar en nombre de otro host.

Probado con un monstruo que recorre tres sectores mientras recibe un golpe cada 2 ticks, en una red que pierde el 30 % de los paquetes y duplica el 20 %: cada golpe se aplica una vez, en menos de 3 s.

## Cambiar la distribución sin romper nada

`ElasticSectors` divide los sectores llenos y une los vacíos. Tres reglas lo hacen seguro:

- **Una sola distribución para todos.** Los nodos nunca ven exactamente las mismas posiciones en el mismo instante. Cuando cada nodo calculaba la suya, la prueba de estrés mostró que **no coincidían**. Por eso solo la autoridad de la región (su tribunal, o el hub) llama a `update()`, una vez por época (por ejemplo cada 10 s), y publica `toJSON()`. Los demás llaman a `load(distribucion)`, que reconstruye exactamente los mismos sectores.
- **Los encuentros nunca se cortan.** Un jefe al que se combatía sobre una línea de cuadrante quedaba partido en **4 sectores**. Con `pin()` queda en **1**. Las líneas de corte rodean las zonas fijadas, así que el resto del mundo se sigue dividiendo.
- **Histéresis.** Un sector se divide por encima de `maxLoad` y se une por debajo de `maxLoad / 4`, así que una multitud que ronda el umbral no hace oscilar la distribución: 1 cambio en 600 épocas.

```ts
sectors.pin(`boss:${idJefe}`, { x: arena.x, y: arena.y, w: arena.w, h: arena.h }); // al empezar el combate
// ... combate ...
sectors.unpin(`boss:${idJefe}`);                                                     // al matarlo o al caer el grupo

// autoridad, en cada época:
sectors.update(posicionesJugadores);
publish('layout', sectors.toJSON());
// los demás:
on('layout', (l) => sectors.load(l));
```

## Un jefe o un asedio nunca deben ir a tirones

Lo que mantiene fluido un combate grande, en orden:

| Riesgo | Qué ocurre | Resultado en la prueba de estrés |
|---|---|---|
| Un borde de sector parte el combate | `pin()` sobre la arena | 4 sectores → 1 |
| Una pausa del recolector de basura o del disco | `TimeDilation` usa la mediana de los últimos 5 ticks | una pausa de 400 ms ya no ralentiza a nadie (100 % de velocidad) |
| Sobrecarga sostenida | `TimeDilation` ralentiza ese sector, y los vecinos que comparten el combate lo siguen (`record(coste, velocidadVecinoMasLento)`) | el campo de batalla sigue sincronizado y luego se recupera |
| Demasiadas entidades para cada cliente | `Replicator({ maxUpdates })`: primero las cercanas, las lejanas esperan pero nunca se quedan sin enviar | 600 entidades, todas entregadas |
| Subida del host | `DeltaCodec` con esquema: varints, posiciones cuantizadas, sin nombres de campo | 3,5× menos que JSON |
| El botín en el momento de matar al jefe | `game.loot(caja)` al empezar el combate; al matarlo responde desde memoria | sin ida y vuelta por la red en mitad del combate |
| Se cae un miembro del tribunal | los otros 2 de 3 siguen firmando; un suplente preparado ocupa su sitio | el combate no se detiene |
| Validación | los checkpoints se cofirman **por detrás** del juego, cada N ticks | los jugadores nunca esperan una votación |

### Lo que cuesta un asedio a un host

600 jugadores en 64×64 casillas, todos moviéndose, a 20 Hz, 48 actualizaciones por cliente y tick:

- Los sectores elásticos los reparten en **15 sectores**. El más lleno tiene **55 jugadores**.
- Ese host necesita **~8–10 ms por tick** de CPU de replicación, porque la detección de cambios se comparte entre todos los clientes.
- Su subida es de unos **1,7 MB/s** en JSON y **0,5 MB/s** con `DeltaCodec`. A 10 Hz con 24 actualizaciones y `DeltaCodec` son unos **0,13 MB/s**, que una conexión doméstica puede manejar.

Si una sola zona fijada reúne más de ~150 jugadores, un host no basta: dale varios hosts a ese punto con los fragmentos de multitud (siguiente sección).

## Miles en un mismo punto: fragmentos de multitud

Un jefe de mundo o el asedio de una ciudad no se pueden partir por zonas: todos están al alcance de todos. `CrowdShards` divide el punto por **quién simula a quién**, y le da tantos hosts como necesite su multitud:

1. **Los hosts crecen y decrecen con la multitud.** Un host por cada `perShard` jugadores (60 por defecto). La autoridad de la zona llama a `update(jugadores, candidatos)` una vez por época y publica la distribución, como con los sectores elásticos. La histéresis evita que el número suba y baje sin parar.
2. **Cada jugador tiene un host, y su cliente solo habla con ese host.** Los jugadores van a huecos por hashing de rendezvous. Un host que se va se sustituye en su propio hueco, así que solo se mueven sus jugadores; un hueco nuevo se lleva más o menos 1 de cada K jugadores de los demás.
3. **Los hosts se comparten sus jugadores.** Cada host envía a los demás los cambios de sus propios jugadores (5 veces por segundo basta: los jugadores remotos se interpolan), y sirve a sus clientes su vista, primero lo más cercano. El trabajo de un host sigue siendo sus 60 jugadores y sus clientes, sea cual sea el tamaño de la multitud.
4. **Lo compartido tiene un solo dueño.** El jefe pertenece al **ancla** (`anchor()`, el hueco más antiguo). Los golpes de jugadores de otros hosts le llegan con `RemoteActions`, y los ataques de área del jefe llegan igual al host de cada jugador, exactamente una vez, aunque los jugadores cambien de host.

```ts
import { CrowdShards } from '@mesh2play/mesh';

const multitud = new CrowdShards({ perShard: 60 });
// La autoridad de la zona, una vez por época:
const { added, removed, overloaded } = multitud.update(jugadoresEnLaArena.length, candidatosOrdenados);
publicar(multitud.toJSON());
// Cada nodo, tras load(distribucion):
const miHost = multitud.ownerOf(jugador.id);   // el host al que se conecta el cliente de este jugador
const hostDelJefe = multitud.anchor();         // el host dueño del jefe
for (const [id, de, a] of multitud.moves(distribucionAnterior, idsDeJugadores)) traspasar(id, de, a);
```

El ejemplo `examples/crowd` simula **3.150 jugadores alrededor de un jefe**. Los hosts pasan de 3 a 53 según llegan, cuatro hosts se desconectan en mitad del combate, y los hosts se van con la multitud:

<Shot src="/frames/crowd-moments.png" alt="Antes, durante y después: jugadores coloreados según el host que los simula, y la subida de cada host">

**Qué ves:** el mismo evento en tres momentos: a los 5 s (150 jugadores, 3 hosts), a los 50 s (3.150 jugadores, 53 hosts) y a los 85 s (270 jugadores, 6 hosts).

**Leyenda:** a la izquierda, cada punto es un jugador, coloreado según el host (el dispositivo de un jugador) que lo simula; el disco rojo es el jefe. A la derecha, una barra por host: cuánto sube. La línea discontinua es la subida de una conexión doméstica (4 Mbit/s).

**Fíjate en:** al crecer la multitud se suman hosts y el trabajo se reparte; todas las barras quedan por debajo de la línea discontinua. Cuando la multitud se va, los hosts también.

</Shot>

<Shot src="/frames/crowd-chart.png" alt="Subida del host más cargado a lo largo del tiempo, frente a un solo host que sirve a toda la multitud">

**Qué ves:** el mismo evento a lo largo del tiempo. Área azul: jugadores en la zona; rojo: un solo host para todos; verde: el host más cargado con *crowd shards*; discontinua: la subida de una conexión doméstica.

**Fíjate en:** el verde queda por debajo de la línea discontinua todo el rato.

</Shot>

| Jugadores en el punto | Hosts | Sube el host más cargado | Baja el host más cargado | Un solo host para todos subiría |
|---|---|---|---|---|
| 150 | 3 | 175 KB/s | 6 KB/s | 383 KB/s |
| 1.250 | 21 | 292 KB/s | 66 KB/s | 3,4 MB/s |
| 3.150 | 53 | **411 KB/s** | 177 KB/s | **8,5 MB/s** |

Los tamaños son paquetes reales de `DeltaCodec` (clientes a 10 Hz con sus 24 jugadores más cercanos, hosts entre sí a 5 Hz); la red es simulada, con un 3 % de los mensajes entre hosts perdidos. 25.066 acciones cruzaron de un host a otro (golpes al jefe, ataques de área del jefe): **todas aplicadas, ninguna dos veces, ninguna perdida**, mientras 4.923 jugadores cambiaban de host.

Lo que cuesta, con sinceridad: cada host conoce a toda la multitud, así que lo que un host envía a los demás crece con ella. A 10 Hz para los clientes y 5 Hz entre hosts, el host más cargado se queda por debajo de una subida doméstica de 4 Mbit/s hasta unos 4.000 jugadores en un mismo punto (medido: 4.050 jugadores, 507 KB/s; 4.950 jugadores, 614 KB/s, con el tope por defecto de 64 hosts); más allá, baja la frecuencia entre hosts, mantén `TimeDilation` o pon el ancla en un host dedicado. Los jugadores se reparten por hashing, así que un host puede recibir ~25 % más que `perShard`: planifica con ese margen.

## Conectar a los jugadores a un mundo

Un jugador está conectado al anfitrión de su sector **y a los de los sectores a los que se acerca**: aquellos cuyos fantasmas ya ve. Al cruzar, el siguiente anfitrión ya está conectado, así que cambiar de anfitrión es solo enviarle los mandos a otro. Conectarse solo al cruzar cuesta un saludo de 1–3 s justo en la frontera, y las correcciones que trae. `WorldLinks` lo hace por ti:

```ts
import { WorldLinks } from '@mesh2play/mesh';
import { rankHosts } from '@mesh2play/trust';

const world = new WorldLinks({
  hub: game.hub!, me, rtc: { iceServers },
  roomOf: (sector) => `eu-sector-${sector}`,
  targets: (room, present) => (iAmHost(room) ? present : hostsOf(room, present)), // los jugadores hablan con los anfitriones
  greeter: (room) => iAmHost(room),                                               // los anfitriones responden rápido a los nuevos
});
// cada vez que el jugador se mueve: su sector, y los que están dentro del margen de fantasmas
world.want([grid.sectorOf(x, y), ...grid.ghostSectors(x, y, 2)].map(String));
world.send(hostOf(sector), input, { reliable: false });

// elegir anfitriones: lo que miden los jugadores hasta cada candidato, nunca lo que dice de sí mismo
const samples = { [candidate]: [await world.ping(candidate) ?? Infinity] };
const [host, standby] = rankHosts(samples);
```

- **Una conexión por jugador**, sean cuales sean las salas: a un anfitrión que está en dos se le saluda una vez, y todas las salas comparten un [Weave](/es/guide/weave) por debajo (un juego de claves y de relevos), así que un jugador que no puede conectarse directamente a un anfitrión le llega por otro jugador conectado a ambos.
- **Multitudes**: se entra en una sala tras una espera aleatoria de hasta 2 s (`staggerMs`), así que cientos de jugadores llegando a la vez (un punto de aparición, un teletransporte, un evento) reparten sus saludos en vez de llegar juntos al hub. Las salas se dejan 10 s después de dejar de quererlas (`lingerMs`), así que caminar a lo largo de una frontera no entra y sale una y otra vez.
- **Anfitriones**: ordena a los candidatos con `rankHosts` según lo que miden los jugadores del sector con `world.ping`: un candidato al que solo se llega por puentes mide más lento, y uno al que alguien no llega no da medida.
- **Puntos de aparición y destinos de teletransporte** reúnen a todos en un sitio: fíjalos con `pin()`, dales varios anfitriones con [fragmentos de multitud](#miles-en-un-mismo-punto-fragmentos-de-multitud), y cuenta con una ráfaga de saludos en el hub. Un hub edge de Node la aguanta; en un hosting PHP compartido, mantén las multitudes de aparición en unos cientos.

Probado con un jugador que camina entre sectores sobre WebRTC real (los mandos llegan al siguiente anfitrión por un enlace ya abierto), un anfitrión presente en dos salas (un solo saludo), una sala que se deja atrás (se mantiene y luego se deja; sus enlaces pasan a otra sala) y 50 jugadores teletransportados a la vez (las entradas se reparten en la ventana).

## ¿Deben validar los jugadores más cercanos?

**Los más cercanos tienen preferencia, pero no son siempre los elegidos.**

Los pesos usan `latencyWeight(base, rtt)`. Un nodo a 60 ms o menos conserva todo su peso, y los más lejanos lo van perdiendo poco a poco. El sorteo sigue siendo aleatorio, así que un atacante no puede elegir sin más ponerse al lado de un sector.

El RTT lo tienen que **medir otros**: `measuredRtt(muestrasDeJugadores)` toma la mediana de al menos 3 medidas. En la prueba de estrés, un nodo lejano que declaraba él mismo un RTT de 1 ms ganaba el **23 %** de los asientos. Medido por otros ganó el **5,5 %**, lo que le corresponde con 300 ms.

La red mide el RTT con su propio reloj contra el ping que envió, así que un par no puede responder antes de tiempo ni falsificar una marca de tiempo.

Los jugadores de un sector nunca son sus validadores (`excludeAccounts`), por cerca que estén.

## ¿Compensan los sectores?

- **Para el mundo en conjunto: sí, muchísimo.** El coste de cada host depende de los jugadores de su sector, no del total. Una región vacía no cuesta nada, y 10 000 jugadores repartidos por un continente son ~150 sectores baratos.
- **Para un único punto caliente: los sectores solos, hasta cierto punto.** Los sectores no pueden partir un combate en trozos más pequeños que su alcance de interacción. Ahí entran los fragmentos de multitud: el punto recibe un host por cada 60 jugadores, y 3.150 jugadores alrededor de un jefe se quedan por debajo de una subida doméstica por host. Más allá de unos miles en un mismo punto, siguen ayudando la replicación con presupuesto, una frecuencia menor entre hosts y la dilatación del tiempo.
