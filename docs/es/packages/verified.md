---
description: "@mesh2play/verified: cada jugador ejecuta lo que controla y lo ve al instante; a los demás se les predice, con Echo para quien se corta."
---
# @mesh2play/verified

Verified P2P: cada jugador ejecuta lo que controla y lo ve al instante; nadie espera a nadie. A los demás se les predice exactamente entre sus cambios de entrada, las correcciones se suavizan, quien se corta sigue como un Echo un momento, y quien deja su pantalla se para en todas al instante. [`joinWorld`](/es/packages/mesh2play) lo usa por ti; aquí están sus piezas: cosas de un solo dueño (`own`), valores que solo se muestran (`presence`), cosas que llevan unos pocos (`Committee`), y [rollback](#rollback) para juegos de uno contra uno.

```bash
npm i @mesh2play/verified
```

```ts
import { VerifiedWorld, own, presence } from '@mesh2play/verified';

type Corredor = { x: number; v: number };
const corredor = own<Corredor, number>({
  idle: 0,
  spawn: () => ({ x: 0, v: 0 }),
  step: (r, dir) => ({ v: dir * 4, x: r.x + r.v }),       // pura y determinista
  isInput: (v): v is number => v === -1 || v === 0 || v === 1,
});
const mundo = new VerifiedWorld({ me, links, things: { corredor, cursor: presence<{ x: number }>() } });

mundo.move(1);        // lo mío: se aplica desde el siguiente tick
mundo.frame();        // desde el bucle del juego: ejecuta los ticks que tocan, nunca espera
for (const r of mundo.view<Corredor>('corredor').values()) dibujar(r.state, r.echo);
```

`links` es cualquiera de los enlaces de la librería (`PeerLinks`, `Weave`): algo con `broadcast` y `onMessage`, y `send` para llegar a un solo jugador (una acción, una respuesta). Cada actualización dice si es `urgent` (el resultado de un golpe, una cosa que aparece) y qué cosa actualiza (`key`): unos enlaces que saben quién mira a quién pueden enviar menos a menudo al resto (lo hace el mundo abierto). `start` pone el tick 0 en una hora de un reloj compartido (el del hub), así que los ticks de todos los jugadores coinciden; `spawn: false` es un espectador. `joinWorld` de `mesh2play` lo prepara todo.

## Cómo funciona

- **Lo mío, al instante.** Cada tick ejecuta el `step` de este jugador con su entrada; nada espera a nadie.
- **Los demás, exactos.** Un jugador envía su estado y su entrada cuando la entrada cambia (dos veces, con unos ticks de separación) y un estado completo cada `keepalive` ticks. Los demás ejecutan el mismo `step` con esa entrada, así que entre cambios lo ven exactamente donde está, no una suposición. Cada pantalla estima el reloj de los demás con lo que le llega, así que los aparatos no necesitan un reloj común.
- **Correcciones suaves.** Cuando un cambio de entrada llega tarde, la diferencia entre lo dibujado y la nueva predicción se desvanece en `smooth` milisegundos (120 por defecto, en cada número del estado) en vez de saltar. `snap(from, to)` marca un salto que se dibuja al momento, como reaparecer.
- **Ausente.** `setAway(true)` cuando el jugador deja su pantalla (`mesh2play` lo llama cuando la página pasa a segundo plano o se bloquea el móvil): su cosa propia tiene la entrada `idle` hasta que vuelve, diga lo que diga `move`, y los demás lo saben al momento con un mensaje que no se pierde. Su vista dice `away: true`, y su silencio solo cuenta como tal pasados 2 s, porque una página en segundo plano funciona una vez por segundo. Sus otras cosas (un bot) siguen. Un dispositivo que durmió se pone al día al despertar: lo que vieron los demás es lo que pasó, así que su cosa propia frenó, cayó o fue arrastrada sin nada pulsado, y las otras siguieron.
- **Echoes.** Un jugador del que no se sabe nada en `silence` ms (600) mantiene su última entrada durante `hold` ticks y después pasa a `idle` (o a lo que decida `echo()` con su `guide`). Su vista dice `echo: true`. Nadie más se para. Tras `dropAfter` (10 s) desaparece; `leave()` quita a un jugador al momento.
- **Acciones sobre otros.** `affect(player, name, data)` envía una acción a la cosa de otro jugador, solo a ese jugador; su dueño la aplica con `affect` en su especificación, y todos ven el resultado en su siguiente estado. Se ignora una acción cuyo id no creó quien la envía.
- **Disparos justos para los dos.** La acción lleva el tick del objetivo tal como lo mostraba la pantalla de quien actúa (`action.seen`), y su dueño guarda los últimos `rewind` ms de sus estados (250): `ctx.at(action.seen)` es dónde estaba cuando el tirador lo vio, `undefined` si es más antiguo. El impacto se comprueba contra ese sitio, no contra dónde está el objetivo cuando llega el disparo.
- **Áreas, y acciones que llevan otros.** `affectArea(center, radius, name, data)` alcanza a cada cosa que estaba dentro en este tick: cada dueño comprueba las suyas (`action.seen` es ese tick), también el que la lanza. Con `sign` y `verify` (la clave de este aparato; `mesh2play` los pasa) una acción lleva su autor y su firma, así que otro jugador puede llevarla y nadie puede falsificarla; se ignora una llevada sin firma válida, y una llevada dos veces se aplica una vez.
- **Dibujado en el pasado, si se prefiere.** `display: 'interpolate'` envía un estado cada 3 ticks y dibuja a los demás un poco por detrás, sobre una curva Catmull-Rom, con un retraso que sigue al jitter de la red (cuatro desviaciones típicas).

| Especificación `own` | |
|---|---|
| `spawn(owner, ctx)`, `step(state, input, ctx)`, `idle` | La cosa, un tick de ella, y "nada pulsado" |
| `affect(state, action, ctx)` | Lo que otro jugador le hizo, aplicado por su dueño; `ctx.at(tick)` es la cosa hace un momento (`rewind`) |
| `position(state)` | Dónde está: con ella, un jugador fuera de cualquier sala está en el mundo abierto (`mesh2play`) |
| `far(state)` | Lo que ven de ella los jugadores lejanos en una multitud: unos pocos bytes, que cuentan los vecinos |
| `eyes(state)` | Con qué ve, para el `visibleTo` de los demás: una mira, un equipo; pequeño, nunca su sitio exacto |
| `visibleTo(state, viewer)` | Quién puede verla: `true`; `false` (no se envía nada, desaparece de esa pantalla al momento); `'far'` (solo `far`, en un sitio aproximado). `viewer`: `place` (aproximado), `spread`, `eyes`. Ver [Lo que puede ver cada jugador](/es/guide/open-world#lo-que-puede-ver-cada-jugador) |
| `echo(state, last, guide, ctx)` | Un Echo más listo (opcional) |
| `isState`, `isInput` | Comprobaciones de lo que llega (recomendadas; lo demás se ignora) |
| `display`, `smooth`, `snap` | Cómo se dibujan los demás |

`ctx` trae el `tick`, `dt` (segundos), el `owner` de la cosa, `random()` (los mismos números en todos los aparatos) y la `config` de la partida.

| `VerifiedWorld` | |
|---|---|
| `move(input, kind?, name?)`, `guide(value, kind?, name?)` | La entrada de este jugador y su intención para los Echoes |
| `affect(player, action, data, kind?, thing?)` | Una acción sobre la cosa de un jugador; a una de este jugador, aplicada aquí en el siguiente tick |
| `spawn(kind, name, state?)`, `despawn(kind, name)` | Otras cosas que este jugador lleva para todos (un bot), vistas como `me/name` |
| `remove(player)` | Olvida a un jugador expulsado: sus cosas se van y no se lee nada más suyo |
| `forget(player)` | Deja de mostrar a un jugador fuera de la vista: sus cosas se van, y vuelven con su siguiente estado |
| `mine(kind, name?)` | La cosa propia de este jugador tal como está ahora |
| `frame(now?)` | Ejecuta los ticks que tocan (como mucho `maxCatchUp`) y devuelve `{ ran, alpha }` |
| `setAway(away)` | Este jugador dejó su pantalla, o ha vuelto |
| `view(kind)` | Lo que hay que dibujar, por dueño: `state`, `echo`, `away`, `input` (lo que pulsa, hasta donde sabe esta pantalla), `tick`; `exact`: lo mismo sin suavizar (mientras una corrección se desvanece, cualquier número de `state` puede estar entre dos valores), para las reglas entre cosas, como quién toca a quién; y `last`, `lastTick`: el último estado que envió su dueño, exacto, para decidir lo que todas las pantallas deben ver igual (quién ganó) |
| `presence(kind)` | `set(value)` y `others` (gana el último valor, como mucho `rate` por segundo) |
| `on('join' \| 'leave' \| 'affected' \| 'tick', fn)` | Jugadores que llegan y se van; acciones aplicadas a las cosas de este jugador; cada tick que ejecutó (para mirar a los demás y reaccionar) |
| `stats()` | Jugadores, Echoes, correcciones, mensajes, idas y vueltas, y `waits: 0` |
| `leave()`, `dispose()` | Irse avisando a los demás, o solo parar |

## Committee: una cosa compartida que llevan unos pocos

Una cosa compartida (un boss, la pelota, una puerta, un tablero) que lleva un comité pequeño en lugar de un solo dueño. Un miembro dirige: reúne las acciones enviadas a la cosa, ejecuta un tick con ellas y envía el tick (sus acciones, y el hash del estado después) a los demás, que también lo ejecutan y contestan si les salió lo mismo. Un tick que tiene la mayoría del comité queda confirmado: quien dirija después también lo tiene.

`world.shared` usa uno para cada cosa. [Cómo funciona](/es/guide/things#cosas-compartidas-de-todos) cuenta, con diagramas, qué hace cada miembro y qué pasa cuando el líder se va, miente o se queda aislado; esto es la referencia, para un comité tuyo.

```ts
const boss = new Committee({ me, id: 'boss-1', spec: { spawn, step }, links, candidates: () => near, size: 3 });
links.onMessage((from, m) => boss.receive(from, m)); // cada mensaje con COMMITTEE_TAG
boss.act({ name: 'hit', data: { damage: 12 } });     // a cada miembro, ejecutada una vez
setInterval(() => boss.tick(), 50);
```

### Qué enseñar y qué guardar

| | |
|---|---|
| `view`, `viewAt`, `predicted`, `onView(fn)` | Lo que hay que dibujar: el tick que toca según el reloj, predicho con las acciones que tiene este miembro cuando va por delante del último del líder. Lo que se enseñó nunca retrocede |
| `state`, `at`, `confirmed`, `onState(fn)` | Los ticks del líder, y hasta cuál los tiene la mayoría del comité. Lo que tiene valor va por `confirmed`, nunca por una predicción |
| `leader`, `substitute`, `members`, `isLeader`, `keeping`, `currentTerm`, `late` | Quién la lleva. `keeping`: este jugador es miembro y tiene el estado |
| `provisional` | Menos miembros de los que quiere (`ideal`): lo que da de valor espera |
| `changedAt`, `origin` | El último tick que la cambió (envíala a otros solo entonces), y cuándo tocaba el tick 0 |
| `observe(term, members)`, `extrapolate(state, from, to)` | Para un jugador de fuera: lo que ha oído de quién la lleva, y el estado seguido por su cuenta (sin acciones) mientras el siguiente se retrasa |
| `ahead` | Cuántos ticks más allá del último real muestra una pantalla como mucho (13 s de ellos; de 40 a 240) |

### Lo que le hacen los jugadores

| | |
|---|---|
| `act(action)` | Va a cada miembro, firmada una vez (`sign`), y se ejecuta una vez dirija quien dirija |
| `attempt(action)` | `{ id, outcome }`: `confirmed`, `conflict` (el paso la rechazó, `ctx.refuse(action)`) o `undone`. Se ejecuta en un tick que toque antes de 3 s de hacerse, o nunca. Esperan ocho como mucho |
| `add(amount)` | El total acumulado de este jugador, firmado: un total enviado dos veces, tarde o a un líder nuevo cuenta una vez. El paso ve lo que sumó cada uno en `ctx.added`; `countedOf(player)` |
| `triedBy`, `triedAll`, `heard` | Cómo fueron los intentos, para decírselo con el estado a un jugador de fuera del comité |
| `relay(action, by, signature)`, `offer(player, total, proof)` | Lo que llegó por otro camino (subiendo por el árbol de una multitud), comprobado allí |

Dentro de un tick, las acciones van en el orden en que se hicieron: la hora de cada una, adelantada 250 ms como mucho respecto a cuando llegó (con `rttOf`, la mitad de la ida y vuelta de su actor y 30 ms). Con `fair`, una acción se ejecuta solo cuando ha pasado ese tiempo desde que se hizo, así que va primero la que se hizo antes aunque fuera más lejos. Las acciones que esperan se toman por turnos entre los jugadores, 256 por tick, y de un jugador esperan 128 como mucho: quien la inunda no retrasa a nadie más.

### Quién la lleva

| Opción | |
|---|---|
| `candidates()` | Quién puede llevarla, con un `weight` (un móvil, menos), un `rank` (los mejores van primero, y dirige el mejor) o `far` (conocido a través de otros: se puede elegir, pero no se le avisa cada segundo) |
| `size`, `ideal` | Cuántos: mira [`committeeSize`](#committeesize). `ideal`: cuántos quiere, estén o no |
| `may(player)` | Quién puede llevarla ahora (vivo y cerca). Quien ya no puede sale al momento, y si era el líder pasa antes el mando |
| `latency(member)` | A qué distancia está cada uno de los jugadores cercanos a la cosa: el mando pasa a uno más cercano por 20 ms y un quinto durante 3 s seguidos (y de uno que pesa menos a uno que pesa más, salvo que esté mucho más lejos) |
| `lead(state)` | Quién debería dirigirla, según su estado: el jugador que tiene la pelota |
| `sameNetwork(member)` | Los demás se eligen en otras redes que la del líder mientras haya suficientes, así que si se va un Wi-Fi solo cae el líder |
| `auditors()`, `audit` | Jugadores o nodos de fuera que reciben cada tick, lo ejecutan y comparan: nunca votan ni dirigen |
| `leaseMs`, `settleMs`, `waitMs` | Cuánto dura la palabra de un líder (1,5 s); cuánto espera un recién llegado antes de poder empezar el primer comité; cuánto espera ese a sus miembros. Da `waitMs` donde no se conoce a todos los que hay (un sitio abierto): quien va a empezarlo pregunta antes a los mejores que conoce a quién conocen ellos |

Los miembros salen de un hash de la cosa y cada candidato, así que cada pantalla llega a la misma lista sin votar. Uno que no dice nada en dos arriendos se sustituye y no se vuelve a elegir en 10 s; uno que no ha abierto la cosa queda fuera hasta que diga algo.

### Cuando algo va mal

| | Qué pasa |
|---|---|
| El líder se retrasa | Los demás siguen prediciendo, y su suplente envía lo que predice a los de fuera, a los dos ticks de retraso sobre lo habitual, o a un tercio del arriendo por lento que suela ser |
| Se va | El suplente se presenta a los seis ticks de retraso, un arriendo como mucho. Un miembro vota solo cuando ya no oye al líder él mismo, y solo a uno que vaya al menos tan adelantado como él. El nuevo líder sigue desde lo que predijo |
| Es lento | Medio arriendo por detrás del reloj durante un arriendo: se sustituye |
| Se le encuentra en falta | Si la mayoría del comité ve lo mismo (otro hash, un total o una acción que nadie firmó, jugadores dejados fuera, sitios falsos en `near`), lo sustituyen, deshacen lo que se inventó y lo dejan fuera diez minutos. `onFault(leader, term, tick, what)`. A nadie se le llama tramposo por ello |
| Se va la mayoría | Si lo dicen (`leave()`), el resto sigue al momento. Sin decir nada, a los 10 s. Si se van todos, la recoge quien la estaba viendo (`shown()`) |
| Se parte la red | Solo dirige el lado con la mayoría del comité; pasados 10 s, el otro también. Al juntarse sigue uno, con lo que se hizo en los dos, una vez |
| Dos empezaron por separado | Sigue uno: el que leyó cómo se durmió la cosa; si no, la cosa más antigua; si no, el que conserva la mayoría de un comité; si no, el mayor, el mandato más alto, el id más bajo. El líder del otro firma que lo sigue (`onGiveWay`), y sus jugadores también. `met(mandates)`: otro comité, enseñado por un jugador que lo sigue |
| Falla tu paso | Se ejecuta otra vez sin las acciones de los jugadores con las que falla; si sigue fallando, el tick no cambia nada (`onError`) |

### Quién dirige, demostrado

Con `sign` y `verify` los votos van firmados, y el líder tiene un **mandato**: su término, quién lo votó y el comité de antes y de después. `checkMandate(prev, next, verify)` dice si un jugador que conocía `prev` puede seguir a `next`: tiene que haberlo votado la mayoría del comité anterior. `handedOver(prev, next)`: si puede porque el líder de `prev` le cedió el paso. `treeRoots(mandate)`: las raíces de los dos árboles de una multitud. `mandate`, `mandates` (los ocho últimos), `onMandate(fn)`; `proof()`: aquellos por los que un jugador de fuera sigue a su líder, para quien se lo pregunte. `joinHandovers` junta las palabras de varios líderes que cedieron el paso.

Un jugador que no conoce ninguno toma el primero que firmó la mayoría de un comité que conoce. Un término más alto sin mandato no se sigue.

### Lo que da, y dormir

- `gives(before, after, tick)`: lo que da un tick, contado por `onGift(fn)` en cada miembro cuando se confirma y se sabe que sus acciones son de verdad. `World` hace que el comité lo firme para el hub ([lo que da](/es/guide/things#lo-que-da)).
- `slept()` y `wake(kept, sleptMs)`: cómo estaba cuando dejó de llevarla nadie, leído por cada miembro del comité que la empieza, y lo que le hizo el tiempo desde entonces. Los jugadores esperan 1,5 s como mucho; después sigue como recién creada (`awake` false), sin dar nada, hasta que se lee. `counts(bytes)`: lo que hay que guardar con el estado para que nada cuente dos veces ([dormir y despertar](/es/guide/committees#dormir-y-despertar)).

### Límites

- De tres, si dos se caen en el mismo momento, se queda 10 s sin líder.
- A dos de tres que mienten juntos no se les descubre: para eso está un testigo de fuera ([quién vigila al comité](/es/guide/proof-of-play#quien-vigila-al-comite)).
- Tras tres ticks que no cambian nada, el líder envía uno solo cada medio arriendo; la primera acción lo despierta.
- Los términos por encima de 2^40 se rechazan.

## committeeSize

Cuántos jugadores calculan una cosa compartida, según su importancia: ninguno para `ambient` (todas las pantallas la calculan igual), un dueño para `low`, y si no, el número más pequeño con tramposos^k igual o por debajo del riesgo aceptado (1 entre 100 para `normal`, 1 entre 1.000 para `high`, 1 entre 100.000 para `critical`), como mínimo 2 y como máximo los candidatos.

```ts
import { committeeSize } from '@mesh2play/verified';
committeeSize({ importance: 'high', cheaters: 0.1, candidates: 12 }); // 3
```

[Referencia completa (inglés) →](/api/)

## Rollback

Para un juego en el que cada pantalla lo simula todo y una entrada que llega tarde no puede esperar (lucha, carreras de uno contra uno, deportes): cada pantalla supone las entradas de los demás y, si se equivocó, vuelve atrás y repite esos ticks. [Esconder la latencia](/es/guide/latency) dice cuándo encaja cada pieza.

### Netplay

Netcode con rollback sobre `PeerLinks`: un online que se siente local. En una sala de `joinWorld` lo lleva `lockstep`. Ver [Rollback: online tan fácil como local](/es/guide/netplay).

```ts
const play = new Netplay({ links, me, players, sim, emptyInput, inputDelay: 2 });
play.tick(localInput); play.stats; play.currentTick;
```

Además expulsa a un jugador que se ha ido (`dropAfter`, `onDrop`), vuelve a pedir las entradas perdidas en un corte y devuelve al paso a una pantalla que se ha separado (`onDesync`, `onResync`).

### RollbackSession

Predicción/rollback para simulaciones deterministas.

```ts
import { RollbackSession, type RollbackSim } from '@mesh2play/verified';

class MiSim implements RollbackSim<State, Input> {
  snapshot() { ... } restore(s) { ... } step(inputs) { ... }   // o envuelve el World del kit de juego
}

const session = new RollbackSession(new MiSim(), {
  players: ['a', 'b'], local: 'a', emptyInput: 0,
  inputDelay: 0,          // 0 = instantáneo; 1–2 ticks reducen rollbacks
  maxPrediction: 12,      // pararse antes que alejarse demasiado; 0: no adivinar nada (sin copias, salvo una cada snapshotEvery ticks)
  predict: (player, last) => last,
});

const sent = session.addLocalInput(input);            // envíalo al relay o a los pares
session.addRemoteInput('b', tick, input);             // P2P sin relay; false si se ignora (jugador desconocido, repetido, tick fuera de la ventana posible para un par real)
session.addConfirmedFrame(tick, entradasDeTodos);     // frames autoritativos (relay)
session.advance();                                    // rollback si hace falta + simula un tick
session.confirmedTick; session.stats;                 // { rollbacks, resimulatedTicks, stalls }
```

`RollbackSession` además saca a un jugador desde un tick (`retire`), dice hasta dónde se conocen las entradas de cada jugador (`knownUntil`), da el estado asentado para comprobar desincronizaciones (`settledState`) y sigue desde el estado de otra pantalla (`resync`, guardando `history` ticks de entradas). `Netplay` los usa; mira [Rollback: online tan fácil como local](/es/guide/netplay).

### InputRelay

Pieza de servidor para juegos con rollback o lockstep. Confirma ticks a ritmo fijo; un jugador que llega tarde recibe una entrada de respaldo en lugar de congelar a todos; gana la primera entrada (la historia no se puede reescribir).

```ts
const relay = new InputRelay({ emptyInput: 0, lateTicks: 2, maxAheadTicks: 30 });
relay.join('a'); relay.join('b');
relay.submit('a', tick, input);                 // desde la red
for (const frame of relay.confirmDue()) broadcast(frame); // cada tick del servidor: todos los ticks ya listos
```

## Con un servidor propio

Para un juego o una app en los que un servidor lo decide todo: el cliente se corrige con lo que dice el servidor, y el servidor envía a cada cliente solo lo que ha cambiado. Uno entero, paso a paso: [examples/server](https://github.com/serot-dev/mesh2play/blob/main/examples/server/README.es.md).

### Reconciler

Predicción de cliente con estado autoritativo del servidor.

```ts
const me = new Reconciler(inicial, (estado, entrada) => siguienteEstado);
const seq = me.predict(entrada);
me.reconcile(estadoServidor, ackSeq);
me.state; me.corrections; me.unacknowledged;
```

### Replicator y ReplicaStore

Replicación por diferencias para cada cliente, con presupuesto de ancho de banda opcional.

En un canal **no fiable** (lo habitual para el estado del juego), usa `acks: true`. Los clientes devuelven `mirror.tick`, normalmente dentro de sus mensajes de entrada, y el servidor llama a `rep.ack()`. Cada paquete lleva todos los cambios que el cliente no ha confirmado, así que perder, duplicar o desordenar paquetes nunca hace perder estado. Está probado con un 40 % de pérdida, duplicados, desorden y confirmaciones perdidas. Sin `acks`, envía los paquetes por un canal fiable y ordenado.

**Un cliente que vuelve.** Empieza una sesión nueva para que el cliente nunca se quede con entidades que desaparecieron mientras tanto: el servidor llama a `rep.welcome(cliente, tick + 1)` y envía ese `fromTick` por un canal fiable; el cliente llama a `mirror.reset(fromTick)` y responde `ready` con él; el servidor llama a `rep.ready(cliente, fromTick)`. Entre medias no se envía nada al cliente, así que ningún estado nuevo puede llegar antes de su reset (probado en `examples/raid` con una caída del líder y un corte de 4,5 s).

```ts
const rep = new Replicator({ maxUpdates: 64, acks: true });
const packet = rep.build(clientId, tick, [[id, { x, y, hp }, distance], ...]);
// { tick, spawn?: [id, completo][], update?: [id, camposCambiados][], despawn?: id[] }
rep.ack(clientId, tickConfirmado);             // el cliente confirmó el paquete de ese tick
rep.build(clientId, tick, visible, 16);        // un presupuesto solo para este cliente (escucha a varios servidores)
rep.drop(clientId); rep.forget(entityId);

const mirror = new ReplicaStore();             // cliente
mirror.apply(packet);                          // → { spawned, updated, despawned }; los paquetes viejos o repetidos se ignoran
mirror.entities;                               // Map<id, estado>
mirror.tick;                                   // devuélvelo: es la confirmación
```

[Referencia completa (inglés) →](/api/)

### DeltaCodec: paquetes en binario

Forma binaria sin estado de un `DeltaPacket`, segura en canales no fiables. Si das un tipo a los campos que envías a menudo, viajan sin nombres ni etiquetas. Para una multitud de 48 entidades que se mueven en cada tick ocupa alrededor de un tercio de lo que ocupa JSON (probado).

```ts
import { DeltaCodec } from '@mesh2play/verified';

const codec = new DeltaCodec({ x: { step: 0.25 }, y: { step: 0.25 }, hp: 'int', alive: 'bool', name: 'str' });
conn.send(codec.encode(packet), { reliable: false });   // servidor
mirror.apply(codec.decode(bytes));                       // cliente: lanza RangeError si la entrada está mal formada
```

Tipos de campo: `'int'` (varint), `{ step }` (número cuantizado), `'f32'`, `'f64'`, `'bool'`, `'str'`. Los campos que no están en el esquema también funcionan; llevan su nombre. Los dos lados deben usar el mismo esquema, así que versiónalo con tu juego.

Lo que un par hostil no puede enviar: NaN o ±Infinito, un campo llamado `__proto__`, ids de entidad o ticks por encima de 2^53, UTF-8 no válido, ni más de `maxEntities` / `maxFields` (4096 / 64). El decodificador los rechaza, y el núcleo en Rust rechaza exactamente los mismos paquetes (fuzzing diferencial en `native/test.sh`). `ReplicaStore.apply` también comprueba los paquetes JSON y lanza un `TypeError` sin cambiar nada.

[API completa (en inglés) →](/api/)
